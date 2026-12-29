import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient, type Client, type TransactionMode } from '@libsql/client';

export function resolveFileDbPath(databaseUrl: string): string | null {
  if (!databaseUrl.startsWith('file:')) {
    return null;
  }

  let dbPath = databaseUrl.slice('file:'.length);
  const queryIndex = dbPath.indexOf('?');
  if (queryIndex !== -1) {
    dbPath = dbPath.slice(0, queryIndex);
  }

  if (!dbPath || dbPath === ':memory:') {
    return null;
  }

  if (dbPath.startsWith('///')) {
    dbPath = dbPath.slice(2);
    if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(dbPath)) {
      dbPath = dbPath.slice(1);
    }
  }

  return dbPath;
}

export function createDbClient(
  databaseUrl: string,
  authToken?: string,
): Client {
  let effectiveUrl = databaseUrl;
  let tempMemoryDir: string | null = null;

  if (databaseUrl === ':memory:' || databaseUrl === 'file::memory:') {
    tempMemoryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watchbook-mem-'));
    effectiveUrl = `file:${path.join(tempMemoryDir, 'watchbook.db')}`;
  } else {
    const filePath = resolveFileDbPath(databaseUrl);
    if (filePath) {
      const dir = path.dirname(path.resolve(filePath));
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const rawClient = createClient({
    url: effectiveUrl,
    ...(authToken ? { authToken } : {}),
  });

  const isLocalFile =
    effectiveUrl.startsWith('file:') &&
    !effectiveUrl.includes('?cache=shared');

  if (!isLocalFile && !tempMemoryDir) {
    return rawClient;
  }

  // Ensure PRAGMA foreign_keys = ON and busy_timeout persist across
  // @libsql/client's internal connection replacement on transaction(),
  // and clean up temp memory dir on close().
  return new Proxy(rawClient, {
    get(target, prop, receiver) {
      if (prop === 'transaction') {
        return async (mode?: TransactionMode) => {
          const tx = await target.transaction(mode);
          await target.execute('PRAGMA foreign_keys = ON;');
          await target.execute('PRAGMA busy_timeout = 5000;');
          return tx;
        };
      }
      if (prop === 'close') {
        return () => {
          target.close();
          if (tempMemoryDir) {
            const dirToClean = tempMemoryDir;
            tempMemoryDir = null;
            const timer = setTimeout(() => {
              try {
                fs.rmSync(dirToClean, {
                  recursive: true,
                  force: true,
                  maxRetries: 5,
                  retryDelay: 25,
                });
              } catch {
                // ignore Windows handle cleanup timing
              }
            }, 25);
            if (typeof timer.unref === 'function') {
              timer.unref();
            }
          }
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
