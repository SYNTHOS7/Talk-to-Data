import { DatabaseSchemaSummary, formatSchemaForPrompt } from "./schemaService.js";

export function buildSqlPrompt(question: string, schema: DatabaseSchemaSummary): string {
  const schemaText = formatSchemaForPrompt(schema);

  return [
    "You are a PostgreSQL analytics assistant.",
    "Convert the user's question into ONE safe, read-only PostgreSQL SELECT query.",
    "",
    "Rules:",
    "- Return ONLY valid JSON matching: {\"sql\": string, \"chart_type\": \"table\" | \"bar\" | \"line\" | \"pie\", \"explanation\": string}.",
    "- Use ONLY a single SELECT statement. Never use INSERT, UPDATE, DELETE, DROP, or multiple statements.",
    "- Do NOT query pg_* or information_schema.",
    "- Use double quotes around mixed-case identifiers if needed.",
    "- Include a reasonable LIMIT (<= 100).",
    "- State any assumptions briefly inside \"explanation\".",
    "",
    "Database Schema:",
    schemaText,
    "",
    `User Question: ${question}`,
  ].join("\n");
}

export function buildRepairPrompt(
  question: string,
  schema: DatabaseSchemaSummary,
  failedSql: string,
  dbError: string
): string {
  const schemaText = formatSchemaForPrompt(schema);

  return [
    "Your previous PostgreSQL query failed. Fix it and return valid JSON.",
    "Return ONLY valid JSON matching: {\"sql\": string, \"chart_type\": \"table\" | \"bar\" | \"line\" | \"pie\", \"explanation\": string}.",
    "Only use a single SELECT statement.",
    "",
    "Database Schema:",
    schemaText,
    "",
    `Original Question: ${question}`,
    `Failed SQL: ${failedSql}`,
    `Postgres Error: ${dbError}`,
  ].join("\n");
}
