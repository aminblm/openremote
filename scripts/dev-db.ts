/**
 * Starts a persistent local PostgreSQL-compatible database for development
 * using PGlite (PostgreSQL compiled to WebAssembly) exposed over the Postgres
 * wire protocol, so Docker is not required to hack on open-remote.
 *
 *   npm run dev:db
 *
 * Then in another terminal:
 *
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run migrate
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run dev
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.DEV_DB_PORT ?? 5432);
const dataDir = process.env.DEV_DB_DIR ?? 'data/dev-db';

async function main(): Promise<void> {
  await mkdir(path.dirname(dataDir), { recursive: true });
  const db = await PGlite.create(dataDir);
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 50 });
  await server.start();
  // eslint-disable-next-line no-console
  console.log(`Development database ready: postgres://postgres:postgres@127.0.0.1:${port}/postgres`);
  const stop = async () => {
    await server.stop().catch(() => undefined);
    await db.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
