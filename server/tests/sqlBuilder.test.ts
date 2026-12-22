import { describe, it, expect } from 'vitest';
import {
  quoteIdent,
  qualifiedName,
  buildSelectRowsQuery,
  buildInsertRowQuery,
  buildUpdateRowQuery,
  buildDeleteRowsQuery,
  detectDestructiveSql,
  splitSqlStatements,
} from '../src/pg/sqlBuilder.js';

describe('sqlBuilder', () => {
  it('safely quotes identifiers and escapes embedded quotes', () => {
    expect(quoteIdent('users')).toBe('"users"');
    expect(quoteIdent('weird"name')).toBe('"weird""name"');
    expect(qualifiedName('public', 'order_items')).toBe('"public"."order_items"');
  });

  it('rejects null bytes or empty identifiers', () => {
    expect(() => quoteIdent('')).toThrow();
    expect(() => quoteIdent('bad\0name')).toThrow();
  });

  it('builds parameterized SELECT query with pagination and multi-column sorting', () => {
    const allowed = new Map([
      ['id', 'integer'],
      ['email', 'character varying'],
      ['role', 'user_role'],
      ['created_at', 'timestamp with time zone'],
    ]);

    const result = buildSelectRowsQuery({
      schema: 'public',
      table: 'users',
      allowedColumns: allowed,
      page: 2,
      pageSize: 25,
      sorting: [
        { id: 'role', desc: false },
        { id: 'created_at', desc: true },
      ],
      filters: [],
    });

    expect(result.dataSql).toContain('FROM "public"."users"');
    expect(result.dataSql).toContain('ORDER BY "role" ASC, "created_at" DESC');
    expect(result.dataSql).toContain('LIMIT $1 OFFSET $2');
    expect(result.dataParams).toEqual([25, 50]);
    expect(result.countSql).toContain('SELECT COUNT(*)::bigint AS total FROM "public"."users"');
  });

  it('builds safe column filters and ignores unknown column names (SQLi guard)', () => {
    const allowed = new Map([
      ['id', 'integer'],
      ['email', 'character varying'],
      ['is_active', 'boolean'],
      ['price', 'numeric'],
    ]);

    const result = buildSelectRowsQuery({
      schema: 'public',
      table: 'products',
      allowedColumns: allowed,
      page: 0,
      pageSize: 10,
      sorting: [{ id: 'id; DROP TABLE users;--', desc: false }],
      filters: [
        { id: 'email', value: 'northstar' },
        { id: 'is_active', value: 'true' },
        { id: 'price', value: '>100' },
        { id: 'evil_col', value: '1=1' },
      ],
      globalFilter: 'alpha',
    });

    expect(result.dataSql).not.toContain('DROP TABLE');
    expect(result.dataSql).not.toContain('evil_col');
    expect(result.dataSql).toContain('"email"::text ILIKE $1');
    expect(result.dataSql).toContain('"is_active"::text ILIKE $2');
    expect(result.dataSql).toContain('"price" > $3');
    expect(result.dataParams).toEqual(['%northstar%', '%true%', 100, '%alpha%', 10, 0]);
  });

  it('supports operator prefixes: =, !=, >=, <=, <, is null, is not null', () => {
    const allowed = new Map([
      ['notes', 'text'],
      ['stock_qty', 'integer'],
    ]);

    const result = buildSelectRowsQuery({
      schema: 'public',
      table: 'orders',
      allowedColumns: allowed,
      page: 0,
      pageSize: 50,
      sorting: [],
      filters: [
        { id: 'notes', value: 'is null' },
        { id: 'stock_qty', value: '<=20' },
      ],
    });

    expect(result.dataSql).toContain('"notes" IS NULL');
    expect(result.dataSql).toContain('"stock_qty" <= $1');
    expect(result.dataParams).toEqual([20, 50, 0]);
  });

  it('builds parameterized INSERT returning inserted row', () => {
    const allowed = new Map([
      ['name', 'text'],
      ['price', 'numeric'],
      ['metadata', 'jsonb'],
    ]);
    const result = buildInsertRowQuery('public', 'products', allowed, {
      name: 'Node X',
      price: 99.5,
      ignored: 'nope',
    });

    expect(result.sql).toBe(
      'INSERT INTO "public"."products" ("name", "price") VALUES ($1, $2) RETURNING *',
    );
    expect(result.params).toEqual(['Node X', 99.5]);
  });

  it('builds parameterized UPDATE supporting composite primary keys', () => {
    const allowed = new Map([
      ['order_id', 'integer'],
      ['product_id', 'integer'],
      ['quantity', 'integer'],
    ]);
    const result = buildUpdateRowQuery(
      'public',
      'order_items',
      allowed,
      { order_id: 10, product_id: 5 },
      { quantity: 3 },
    );

    expect(result.sql).toBe(
      'UPDATE "public"."order_items" SET "quantity" = $1 WHERE "order_id" = $2 AND "product_id" = $3 RETURNING *',
    );
    expect(result.params).toEqual([3, 10, 5]);
  });

  it('rejects UPDATE without primary key matchers', () => {
    const allowed = new Map([['quantity', 'integer']]);
    expect(() => buildUpdateRowQuery('public', 'order_items', allowed, {}, { quantity: 1 })).toThrow(
      /primary key/i,
    );
  });

  it('builds single and batch DELETE query by PK tuples', () => {
    const allowed = new Map([
      ['order_id', 'integer'],
      ['product_id', 'integer'],
    ]);
    const result = buildDeleteRowsQuery(
      'public',
      'order_items',
      allowed,
      ['order_id', 'product_id'],
      [
        { order_id: 1, product_id: 2 },
        { order_id: 3, product_id: 4 },
      ],
    );

    expect(result.sql).toBe(
      'DELETE FROM "public"."order_items" WHERE (("order_id" = $1 AND "product_id" = $2) OR ("order_id" = $3 AND "product_id" = $4)) RETURNING *',
    );
    expect(result.params).toEqual([1, 2, 3, 4]);
  });

  it('detects destructive SQL statements accurately', () => {
    expect(detectDestructiveSql('SELECT * FROM users')).toEqual({ destructive: false, reasons: [] });
    expect(detectDestructiveSql('DROP TABLE public.users;').destructive).toBe(true);
    expect(detectDestructiveSql('TRUNCATE orders').destructive).toBe(true);
    expect(detectDestructiveSql('DELETE FROM users;').destructive).toBe(true);
    expect(detectDestructiveSql('DELETE FROM users WHERE id = 5;').destructive).toBe(false);
    expect(detectDestructiveSql('UPDATE users SET is_active = false;').destructive).toBe(true);
    expect(detectDestructiveSql('UPDATE users SET is_active = false WHERE id = 1;').destructive).toBe(false);
  });

  it('splits multi-statement SQL respecting single quotes and dollar-quoted blocks', () => {
    const sql = `
      SELECT 'a;b' AS text;
      CREATE FUNCTION f() RETURNS void AS $$ BEGIN PERFORM 1; END; $$ LANGUAGE plpgsql;
      SELECT 42;
    `;
    const parts = splitSqlStatements(sql);
    expect(parts).toHaveLength(3);
    expect(parts[0]).toContain("'a;b'");
    expect(parts[1]).toContain('PERFORM 1;');
    expect(parts[2]).toBe('SELECT 42');
  });
});
