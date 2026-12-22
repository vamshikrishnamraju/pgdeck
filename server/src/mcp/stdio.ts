import path from 'node:path';
import readline from 'node:readline';
import { MetadataStore } from '../db/store.js';
import { PgManager } from '../pg/manager.js';
import { resolveEncryptionSecret } from '../utils/keyfile.js';
import { PgDeckMcpServer, type JsonRpcRequest } from './mcpServer.js';

const DB_PATH = process.env.PGDECK_DB_PATH ?? path.resolve(process.cwd(), 'data', 'pgdeck.db');
const DEMO_PG_URL = process.env.PGDECK_DEMO_PG_URL;

async function main() {
  const secret = resolveEncryptionSecret(undefined, DB_PATH);
  const store = new MetadataStore(DB_PATH, secret);
  if (DEMO_PG_URL) store.seedDemoConnectionIfEmpty(DEMO_PG_URL);
  const pgManager = new PgManager();
  const mcp = new PgDeckMcpServer(store, pgManager);

  const rl = readline.createInterface({ input: process.stdin, terminal: false });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed) as JsonRpcRequest;
      // Ignore pure notifications with no id
      if (req.id === undefined && req.method.startsWith('notifications/')) {
        return;
      }
      const res = await mcp.handleRequest(req);
      process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
        })}\n`,
      );
    }
  });

  const shutdown = async () => {
    await pgManager.closeAll();
    store.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  rl.on('close', shutdown);
}

main().catch((err) => {
  console.error('PgDeck MCP stdio server failed:', err);
  process.exit(1);
});
