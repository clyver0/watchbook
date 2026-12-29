export type DbValue =
  | string
  | number
  | bigint
  | boolean
  | Uint8Array
  | ArrayBuffer
  | null;

export type DbRow = Record<string, unknown>;

export interface DbResultSet {
  rows: DbRow[];
}

export type DbStatement =
  | string
  | {
      sql: string;
      args: DbValue[];
    };

export interface DbExecutor {
  execute(stmt: DbStatement): Promise<DbResultSet>;
}

export interface DbTransaction extends DbExecutor {
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

export interface DbClient extends DbExecutor {
  transaction?(mode?: 'write' | 'read' | 'deferred'): Promise<DbTransaction>;
  close?(): void;
}
