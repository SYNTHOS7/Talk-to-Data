export interface LlmUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface LlmResult {
  text: string;
  provider: string;
  model: string;
  usage?: LlmUsage;
}

export interface LlmProvider {
  readonly name: string;
  generate(prompt: string): Promise<LlmResult>;
}

export class GeminiProvider implements LlmProvider {
  readonly name = "gemini";

  constructor(
    private readonly apiKey: string,
    private readonly model = "gemini-2.5-flash"
  ) {
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is required when LLM_PROVIDER=gemini");
    }
  }

  async generate(prompt: string): Promise<LlmResult> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Gemini API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text) {
      throw new Error("Gemini API returned an empty response");
    }

    return {
      text,
      provider: this.name,
      model: this.model,
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount,
        outputTokens: data.usageMetadata?.candidatesTokenCount,
      },
    };
  }
}

export class GroqProvider implements LlmProvider {
  readonly name = "groq";

  constructor(
    private readonly apiKey: string,
    private readonly model = "llama-3.3-70b-versatile"
  ) {
    if (!apiKey) {
      throw new Error("GROQ_API_KEY is required when LLM_PROVIDER=groq");
    }
  }

  async generate(prompt: string): Promise<LlmResult> {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Groq API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const text = data.choices?.[0]?.message?.content ?? "";
    if (!text) {
      throw new Error("Groq API returned an empty response");
    }

    return {
      text,
      provider: this.name,
      model: this.model,
      usage: {
        inputTokens: data.usage?.prompt_tokens,
        outputTokens: data.usage?.completion_tokens,
      },
    };
  }
}

export class MockLlmProvider implements LlmProvider {
  readonly name = "mock";

  async generate(prompt: string): Promise<LlmResult> {
    void prompt;
    return {
      text: JSON.stringify({
        sql: "SELECT 1 AS ok",
        chart_type: "table",
        explanation: "Mock response for local verification without an API key.",
      }),
      provider: this.name,
      model: "mock-v1",
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
}

export interface CreateLlmConfig {
  provider: "gemini" | "groq" | "mock";
  geminiApiKey?: string;
  geminiModel?: string;
  groqApiKey?: string;
  groqModel?: string;
}

export function createLlmProvider(config: CreateLlmConfig): LlmProvider {
  switch (config.provider) {
    case "gemini":
      return new GeminiProvider(config.geminiApiKey ?? "", config.geminiModel);
    case "groq":
      return new GroqProvider(config.groqApiKey ?? "", config.groqModel);
    case "mock":
      return new MockLlmProvider();
  }
}
