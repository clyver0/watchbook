import type { DbClient, DbResultSet, DbRow, DbStatement } from './types.js';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = DbRow>(): Promise<{ results?: T[] }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export function createD1Client(d1: D1DatabaseLike): DbClient {
  return {
    async execute(stmt: DbStatement): Promise<DbResultSet> {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      const args = typeof stmt === 'string' ? [] : (stmt.args ?? []);
      const prepared =
        args.length > 0 ? d1.prepare(sql).bind(...args) : d1.prepare(sql);
      const res = await prepared.all<DbRow>();
      return {
        rows: Array.isArray(res.results) ? res.results : [],
      };
    },
  };
}
