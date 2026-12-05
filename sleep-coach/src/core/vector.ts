import { mean, pstdev, pyRound } from "./pymath";
import { THRESHOLDS } from "./thresholds";
import { hoursAfterMidnight, t } from "./time";
import type { DiaryDay, Night, Outcome, Vector } from "./types";

export interface Derived {
  latency: number;
  efficiency: number;
  midpoint: number; // minutes after noon
  wake: number;
  bed: number;
  poor: boolean;
}

export function nightDerived(n: Night, th = THRESHOLDS): Derived {
  const bed = t(n.bedtime);
  const onset = t(n.sleep_onset);
  const wake = t(n.final_wake);
  const latency = onset - bed;
  const efficiency = (100 * n.total_sleep_min) / (wake - bed);
  const poor =
    latency > th.poorNight.latencyOverMin ||
    n.awake_after_onset_min > th.poorNight.wasoOverMin ||
    efficiency < th.poorNight.efficiencyUnderPct;
  return { latency, efficiency, midpoint: (onset + wake) / 2, wake, bed, poor };
}

export interface Baseline {
  accepted: boolean;
  nights: Night[];
  nightsWithData: number;
  needed: number;
}

/** The baseline week: the first seven nights, accepted only when at least five have data. */
export function buildBaseline(nights: Night[], th = THRESHOLDS): Baseline {
  const week = [...nights].sort((a, b) => a.date.localeCompare(b.date)).slice(0, th.baseline.nights);
  return {
    accepted: week.length >= th.baseline.minNightsWithData,
    nights: week,
    nightsWithData: week.length,
    needed: th.baseline.minNightsWithData,
  };
}

const meanOrNull = (xs: number[]) => (xs.length ? mean(xs) : null);
const roundOrNull = (x: number | null, nd: number) => (x === null ? null : pyRound(x, nd));

/** The 21 watch-derived values. Workday or free-day values are null when the week has no such night. */
export function computeWatchVector(nights: Night[], th = THRESHOLDS) {
  const d = nights.map((n) => nightDerived(n, th));
  const work = d.filter((_, i) => !nights[i].free_day);
  const free = d.filter((_, i) => nights[i].free_day);
  const midWork = meanOrNull(work.map((x) => x.midpoint));
  const midFree = meanOrNull(free.map((x) => x.midpoint));
  const wakeWork = meanOrNull(work.map((x) => x.wake));
  const wakeFree = meanOrNull(free.map((x) => x.wake));
  const totalSleep = nights.reduce((s, n) => s + n.total_sleep_min, 0);
  const totalBed = d.reduce((s, x) => s + (x.wake - x.bed), 0);
  const latWork = meanOrNull(work.map((x) => x.latency));

  const vector = {
    nights_with_data: nights.length,
    avg_total_sleep_h: pyRound(mean(nights.map((n) => n.total_sleep_min)) / 60, 1),
    avg_sleep_latency_min: pyRound(mean(d.map((x) => x.latency))),
    avg_latency_work_min: latWork === null ? null : pyRound(latWork),
    avg_waso_min: pyRound(mean(nights.map((n) => n.awake_after_onset_min))),
    avg_wake_count: pyRound(mean(nights.map((n) => n.wake_count)), 1),
    sleep_efficiency_pct: pyRound((100 * totalSleep) / totalBed),
    poor_nights: d.filter((x) => x.poor).length,
    poor_nights_free: free.filter((x) => x.poor).length,
    midpoint_work_h: roundOrNull(midWork === null ? null : hoursAfterMidnight(midWork), 2),
    midpoint_free_h: roundOrNull(midFree === null ? null : hoursAfterMidnight(midFree), 2),
    social_jetlag_h: midWork === null || midFree === null ? null : pyRound((midFree - midWork) / 60, 1),
    midpoint_sd_h: pyRound(pstdev(d.map((x) => x.midpoint)) / 60, 1),
    wake_work_h: roundOrNull(wakeWork === null ? null : hoursAfterMidnight(wakeWork), 2),
    wake_free_h: roundOrNull(wakeFree === null ? null : hoursAfterMidnight(wakeFree), 2),
    avg_hr_min_bpm: pyRound(mean(nights.map((n) => n.hr_min_bpm))),
    avg_hrv_ms: pyRound(mean(nights.map((n) => n.hrv_sdnn_ms))),
    avg_resp_rate: pyRound(mean(nights.map((n) => n.resp_rate)), 1),
    breathing_flag: (nights.some((n) => n.breathing_disturbances === "elevated") ? 1 : 0) as 0 | 1,
    avg_daylight_min: pyRound(mean(nights.map((n) => n.daylight_min_prev_day))),
    avg_steps: Math.trunc(pyRound(mean(nights.map((n) => n.steps_prev_day)), -2)),
  };
  return { vector, derived: d };
}

/**
 * The 9 diary-derived values. Each field skips days where it is null
 * (a skipped diary day), so unknown never counts as 0.
 */
export function computeDiaryVector(diary: (DiaryDay | null)[]) {
  const days = diary.filter((x): x is DiaryDay => x !== null);
  const levelAvg = (f: "stress" | "low_mood" | "pain") =>
    roundOrNull(meanOrNull(days.map((x) => x[f]).filter((v): v is number => v !== null)), 1);
  const count = (f: "late_caffeine" | "alcohol" | "nap" | "hot_flush" | "reflux") =>
    days.filter((x) => x[f] === true).length;
  return {
    stress_avg: levelAvg("stress"),
    low_mood_avg: levelAvg("low_mood"),
    pain_avg: levelAvg("pain"),
    late_caffeine_days: count("late_caffeine"),
    alcohol_days: count("alcohol"),
    nap_days: count("nap"),
    hot_flush_days: count("hot_flush"),
    reflux_days: count("reflux"),
    crisis_any: (days.some((x) => x.crisis_flag === true) ? 1 : 0) as 0 | 1,
  };
}

/** Watch data and diary features side by side. Diary values add their own
 * fields; they never overwrite a watch-derived value. */
export function computeVector(nights: Night[], diary: (DiaryDay | null)[], th = THRESHOLDS) {
  const { vector, derived } = computeWatchVector(nights, th);
  return { vector: { ...vector, ...computeDiaryVector(diary) } as Vector, derived };
}

/**
 * Returns ["refer"] alone, or body_clock and/or insomnia, or ["healthy"].
 * Refer is checked first and wins over everything.
 */
export function classify(v: Vector, th = THRESHOLDS): Outcome[] {
  if (v.crisis_any || v.breathing_flag || (v.pain_avg !== null && v.pain_avg >= th.refer.painAvgAtLeast)) {
    return ["refer"];
  }
  const out: Outcome[] = [];
  if (
    v.midpoint_free_h !== null &&
    v.social_jetlag_h !== null &&
    v.midpoint_free_h >= th.bodyClock.midpointFreeAtLeastH &&
    v.social_jetlag_h >= th.bodyClock.socialJetlagAtLeastH
  ) {
    out.push("body_clock");
  }
  if (v.poor_nights >= th.insomnia.poorNightsAtLeast && v.poor_nights_free >= th.insomnia.poorFreeNightsAtLeast) {
    out.push("insomnia");
  }
  return out.length ? out : ["healthy"];
}
