import Anthropic from "@anthropic-ai/sdk";
import {
  DIARY_SCHEMA_VERSION,
  ExtractionError,
  MAX_DIARY_CHARS,
  MODELS,
  extractFeatures,
  type ExtractResult,
  type ModelId,
} from "./diary";

export interface Env {
  ANTHROPIC_API_KEY: string; // secret
  APP_TOKEN: string; // secret: shared app token for the MVP
  DIARY_MODEL?: string; // "sonnet" (default) or "haiku"
  DIARY_LIMITER?: RateLimit; // per-device rate limiter binding
}

export type Extractor = (model: ModelId, text: string) => Promise<ExtractResult>;

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** Constant-time string comparison, so the token can't be guessed byte by byte. */
export function tokensMatch(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function handle(req: Request, env: Env, extract: Extractor): Promise<Response> {
  const url = new URL(req.url);
  const route = `${req.method} ${url.pathname}`;
  if (route !== "POST /ping" && route !== "POST /diary") {
    return new Response("not found", { status: 404 });
  }

  if (!tokensMatch(req.headers.get("x-app-token"), env.APP_TOKEN)) {
    return json({ error: "unauthorized" }, 401);
  }

  const deviceId = req.headers.get("x-device-id");
  if (!deviceId || deviceId.length > 100) {
    return json({ error: "missing x-device-id" }, 400);
  }
  if (env.DIARY_LIMITER) {
    const { success } = await env.DIARY_LIMITER.limit({ key: deviceId });
    if (!success) return json({ error: "rate limited" }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "body must be JSON" }, 400);
  }

  if (route === "POST /ping") {
    console.log(`[watch] ${String(body.event)} @ ${new Date().toISOString()}`);
    return json({ ok: true });
  }

  // POST /diary
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return json({ error: "text is required" }, 400);
  if (text.length > MAX_DIARY_CHARS) {
    return json({ error: `text is over ${MAX_DIARY_CHARS} characters` }, 413);
  }

  const model = env.DIARY_MODEL === "haiku" ? MODELS.haiku : MODELS.sonnet;
  const started = Date.now();
  try {
    const result = await extract(model, text);
    // Log usage and latency only. Diary text is health data: never log it.
    console.log(
      JSON.stringify({
        event: "diary",
        model: result.model,
        stop_reason: result.stopReason,
        refused: result.refused,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        latency_ms: Date.now() - started,
        chars: text.length,
      }),
    );
    return json({ schema_version: DIARY_SCHEMA_VERSION, features: result.features });
  } catch (err) {
    const kind = err instanceof ExtractionError ? "extraction" : "upstream";
    const message = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ event: "diary_error", kind, message, latency_ms: Date.now() - started }));
    return json({ error: "could not read diary, try again" }, 502);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 20_000 });
    return handle(req, env, (model, text) => extractFeatures(client, model, text));
  },
} satisfies ExportedHandler<Env>;
