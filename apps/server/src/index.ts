import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDbClient } from './db/client.js';
import { initSchema } from './db/schema.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDbClient(config.databaseUrl, config.databaseAuthToken);
  await initSchema(db);

  const app = createApp({ db, config });

  const server = serve(
    {
      fetch: app.fetch,
      port: config.port,
    },
    (info) => {
      console.log(
        `Watchbook server listening on http://localhost:${info.port}`,
      );
    },
  );

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start Watchbook server:', err);
  process.exit(1);
});
