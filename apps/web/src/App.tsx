import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type ChartType = "table" | "bar" | "line" | "pie";
type DbSchemaName = "data" | "ecommerce" | "uploads";

interface AskResponse {
  columns: string[];
  rows: Record<string, unknown>[];
  chart_type: ChartType;
  sql: string;
  explanation: string;
  repaired: boolean;
  timings: {
    dbMs: number;
    totalMs: number;
  };
}

interface HistoryItem {
  id: number;
  db_name: string;
  question: string;
  generated_sql: string;
  chart_type: ChartType;
  explanation: string;
  repaired: boolean;
  row_count: number;
  duration_ms: number;
  created_at: string;
}

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const PIE_COLORS = ["#0f172a", "#2563eb", "#0891b2", "#16a34a", "#ca8a04", "#dc2626"];

export default function App() {
  const [question, setQuestion] = useState("");
  const [schema, setSchema] = useState<DbSchemaName>("data");
  const [loading, setLoading] = useState(false);
  const [slowWake, setSlowWake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [chartOverride, setChartOverride] = useState<ChartType | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const [csvTableName, setCsvTableName] = useState("");
  const [csvText, setCsvText] = useState("");
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  async function refreshHistory() {
    try {
      const res = await fetch(`${API_URL}/history?sessionId=default`);
      if (res.ok) {
        const data = (await res.json()) as { items?: HistoryItem[] };
        setHistory(data.items ?? []);
      }
    } catch {
      // Ignore history fetch errors when API is offline
    }
  }

  useEffect(() => {
    void refreshHistory();
  }, []);

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;

    setLoading(true);
    setSlowWake(false);
    setError(null);

    const wakeTimer = window.setTimeout(() => setSlowWake(true), 2500);

    try {
      const response = await fetch(`${API_URL}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, schema, sessionId: "default" }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.reason || data.error || "Request failed");
      }

      setResult(data as AskResponse);
      setChartOverride(null);
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      window.clearTimeout(wakeTimer);
      setLoading(false);
      setSlowWake(false);
    }
  }

  async function handleCsvFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    if (!csvTableName) {
      setCsvTableName(file.name.replace(/\.csv$/i, ""));
    }
  }

  async function handleCsvUpload(e: FormEvent) {
    e.preventDefault();
    if (!csvTableName.trim() || !csvText.trim()) return;

    setUploading(true);
    setUploadStatus(null);
    setError(null);

    try {
      const res = await fetch(`${API_URL}/upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tableName: csvTableName, csvText }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "CSV upload failed");
      }

      setSchema("uploads");
      setUploadStatus(
        `Loaded ${data.rowCount} rows into uploads.${data.tableName} (${data.columns.join(", ")})`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV upload failed");
    } finally {
      setUploading(false);
    }
  }

  const activeChart = chartOverride ?? result?.chart_type ?? "table";
  const labelKey = result?.columns[0] ?? "";
  const valueKey = result?.columns[1] ?? "";

  const chartData =
    result?.rows.map((row) => ({
      ...row,
      [valueKey]: Number(row[valueKey]) || 0,
    })) ?? [];

  const exampleQuestion =
    schema === "data"
      ? "Show total invoice revenue by billing country, highest first."
      : schema === "ecommerce"
      ? "Which product category had the highest return rate in Q3 2026?"
      : "Summarize the uploaded CSV table.";

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1 style={{ margin: 0 }}>TalkToData</h1>
          <p style={{ margin: "4px 0 0", color: "#475569" }}>
            Plain-English questions converted to validated, read-only SQL.
          </p>
        </div>
        <select
          value={schema}
          onChange={(e) => setSchema(e.target.value as DbSchemaName)}
          aria-label="Database schema"
          style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1" }}
        >
          <option value="data">Chinook Music Store (data)</option>
          <option value="ecommerce">E-Commerce Orders &amp; Returns (ecommerce)</option>
          <option value="uploads">Uploaded CSV Tables (uploads)</option>
        </select>
      </header>

      <section className="card">
        <form className="ask-form" onSubmit={handleAsk}>
          <input
            className="ask-input"
            type="text"
            placeholder={`Ask a question, e.g. ${exampleQuestion}`}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button className="btn" type="submit" disabled={loading}>
            {loading ? "Running..." : "Ask"}
          </button>
        </form>
        {slowWake && (
          <p style={{ margin: "10px 0 0", color: "#475569", fontSize: 13 }}>
            Waking up the server (free-tier cold start)... please wait a few seconds.
          </p>
        )}
      </section>

      <details className="card">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
          Upload a CSV Dataset (loads into read-only uploads schema)
        </summary>
        <form
          onSubmit={handleCsvUpload}
          style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, alignItems: "center" }}
        >
          <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} />
          <input
            type="text"
            placeholder="Table name (e.g. q1_sales)"
            value={csvTableName}
            onChange={(e) => setCsvTableName(e.target.value)}
            style={{ padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 8 }}
          />
          <button
            className="btn btn-secondary"
            type="submit"
            disabled={uploading || !csvText || !csvTableName}
          >
            {uploading ? "Uploading..." : "Upload CSV"}
          </button>
        </form>
        {uploadStatus && (
          <p style={{ margin: "10px 0 0", color: "#15803d", fontSize: 13 }}>{uploadStatus}</p>
        )}
      </details>

      {error && (
        <div className="error-box" role="alert">
          <strong>Blocked or Failed:</strong> {error}
        </div>
      )}

      {result && (
        <>
          <section className="card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong>Explanation:</strong> {result.explanation}
                {result.repaired && (
                  <span style={{ marginLeft: 8, fontSize: 12, color: "#0369a1" }}>
                    (Self-repaired once)
                  </span>
                )}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {(["table", "bar", "line", "pie"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`btn btn-secondary ${activeChart === mode ? "active" : ""}`}
                    onClick={() => setChartOverride(mode)}
                  >
                    {mode.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <pre className="sql-box">{result.sql}</pre>
            <div style={{ fontSize: 12, color: "#64748b" }}>
              Rows: {result.rows.length} | DB: {result.timings.dbMs} ms | Total:{" "}
              {result.timings.totalMs} ms
            </div>
          </section>

          {activeChart !== "table" && result.columns.length >= 2 && result.rows.length > 0 && (
            <section className="card" style={{ height: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                {activeChart === "bar" ? (
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey={labelKey} />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey={valueKey} fill="#2563eb" />
                  </BarChart>
                ) : activeChart === "line" ? (
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey={labelKey} />
                    <YAxis />
                    <Tooltip />
                    <Line type="monotone" dataKey={valueKey} stroke="#2563eb" strokeWidth={2} />
                  </LineChart>
                ) : (
                  <PieChart>
                    <Tooltip />
                    <Pie data={chartData} dataKey={valueKey} nameKey={labelKey} label>
                      {chartData.map((_entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={PIE_COLORS[index % PIE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                  </PieChart>
                )}
              </ResponsiveContainer>
            </section>
          )}

          <section className="card" style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  {result.columns.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, idx) => (
                  <tr key={idx}>
                    {result.columns.map((col) => (
                      <td key={col}>{String(row[col] ?? "")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {history.length > 0 && (
        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Recent Session History</h2>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {history.slice(0, 8).map((item) => (
              <li
                key={item.id}
                style={{
                  padding: "8px 0",
                  borderBottom: "1px solid #e2e8f0",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSchema((item.db_name as DbSchemaName) || "data");
                    setQuestion(item.question);
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    textAlign: "left",
                    cursor: "pointer",
                    color: "#2563eb",
                    fontWeight: 500,
                  }}
                >
                  [{item.db_name}] {item.question}
                </button>
                <span style={{ fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>
                  {item.row_count} rows · {item.duration_ms} ms
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
