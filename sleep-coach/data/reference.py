"""Sleep Coach proof of concept: reference implementation.

Builds the three scripted scenarios (normal, body clock, insomnia), computes the
29-parameter vector, classifies each week, derives the plan parameters and writes
one JSON file per scenario. It also assembles a sample report from
sentence_library.json, so the TypeScript port can be checked against it.

Usage:  python reference.py            (writes scenarios/*.json, prints reports)
"""
import json
import math
import re
import statistics
from pathlib import Path

HERE = Path(__file__).parent
THRESHOLDS_VERSION = "v1"

# ---------- time helpers: clock times are stored as minutes after 12:00 noon,
# so a whole night (evening to next morning) never wraps around midnight.

def t(clock):
    h, m = map(int, clock.split(":"))
    return (h * 60 + m - 720) % 1440


def clock(minutes_after_noon):
    total = int(round(minutes_after_noon + 720)) % 1440
    return f"{total // 60:02d}:{total % 60:02d}"


def hours_after_midnight(minutes_after_noon):
    return (minutes_after_noon - 720) / 60


def round_to(minutes, step=15, how="nearest"):
    f = {"nearest": round, "up": math.ceil, "down": math.floor}[how]
    return f(minutes / step) * step


# ---------- scenario definitions (hand-written, realistic values)

DATES = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03",
         "2026-12-04", "2026-12-05", "2026-12-06"]
FREE = [False, False, False, False, True, True, False]  # Fri and Sat nights: no alarm next morning

# bedtime, latency_min, final_wake, waso_min, wake_count, hr_min, hrv, resp, wrist_temp_delta, steps, daylight
SCENARIOS = {
    "normal": {
        "description": "Healthy sleeper: regular times, quick sleep onset, unbroken nights, modest weekend lie-in.",
        "goals": {"target_wake": "07:00"},
        "stages": (0.17, 0.23),
        "nights": [
            ("23:00", 12, "06:55", 10, 1, 53, 58, 14.1, 0.02, 9100, 62),
            ("23:05", 15, "06:58", 14, 2, 52, 60, 14.0, -0.03, 8400, 48),
            ("22:55", 10, "06:52", 8, 1, 54, 57, 14.2, 0.05, 10200, 75),
            ("23:10", 14, "06:57", 12, 2, 53, 59, 14.1, 0.00, 7800, 55),
            ("23:50", 11, "08:12", 10, 1, 55, 55, 14.3, 0.08, 11500, 90),
            ("00:05", 13, "08:20", 12, 2, 54, 56, 14.2, 0.04, 9600, 85),
            ("23:00", 16, "06:55", 11, 1, 52, 61, 14.0, -0.02, 6900, 70),
        ],
        "diary": {
            "stress":        [1, 0, 1, 1, 0, 0, 1],
            "low_mood":      [0, 0, 0, 0, 0, 0, 0],
            "pain":          [0, 0, 0, 0, 0, 0, 0],
            "late_caffeine": [0, 0, 0, 0, 0, 0, 0],
            "alcohol":       [0, 0, 0, 0, 0, 1, 0],
            "nap":           [0, 0, 0, 0, 0, 0, 0],
        },
    },
    "body_clock": {
        "description": "Delayed body clock: lies awake for two hours on work nights, sleeps well but late on free days, little daylight.",
        "goals": {"target_wake": "07:00"},
        "stages": (0.16, 0.24),
        "nights": [
            ("23:30", 140, "07:00", 10, 1, 56, 52, 14.6, 0.05, 5600, 18),
            ("23:40", 125, "07:00", 8, 1, 57, 50, 14.5, 0.02, 6100, 22),
            ("23:30", 150, "07:00", 12, 1, 56, 51, 14.6, 0.04, 5200, 15),
            ("23:45", 130, "07:02", 9, 1, 57, 49, 14.7, 0.06, 5900, 20),
            ("01:45", 15, "10:15", 10, 1, 54, 56, 14.3, 0.03, 7300, 25),
            ("02:00", 12, "10:30", 11, 1, 54, 57, 14.3, 0.01, 6800, 30),
            ("23:30", 145, "07:00", 10, 1, 57, 50, 14.6, 0.05, 4800, 12),
        ],
        "diary": {
            "stress":        [1, 1, 2, 1, 0, 0, 1],
            "low_mood":      [0, 1, 1, 0, 0, 0, 1],
            "pain":          [0, 0, 0, 0, 0, 0, 0],
            "late_caffeine": [1, 1, 1, 0, 0, 0, 1],
            "alcohol":       [0, 0, 0, 0, 1, 0, 0],
            "nap":           [1, 0, 1, 0, 0, 0, 0],
        },
    },
    "insomnia": {
        "description": "Insomnia: slow to fall asleep, long awake spells and early waking on every night, alarm or not; stressed, low HRV.",
        "goals": {"target_wake": "06:30"},
        "stages": (0.12, 0.20),
        "nights": [
            ("22:45", 55, "06:10", 75, 6, 61, 31, 15.6, 0.10, 5400, 35),
            ("23:00", 45, "06:20", 60, 5, 60, 33, 15.4, 0.08, 6200, 40),
            ("22:50", 70, "06:05", 90, 7, 62, 29, 15.8, 0.12, 4900, 30),
            ("23:15", 40, "06:30", 55, 4, 60, 34, 15.5, 0.07, 6600, 45),
            ("23:30", 50, "06:50", 65, 5, 61, 32, 15.6, 0.09, 5800, 38),
            ("23:20", 60, "06:40", 80, 6, 62, 30, 15.7, 0.11, 7000, 50),
            ("22:45", 65, "06:15", 70, 6, 61, 31, 15.6, 0.10, 5100, 32),
        ],
        "diary": {
            "stress":        [2, 3, 2, 2, 2, 1, 3],
            "low_mood":      [2, 2, 1, 2, 1, 1, 2],
            "pain":          [0, 0, 0, 0, 0, 0, 0],
            "late_caffeine": [1, 0, 1, 0, 0, 0, 0],
            "alcohol":       [0, 1, 0, 0, 1, 1, 0],
            "nap":           [0, 0, 1, 0, 0, 0, 0],
        },
    },
}


