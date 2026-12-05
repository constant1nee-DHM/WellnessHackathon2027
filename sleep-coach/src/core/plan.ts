import { mean } from "./pymath";
import { THRESHOLDS } from "./thresholds";
import { clock, roundTo, t } from "./time";
import type { Goals, Vector } from "./types";
import type { Derived } from "./vector";

export type Params = Record<string, string | number | null>;

/** Plan parameters, filled from the vector only. */
export function planParams(v: Vector, derived: Derived[], goals: Goals, th = THRESHOLDS): Params {
  const p = th.plan;
  const targetWake = t(goals.target_wake);
  // Natural wake time: free days if there were any, else workdays, else the goal itself
  const wakeH = v.wake_free_h ?? v.wake_work_h;
  const wakeFree = wakeH === null ? targetWake : wakeH * 60 + 720;
  const usualBed = roundTo(mean(derived.map((x) => x.bed)));
  const shift = p.shiftMinPerDay;
  const startWake = roundTo(Math.max(targetWake, wakeFree - shift), 15, "down");
  const coreTempLow = wakeFree - p.coreTempLowBeforeNaturalWakeMin;
  const lightStart = roundTo(Math.max(targetWake, coreTempLow + p.lightAfterCoreTempLowMin), 15, "up");
  const targetBed = targetWake - p.sleepNeedMin;
  return {
    target_wake: clock(targetWake),
    start_wake: clock(startWake),
    shift_min: shift,
    days_to_target: Math.max(0, Math.ceil((wakeFree - targetWake) / shift)),
    light_start: clock(lightStart),
    light_end: clock(lightStart + p.lightWindowMin),
    target_bedtime: clock(targetBed),
    dim_from: clock(targetBed - p.dimBeforeBedMin),
    usual_bedtime: clock(usualBed),
    wind_down_at: clock(usualBed - p.windDownBeforeBedMin),
    worry_time: clock(usualBed - p.worryTimeBeforeBedMin),
    caffeine_cutoff: clock(usualBed - p.caffeineCutoffBeforeBedMin),
    get_up_after_min: p.getUpAfterMin,
  };
}

/** Clock-time versions of vector values, for sentences. */
export function displayParams(v: Vector): Params {
  const toClock = (h: number | null) => (h === null ? "unknown" : clock(h * 60 + 720));
  return {
    midpoint_work: toClock(v.midpoint_work_h),
    midpoint_free: toClock(v.midpoint_free_h),
    wake_work: toClock(v.wake_work_h),
    wake_free: toClock(v.wake_free_h),
  };
}
