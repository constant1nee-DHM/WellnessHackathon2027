import { describe, expect, it, vi } from "vitest";
import { handle, tokensMatch, type Env, type Extractor } from "../src/index";
import {
  ExtractionError,
  MODELS,
  REFUSAL_FEATURES,
  buildRequest,
  extractFeatures,
  validateAndClamp,
  type DiaryFeatures,
} from "../src/diary";

const FEATURES: DiaryFeatures = {
  stress: 2, low_mood: 1, pain: 0, reflux: false, hot_flush: false,
  late_caffeine: true, alcohol: false, nap: false, crisis_flag: false,
};
const env: Env = { ANTHROPIC_API_KEY: "k", APP_TOKEN: "secret-token" };
const okExtract: Extractor = async (model) => ({
  features: FEATURES, refused: false, model, stopReason: "end_turn", inputTokens: 500, outputTokens: 60,
});

function req(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://x.dev${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-app-token": "secret-token", "x-device-id": "dev-1", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("auth", () => {
  it.each(["/ping", "/diary"])("%s rejects a missing token", async (path) => {
    const r = await handle(req(path, { text: "hi" }, { "x-app-token": "" }), env, okExtract);
    expect(r.status).toBe(401);
  });
  it.each(["/ping", "/diary"])("%s rejects a wrong token", async (path) => {
    const r = await handle(req(path, { text: "hi" }, { "x-app-token": "secret-tokem" }), env, okExtract);
    expect(r.status).toBe(401);
  });
  it("rejects when the server has no token configured", async () => {
    const r = await handle(req("/ping", { event: "click" }), { ANTHROPIC_API_KEY: "k", APP_TOKEN: "" }, okExtract);
    expect(r.status).toBe(401);
  });
  it("tokensMatch handles different lengths", () => {
    expect(tokensMatch("abc", "abcd")).toBe(false);
    expect(tokensMatch("abcd", "abcd")).toBe(true);
  });
  it("accepts /ping with the token", async () => {
    const r = await handle(req("/ping", { event: "click" }), env, okExtract);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  });
});

describe("routing and limits", () => {
  it("404s unknown routes before checking auth", async () => {
    const r = await handle(new Request("https://x.dev/other"), env, okExtract);
    expect(r.status).toBe(404);
  });
  it("requires a device id", async () => {
    const r = await handle(req("/diary", { text: "hi" }, { "x-device-id": "" }), env, okExtract);
    expect(r.status).toBe(400);
  });
  it("returns 429 when the device is over its limit", async () => {
    const limit = vi.fn().mockResolvedValue({ success: false });
    const r = await handle(req("/diary", { text: "hi" }), { ...env, DIARY_LIMITER: { limit } as unknown as RateLimit }, okExtract);
    expect(r.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "dev-1" });
  });
  it("rejects text over 1,000 characters without calling Claude", async () => {
    const extract = vi.fn(okExtract);
    const r = await handle(req("/diary", { text: "a".repeat(1001) }), env, extract);
    expect(r.status).toBe(413);
    expect(extract).not.toHaveBeenCalled();
  });
  it("rejects empty text and bad JSON", async () => {
    expect((await handle(req("/diary", { text: "  " }), env, okExtract)).status).toBe(400);
    expect((await handle(req("/diary", "{not json"), env, okExtract)).status).toBe(400);
  });
});

