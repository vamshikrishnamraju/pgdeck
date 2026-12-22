import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import {
  buildAddColumnSql,
  buildAlterColumnSql,
  buildDropColumnSql,
  buildBulkUpdateColumnQuery,
} from '../src/pg/sqlBuilder.js';

const PG_URL = process.env.TEST_PG_URL ?? 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo';

describe('column DDL & bulk-update SQL builders', () => {
  it('builds safe ADD COLUMN statements with optional NOT NULL, DEFAULT, and COMMENT', () => {
    const stmts = buildAddColumnSql('public', 'orders', {
      name: 'priority_score',
      dataType: 'integer',
      isNullable: false,
      defaultValue: '0',
      comment: "Sales priority 'tier'",
    });
    expect(stmts).toEqual([
      'ALTER TABLE "public"."orders" ADD COLUMN "priority_score" integer NOT NULL DEFAULT 0',
      'COMMENT ON COLUMN "public"."orders"."priority_score" IS \'Sales priority \'\'tier\'\'\'',
    ]);
  });

  it('rejects empty or invalid column data types cleanly', () => {
    expect(() =>
      buildAddColumnSql('public', 'orders', {
        name: 'bad',
        dataType: 'integer; DROP TABLE users;--',
        isNullable: true,
      }),
    ).toThrow(/data type/i);
  });

  it('builds exact ordered ALTER COLUMN statements (type, USING, nullable, default, comment, rename)', () => {
    const stmts = buildAlterColumnSql(
      'public',
      'orders',
      {
        name: 'score',
        dataType: 'integer',
        isNullable: true,
        defaultValue: null,
        comment: null,
      },
      {
        name: 'rank_score',
        dataType: 'bigint',
        usingExpression: 'score::bigint',
        isNullable: false,
        defaultValue: '10',
        comment: 'Updated ranking score',
      },
    );

    expect(stmts).toEqual([
      'ALTER TABLE "public"."orders" ALTER COLUMN "score" TYPE bigint USING score::bigint',
      'ALTER TABLE "public"."orders" ALTER COLUMN "score" SET NOT NULL',
      'ALTER TABLE "public"."orders" ALTER COLUMN "score" SET DEFAULT 10',
      'ALTER TABLE "public"."orders" RENAME COLUMN "score" TO "rank_score"',
      'COMMENT ON COLUMN "public"."orders"."rank_score" IS \'Updated ranking score\'',
    ]);
  });

  it('emits DROP NOT NULL, DROP DEFAULT, and NULL comment when clearing constraints', () => {
    const stmts = buildAlterColumnSql(
      'public',
      'orders',
      {
        name: 'notes',
        dataType: 'text',
        isNullable: false,
        defaultValue: "'n/a'",
        comment: 'old note',
      },
      {
        name: 'notes',
        dataType: 'text',
        isNullable: true,
        defaultValue: '',
        comment: '',
      },
    );

    expect(stmts).toEqual([
      'ALTER TABLE "public"."orders" ALTER COLUMN "notes" DROP NOT NULL',
      'ALTER TABLE "public"."orders" ALTER COLUMN "notes" DROP DEFAULT',
      'COMMENT ON COLUMN "public"."orders"."notes" IS NULL',
    ]);
  });

  it('builds DROP COLUMN with optional CASCADE', () => {
    expect(buildDropColumnSql('public', 'orders', 'legacy_col', false)).toBe(
      'ALTER TABLE "public"."orders" DROP COLUMN "legacy_col"',
    );
    expect(buildDropColumnSql('public', 'orders', 'legacy_col', true)).toBe(
      'ALTER TABLE "public"."orders" DROP COLUMN "legacy_col" CASCADE',
    );
  });

  it('builds parameterized bulk column UPDATE across PK tuples and blocks unknown columns', () => {
    const allowed = new Map([
      ['id', 'integer'],
      ['status', 'text'],
    ]);
    const built = buildBulkUpdateColumnQuery(
      'public',
      'orders',
      allowed,
      ['id'],
      [{ id: 1 }, { id: 4 }],
      'status',
      'shipped',
    );
    expect(built.sql).toBe(
      'UPDATE "public"."orders" SET "status" = $1 WHERE (("id" = $2) OR ("id" = $3)) RETURNING *',
    );
    expect(built.params).toEqual(['shipped', 1, 4]);

    expect(() =>
      buildBulkUpdateColumnQuery('public', 'orders', allowed, ['id'], [{ id: 1 }], 'evil;drop', 'x'),
    ).toThrow(/unknown column/i);
  });
});

