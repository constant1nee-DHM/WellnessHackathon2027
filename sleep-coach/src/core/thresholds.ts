/**
 * Every classification threshold lives here. Change a value → bump the version.
 * The version is stored with each verdict, so you can tell which rules produced it.
 */
export const THRESHOLDS = {
  version: "v1",

  // A night is poor when any of these holds
  poorNight: {
    latencyOverMin: 30,
    wasoOverMin: 30,
    efficiencyUnderPct: 85,
  },

  // Baseline: built from the first seven nights, accepted only with enough data
  baseline: {
    nights: 7,
    minNightsWithData: 5,
  },

  // Refer: checked first, wins over everything
  refer: {
    painAvgAtLeast: 2.5,
  },

  // Body clock: late free-day midpoint and a big workday-to-free-day shift
  bodyClock: {
    midpointFreeAtLeastH: 5.5,
    socialJetlagAtLeastH: 1.5,
  },

  // Insomnia: enough poor nights, including at least one free night
  insomnia: {
    poorNightsAtLeast: 3,
    poorFreeNightsAtLeast: 1,
  },

  // Plan parameters
  plan: {
    shiftMinPerDay: 20,
    lightAfterCoreTempLowMin: 30,
    coreTempLowBeforeNaturalWakeMin: 150,
    lightWindowMin: 60,
    sleepNeedMin: 8 * 60,
    dimBeforeBedMin: 120,
    windDownBeforeBedMin: 60,
    worryTimeBeforeBedMin: 180,
    caffeineCutoffBeforeBedMin: 480,
    getUpAfterMin: 20,
  },
} as const;

export type Thresholds = typeof THRESHOLDS;
