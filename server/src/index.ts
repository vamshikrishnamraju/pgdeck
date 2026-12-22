import path from 'node:path';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 3456);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_PATH = process.env.PGDECK_DB_PATH ?? path.resolve(process.cwd(), 'data', 'pgdeck.db');
const DEMO_PG_URL =
  process.env.PGDECK_DEMO_PG_URL ?? 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo';

async function main() {
  const app = await createApp({
    dbPath: DB_PATH,
    demoPgUrl: DEMO_PG_URL,
    logger: false,
  });

  await app.listen({ port: PORT, host: HOST });
  console.log(`PgDeck server running at http://${HOST}:${PORT} (SQLite: ${DB_PATH})`);
}

main().catch((err) => {
  console.error('Failed to start PgDeck server:', err);
  process.exit(1);
});
