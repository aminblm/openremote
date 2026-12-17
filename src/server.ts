import { createApp, promoteAdminByEmail } from './app.js';
import { systemClock } from './clock.js';
import { loadConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { mailerFromEnv } from './mailer.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  if (['1', 'true', 'yes'].includes((process.env.MIGRATE_ON_START ?? 'true').toLowerCase())) {
    const applied = await migrate(pool);
    if (applied.length > 0) {
      // eslint-disable-next-line no-console
      console.log(`[db] applied migrations: ${applied.join(', ')}`);
    }
  }

  if (config.adminEmail) {
    const promoted = await promoteAdminByEmail(pool, config.adminEmail, systemClock());
    if (promoted > 0) {
      // eslint-disable-next-line no-console
      console.log(`[admin] promoted ${config.adminEmail} to admin`);
    }
  }

  const app = createApp({ pool, config, mailer: mailerFromEnv(process.env), now: systemClock });
  const server = app.listen(config.port, config.host, () => {
    // eslint-disable-next-line no-console
    console.log(`open-remote listening on http://${config.host}:${config.port}`);
  });

  const shutdown = () => {
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('[startup] failed', error);
  process.exit(1);
});