def build_nights(spec):
    deep_f, rem_f = spec["stages"]
    nights = []
    for date, free, row in zip(DATES, FREE, spec["nights"]):
        bed, latency, wake, waso, wakes, hr, hrv, resp, temp, steps, daylight = row
        onset = t(bed) + latency
        span = t(wake) - onset
        tst = span - waso
        deep = round(tst * deep_f)
        rem = round(tst * rem_f)
        nights.append({
            "date": date,
            "free_day": free,
            "bedtime": bed,
            "sleep_onset": clock(onset),
            "final_wake": wake,
            "total_sleep_min": tst,
            "awake_after_onset_min": waso,
            "wake_count": wakes,
            "deep_min": deep,
            "core_min": tst - deep - rem,
            "rem_min": rem,
            "hr_min_bpm": hr,
            "hr_min_time": clock(onset + 0.62 * span),
            "hrv_sdnn_ms": hrv,
            "resp_rate": resp,
            "wrist_temp_delta_c": temp,
            "breathing_disturbances": "normal",
            "steps_prev_day": steps,
            "daylight_min_prev_day": daylight,
        })
    return nights


def build_diary(spec):
    d = spec["diary"]
    out = []
    for i, date in enumerate(DATES):
        out.append({
            "date": date,
            "stress": d["stress"][i],
            "low_mood": d["low_mood"][i],
            "pain": d["pain"][i],
            "reflux": False,
            "hot_flush": False,
            "late_caffeine": bool(d["late_caffeine"][i]),
            "alcohol": bool(d["alcohol"][i]),
            "nap": bool(d["nap"][i]),
            "crisis_flag": False,
        })
    return out


# ---------- vector

def night_derived(n):
    bed, onset, wake = t(n["bedtime"]), t(n["sleep_onset"]), t(n["final_wake"])
    latency = onset - bed
    efficiency = 100 * n["total_sleep_min"] / (wake - bed)
    poor = latency > 30 or n["awake_after_onset_min"] > 30 or efficiency < 85
    return {"latency": latency, "efficiency": efficiency, "midpoint": (onset + wake) / 2,
            "wake": wake, "bed": bed, "poor": poor}


