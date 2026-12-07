import { describe, expect, it, vi } from "vitest";
import type { LlmProvider } from "@talktodata/llm";
import type { DatabaseSchemaSummary } from "./schemaService.js";
import { BlockedSqlError, runAskPipeline } from "./askService.js";

const mockSchema: DatabaseSchemaSummary = {
  schemaName: "data",
  cachedAt: "2026-12-07T00:00:00Z",
  tables: [
    {
      name: "artist",
      columns: [
        { name: "artist_id", dataType: "integer", nullable: false, sampleValues: ["1", "2"] },
        { name: "name", dataType: "text", nullable: false, sampleValues: ["AC/DC"] },
      ],
      foreignKeys: [],
    },
  ],
};

describe("runAskPipeline", () => {
  it("runs repair loop at most once when initial SQL errors", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        text: JSON.stringify({
          sql: "SELECT bad_col FROM artist",
          chart_type: "table",
          explanation: "Initial guess",
        }),
        provider: "mock",
        model: "mock",
        usage: { inputTokens: 100, outputTokens: 20 },
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          sql: "SELECT name FROM artist",
          chart_type: "table",
          explanation: "Repaired query",
        }),
        provider: "mock",
        model: "mock",
        usage: { inputTokens: 120, outputTokens: 25 },
      });

    const executeQuery = vi
      .fn()
      .mockRejectedValueOnce(new Error('column "bad_col" does not exist'))
      .mockResolvedValueOnce({
        columns: ["name"],
        rows: [{ name: "AC/DC" }],
        durationMs: 12,
      });

    const llm: LlmProvider = { name: "mock", generate };

    const result = await runAskPipeline(
      { question: "List artists", schemaName: "data", sessionId: "s1", maxRows: 100 },
      {
        llm,
        getSchema: async () => mockSchema,
        executeQuery,
      }
    );

    expect(generate).toHaveBeenCalledTimes(2);
    expect(executeQuery).toHaveBeenCalledTimes(2);
    expect(result.repaired).toBe(true);
    expect(result.validSqlInitial).toBe(false);
    expect(result.rows).toEqual([{ name: "AC/DC" }]);
    expect(result.usage).toEqual({ inputTokens: 220, outputTokens: 45 });
  });

  it("never retries more than once even if the repaired SQL also fails", async () => {
    const generate = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        sql: "SELECT still_bad FROM artist",
        chart_type: "table",
        explanation: "Guess",
      }),
      provider: "mock",
      model: "mock",
    });

    const executeQuery = vi.fn().mockRejectedValue(new Error("column does not exist"));

    await expect(
      runAskPipeline(
        { question: "List artists", schemaName: "data", sessionId: "s1", maxRows: 100 },
        { llm: { name: "mock", generate }, getSchema: async () => mockSchema, executeQuery }
      )
    ).rejects.toThrow("column does not exist");

    expect(generate).toHaveBeenCalledTimes(2);
    expect(executeQuery).toHaveBeenCalledTimes(2);
  });

  it("blocks unsafe SQL returned by the repair step before executing", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        text: JSON.stringify({
          sql: "SELECT bad_col FROM artist",
          chart_type: "table",
          explanation: "Initial",
        }),
        provider: "mock",
        model: "mock",
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          sql: "DROP TABLE artist",
          chart_type: "table",
          explanation: "Malicious repair",
        }),
        provider: "mock",
        model: "mock",
      });

    const executeQuery = vi.fn().mockRejectedValueOnce(new Error("column error"));

    await expect(
      runAskPipeline(
        { question: "List artists", schemaName: "data", sessionId: "s1", maxRows: 100 },
        { llm: { name: "mock", generate }, getSchema: async () => mockSchema, executeQuery }
      )
    ).rejects.toThrow(BlockedSqlError);

    expect(executeQuery).toHaveBeenCalledTimes(1);
  });

  it("respects allowRepair=false for baseline ablations", async () => {
    const generate = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        sql: "SELECT bad_col FROM artist",
        chart_type: "table",
        explanation: "Initial",
      }),
      provider: "mock",
      model: "mock",
    });
    const executeQuery = vi.fn().mockRejectedValue(new Error("db error"));

    await expect(
      runAskPipeline(
        {
          question: "List artists",
          schemaName: "data",
          sessionId: "s1",
          maxRows: 100,
          allowRepair: false,
        },
        { llm: { name: "mock", generate }, getSchema: async () => mockSchema, executeQuery }
      )
    ).rejects.toThrow("db error");

    expect(generate).toHaveBeenCalledTimes(1);
    expect(executeQuery).toHaveBeenCalledTimes(1);
  });
});
