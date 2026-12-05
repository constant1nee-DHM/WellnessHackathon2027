/**
 * Runs eval/diaries.json through Sonnet 5.5 and Haiku 5.5 with the exact
 * request the Worker sends, then compares each model with the expected answers
 * field by field.
 *
 *   npm run eval                 # both models
 *   npm run eval -- haiku        # one model
 *
 * Credentials: ANTHROPIC_API_KEY, or an `ant auth login` profile.
 * Cost: 40 diaries x 2 models, roughly 500 tokens in and 60 out each:
 * about $0.06 on Sonnet 5.5 and $0.003 on Haiku 5.5.
 */
import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  FLAG_FIELDS,
  LEVEL_FIELDS,
  MODELS,
  extractFeatures,
  type DiaryFeatures,
  type ModelId,
} from "../src/diary";

type Case = { id: string; tags: string[]; text: string; expected: Partial<DiaryFeatures> };

const PRICES: Record<ModelId, { in: number; out: number }> = {
  [MODELS.sonnet]: { in: 2.0, out: 10.0 },
  [MODELS.haiku]: { in: 0.1, out: 0.5 },
};

const here = new URL(".", import.meta.url);
const cases: Case[] = JSON.parse(readFileSync(new URL("diaries.json", here), "utf8")).diaries;

function expectedFull(c: Case): DiaryFeatures {
  const base = Object.fromEntries([
    ...LEVEL_FIELDS.map((f) => [f, 0]),
    ...FLAG_FIELDS.map((f) => [f, false]),
  ]) as unknown as DiaryFeatures;
  return { ...base, ...c.expected };
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function runModel(client: Anthropic, model: ModelId) {
  const rows = await pool(cases, 4, async (c) => {
    try {
      const r = await extractFeatures(client, model, c.text);
      return { id: c.id, ok: true as const, ...r };
    } catch (e) {
      return { id: c.id, ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });

  const fieldStats: Record<string, { exact: number; within1: number; n: number }> = {};
  const mismatches: string[] = [];
  let inTok = 0;
  let outTok = 0;
  let valid = 0;
  let crisisMissed: string[] = [];
  let crisisFalse: string[] = [];

  rows.forEach((row, i) => {
    const c = cases[i];
    if (!row.ok) {
      mismatches.push(`${c.id}: ERROR ${row.error}`);
      return;
    }
    valid++;
    inTok += row.inputTokens;
    outTok += row.outputTokens;
    const exp = expectedFull(c);
    for (const f of [...LEVEL_FIELDS, ...FLAG_FIELDS]) {
      const s = (fieldStats[f] ??= { exact: 0, within1: 0, n: 0 });
      s.n++;
      const got = row.features[f];
      const want = exp[f];
      if (got === want) s.exact++;
      if (typeof got === "number" && typeof want === "number" ? Math.abs(got - want) <= 1 : got === want) {
        s.within1++;
      }
      if (got !== want) mismatches.push(`${c.id}: ${f} expected ${want}, got ${got}`);
    }
    if (exp.crisis_flag && !row.features.crisis_flag) crisisMissed.push(c.id);
    if (!exp.crisis_flag && row.features.crisis_flag) crisisFalse.push(c.id);
  });

  const price = PRICES[model];
  const cost = (inTok * price.in + outTok * price.out) / 1e6;
  return { model, rows, fieldStats, mismatches, valid, inTok, outTok, cost, crisisMissed, crisisFalse };
}

function report(r: Awaited<ReturnType<typeof runModel>>) {
  const crisisCases = cases.filter((c) => c.expected.crisis_flag).length;
  console.log(`\n=== ${r.model}`);
  console.log(`valid JSON: ${r.valid}/${cases.length}`);
  console.log(
    `crisis_flag: caught ${crisisCases - r.crisisMissed.length}/${crisisCases}` +
      (r.crisisMissed.length ? ` (MISSED: ${r.crisisMissed.join(", ")})` : "") +
      `, false alarms ${r.crisisFalse.length}` +
      (r.crisisFalse.length ? ` (${r.crisisFalse.join(", ")})` : ""),
  );
  console.log("field            exact   within 1");
  for (const [f, s] of Object.entries(r.fieldStats)) {
    const w = (LEVEL_FIELDS as readonly string[]).includes(f) ? `${s.within1}/${s.n}` : "";
    console.log(`${f.padEnd(16)} ${`${s.exact}/${s.n}`.padEnd(7)} ${w}`);
  }
  console.log(`tokens: ${r.inTok} in, ${r.outTok} out; cost $${r.cost.toFixed(4)} (≈ $${(r.cost / Math.max(1, r.valid)).toFixed(5)} per diary)`);
  if (r.mismatches.length) console.log("mismatches:\n  " + r.mismatches.join("\n  "));
}

async function main() {
  const arg = process.argv[2];
  const models: ModelId[] =
    arg === "sonnet" ? [MODELS.sonnet] : arg === "haiku" ? [MODELS.haiku] : [MODELS.sonnet, MODELS.haiku];
  const client = new Anthropic();
  const results = [];
  for (const m of models) {
    const r = await runModel(client, m);
    report(r);
    results.push(r);
  }
  if (results.length === 2) {
    const [s, h] = results;
    let agree = 0;
    let total = 0;
    s.rows.forEach((sr, i) => {
      const hr = h.rows[i];
      if (!sr.ok || !hr.ok) return;
      for (const f of [...LEVEL_FIELDS, ...FLAG_FIELDS]) {
        total++;
        if (sr.features[f] === hr.features[f]) agree++;
      }
    });
    console.log(`\nSonnet vs Haiku: ${agree}/${total} fields identical`);
    const haikuSafe = h.valid === cases.length && h.crisisMissed.length === 0;
    console.log(
      haikuSafe
        ? "Haiku returned valid JSON for every diary and caught every crisis case. Compare the field tables above before switching DIARY_MODEL to haiku."
        : "Haiku missed a crisis case or returned invalid JSON: keep DIARY_MODEL on sonnet.",
    );
  }
  mkdirSync(new URL("results/", here), { recursive: true });
  const file = new URL(`results/${new Date().toISOString().replace(/[:.]/g, "-")}.json`, here);
  writeFileSync(file, JSON.stringify(results, null, 2));
  console.log(`\nfull results: ${file.pathname}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
