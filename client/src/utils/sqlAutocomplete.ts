import type { AutocompletePayload } from '../types';

export interface SqlCompletionOption {
  label: string;
  type: 'keyword' | 'table' | 'view' | 'column' | 'function' | 'schema' | 'enum' | 'snippet';
  detail?: string;
  info?: string;
  apply?: string;
  boost?: number;
}

const PG_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN',
  'CROSS JOIN', 'ON', 'AND', 'OR', 'NOT', 'IN', 'IS NULL', 'IS NOT NULL', 'LIKE', 'ILIKE',
  'BETWEEN', 'GROUP BY', 'HAVING', 'ORDER BY', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'DISTINCT',
  'AS', 'WITH', 'RECURSIVE', 'UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT', 'CASE', 'WHEN',
  'THEN', 'ELSE', 'END', 'CAST', 'COALESCE', 'NULLIF', 'EXISTS', 'INSERT INTO', 'VALUES',
  'UPDATE', 'SET', 'DELETE FROM', 'RETURNING', 'CREATE TABLE', 'ALTER TABLE', 'DROP TABLE',
  'CREATE INDEX', 'CREATE VIEW', 'CREATE MATERIALIZED VIEW', 'REFRESH MATERIALIZED VIEW',
  'EXPLAIN', 'EXPLAIN ANALYZE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'TRUNCATE', 'ANALYZE', 'VACUUM',
  'COUNT(*)', 'SUM', 'AVG', 'MIN', 'MAX', 'JSONB_BUILD_OBJECT', 'ARRAY_AGG', 'STRING_AGG',
  'DATE_TRUNC', 'NOW()', 'CURRENT_TIMESTAMP', 'ROW_NUMBER() OVER ()', 'RANK() OVER ()', 'COALESCE',
];

const SQL_SNIPPETS: SqlCompletionOption[] = [
  {
    label: 'sel100',
    type: 'snippet',
    detail: 'SELECT TOP 100 template',
    apply: 'SELECT *\nFROM public.\nLIMIT 100;',
    boost: 1,
  },
  {
    label: 'cte',
    type: 'snippet',
    detail: 'WITH CTE template',
    apply: 'WITH cte AS (\n  SELECT *\n  FROM public.\n)\nSELECT * FROM cte LIMIT 100;',
    boost: 1,
  },
  {
    label: 'cnt',
    type: 'snippet',
    detail: 'GROUP BY count template',
    apply: 'SELECT column_name, COUNT(*) AS total\nFROM public.\nGROUP BY 1\nORDER BY 2 DESC;',
    boost: 1,
  },
];

export function extractTableAliases(sql: string): Map<string, { schema?: string; table: string }> {
  const aliases = new Map<string, { schema?: string; table: string }>();
  const regex =
    /\b(?:FROM|JOIN|UPDATE|INTO)\s+(?:(?:"?([A-Za-z_][\w$]*)"?)\.)?"?([A-Za-z_][\w$]*)"?(?:\s+(?:AS\s+)?([A-Za-z_][\w$]*))?/gi;
  const reserved = new Set([
    'WHERE', 'ON', 'SET', 'GROUP', 'ORDER', 'LIMIT', 'OFFSET', 'HAVING', 'JOIN',
    'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'UNION', 'VALUES', 'RETURNING', 'SELECT',
  ]);

  let match: RegExpExecArray | null;
  while ((match = regex.exec(sql)) !== null) {
    const [, schema, table, alias] = match;
    if (!table) continue;
    if (alias && !reserved.has(alias.toUpperCase())) {
      aliases.set(alias.toLowerCase(), { schema: schema?.toLowerCase(), table: table.toLowerCase() });
    }
    aliases.set(table.toLowerCase(), { schema: schema?.toLowerCase(), table: table.toLowerCase() });
  }
  return aliases;
}

