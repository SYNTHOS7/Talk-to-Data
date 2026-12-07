import { describe, expect, it, vi } from "vitest";
import { executeReadOnlyQueryWithPool } from "./executor.js";

describe("executeReadOnlyQueryWithPool", () => {
  it("rejects invalid schema names before querying", async () => {
    const fakePool = { connect: vi.fn() };
    await expect(
      executeReadOnlyQueryWithPool(fakePool as never, "SELECT 1", "data; DROP TABLE x")
    ).rejects.toThrow("Invalid schema name");
    expect(fakePool.connect).not.toHaveBeenCalled();
  });

  it("wraps query in BEGIN READ ONLY, sets statement_timeout, and caps rows", async () => {
    const queries: string[] = [];
    const release = vi.fn();
    const fakeClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.startsWith("SELECT")) {
          return {
            fields: [{ name: "id" }],
            rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
          };
        }
        return { fields: [], rows: [] };
      }),
      release,
    };
    const fakePool = { connect: vi.fn(async () => fakeClient) };

    const result = await executeReadOnlyQueryWithPool(
      fakePool as never,
      "SELECT id FROM sample",
      "data",
      5000,
      2
    );

    expect(queries[0]).toBe("BEGIN READ ONLY");
    expect(queries[1]).toBe("SET LOCAL statement_timeout = 5000");
    expect(queries[2]).toBe('SET LOCAL search_path TO "data"');
    expect(queries[3]).toBe("SELECT id FROM sample");
    expect(queries[4]).toBe("COMMIT");
    expect(result.rows).toHaveLength(2);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("rolls back transaction when execution fails", async () => {
    const queries: string[] = [];
    const release = vi.fn();
    const fakeClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.startsWith("INSERT")) {
          throw new Error("permission denied for table artist");
        }
        return { fields: [], rows: [] };
      }),
      release,
    };
    const fakePool = { connect: vi.fn(async () => fakeClient) };

    await expect(
      executeReadOnlyQueryWithPool(fakePool as never, "INSERT INTO artist VALUES (99, 'x')", "data")
    ).rejects.toThrow("permission denied");

    expect(queries).toContain("ROLLBACK");
    expect(release).toHaveBeenCalledTimes(1);
  });
});