describe('column DDL & bulk-update live Postgres 16 API', () => {
  let app: FastifyInstance;
  let profileId: string;
  let connId: string;
  let roConnId: string;
  const tempTable = `tdd_col_edit_${Date.now()}`;

  beforeAll(async () => {
    app = await createApp({
      dbPath: ':memory:',
      demoPgUrl: PG_URL,
      serveStatic: false,
    });
    await app.ready();

    const pRes = await app.inject({ method: 'GET', url: '/api/profiles' });
    profileId = pRes.json().profiles[0].id;
    const cRes = await app.inject({ method: 'GET', url: `/api/connections?profileId=${profileId}` });
    connId = cRes.json().connections[0].id;

    const roRes = await app.inject({
      method: 'POST',
      url: `/api/connections?profileId=${profileId}`,
      payload: {
        name: 'RO Column Test',
        host: '127.0.0.1',
        port: 5432,
        database: 'pgdeck_demo',
        username: 'pgdeck',
        password: 'pgdeck_dev_password',
        sslMode: 'disable',
        colorTag: '#f59e0b',
        environment: 'staging',
        isReadOnly: true,
      },
    });
    roConnId = roRes.json().connection.id;

    await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/query`,
      payload: {
        profileId,
        sql: `CREATE TABLE public.${tempTable} (id SERIAL PRIMARY KEY, label TEXT NOT NULL);
              INSERT INTO public.${tempTable} (label) VALUES ('row-1'), ('row-2'), ('row-3');`,
      },
    });
  });

  afterAll(async () => {
    await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/query`,
      payload: { profileId, sql: `DROP TABLE IF EXISTS public.${tempTable};` },
    });
    await app.inject({ method: 'DELETE', url: `/api/connections/${roConnId}` });
    await app.close();
  });

  it('adds, alters (rename/type/nullable/default/comment), bulk-updates, and drops a column atomically', async () => {
    // 1. Add column
    const addRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/${tempTable}/columns`,
      payload: {
        name: 'score',
        dataType: 'integer',
        isNullable: false,
        defaultValue: '5',
        comment: 'initial score',
      },
    });
    expect(addRes.statusCode).toBe(201);
    expect(addRes.json().statements).toHaveLength(2);

    // Confirm autocomplete cache invalidated and sees new column
    const acAfterAdd = await app.inject({ method: 'GET', url: `/api/db/${connId}/autocomplete` });
    const relAfterAdd = acAfterAdd.json().relations.find((r: { name: string }) => r.name === tempTable);
    expect(relAfterAdd.columns.some((c: { name: string }) => c.name === 'score')).toBe(true);

    // 2. Alter column: rename + type + nullable + default + comment
    const alterRes = await app.inject({
      method: 'PATCH',
      url: `/api/db/${connId}/table/public/${tempTable}/columns/score`,
      payload: {
        name: 'priority_score',
        dataType: 'bigint',
        usingExpression: 'score::bigint',
        isNullable: true,
        defaultValue: '42',
        comment: 'updated priority',
      },
    });
    expect(alterRes.statusCode).toBe(200);
    expect(alterRes.json().statements).toHaveLength(5);

    const structRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connId}/table/public/${tempTable}/structure`,
    });
    const alteredCol = structRes.json().columns.find((c: { name: string }) => c.name === 'priority_score');
    expect(alteredCol).toMatchObject({
      name: 'priority_score',
      dataType: 'bigint',
      isNullable: true,
      defaultValue: '42',
      comment: 'updated priority',
    });

    // 3. Bulk update column across 2 rows
    const bulkRes = await app.inject({
      method: 'PATCH',
      url: `/api/db/${connId}/table/public/${tempTable}/bulk-update`,
      payload: {
        primaryKeys: [{ id: 1 }, { id: 3 }],
        column: 'priority_score',
        value: 999,
      },
    });
    expect(bulkRes.statusCode).toBe(200);
    expect(bulkRes.json().updatedCount).toBe(2);

    const rowsRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/${tempTable}/rows`,
      payload: { page: 0, pageSize: 10, sorting: [{ id: 'id', desc: false }], filters: [] },
    });
    expect(rowsRes.json().rows.map((r: { priority_score: number }) => r.priority_score)).toEqual([999, 5, 999]);

    // 4. Read-only guard rejects column mutations with 403
    const roAdd = await app.inject({
      method: 'POST',
      url: `/api/db/${roConnId}/table/public/${tempTable}/columns`,
      payload: { name: 'blocked_col', dataType: 'text', isNullable: true },
    });
    expect(roAdd.statusCode).toBe(403);

    const roBulk = await app.inject({
      method: 'PATCH',
      url: `/api/db/${roConnId}/table/public/${tempTable}/bulk-update`,
      payload: { primaryKeys: [{ id: 1 }], column: 'priority_score', value: 0 },
    });
    expect(roBulk.statusCode).toBe(403);

    // 5. Drop column
    const dropRes = await app.inject({
      method: 'DELETE',
      url: `/api/db/${connId}/table/public/${tempTable}/columns/priority_score`,
    });
    expect(dropRes.statusCode).toBe(200);
    expect(dropRes.json().sql).toBe(`ALTER TABLE "public"."${tempTable}" DROP COLUMN "priority_score"`);

    const structAfterDrop = await app.inject({
      method: 'GET',
      url: `/api/db/${connId}/table/public/${tempTable}/structure`,
    });
    expect(structAfterDrop.json().columns.map((c: { name: string }) => c.name)).toEqual(['id', 'label']);
  });
});
