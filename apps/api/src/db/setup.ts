import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { env } from "../env.js";

const { Client } = pg;

async function main() {
  if (!env.DATABASE_ADMIN_URL) {
    throw new Error("DATABASE_ADMIN_URL is required in .env to run db:setup");
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const initSql = await fs.readFile(path.join(__dirname, "init.sql"), "utf8");

  const client = new Client({ connectionString: env.DATABASE_ADMIN_URL });
  await client.connect();

  try {
    console.log("Applying schemas (data, ecommerce, app) and seed datasets...");
    await client.query(initSql);

    // Create roles safely if they do not exist
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talktodata_readonly') THEN
          CREATE ROLE talktodata_readonly LOGIN PASSWORD 'change_me_readonly';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talktodata_app') THEN
          CREATE ROLE talktodata_app LOGIN PASSWORD 'change_me_app';
        END IF;
      END
      $$;
    `);

    // Enforce least-privilege grants across both read-only data schemas
    await client.query(`
      REVOKE ALL ON SCHEMA public FROM talktodata_readonly;
      REVOKE ALL ON SCHEMA app FROM talktodata_readonly;

      GRANT USAGE ON SCHEMA data TO talktodata_readonly;
      GRANT SELECT ON ALL TABLES IN SCHEMA data TO talktodata_readonly;
      ALTER DEFAULT PRIVILEGES IN SCHEMA data GRANT SELECT ON TABLES TO talktodata_readonly;

      GRANT USAGE ON SCHEMA ecommerce TO talktodata_readonly;
      GRANT SELECT ON ALL TABLES IN SCHEMA ecommerce TO talktodata_readonly;
      ALTER DEFAULT PRIVILEGES IN SCHEMA ecommerce GRANT SELECT ON TABLES TO talktodata_readonly;

      GRANT USAGE, CREATE ON SCHEMA uploads TO talktodata_app;
      GRANT USAGE ON SCHEMA uploads TO talktodata_readonly;
      GRANT SELECT ON ALL TABLES IN SCHEMA uploads TO talktodata_readonly;
      ALTER DEFAULT PRIVILEGES FOR ROLE talktodata_app IN SCHEMA uploads
        GRANT SELECT ON TABLES TO talktodata_readonly;

      GRANT USAGE ON SCHEMA app TO talktodata_app;
      GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA app TO talktodata_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO talktodata_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT, INSERT ON TABLES TO talktodata_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT USAGE, SELECT ON SEQUENCES TO talktodata_app;
    `);

    console.log("Database setup complete. Remember to update role passwords in production!");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("db:setup failed:", err);
  process.exit(1);
});