def compute_vector(nights, diary):
    d = [night_derived(n) for n in nights]
    work = [x for x, n in zip(d, nights) if not n["free_day"]]
    free = [x for x, n in zip(d, nights) if n["free_day"]]
    mean = statistics.mean
    mid_work = mean(x["midpoint"] for x in work)
    mid_free = mean(x["midpoint"] for x in free)
    total_sleep = sum(n["total_sleep_min"] for n in nights)
    total_bed = sum(x["wake"] - x["bed"] for x in d)
    v = {
        # watch-derived (20)
        "nights_with_data": len(nights),
        "avg_total_sleep_h": round(mean(n["total_sleep_min"] for n in nights) / 60, 1),
        "avg_sleep_latency_min": round(mean(x["latency"] for x in d)),
        "avg_latency_work_min": round(mean(x["latency"] for x in work)),
        "avg_waso_min": round(mean(n["awake_after_onset_min"] for n in nights)),
        "avg_wake_count": round(mean(n["wake_count"] for n in nights), 1),
        "sleep_efficiency_pct": round(100 * total_sleep / total_bed),
        "poor_nights": sum(x["poor"] for x in d),
        "poor_nights_free": sum(x["poor"] for x in free),
        "midpoint_work_h": round(hours_after_midnight(mid_work), 2),
        "midpoint_free_h": round(hours_after_midnight(mid_free), 2),
        "social_jetlag_h": round((mid_free - mid_work) / 60, 1),
        "midpoint_sd_h": round(statistics.pstdev(x["midpoint"] for x in d) / 60, 1),
        "wake_work_h": round(hours_after_midnight(mean(x["wake"] for x in work)), 2),
        "wake_free_h": round(hours_after_midnight(mean(x["wake"] for x in free)), 2),
        "avg_hr_min_bpm": round(mean(n["hr_min_bpm"] for n in nights)),
        "avg_hrv_ms": round(mean(n["hrv_sdnn_ms"] for n in nights)),
        "avg_resp_rate": round(mean(n["resp_rate"] for n in nights), 1),
        "breathing_flag": int(any(n["breathing_disturbances"] == "elevated" for n in nights)),
        "avg_daylight_min": round(mean(n["daylight_min_prev_day"] for n in nights)),
        "avg_steps": round(mean(n["steps_prev_day"] for n in nights), -2),
    }
    # diary-derived (9); a null day is skipped, never counted as 0
    days = [x for x in diary if x is not None]
    v.update({
        "stress_avg": round(mean(x["stress"] for x in days), 1),
        "low_mood_avg": round(mean(x["low_mood"] for x in days), 1),
        "pain_avg": round(mean(x["pain"] for x in days), 1),
        "late_caffeine_days": sum(x["late_caffeine"] for x in days),
        "alcohol_days": sum(x["alcohol"] for x in days),
        "nap_days": sum(x["nap"] for x in days),
        "hot_flush_days": sum(x["hot_flush"] for x in days),
        "reflux_days": sum(x["reflux"] for x in days),
        "crisis_any": int(any(x["crisis_flag"] for x in days)),
    })
    v["avg_steps"] = int(v["avg_steps"])
    return v, d


def classify(v):
    """Threshold set v1. Returns a list: ['refer'] alone, or any of
    'body_clock' / 'insomnia', or ['healthy']."""
    if v["crisis_any"] or v["breathing_flag"] or v["pain_avg"] >= 2.5:
        return ["refer"]
    out = []
    if v["midpoint_free_h"] >= 5.5 and v["social_jetlag_h"] >= 1.5:
        out.append("body_clock")
    if v["poor_nights"] >= 3 and v["poor_nights_free"] >= 1:
        out.append("insomnia")
    return out or ["healthy"]


