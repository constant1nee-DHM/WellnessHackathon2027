import type { Params } from "./plan";
import type { Outcome, Vector } from "./types";

export type Section = "safety" | "headline" | "finding" | "action" | "habit" | "meta" | "progress";
type Op = "<" | "<=" | ">" | ">=" | "==";

export interface Block {
  id: string;
  version: number;
  section: Section;
  outcomes: (Outcome | "any")[];
  requires_all: boolean;
  when: [string, Op, number][];
  group: string;
  priority: number;
  conflicts: string[];
  cooldown_days: number;
  text: string;
}

export interface Library {
  library_version: number;
  count: number;
  blocks: Block[];
}

export interface ReportLine {
  section: Section;
  id: string;
  version: number;
  text: string;
}

const OPS: Record<Op, (a: number, b: number) => boolean> = {
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
  "==": (a, b) => a === b,
};

/** Sections in display order, with how many blocks each may contribute. */
export const SECTION_LIMITS: [Section, number][] = [
  ["safety", 4],
  ["headline", 1],
  ["finding", 3],
  ["action", 3],
  ["habit", 2],
  ["meta", 2],
];

export function matches(block: Block, outcomes: Outcome[], v: Vector): boolean {
  const allowed = block.outcomes;
  if (outcomes.includes("refer")) {
    // Refer shows only safety and meta blocks written for it
    if ((block.section !== "safety" && block.section !== "meta") || !allowed.includes("refer")) return false;
  } else if (block.requires_all) {
    if (!allowed.every((o) => outcomes.includes(o as Outcome))) return false;
  } else if (!allowed.includes("any") && !allowed.some((o) => outcomes.includes(o as Outcome))) {
    return false;
  }
  if (block.section === "progress") return false; // needs a previous week; not in the MVP
  return block.when.every(([field, op, value]) => {
    const x = (v as unknown as Record<string, number | null>)[field];
    return x !== null && x !== undefined && OPS[op](x, value); // unknown never matches
  });
}

export function fill(text: string, params: Params): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (!(key in params)) throw new Error(`missing parameter {${key}}`);
    const value = params[key];
    return value === null ? "unknown" : String(value);
  });
}

/**
 * Builds the report: per section, keep matching blocks, sort by priority, pick
 * one wording per group by rotation (skipping wordings still in cooldown), and
 * drop any block that conflicts with one already chosen.
 *
 * shownDaysAgo: block id → days since it was last shown (omit on the first report).
 */
export function assemble(
  library: Block[],
  outcomes: Outcome[],
  v: Vector,
  params: Params,
  dayIndex = 0,
  shownDaysAgo: Record<string, number> = {},
): ReportLine[] {
  const chosen: Block[] = [];
  for (const [section, limit] of SECTION_LIMITS) {
    const byPriority = (a: Block, b: Block) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const pool = library.filter((b) => b.section === section && matches(b, outcomes, v)).sort(byPriority);
    const groups = new Map<string, Block[]>();
    for (const b of pool) {
      if (!groups.has(b.group)) groups.set(b.group, []);
      groups.get(b.group)!.push(b);
    }
    const ordered = [...groups.values()].sort((a, b) => byPriority(a[0], b[0]));
    const picked: Block[] = [];
    for (const variants of ordered) {
      const b = pickVariant(variants, dayIndex, shownDaysAgo);
      const taken = new Set([...chosen, ...picked].map((x) => x.id));
      if (b.conflicts.some((c) => taken.has(c))) continue;
      picked.push(b);
      if (picked.length === limit) break;
    }
    chosen.push(...picked);
  }
  return chosen.map((b) => ({ section: b.section, id: b.id, version: b.version, text: fill(b.text, params) }));
}

function pickVariant(variants: Block[], dayIndex: number, shownDaysAgo: Record<string, number>): Block {
  for (let k = 0; k < variants.length; k++) {
    const b = variants[(dayIndex + k) % variants.length];
    const ago = shownDaysAgo[b.id];
    if (ago === undefined || ago >= b.cooldown_days) return b;
  }
  return variants[dayIndex % variants.length]; // every wording is in cooldown: fall back to plain rotation
}

/** Every pair of block ids in a report that the library says must never appear together. */
export function conflictingPairs(report: ReportLine[], library: Block[]): [string, string][] {
  const byId = new Map(library.map((b) => [b.id, b]));
  const ids = new Set(report.map((r) => r.id));
  const pairs: [string, string][] = [];
  for (const id of ids) {
    for (const c of byId.get(id)?.conflicts ?? []) {
      if (ids.has(c)) pairs.push([id, c]);
    }
  }
  return pairs;
}
