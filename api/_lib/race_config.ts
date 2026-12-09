// Tunable numbers and starting rules for race relations, city policy, reputation and markets.
// NOTHING IN THIS FILE IS CANON. The owner's spec (2026-12-09) lists these as "не считать согласованными":
// starting political and trade modes of cities, how Masters decide when they disagree, timing and outcomes of
// city events without players, reputation weights and self-sufficiency thresholds. The values below are test
// settings so the rules can run; change them here only, never in the rule code. See docs/RACE_RULES.md.

export type MarketMode = "home" | "open" | "neutral" | "black";
export type CaseOutcome = "closed" | "agreement" | "restriction";

export const RACE_RULES_CONFIG = {
  /** marks every value here as a test setting, not an agreed rule */
  canon: false,

  // ---------- attitude of a Master's people to the hero's people ----------
  /** permanent reputation modifier by attitude warmth (-2..+2); added to the score, never stored or erased by merits */
  attitudeModifier: { "-2": -20, "-1": -8, "0": 0, "1": 8, "2": 20 } as Record<string, number>,
  /** extra modifier for an aggressive attitude, and for contempt ("свысока" / "с презрением") */
  aggressiveModifier: -5,
  contemptModifier: -5,
  /** how readily a Master offers a quest to a hero of another people, by warmth (weights of the random pick) */
  questOfferWeight: { "-2": 0.4, "-1": 0.7, "0": 1, "1": 1.2, "2": 1.5 } as Record<string, number>,

  // ---------- reputation ----------
  /** personal merit for one quest result (success +, failure −) with the Master it concerns */
  questMerit: 10,
  /** share of that merit that also goes to the Master's people */
  raceShareOfMerit: 0.25,
  /** guild coefficient for a new joint action: bonus = merit × clamp(guildScore × guildCoefPerPoint, ±guildCoefMax) */
  guildCoefPerPoint: 0.01,
  guildCoefMax: 0.5,
  /** guild quest merit per result, and how much the guild leader's people changes it at the time the quest is issued */
  guildQuestMerit: 10,
  leaderRacePerWarmth: 0.1,
  /** weight of the city's attitude to the guild in the guild's score with that city's Masters */
  cityAttitudeWeight: 0.5,

  // ---------- city events after a violation ----------
  /** how long the city event stays open for players, hours */
  caseHours: 48,
  /** outcome when nobody intervened (an explicit rule, not a random pick) */
  caseDefaultOutcome: "closed" as CaseOutcome,
  /** a restriction from an event: black market for the hero in that city, hours */
  restrictionHours: 7 * 24,
  /** closed cases kept in the world row for the chronicle and for repeated syncs */
  keepClosedCases: 30,

  // ---------- markets ----------
  /** mode of a city for a people when the Masters decided nothing: a people living there (share >= homeShare) is home */
  defaultMarketMode: "neutral" as MarketMode,
  homeShare: 0.25,
  /** starting Masters' decisions per city id and people, e.g. { 5: { ELF: "black" } }; empty = nothing decided */
  startingMarket: {} as Record<number, Record<string, MarketMode>>,
  /** black market: buying dearer, selling cheaper (fractions of the local base price) */
  blackMarketBuy: 0.03,
  blackMarketSell: 0.03,
  /** reputation through a middleman can soften the black market a little: per point of city score, up to the max */
  middlemanPerPoint: 0.0005,
  middlemanMax: 0.02,
  /** total correction from access and reputation is capped both ways */
  priceCap: 0.05,

  // ---------- self-sufficiency and supply ----------
  /** a self-sufficient city must be at least this size ... */
  selfSufficientMinSize: 4,
  /** ... cover consumption and upkeep by local production ... (local − needs >= this) */
  selfSufficientMargin: 0,
  /** ... and keep a reserve of goods worth this many hours of needs */
  selfSufficientReserveHours: 4,
  /** hours of disruption a successful supply quest wins back */
  supplyQuestHours: 6,
};

export type RaceRulesConfig = typeof RACE_RULES_CONFIG;