def plan_params(v, derived, goals):
    target_wake = t(goals["target_wake"])
    wake_free = v["wake_free_h"] * 60 + 720
    usual_bed = round_to(statistics.mean(x["bed"] for x in derived))
    shift = 20
    start_wake = round_to(max(target_wake, wake_free - shift), how="down")
    cbt_min = wake_free - 150                      # core-temperature low ~2.5 h before natural wake
    light_start = round_to(max(target_wake, cbt_min + 30), how="up")
    target_bed = target_wake - 8 * 60
    return {
        "target_wake": clock(target_wake),
        "start_wake": clock(start_wake),
        "shift_min": shift,
        "days_to_target": max(0, math.ceil((wake_free - target_wake) / shift)),
        "light_start": clock(light_start),
        "light_end": clock(light_start + 60),
        "target_bedtime": clock(target_bed),
        "dim_from": clock(target_bed - 120),
        "usual_bedtime": clock(usual_bed),
        "wind_down_at": clock(usual_bed - 60),
        "worry_time": clock(usual_bed - 180),
        "caffeine_cutoff": clock(usual_bed - 480),
        "get_up_after_min": 20,
    }


def display_params(v):
    to_clock = lambda h: clock(h * 60 + 720)
    return {
        "midpoint_work": to_clock(v["midpoint_work_h"]),
        "midpoint_free": to_clock(v["midpoint_free_h"]),
        "wake_work": to_clock(v["wake_work_h"]),
        "wake_free": to_clock(v["wake_free_h"]),
    }


# ---------- report assembly from the sentence library

OPS = {"<": lambda a, b: a < b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b,
       ">=": lambda a, b: a >= b, "==": lambda a, b: a == b}
SECTION_LIMITS = [("safety", 4), ("headline", 1), ("finding", 3), ("action", 3), ("habit", 2), ("meta", 2)]


def matches(block, outcomes, v):
    allowed = block["outcomes"]
    if "refer" in outcomes:
        if block["section"] not in ("safety", "meta") or "refer" not in allowed + ["any"]:
            return False
    elif block.get("requires_all"):
        if not all(o in outcomes for o in allowed):
            return False
    elif "any" not in allowed and not any(o in outcomes for o in allowed):
        return False
    if block["section"] == "progress":            # needs a previous week; not in the PoC
        return False
    return all(OPS[op](v[field], value) for field, op, value in block["when"])


def fill(text, params):
    def sub(m):
        key = m.group(1)
        if key not in params:
            raise KeyError(f"missing parameter {{{key}}}")
        return str(params[key])
    return re.sub(r"\{(\w+)\}", sub, text)


def assemble(library, outcomes, v, params, day_index=0):
    chosen = []
    for section, limit in SECTION_LIMITS:
        pool = sorted((b for b in library if b["section"] == section and matches(b, outcomes, v)),
                      key=lambda b: (b["priority"], b["id"]))
        groups, picked = {}, []
        for b in pool:                                 # collect variants per group, in priority order
            groups.setdefault(b["group"], []).append(b)
        for group, variants in sorted(groups.items(), key=lambda kv: (kv[1][0]["priority"], kv[1][0]["id"])):
            b = variants[day_index % len(variants)]     # rotation between wordings
            if any(c in [p["id"] for p in chosen + picked] for c in b["conflicts"]):
                continue
            picked.append(b)
            if len(picked) == limit:
                break
        chosen += picked
    return [(b["section"], b["id"], fill(b["text"], params)) for b in chosen]


def main():
    library = json.loads((HERE / "sentence_library.json").read_text(encoding="utf-8"))["blocks"]
    out_dir = HERE / "scenarios"
    out_dir.mkdir(exist_ok=True)
    for name, spec in SCENARIOS.items():
        nights, diary = build_nights(spec), build_diary(spec)
        v, derived = compute_vector(nights, diary)
        outcomes = classify(v)
        params = {**v, **display_params(v), **plan_params(v, derived, spec["goals"])}
        report = assemble(library, outcomes, v, params)
        doc = {
            "scenario": name,
            "description": spec["description"],
            "schema_version": 1,
            "goals": spec["goals"],
            "nights": nights,
            "diary": diary,
            "expected": {
                "thresholds_version": THRESHOLDS_VERSION,
                "vector": v,
                "outcomes": outcomes,
                "params": {k: params[k] for k in params if k not in v},
                "report_block_ids": [r[1] for r in report],
            },
        }
        (out_dir / f"{name}.json").write_text(json.dumps(doc, indent=2), encoding="utf-8")
        print(f"\n=== {name}: {outcomes}")
        for section, bid, text in report:
            print(f"  [{section:8}] {bid}: {text}")


if __name__ == "__main__":
    main()
