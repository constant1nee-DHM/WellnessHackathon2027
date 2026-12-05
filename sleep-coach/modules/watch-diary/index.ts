import { requireOptionalNativeModule, type NativeModule } from "expo";

/** Diary features as returned by POST /diary (schema_version 1). */
export interface DiaryFeatures {
  stress: number;
  low_mood: number;
  pain: number;
  reflux: boolean;
  hot_flush: boolean;
  late_caffeine: boolean;
  alcohol: boolean;
  nap: boolean;
  crisis_flag: boolean;
}

/** One evening's entry, as the watch sends it. */
export interface WatchDiaryEntry {
  type: "diary";
  date: string; // YYYY-MM-DD: the evening the entry describes
  schema_version: number;
  features: DiaryFeatures;
}

type WatchDiaryEvents = {
  onEntry(entry: WatchDiaryEntry): void;
};

declare class WatchDiaryNativeModule extends NativeModule<WatchDiaryEvents> {
  getEntries(): WatchDiaryEntry[];
  isWatchAppInstalled(): boolean;
  sendTodayAction(text: string): void;
}

/** null where the native module isn't available (Expo Go, web, Android). */
const native = requireOptionalNativeModule<WatchDiaryNativeModule>("WatchDiary");

export const WatchDiary = {
  available: native !== null,
  getEntries: (): WatchDiaryEntry[] => native?.getEntries() ?? [],
  isWatchAppInstalled: (): boolean => native?.isWatchAppInstalled() ?? false,
  sendTodayAction: (text: string): void => native?.sendTodayAction(text),
  addListener: (fn: (entry: WatchDiaryEntry) => void) => native?.addListener("onEntry", fn) ?? { remove() {} },
};
