// Tunable numbers for race relations, city policy, reputation, markets and supply.
// Rules fixed by the owner (2026-12-09, «правила для всего мира») are marked FIXED; the rest are test settings the
// owner has not agreed, kept here so the rules can run. Change values here only, never in the rule code.
// See docs/RACE_RULES.md.

export type MarketMode = "home" | "open" | "neutral" | "black";
export type CaseOutcome = "closed" | "agreement" | "restriction";

export const RACE_RULES_CONFIG = {
  /** marks the unfixed values as test settings, not agreed rules */
  canon: false,

  // ---------- attitude of a Master's people to the hero's people ----------
  /** permanent reputation modifier by attitude warmth (-2..+2); added to the score, never stored or erased by merits */
  attitudeModifier: { "-2": -20, "-1": -8, "0": 0, "1": 8, "2": 20 } as Record<string, number>,
  /** extra modifier for an aggressive attitude, and for contempt or looking down («свысока» / «с презрением») */
  aggressiveModifier: -5,
  contemptModifier: -5,
  /** how readily a Master offers a quest to a hero of another people, by warmth: changes the odds, never blocks */
  questOfferWeight: { "-2": 0.4, "-1": 0.7, "0": 1, "1": 1.2, "2": 1.5 } as Record<string, number>,

  // ---------- Masters' decisions ----------
  /** FIXED: a proposal passes with at least this share of the total weight of the city's Masters */
  decisionShare: 0.6,
  /** proposals kept in the world row (with their snapshot of Masters, weights and reasons) */
  keepProposals: 60,

  // ---------- reputation ----------
  /** personal merit for one quest result (success +, failure −) with each Master it concerns (owner's example: ±10) */
  questMerit: 10,
  /** share of that merit that also goes to the Master's people */
  raceShareOfMerit: 0.25,
  /** guild bonus for a new joint action: merit × clamp(guild score before the action × guildCoefPerPoint, ±guildCoefMax) */
  guildCoefPerPoint: 0.005,
  /** FIXED: the guild bonus is capped at ±15% */
  guildCoefMax: 0.15,
  /** guild quest merit per result, and how much the leader's people (fixed at issue) changes it per point of warmth */
  guildQuestMerit: 10,
  leaderRacePerWarmth: 0.1,
  /** weight of the city's attitude to the guild in the guild's score with that city's Masters */
  cityAttitudeWeight: 0.5,

  // ---------- city events after a violation ----------
  /** FIXED: a city event stays open for 48 server hours */
  caseHours: 48,
  /** FIXED: a restriction needs a strict majority of all votes cast and at least this many votes for it */
  restrictionMinVotes: 3,
  /** FIXED: a restriction holds the hero in that city for up to 7 days */
  restrictionHours: 7 * 24,
  /** closed cases kept in the world row */
  keepClosedCases: 30,

  // ---------- markets ----------
  /** FIXED (the 48 starting pairs): a pair with no community and no treaty is black when Masters with attitude −2 to
   *  that people hold at least this share of the city's Masters' weight */
  startBlackShare: 0.6,
  /** explicit starting treaties of open access (city id -> peoples); none are in the game data */
  startingTreaties: {} as Record<number, string[]>,
  /** FIXED: black market buying dearer, selling cheaper (fractions of the local base price) */
  blackMarketBuy: 0.03,
  blackMarketSell: 0.03,
  /** reputation through a middleman can soften the black market a little: per point of city score, up to the max */
  middlemanPerPoint: 0.0005,
  middlemanMax: 0.02,
  /** FIXED: total correction from access and reputation is capped at 5% both ways */
  priceCap: 0.05,

  // ---------- supply ----------
  /** FIXED: self-sufficiency needs city level >= 4, local production covering needs this many game hours in a row,
   *  and a goods reserve covering this many more hours */
  selfSufficientMinSize: 4,
  selfSufficientHours: 48,
  selfSufficientReserveHours: 48,
  /** the reserve fills up to this many hours of needs; it is kept apart from the stock for growth and from the tax */
  reserveCapHours: 48,
  /** share of a goods surplus that goes to the reserve while it is below its cap (the rest goes to growth) */
  reserveFillShare: 0.5,
  /** goods a successful supply quest delivers to the reserve when the cause is not a route */
  deliveredGoods: 600,
  /** log of changes with their source, entries kept */
  keepLog: 300,
};

export type RaceRulesConfig = typeof RACE_RULES_CONFIG;
