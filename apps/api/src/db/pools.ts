import pg from "pg";
import { env } from "../env.js";

const { Pool } = pg;

let readonlyPool: pg.Pool | null = null;
let appPool: pg.Pool | null = null;

export function getReadonlyPool(): pg.Pool {
  if (!env.DATABASE_READONLY_URL) {
    throw new Error("DATABASE_READONLY_URL is not configured in .env");
  }
  if (!readonlyPool) {
    readonlyPool = new Pool({
      connectionString: env.DATABASE_READONLY_URL,
      max: 5,
      idleTimeoutMillis: 30_000,
    });
  }
  return readonlyPool;
}

export function getAppPool(): pg.Pool {
  if (!env.DATABASE_APP_URL) {
    throw new Error("DATABASE_APP_URL is not configured in .env");
  }
  if (!appPool) {
    appPool = new Pool({
      connectionString: env.DATABASE_APP_URL,
      max: 5,
      idleTimeoutMillis: 30_000,
    });
  }
  return appPool;
}
