/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, conflictingPairs, fill, type Library } from "../src/core/assemble";
import { displayParams, planParams } from "../src/core/plan";
import { pyRound } from "../src/core/pymath";
import { THRESHOLDS } from "../src/core/thresholds";
import type { DiaryDay, Scenario } from "../src/core/types";
import { buildBaseline, classify, computeVector } from "../src/core/vector";
import { buildVerdict } from "../src/core/verdict";

const root = join(__dirname, "..");
const read = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8"));
const library = read<Library>(join(root, "data", "sentence_library.json"));

const scenarioFiles = [
  ...["normal", "body_clock", "insomnia"].map((n) => join(root, "data", `${n}.json`)),
  ...readdirSync(join(root, "test", "fixtures")).filter((f) => f.endsWith(".json")).map((f) => join(root, "test", "fixtures", f)),
];
const scenarios = scenarioFiles.map((f) => read<Scenario>(f));
const byName = Object.fromEntries(scenarios.map((s) => [s.scenario, s]));

describe("pyRound matches Python's round()", () => {
  it.each([
    [0.25, 1, 0.2], [0.75, 1, 0.8], [0.35, 1, 0.3], [2.5, 0, 2], [3.5, 0, 4], [-2.5, 0, -2],
    [2.675, 2, 2.67], [1250, -2, 1200], [1350, -2, 1400], [6014.28, -2, 6000], [5.857142857142857, 1, 5.9],
  ])("round(%d, %d) = %d", (x, nd, want) => {
    expect(pyRound(x, nd)).toBe(want);
  });
});

describe.each(scenarios.map((s) => [s.scenario, s] as const))("scenario %s matches reference.py", (_name, s) => {
  const exp = s.expected!;
  const { vector, derived } = computeVector(s.nights, s.diary);
  const outcomes = classify(vector);
  const params = { ...vector, ...displayParams(vector), ...planParams(vector, derived, s.goals) };

  it("vector", () => expect(vector).toEqual(exp.vector));
  it("outcomes", () => expect(outcomes).toEqual(exp.outcomes));
  it("plan and display parameters", () => {
    const own = Object.fromEntries(Object.keys(exp.params).map((k) => [k, (params as Record<string, unknown>)[k]]));
    expect(own).toEqual(exp.params);
  });
  it("report block ids", () => {
    expect(assemble(library.blocks, outcomes, vector, params).map((r) => r.id)).toEqual(exp.report_block_ids);
  });
  it("thresholds version", () => expect(THRESHOLDS.version).toBe(exp.thresholds_version));
});

describe("step 5 fixture outcomes", () => {
  const verdict = (name: string) => buildVerdict(byName[name].nights, byName[name].diary, byName[name].goals, library);
  it.each([
    ["body_clock", "plan", ["body_clock"]],
    ["insomnia", "plan", ["insomnia"]],
    ["both", "plan", ["body_clock", "insomnia"]],
    ["normal", "healthy", ["healthy"]],
    ["apnoea", "gp", ["refer"]],
    ["severe_pain", "gp", ["refer"]],
    ["crisis_diary", "support", ["refer"]],
    ["healthy_crisis", "support", ["refer"]],
  ])("%s → %s screen, %j", (name, screen, outcomes) => {
    const v = verdict(name);
    expect(v.screen).toBe(screen);
    expect(v.outcomes).toEqual(outcomes);
  });
  it("healthy watch data with a crisis diary gives Refer, never Healthy", () => {
    const v = verdict("healthy_crisis");
    expect(v.outcomes).not.toContain("healthy");
    expect(v.report.every((r) => r.section === "safety" || r.section === "meta")).toBe(true);
    expect(v.topAction).toBeNull();
  });
  it("refer verdicts carry no plan actions", () => {
    for (const name of ["apnoea", "severe_pain", "crisis_diary", "healthy_crisis"]) {
      const v = verdict(name);
      expect(v.report.some((r) => r.section === "action" || r.section === "habit")).toBe(false);
    }
  });
  it("stores the thresholds and library versions with each verdict", () => {
    const v = verdict("insomnia");
    expect(v.thresholdsVersion).toBe("v1");
    expect(v.libraryVersion).toBe(1);
  });
  it("the watch's top action is the first action line", () => {
    expect(verdict("body_clock").topAction).toBe(
      "Get up no later than 10:00 tomorrow, then 20 minutes earlier each day until you reach 07:00.",
    );
  });
});

