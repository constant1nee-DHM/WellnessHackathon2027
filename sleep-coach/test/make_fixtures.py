"""Builds the extra fixture weeks for step 5 from the three scenario files, and
records what data/reference.py expects for each one.

Usage (from sleep-coach/):  python test/make_fixtures.py
Writes test/fixtures/*.json in the same format as data/*.json.
"""
import copy
import json
import sys
from pathlib import Path

HERE = Path(__file__).parent
DATA = HERE.parent / "data"
sys.path.insert(0, str(DATA))
import reference as ref  # noqa: E402

LIBRARY = json.loads((DATA / "sentence_library.json").read_text(encoding="utf-8"))["blocks"]


def load(name):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def both(doc):
    # Free nights broken as well as late: body clock and insomnia together
    for n in doc["nights"]:
        if n["free_day"]:
            n["awake_after_onset_min"] = 45
            n["wake_count"] = 4
            n["total_sleep_min"] -= 35


def apnoea(doc):
    doc["nights"][2]["breathing_disturbances"] = "elevated"


def crisis_day4(doc):
    doc["diary"][3]["crisis_flag"] = True


def crisis_last_day(doc):
    doc["diary"][6]["crisis_flag"] = True


def severe_pain(doc):
    for d in doc["diary"]:
        d["pain"] = 3


FIXTURES = [
    ("both", "body_clock", "Late body clock and broken sleep on free nights too.", both),
    ("apnoea", "normal", "Healthy sleeper whose watch flagged elevated breathing disturbances one night.", apnoea),
    ("crisis_diary", "insomnia", "Insomnia week with a crisis diary entry on day 4.", crisis_day4),
    ("healthy_crisis", "normal", "Healthy watch data, but a crisis diary entry on the last day.", crisis_last_day),
    ("severe_pain", "normal", "Healthy watch data with severe pain reported every day.", severe_pain),
]


def main():
    out_dir = HERE / "fixtures"
    out_dir.mkdir(exist_ok=True)
    for name, base, description, edit in FIXTURES:
        doc = copy.deepcopy(load(base))
        doc.pop("expected")
        doc["scenario"] = name
        doc["description"] = description
        edit(doc)
        v, derived = ref.compute_vector(doc["nights"], doc["diary"])
        outcomes = ref.classify(v)
        params = {**v, **ref.display_params(v), **ref.plan_params(v, derived, doc["goals"])}
        report = ref.assemble(LIBRARY, outcomes, v, params)
        doc["expected"] = {
            "thresholds_version": ref.THRESHOLDS_VERSION,
            "vector": v,
            "outcomes": outcomes,
            "params": {k: params[k] for k in params if k not in v},
            "report_block_ids": [r[1] for r in report],
        }
        (out_dir / f"{name}.json").write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
        print(f"{name:15} {outcomes} {[r[1] for r in report]}")


if __name__ == "__main__":
    main()
