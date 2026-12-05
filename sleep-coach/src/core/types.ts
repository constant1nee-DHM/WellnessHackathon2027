/** One night of watch data. HealthKit later fills this same shape (step 4). */
export interface Night {
  date: string; // the evening the night starts, YYYY-MM-DD
  free_day: boolean; // no alarm the next morning
  bedtime: string; // HH:MM
  sleep_onset: string;
  final_wake: string;
  total_sleep_min: number;
  awake_after_onset_min: number;
  wake_count: number;
  deep_min: number;
  core_min: number;
  rem_min: number;
  hr_min_bpm: number;
  hr_min_time: string;
  hrv_sdnn_ms: number;
  resp_rate: number;
  wrist_temp_delta_c: number;
  breathing_disturbances: "normal" | "elevated";
  steps_prev_day: number;
  daylight_min_prev_day: number;
}

/** One evening's diary features, as returned by POST /diary. A skipped day
 * stores null in every field, never 0. */
export interface DiaryDay {
  date: string;
  stress: number | null;
  low_mood: number | null;
  pain: number | null;
  reflux: boolean | null;
  hot_flush: boolean | null;
  late_caffeine: boolean | null;
  alcohol: boolean | null;
  nap: boolean | null;
  crisis_flag: boolean | null;
}

export interface Goals {
  target_wake: string; // HH:MM
}

/** The 30-value signal vector. null means "unknown" (no data) and is never treated as 0. */
export interface Vector {
  nights_with_data: number;
  avg_total_sleep_h: number;
  avg_sleep_latency_min: number;
  avg_latency_work_min: number | null;
  avg_waso_min: number;
  avg_wake_count: number;
  sleep_efficiency_pct: number;
  poor_nights: number;
  poor_nights_free: number;
  midpoint_work_h: number | null;
  midpoint_free_h: number | null;
  social_jetlag_h: number | null;
  midpoint_sd_h: number;
  wake_work_h: number | null;
  wake_free_h: number | null;
  avg_hr_min_bpm: number;
  avg_hrv_ms: number;
  avg_resp_rate: number;
  breathing_flag: 0 | 1;
  avg_daylight_min: number;
  avg_steps: number;
  stress_avg: number | null;
  low_mood_avg: number | null;
  pain_avg: number | null;
  late_caffeine_days: number;
  alcohol_days: number;
  nap_days: number;
  hot_flush_days: number;
  reflux_days: number;
  crisis_any: 0 | 1;
}

export type Outcome = "refer" | "body_clock" | "insomnia" | "healthy";

/** The shape of data/*.json scenario files. */
export interface Scenario {
  scenario: string;
  description: string;
  schema_version: number;
  goals: Goals;
  nights: Night[];
  diary: DiaryDay[];
  expected?: {
    thresholds_version: string;
    vector: Vector;
    outcomes: Outcome[];
    params: Record<string, string | number>;
    report_block_ids: string[];
  };
}
