import type { Library } from "../core/assemble";
import type { Scenario } from "../core/types";
import bodyClock from "../../data/body_clock.json";
import insomnia from "../../data/insomnia.json";
import normal from "../../data/normal.json";
import library from "../../data/sentence_library.json";

/** Proof-of-concept loader. HealthKit replaces this later; it fills the same Night rows. */
export const SCENARIOS = [normal, bodyClock, insomnia] as unknown as Scenario[];
export const LIBRARY = library as unknown as Library;
