import { promoteAdminByEmail } from './app.js';
import { systemClock } from './clock.js';
import { loadConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { runPopulateImport } from './populate-importer.js';

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  try {
    switch (command) {
      case 'migrate': {
        const applied = await migrate(pool);
        // eslint-disable-next-line no-console
        console.log(applied.length > 0 ? `Applied migrations: ${applied.join(', ')}` : 'No pending migrations.');
        break;
      }
      case 'grant-admin': {
        const email = args[0];
        if (!email) throw new Error('Usage: cli grant-admin <email>');
        const count = await promoteAdminByEmail(pool, email, systemClock());
        if (count === 0) {
          const existing = await pool.query(
            'SELECT is_admin FROM users WHERE lower(email) = $1 AND deleted_at IS NULL',
            [email.toLowerCase()],
          );
          if (existing.rowCount === 0) throw new Error(`No active user with email ${email}`);
          // eslint-disable-next-line no-console
          console.log(`${email} is already an admin.`);
        } else {
          // eslint-disable-next-line no-console
          console.log(`Granted admin to ${email}.`);
        }
        break;
      }
      case 'populate': {
        if (!config.adminEmail) throw new Error('ADMIN_EMAIL must be set to an active Admin email for populate');
        const admin = await pool.query(
          `SELECT id FROM users
           WHERE lower(email) = $1 AND deleted_at IS NULL AND suspended_at IS NULL AND is_admin = true`,
          [config.adminEmail],
        );
        if (admin.rowCount === 0) {
          throw new Error(`No active Admin user with email ${config.adminEmail}`);
        }
        const summary = await runPopulateImport({
          pool,
          sourceUrls: config.populateSourceUrls,
          defaultJobTtlDays: config.defaultJobTtlDays,
          fetchImpl: fetch,
          now: systemClock(),
          ownerUserId: admin.rows[0].id,
        });
        // eslint-disable-next-line no-console
        console.log(JSON.stringify(summary));
        break;
      }
      default: {
        // eslint-disable-next-line no-console
        console.error('Usage: cli <migrate|grant-admin <email>|populate>');
        process.exitCode = 1;
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