describe("baseline and missing data", () => {
  const s = byName.normal;
  it("needs at least 5 of the first 7 nights", () => {
    expect(buildBaseline(s.nights.slice(0, 4)).accepted).toBe(false);
    expect(buildBaseline(s.nights.slice(0, 5)).accepted).toBe(true);
    expect(buildVerdict(s.nights.slice(0, 4), s.diary, s.goals, library).screen).toBe("waiting");
  });
  it("a crisis diary shows the support screen even before the baseline is ready", () => {
    const diary = s.diary.map((d, i) => (i === 0 ? { ...d, crisis_flag: true } : d));
    expect(buildVerdict(s.nights.slice(0, 2), diary, s.goals, library).screen).toBe("support");
  });
  it("a skipped diary day (all null) is ignored, not counted as 0", () => {
    const skipped: DiaryDay = {
      date: s.diary[0].date, stress: null, low_mood: null, pain: null, reflux: null,
      hot_flush: null, late_caffeine: null, alcohol: null, nap: null, crisis_flag: null,
    };
    const stressed = s.diary.map((d) => ({ ...d, stress: 3 }));
    const withSkip = [skipped, ...stressed.slice(1)];
    expect(computeVector(s.nights, withSkip).vector.stress_avg).toBe(3);
    const allSkipped = s.diary.map(() => skipped);
    const v = computeVector(s.nights, allSkipped).vector;
    expect(v.stress_avg).toBeNull();
    expect(v.pain_avg).toBeNull();
    expect(classify(v)).toEqual(["healthy"]);
  });
  it("a week without free days can't be called body clock, and still builds a plan", () => {
    const nights = byName.body_clock.nights.map((n) => ({ ...n, free_day: false }));
    const v = buildVerdict(nights, byName.body_clock.diary, byName.body_clock.goals, library);
    expect(v.vector!.midpoint_free_h).toBeNull();
    expect(v.outcomes).not.toContain("body_clock");
    expect(v.report.length).toBeGreaterThan(0);
  });
});

describe("step 6: plan assembler", () => {
  it("each fixture produces the same plan on every run", () => {
    for (const s of scenarios) {
      const a = buildVerdict(s.nights, s.diary, s.goals, library);
      const b = buildVerdict(s.nights, s.diary, s.goals, library);
      expect(a.report).toEqual(b.report);
    }
  });
  it("no fixture produces a conflicting pair on any day of the week", () => {
    for (const s of scenarios) {
      for (let day = 0; day < 7; day++) {
        const v = buildVerdict(s.nights, s.diary, s.goals, library, day);
        expect(conflictingPairs(v.report, library.blocks), `${s.scenario} day ${day}`).toEqual([]);
        expect(v.report.filter((r) => r.section === "action").length).toBeLessThanOrEqual(3);
      }
    }
  });
  it("rotation changes the wording, cooldown skips a wording shown recently", () => {
    const s = byName.body_clock;
    const ids = (day: number, shown = {}) =>
      buildVerdict(s.nights, s.diary, s.goals, library, day, shown).report.map((r) => r.id);
    expect(ids(0)).toContain("BC-01");
    expect(ids(1)).toContain("BC-02");
    expect(ids(0, { "BC-01": 1 })).toContain("BC-02"); // BC-01 shown yesterday, cooldown 3 days
    expect(ids(0, { "BC-01": 3 })).toContain("BC-01");
  });
  it("every non-progress block can be filled from the parameters", () => {
    const s = byName.both;
    const { vector, derived } = computeVector(s.nights, s.diary);
    const params = { ...vector, ...displayParams(vector), ...planParams(vector, derived, s.goals) };
    for (const b of library.blocks.filter((b) => b.section !== "progress")) {
      expect(() => fill(b.text, params), b.id).not.toThrow();
    }
  });
  it("report text snapshots", () => {
    const out = Object.fromEntries(
      scenarios.map((s) => [s.scenario, buildVerdict(s.nights, s.diary, s.goals, library).report.map((r) => `${r.id}: ${r.text}`)]),
    );
    expect(out).toMatchSnapshot();
  });
});
