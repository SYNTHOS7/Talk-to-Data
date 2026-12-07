import cors from "cors";
import express from "express";
import { z } from "zod";
import { createLlmProvider } from "@talktodata/llm";
import { executeReadOnlyQuery } from "./db/executor.js";
import { getAppPool } from "./db/pools.js";
import { env } from "./env.js";
import { createRateLimiter } from "./middleware/rateLimit.js";
import { BlockedSqlError, runAskPipeline } from "./services/askService.js";
import { loadCsvIntoUploadsSchema } from "./services/csvService.js";
import { getDatabaseSchema } from "./services/schemaService.js";

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: env.CORS_ORIGIN }));
app.use(express.json({ limit: "2mb" }));

const askRateLimiter = createRateLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  maxRequests: env.RATE_LIMIT_MAX,
});

const llm = createLlmProvider({
  provider: env.LLM_PROVIDER,
  geminiApiKey: env.GEMINI_API_KEY,
  geminiModel: env.GEMINI_MODEL,
  groqApiKey: env.GROQ_API_KEY,
  groqModel: env.GROQ_MODEL,
});

const AllowedSchema = z.enum(["data", "ecommerce", "uploads"]);

const AskRequestSchema = z.object({
  question: z.string().trim().min(2).max(500),
  schema: AllowedSchema.default("data"),
  sessionId: z.string().trim().min(1).default("default"),
});

const UploadCsvSchema = z.object({
  tableName: z.string().trim().min(1).max(64),
  csvText: z.string().min(3).max(1_500_000),
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    provider: llm.name,
    databases: ["data", "ecommerce", "uploads"],
    timestamp: new Date().toISOString(),
  });
});

app.get("/schema", async (req, res) => {
  const rawSchema = typeof req.query.schema === "string" ? req.query.schema : "data";
  const parsedSchema = AllowedSchema.safeParse(rawSchema);
  if (!parsedSchema.success) {
    res.status(400).json({ error: "Unsupported schema name" });
    return;
  }

  const includeSamples = req.query.samples !== "false";
  try {
    const summary = await getDatabaseSchema(parsedSchema.data, includeSamples);
    res.json(summary);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to load schema",
    });
  }
});

app.post("/upload", askRateLimiter, async (req, res) => {
  const parsedBody = UploadCsvSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: parsedBody.error.flatten() });
    return;
  }

  try {
    const uploaded = await loadCsvIntoUploadsSchema(
      parsedBody.data.tableName,
      parsedBody.data.csvText
    );
    res.status(201).json(uploaded);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to load CSV",
    });
  }
});

app.post("/ask", askRateLimiter, async (req, res) => {
  const parsedBody = AskRequestSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: parsedBody.error.flatten() });
    return;
  }

  const { question, schema: schemaName, sessionId } = parsedBody.data;

  try {
    const output = await runAskPipeline(
      {
        question,
        schemaName,
        sessionId,
        maxRows: env.SQL_MAX_ROWS,
      },
      {
        llm,
        getSchema: getDatabaseSchema,
        executeQuery: executeReadOnlyQuery,
        saveHistory: env.DATABASE_APP_URL
          ? async (entry) => {
              await getAppPool().query(
                `INSERT INTO app.query_history
                  (session_id, db_name, question, generated_sql, chart_type, explanation, repaired, row_count, duration_ms)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                [
                  entry.sessionId,
                  entry.dbName,
                  entry.question,
                  entry.sql,
                  entry.chartType,
                  entry.explanation,
                  entry.repaired,
                  entry.rowCount,
                  entry.durationMs,
                ]
              );
            }
          : undefined,
      }
    );

    res.json(output);
  } catch (err) {
    if (err instanceof BlockedSqlError) {
      res.status(400).json({
        error: "Query blocked by SQL safety guardrails",
        reason: err.reason,
      });
      return;
    }

    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to answer question",
    });
  }
});

app.get("/history", async (req, res) => {
  const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : "default";
  if (!env.DATABASE_APP_URL) {
    res.json({ items: [] });
    return;
  }

  try {
    const result = await getAppPool().query(
      `SELECT id, db_name, question, generated_sql, chart_type, explanation, repaired, row_count, duration_ms, created_at
       FROM app.query_history
       WHERE session_id = $1
       ORDER BY created_at DESC
       LIMIT 30`,
      [sessionId]
    );
    res.json({ items: result.rows });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to fetch history",
    });
  }
});

app.listen(env.PORT, () => {
  console.log(`TalkToData API listening on http://localhost:${env.PORT} (provider=${llm.name})`);
});
