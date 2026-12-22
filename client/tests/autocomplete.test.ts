import { describe, it, expect } from 'vitest';
import { getSqlSuggestions, extractTableAliases } from '../src/utils/sqlAutocomplete';
import type { AutocompletePayload } from '../src/types';

const SAMPLE_META: AutocompletePayload = {
  schemas: ['public', 'analytics', 'audit'],
  relations: [
    {
      schema: 'public',
      name: 'users',
      type: 'table',
      columns: [
        { name: 'id', type: 'integer', pk: true },
        { name: 'email', type: 'character varying', pk: false },
        { name: 'org_id', type: 'integer', pk: false },
        { name: 'role', type: 'user_role', pk: false },
      ],
    },
    {
      schema: 'public',
      name: 'orders',
      type: 'table',
      columns: [
        { name: 'id', type: 'integer', pk: true },
        { name: 'user_id', type: 'integer', pk: false },
        { name: 'total_amount', type: 'numeric(12,2)', pk: false },
      ],
    },
    {
      schema: 'analytics',
      name: 'mv_daily_revenue',
      type: 'materialized_view',
      columns: [
        { name: 'revenue_date', type: 'date', pk: false },
        { name: 'total_revenue', type: 'numeric(12,2)', pk: false },
      ],
    },
  ],
  functions: [
    { schema: 'public', name: 'calculate_order_margin', args: 'p_order_id integer', returns: 'numeric' },
  ],
  enums: [{ schema: 'public', name: 'order_status', values: ['pending', 'paid', 'delivered'] }],
};

describe('schema-aware SQL autocomplete engine', () => {
  it('extracts table aliases from FROM and JOIN clauses', () => {
    const sql = 'SELECT * FROM public.users u JOIN orders AS o ON o.user_id = u.id';
    const aliases = extractTableAliases(sql);
    expect(aliases.get('u')).toEqual({ schema: 'public', table: 'users' });
    expect(aliases.get('o')).toEqual({ schema: undefined, table: 'orders' });
  });

  it('suggests columns after table dot notation (users.)', () => {
    const sql = 'SELECT users.';
    const result = getSqlSuggestions(sql, sql.length, SAMPLE_META);
    const labels = result.options.map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(['id', 'email', 'org_id', 'role']));
    expect(result.options.find((o) => o.label === 'id')?.detail).toContain('PK');
  });

  it('suggests columns after alias dot notation (u.)', () => {
    const sql = 'SELECT u. FROM public.users u';
    const cursor = sql.indexOf('u.') + 2;
    const result = getSqlSuggestions(sql, cursor, SAMPLE_META);
    const labels = result.options.map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(['id', 'email', 'org_id', 'role']));
  });

  it('suggests relations after schema dot notation (analytics.)', () => {
    const sql = 'SELECT * FROM analytics.';
    const result = getSqlSuggestions(sql, sql.length, SAMPLE_META);
    expect(result.options.map((o) => o.label)).toContain('mv_daily_revenue');
  });

  it('suggests tables, views, functions, schemas, and keywords in general context', () => {
    const sql = 'SELECT * FROM us';
    const result = getSqlSuggestions(sql, sql.length, SAMPLE_META);
    expect(result.options.some((o) => o.label === 'users')).toBe(true);
    expect(result.options.some((o) => o.label === 'public.users')).toBe(true);
  });
});
