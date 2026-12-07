import { env } from "../env.js";
import { executeReadOnlyQuery } from "./executor.js";
import { getReadonlyPool } from "./pools.js";

/**
 * Verifies live Postgres security guarantees:
 * 1. Read-only role can SELECT from data schema.
 * 2. Read-only role cannot INSERT into data schema.
 * 3. statement_timeout cancels expensive/sleep queries.
 */
async function main() {
  if (!env.DATABASE_READONLY_URL) {
    throw new Error("DATABASE_READONLY_URL is required in .env to run db:verify");
  }

  console.log("1/3 Checking SELECT succeeds on read-only pool...");
  const okRes = await executeReadOnlyQuery("SELECT COUNT(*) AS cnt FROM artist", "data");
  console.log("    PASS: artist count =", okRes.rows[0]?.cnt);

  console.log("2/3 Checking INSERT is rejected by read-only role...");
  let insertBlocked = false;
  try {
    await getReadonlyPool().query("INSERT INTO data.artist (artist_id, name) VALUES (9999, 'Hack')");
  } catch (err) {
    insertBlocked = true;
    console.log("    PASS: INSERT rejected ->", err instanceof Error ? err.message : String(err));
  }
  if (!insertBlocked) {
    throw new Error("FAIL: talktodata_readonly was able to INSERT!");
  }

  console.log("3/3 Checking statement_timeout triggers on slow query...");
  let timedOut = false;
  try {
    await executeReadOnlyQuery("SELECT pg_sleep(10)", "data");
  } catch (err) {
    timedOut = true;
    console.log("    PASS: slow query cancelled ->", err instanceof Error ? err.message : String(err));
  }
  if (!timedOut) {
    throw new Error("FAIL: statement_timeout did not cancel pg_sleep!");
  }

  console.log("All live Postgres security checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
