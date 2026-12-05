import { assemble, type Library, type ReportLine } from "./assemble";
import { displayParams, planParams, type Params } from "./plan";
import { THRESHOLDS } from "./thresholds";
import type { DiaryDay, Goals, Night, Outcome, Vector } from "./types";
import { buildBaseline, classify, computeVector } from "./vector";

/**
 * Which screen the iPhone shows:
 *  - support: crisis signal → hardcoded support screen, no plan
 *  - gp: refer for another reason (breathing, severe pain) → GP screen, no plan
 *  - plan: body clock and/or insomnia
 *  - healthy: placeholder report
 *  - waiting: the baseline week doesn't have enough nights yet
 */
export type Screen = "support" | "gp" | "plan" | "healthy" | "waiting";

export interface Verdict {
  screen: Screen;
  thresholdsVersion: string;
  libraryVersion: number;
  nightsWithData: number;
  nightsNeeded: number;
  outcomes: Outcome[];
  vector: Vector | null;
  params: Params;
  report: ReportLine[];
  topAction: string | null; // the one line the watch shows
}

export function buildVerdict(
  nights: Night[],
  diary: (DiaryDay | null)[],
  goals: Goals,
  library: Library,
  dayIndex = 0,
  shownDaysAgo: Record<string, number> = {},
): Verdict {
  const baseline = buildBaseline(nights);
  const common = {
    thresholdsVersion: THRESHOLDS.version,
    libraryVersion: library.library_version,
    nightsWithData: baseline.nightsWithData,
    nightsNeeded: baseline.needed,
  };
  if (!baseline.accepted) {
    // Safety still wins while waiting: a crisis diary entry shows the support screen at once
    const crisis = diary.some((d) => d?.crisis_flag === true);
    return {
      ...common,
      screen: crisis ? "support" : "waiting",
      outcomes: crisis ? ["refer"] : [],
      vector: null,
      params: {},
      report: [],
      topAction: null,
    };
  }

  const { vector, derived } = computeVector(baseline.nights, diary);
  const outcomes = classify(vector);
  const params: Params = { ...vector, ...displayParams(vector), ...planParams(vector, derived, goals) };
  const report = assemble(library.blocks, outcomes, vector, params, dayIndex, shownDaysAgo);

  let screen: Screen;
  if (outcomes.includes("refer")) screen = vector.crisis_any ? "support" : "gp";
  else if (outcomes.includes("healthy")) screen = "healthy";
  else screen = "plan";

  const showsPlan = screen === "plan" || screen === "healthy";
  return {
    ...common,
    screen,
    outcomes,
    vector,
    params,
    report,
    topAction: showsPlan ? (report.find((r) => r.section === "action")?.text ?? null) : null,
  };
}