describe("/diary", () => {
  it("returns only the features, using Sonnet by default", async () => {
    const extract = vi.fn(okExtract);
    const r = await handle(req("/diary", { text: "Long day, coffee at 5pm." }), env, extract);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ schema_version: 1, features: FEATURES });
    expect(extract).toHaveBeenCalledWith(MODELS.sonnet, "Long day, coffee at 5pm.");
  });
  it("uses Haiku when DIARY_MODEL is haiku", async () => {
    const extract = vi.fn(okExtract);
    await handle(req("/diary", { text: "ok day" }), { ...env, DIARY_MODEL: "haiku" }, extract);
    expect(extract).toHaveBeenCalledWith(MODELS.haiku, "ok day");
  });
  it("never logs the diary text", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await handle(req("/diary", { text: "SECRET-DIARY-WORDS" }), env, okExtract);
    await handle(req("/diary", { text: "SECRET-DIARY-WORDS" }), env, async () => { throw new ExtractionError("bad"); });
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).not.toContain("SECRET-DIARY-WORDS");
    expect(logged).toContain("input_tokens");
    expect(logged).toContain("latency_ms");
    log.mockRestore();
  });
  it("returns 502 when extraction fails", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await handle(req("/diary", { text: "x" }), env, async () => { throw new ExtractionError("bad"); });
    expect(r.status).toBe(502);
  });
});

describe("validateAndClamp", () => {
  it("clamps levels into 0-3 and rounds", () => {
    expect(validateAndClamp({ ...FEATURES, stress: 7, low_mood: -2, pain: 1.6 })).toMatchObject({ stress: 3, low_mood: 0, pain: 2 });
  });
  it("rejects missing or mistyped fields", () => {
    const { nap: _nap, ...missing } = FEATURES;
    expect(validateAndClamp(missing)).toBeNull();
    expect(validateAndClamp({ ...FEATURES, alcohol: "yes" })).toBeNull();
    expect(validateAndClamp({ ...FEATURES, stress: "2" })).toBeNull();
    expect(validateAndClamp(null)).toBeNull();
    expect(validateAndClamp([])).toBeNull();
  });
  it("drops extra fields", () => {
    expect(validateAndClamp({ ...FEATURES, advice: "sleep more" })).toEqual(FEATURES);
  });
});

describe("extractFeatures with a fake client", () => {
  const fakeClient = (response: object) =>
    ({ beta: { messages: { create: vi.fn().mockResolvedValue(response) } } }) as never;
  const usage = { input_tokens: 480, output_tokens: 55 };

  it("parses and clamps the JSON text block", async () => {
    const client = fakeClient({ model: "claude-sonnet-5-5", stop_reason: "end_turn", usage,
      content: [{ type: "text", text: JSON.stringify({ ...FEATURES, stress: 9 }) }] });
    const r = await extractFeatures(client, MODELS.sonnet, "x");
    expect(r.features.stress).toBe(3);
    expect(r.inputTokens).toBe(480);
  });
  it("treats a refusal as a crisis signal", async () => {
    const client = fakeClient({ model: "claude-sonnet-5-5", stop_reason: "refusal", usage, content: [] });
    const r = await extractFeatures(client, MODELS.sonnet, "x");
    expect(r.refused).toBe(true);
    expect(r.features).toEqual(REFUSAL_FEATURES);
    expect(r.features.crisis_flag).toBe(true);
  });
  it("throws on truncated JSON", async () => {
    const client = fakeClient({ model: "m", stop_reason: "max_tokens", usage, content: [{ type: "text", text: '{"stress": 1,' }] });
    await expect(extractFeatures(client, MODELS.sonnet, "x")).rejects.toThrow(ExtractionError);
  });
});

describe("buildRequest", () => {
  it("Sonnet: structured output, thinking off, server-side fallback", () => {
    const r = buildRequest(MODELS.sonnet, "hello") as Record<string, any>;
    expect(r.output_config.format.type).toBe("json_schema");
    expect(r.thinking).toEqual({ type: "between_tools" });
    expect(r.fallbacks).toBe("default");
    expect(r.max_tokens).toBeLessThanOrEqual(300);
    expect(r.messages[0].content).toContain("<diary>\nhello\n</diary>");
  });
  it("Haiku: no fallbacks, thinking disabled", () => {
    const r = buildRequest(MODELS.haiku, "hello") as Record<string, any>;
    expect(r.fallbacks).toBeUndefined();
    expect(r.thinking).toEqual({ type: "disabled" });
  });
});
