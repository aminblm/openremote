import { promises as fs, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const DB_FILE = path.resolve('.test-db.json');

export default async function setup(): Promise<() => Promise<void>> {
  if (process.env.TEST_DATABASE_URL) {
    writeFileSync(DB_FILE, JSON.stringify({ url: process.env.TEST_DATABASE_URL }));
    return async () => {
      await fs.rm(DB_FILE, { force: true });
    };
  }

  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1', maxConnections: 50 });
  await server.start();
  const conn = server.getServerConn(); // "127.0.0.1:<port>"
  const url = `postgres://postgres:postgres@${conn}/postgres`;
  writeFileSync(DB_FILE, JSON.stringify({ url }));

  return async () => {
    await fs.rm(DB_FILE, { force: true });
    await server.stop();
    await db.close();
  };
}
