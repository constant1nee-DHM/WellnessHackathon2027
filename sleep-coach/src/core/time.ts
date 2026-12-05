import { pyMod, pyRound } from "./pymath";

/**
 * Clock times are stored as minutes after 12:00 noon, so a whole night
 * (evening to next morning) never wraps around midnight.
 */
export function t(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return pyMod(h * 60 + m - 720, 1440);
}

export function clock(minutesAfterNoon: number): string {
  const total = pyMod(pyRound(minutesAfterNoon + 720), 1440);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function hoursAfterMidnight(minutesAfterNoon: number): number {
  return (minutesAfterNoon - 720) / 60;
}

export function roundTo(minutes: number, step = 15, how: "nearest" | "up" | "down" = "nearest"): number {
  const f = how === "nearest" ? (x: number) => pyRound(x) : how === "up" ? Math.ceil : Math.floor;
  return f(minutes / step) * step;
}
