/**
 * Starts a persistent local PostgreSQL-compatible database for development
 * using PGlite (PostgreSQL compiled to WebAssembly) exposed over the Postgres
 * wire protocol, so Docker is not required to hack on openremote.
 *
 *   npm run dev:db
 *
 * Then in another terminal:
 *
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run migrate
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run dev
 */
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.DEV_DB_PORT ?? 5432);
const dataDir = process.env.DEV_DB_DIR ?? 'data/dev-db';
// A file written next to the database when a previous open failed. On the next
// start we reset the directory before PGlite touches it (Windows keeps file
// handles open after a failed init, so the reset cannot happen in-process).
const corruptMarker = `${dataDir}.corrupt`;

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function resetIfMarkedCorrupt(): Promise<void> {
  if (!(await exists(corruptMarker))) return;
  const backup = `${dataDir}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  if (await exists(dataDir)) {
    try {
      await rename(dataDir, backup);
      // eslint-disable-next-line no-console
      console.warn(`Previous development database was unreadable; moved it to ${backup}. Starting fresh.`);
    } catch {
      await rm(dataDir, { recursive: true, force: true });
      // eslint-disable-next-line no-console
      console.warn('Previous development database was unreadable; removed it. Starting fresh.');
    }
  }
  await rm(corruptMarker, { force: true });
}

async function main(): Promise<void> {
  await mkdir(path.dirname(dataDir), { recursive: true });
  await resetIfMarkedCorrupt();
  let db: PGlite;
  try {
    db = await PGlite.create(dataDir);
  } catch (error) {
    await writeFile(corruptMarker, `${(error as Error).message}\n`).catch(() => undefined);
    throw new Error(
      `Could not open the development database at ${dataDir} (${(error as Error).message}).\n` +
        'Run `npm run dev:db` again to reset it automatically and start fresh.',
    );
  }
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
  process.on('SIGHUP', stop);
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