export function getSqlSuggestions(
  sql: string,
  cursorPos: number,
  meta: AutocompletePayload | null,
): { from: number; options: SqlCompletionOption[] } {
  const before = sql.slice(0, cursorPos);

  // Check dot completion: e.g. `public.users.` or `users.` or `u.` or `analytics.`
  const dotMatch = before.match(/(?:([A-Za-z_][\w$]*)\.)?([A-Za-z_][\w$]*)\.([A-Za-z_][\w$]*)?$/);
  if (dotMatch && meta) {
    const [, firstPart, secondPart, prefix = ''] = dotMatch;
    const from = cursorPos - prefix.length;
    const options: SqlCompletionOption[] = [];
    const secondLower = secondPart.toLowerCase();
    const firstLower = firstPart?.toLowerCase();
    const prefixLower = prefix.toLowerCase();

    // Case 1: `schema.table.` -> columns of that specific relation
    if (firstLower) {
      const rel = meta.relations.find(
        (r) => r.schema.toLowerCase() === firstLower && r.name.toLowerCase() === secondLower,
      );
      if (rel) {
        for (const col of rel.columns) {
          if (!prefixLower || col.name.toLowerCase().includes(prefixLower)) {
            options.push({
              label: col.name,
              type: 'column',
              detail: `${col.pk ? 'PK · ' : ''}${col.type}`,
              info: `${rel.schema}.${rel.name}.${col.name}`,
              boost: col.pk ? 99 : 95,
            });
          }
        }
        return { from, options };
      }
    }

    // Case 2: `schema.` -> relations + functions + enums in that schema
    if (meta.schemas.some((s) => s.toLowerCase() === secondLower)) {
      for (const rel of meta.relations) {
        if (rel.schema.toLowerCase() === secondLower && (!prefixLower || rel.name.toLowerCase().includes(prefixLower))) {
          options.push({
            label: rel.name,
            type: rel.type === 'table' ? 'table' : 'view',
            detail: rel.type.replace('_', ' '),
            info: `${rel.columns.length} columns`,
            boost: 95,
          });
        }
      }
      for (const fn of meta.functions) {
        if (fn.schema.toLowerCase() === secondLower && (!prefixLower || fn.name.toLowerCase().includes(prefixLower))) {
          options.push({
            label: fn.name,
            type: 'function',
            detail: `(${fn.args}) -> ${fn.returns}`,
            apply: `${fn.name}()`,
            boost: 80,
          });
        }
      }
      if (options.length > 0) return { from, options };
    }

    // Case 3: `table.` or `alias.` -> resolve columns
    const aliases = extractTableAliases(sql);
    const resolved = aliases.get(secondLower);
    const rel = resolved
      ? meta.relations.find(
          (r) =>
            r.name.toLowerCase() === resolved.table &&
            (!resolved.schema || r.schema.toLowerCase() === resolved.schema),
        )
      : meta.relations.find((r) => r.name.toLowerCase() === secondLower);

    if (rel) {
      for (const col of rel.columns) {
        if (!prefixLower || col.name.toLowerCase().includes(prefixLower)) {
          options.push({
            label: col.name,
            type: 'column',
            detail: `${col.pk ? 'PK · ' : ''}${col.type}`,
            info: `${rel.schema}.${rel.name}.${col.name}`,
            boost: col.pk ? 99 : 95,
          });
        }
      }
      return { from, options };
    }
  }

  // General word completion
  const wordMatch = before.match(/[A-Za-z_][\w$]*$/);
  const word = wordMatch ? wordMatch[0] : '';
  const from = cursorPos - word.length;
  const wordLower = word.toLowerCase();
  const options: SqlCompletionOption[] = [];

  if (meta) {
    for (const schema of meta.schemas) {
      if (!wordLower || schema.toLowerCase().includes(wordLower)) {
        options.push({ label: schema, type: 'schema', detail: 'schema', boost: 72 });
      }
    }

    for (const rel of meta.relations) {
      const qual = `${rel.schema}.${rel.name}`;
      if (!wordLower || rel.name.toLowerCase().includes(wordLower) || qual.toLowerCase().includes(wordLower)) {
        options.push({
          label: rel.name,
          type: rel.type === 'table' ? 'table' : 'view',
          detail: `${rel.schema} · ${rel.type.replace('_', ' ')}`,
          info: rel.columns.slice(0, 8).map((c) => c.name).join(', '),
          boost: 88,
        });
        options.push({
          label: qual,
          type: rel.type === 'table' ? 'table' : 'view',
          detail: `${rel.columns.length} cols`,
          boost: 84,
        });
      }
    }

    // Also suggest columns from tables referenced in the current query
    const aliases = extractTableAliases(sql);
    const referencedRels = meta.relations.filter((r) => {
      for (const a of aliases.values()) {
        if (a.table === r.name.toLowerCase() && (!a.schema || a.schema === r.schema.toLowerCase())) {
          return true;
        }
      }
      return false;
    });
    const seenCols = new Set<string>();
    for (const rel of referencedRels) {
      for (const col of rel.columns) {
        if (seenCols.has(col.name)) continue;
        if (!wordLower || col.name.toLowerCase().includes(wordLower)) {
          seenCols.add(col.name);
          options.push({
            label: col.name,
            type: 'column',
            detail: `${rel.name} · ${col.pk ? 'PK · ' : ''}${col.type}`,
            boost: 92,
          });
        }
      }
    }

    for (const fn of meta.functions) {
      if (!wordLower || fn.name.toLowerCase().includes(wordLower)) {
        options.push({
          label: fn.name,
          type: 'function',
          detail: `${fn.schema} (${fn.args}) -> ${fn.returns}`,
          apply: `${fn.name}()`,
          boost: 68,
        });
      }
    }

    for (const en of meta.enums) {
      if (!wordLower || en.name.toLowerCase().includes(wordLower)) {
        options.push({
          label: en.name,
          type: 'enum',
          detail: `enum(${en.values.slice(0, 4).join(', ')})`,
          boost: 60,
        });
      }
    }
  }

  for (const kw of PG_KEYWORDS) {
    if (!wordLower || kw.toLowerCase().includes(wordLower)) {
      options.push({
        label: kw,
        type: 'keyword',
        detail: 'keyword',
        boost: 50,
      });
    }
  }

  for (const snip of SQL_SNIPPETS) {
    if (!wordLower || snip.label.toLowerCase().includes(wordLower)) {
      options.push(snip);
    }
  }

  return { from, options };
}
