import type { RuleOverride, RuleSet, SportId } from "./types.ts";

/**
 * Starter rule templates derived from published official rulebooks.
 * Every template is marked as a starter template that organisers MUST confirm
 * before publishing. Organisers may override any field; overrides are recorded
 * and displayed publicly.
 */
export const STARTER_RULE_TEMPLATES: Record<SportId, RuleSet> = {
  kabaddi: {
    id: "tpl-kabaddi-akfi",
    sport: "kabaddi",
    name: "Kabaddi — Standard Style (AKFI/IKF)",
    tamilName: "கபடி — நிலையான முறை (AKFI/IKF)",
    scoringModel: "points_kabaddi",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "Amateur Kabaddi Federation of India (AKFI) & International Kabaddi Federation (IKF) Official Playing Rules (Standard Style). Confirm halves duration for women/junior categories.",
    sourceDate: "2024-01",
    structure: {
      periodType: "halves",
      periods: 2,
      periodDurationMinutes: 20,
      intervalMinutes: 5,
      raidClockSeconds: 30,
    },
    points: {
      win: 2,
      draw: 1,
      loss: 0,
      bonusCloseLoss: 0,
      closeLossMargin: 7,
    },
    walkover: { homeScore: 10, awayScore: 0, winnerPoints: 2, loserPoints: 0 },
    overtime: {
      method: "golden_raid_shootout",
      description: "5-raid shootout per team; if still tied, golden raid (toss decides first raider).",
    },
    tieBreakOrder: ["points", "head_to_head", "score_diff_per_match", "goal_difference", "goals_scored", "fair_play", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 7,
      minToStart: 7,
      minSquad: 7,
      maxSquad: 12,
      maxSubstitutions: 5,
      mandatoryRoles: [],
      genderRequirement: "men",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { green: 1, yellow: 3, secondYellowRed: 5, directRed: 7 },
    },
    sanityLimits: { maxScorePerPeriod: 60, maxTotalScore: 120, maxCardsPerMatch: 14 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  kho_kho: {
    id: "tpl-khokho-kkfi",
    sport: "kho_kho",
    name: "Kho-Kho — Classic Format (KKFI)",
    tamilName: "கோ-கோ — பாரம்பரிய முறை (KKFI)",
    scoringModel: "points_khokho",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "Kho-Kho Federation of India (KKFI) Rules & Regulations (2 innings, 2 turns of 9 min each for seniors; 7 min for juniors).",
    sourceDate: "2024-01",
    structure: {
      periodType: "innings",
      periods: 2,
      periodDurationMinutes: 18,
      intervalMinutes: 6,
    },
    points: { win: 2, draw: 1, loss: 0 },
    walkover: { homeScore: 9, awayScore: 0, winnerPoints: 2, loserPoints: 0 },
    overtime: {
      method: "extra_time_penalties",
      description: "Additional inning; if still tied, Minimum Chase (time to score 1st point) decides winner.",
    },
    tieBreakOrder: ["points", "head_to_head", "goal_difference", "goals_scored", "fair_play", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 9,
      minToStart: 9,
      minSquad: 9,
      maxSquad: 12,
      maxSubstitutions: 3,
      mandatoryRoles: [],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 3, secondYellowRed: 5, directRed: 7 },
    },
    sanityLimits: { maxScorePerPeriod: 50, maxTotalScore: 100, maxCardsPerMatch: 12 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  volleyball: {
    id: "tpl-volleyball-fivb",
    sport: "volleyball",
    name: "Volleyball — Best of 5 (FIVB)",
    tamilName: "கைப்பந்து — 5-ல் 3 செட் (FIVB)",
    scoringModel: "sets",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "FIVB Official Volleyball Rules 2025–2028 (3-2-1-0 match point system, sets to 25 / 5th to 15, min 2-point lead, set ratio then point ratio tie-break).",
    sourceDate: "2025-01",
    structure: {
      periodType: "sets",
      periods: 5,
      periodDurationMinutes: 25,
      intervalMinutes: 3,
      targetPoints: 25,
      decidingPeriodTarget: 15,
      minLeadPoints: 2,
    },
    points: {
      win: 3,
      draw: 0,
      loss: 0,
      setWin30or31: 3,
      setWin32: 2,
      setLoss23: 1,
      setLoss03or13: 0,
      forfeitLoss: 0,
    },
    walkover: {
      homeScore: 3,
      awayScore: 0,
      winnerPoints: 3,
      loserPoints: 0,
      defaultSetScore: [[25, 0], [25, 0], [25, 0]],
    },
    overtime: { method: "none", description: "Deciding set continues until 2-point lead is achieved." },
    tieBreakOrder: ["matches_won", "points", "set_ratio", "point_ratio", "head_to_head", "draw_of_lots"],
    useMiniLeagueForHeadToHead: false,
    roster: {
      onField: 6,
      minToStart: 6,
      minSquad: 6,
      maxSquad: 14,
      maxSubstitutions: 6,
      mandatoryRoles: [],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 },
    },
    sanityLimits: { maxScorePerPeriod: 60, maxTotalScore: 250, maxCardsPerMatch: 12 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  throwball: {
    id: "tpl-throwball-tfi",
    sport: "throwball",
    name: "Throwball — Best of 3 (TFI)",
    tamilName: "எறிபந்து — 3-ல் 2 செட் (TFI)",
    scoringModel: "sets",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "Throwball Federation of India (TFI) / International Throwball Federation Rules (best of 3 sets to 25 points, 7 players on court, 5 substitutes).",
    sourceDate: "2024-01",
    structure: {
      periodType: "sets",
      periods: 3,
      periodDurationMinutes: 20,
      intervalMinutes: 3,
      targetPoints: 25,
      decidingPeriodTarget: 25,
      minLeadPoints: 2,
      capPoints: 27,
    },
    points: { win: 2, draw: 0, loss: 0 },
    walkover: {
      homeScore: 2,
      awayScore: 0,
      winnerPoints: 2,
      loserPoints: 0,
      defaultSetScore: [[25, 0], [25, 0]],
    },
    overtime: { method: "none", description: "Sets played to 25 with 2-point lead (optional cap 27)." },
    tieBreakOrder: ["points", "set_ratio", "point_ratio", "head_to_head", "draw_of_lots"],
    useMiniLeagueForHeadToHead: false,
    roster: {
      onField: 7,
      minToStart: 7,
      minSquad: 7,
      maxSquad: 12,
      maxSubstitutions: 5,
      mandatoryRoles: [],
      genderRequirement: "women",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 },
    },
    sanityLimits: { maxScorePerPeriod: 40, maxTotalScore: 120, maxCardsPerMatch: 10 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  football: {
    id: "tpl-football-ifab",
    sport: "football",
    name: "Football — 11-a-side (IFAB)",
    tamilName: "கால்பந்து — 11 வீரர்கள் (IFAB)",
    scoringModel: "goals",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "IFAB Laws of the Game (2024/25) & standard league classification (3-1-0 points). Adjust half duration for youth or 7-a-side local events.",
    sourceDate: "2024-07",
    structure: {
      periodType: "halves",
      periods: 2,
      periodDurationMinutes: 45,
      intervalMinutes: 15,
    },
    points: { win: 3, draw: 1, loss: 0, forfeitLoss: 0 },
    walkover: { homeScore: 3, awayScore: 0, winnerPoints: 3, loserPoints: 0 },
    overtime: {
      method: "extra_time_penalties",
      durationMinutes: 30,
      description: "Two 15-minute extra time halves, followed by kicks from the penalty mark (best of 5, then sudden death).",
    },
    tieBreakOrder: ["points", "goal_difference", "goals_scored", "head_to_head", "fair_play", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 11,
      minToStart: 7,
      minSquad: 11,
      maxSquad: 22,
      maxSubstitutions: 5,
      mandatoryRoles: ["goalkeeper"],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 4 },
    },
    sanityLimits: { maxScorePerPeriod: 20, maxTotalScore: 35, maxCardsPerMatch: 20 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  hockey: {
    id: "tpl-hockey-fih",
    sport: "hockey",
    name: "Field Hockey — 4 Quarters (FIH)",
    tamilName: "ஹாக்கி — 4 கால்பாகம் (FIH)",
    scoringModel: "goals",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "International Hockey Federation (FIH) Rules of Hockey (4×15 min quarters, green/yellow/red cards, 3-1-0 points, shootout for knockouts).",
    sourceDate: "2024-01",
    structure: {
      periodType: "quarters",
      periods: 4,
      periodDurationMinutes: 15,
      intervalMinutes: 2,
    },
    points: { win: 3, draw: 1, loss: 0 },
    walkover: { homeScore: 5, awayScore: 0, winnerPoints: 3, loserPoints: 0 },
    overtime: {
      method: "shootout",
      description: "Best-of-5 8-second shoot-out competition, then sudden death.",
    },
    tieBreakOrder: ["points", "matches_won", "goal_difference", "goals_scored", "head_to_head", "fair_play", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 11,
      minToStart: 7,
      minSquad: 11,
      maxSquad: 18,
      maxSubstitutions: null,
      mandatoryRoles: ["goalkeeper"],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { green: 1, yellow: 3, secondYellowRed: 5, directRed: 7 },
    },
    sanityLimits: { maxScorePerPeriod: 15, maxTotalScore: 30, maxCardsPerMatch: 20 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  basketball: {
    id: "tpl-basketball-fiba",
    sport: "basketball",
    name: "Basketball — 4 Quarters (FIBA)",
    tamilName: "கூடைப்பந்து — 4 கால்பாகம் (FIBA)",
    scoringModel: "points_basketball",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "FIBA Official Basketball Rules (4×10 min quarters, 2 pts win / 1 pt loss / 0 pt forfeit, mini-league H2H tie-break).",
    sourceDate: "2024-10",
    structure: {
      periodType: "quarters",
      periods: 4,
      periodDurationMinutes: 10,
      intervalMinutes: 2,
    },
    points: { win: 2, draw: 0, loss: 1, forfeitLoss: 0 },
    walkover: { homeScore: 20, awayScore: 0, winnerPoints: 2, loserPoints: 0 },
    overtime: {
      method: "overtime_periods",
      durationMinutes: 5,
      description: "5-minute overtime periods until a winner is decided.",
    },
    tieBreakOrder: ["points", "head_to_head", "head_to_head_diff", "head_to_head_scored", "goal_difference", "goals_scored", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 5,
      minToStart: 5,
      minSquad: 5,
      maxSquad: 12,
      maxSubstitutions: null,
      mandatoryRoles: [],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 2, secondYellowRed: 4, directRed: 6 },
    },
    sanityLimits: { maxScorePerPeriod: 60, maxTotalScore: 200, maxCardsPerMatch: 25 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  badminton: {
    id: "tpl-badminton-bwf",
    sport: "badminton",
    name: "Badminton — Best of 3 (BWF)",
    tamilName: "பூப்பந்து — 3-ல் 2 கேம் (BWF)",
    scoringModel: "sets",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "BWF Laws of Badminton (rally point to 21, 2-point lead, cap at 30). Team/group tie-breaks follow BWF GCR.",
    sourceDate: "2024-05",
    structure: {
      periodType: "sets",
      periods: 3,
      periodDurationMinutes: 20,
      intervalMinutes: 2,
      targetPoints: 21,
      decidingPeriodTarget: 21,
      minLeadPoints: 2,
      capPoints: 30,
    },
    points: { win: 1, draw: 0, loss: 0 },
    walkover: {
      homeScore: 2,
      awayScore: 0,
      winnerPoints: 1,
      loserPoints: 0,
      defaultSetScore: [[21, 0], [21, 0]],
    },
    overtime: { method: "none", description: "Deuce capped at 30 (29–29 sudden death)." },
    tieBreakOrder: ["matches_won", "head_to_head", "game_difference", "goal_difference", "draw_of_lots"],
    useMiniLeagueForHeadToHead: false,
    roster: {
      onField: 1,
      minToStart: 1,
      minSquad: 1,
      maxSquad: 4,
      maxSubstitutions: 0,
      mandatoryRoles: [],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 },
    },
    sanityLimits: { maxScorePerPeriod: 30, maxTotalScore: 90, maxCardsPerMatch: 6 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  table_tennis: {
    id: "tpl-tt-ittf",
    sport: "table_tennis",
    name: "Table Tennis — Best of 5 (ITTF)",
    tamilName: "மேசைப்பந்து — 5-ல் 3 கேம் (ITTF)",
    scoringModel: "sets",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "ITTF Statutes / Laws of Table Tennis (games to 11, serve rotates every 2 points, every point in deuce, 2-1-0 classification).",
    sourceDate: "2024-01",
    structure: {
      periodType: "sets",
      periods: 5,
      periodDurationMinutes: 10,
      intervalMinutes: 1,
      targetPoints: 11,
      decidingPeriodTarget: 11,
      minLeadPoints: 2,
      serveRotateEvery: 2,
    },
    points: { win: 2, draw: 0, loss: 1, forfeitLoss: 0 },
    walkover: {
      homeScore: 3,
      awayScore: 0,
      winnerPoints: 2,
      loserPoints: 0,
      defaultSetScore: [[11, 0], [11, 0], [11, 0]],
    },
    overtime: { method: "none", description: "Deuce continues until 2-point lead." },
    tieBreakOrder: ["points", "head_to_head", "match_ratio", "set_ratio", "point_ratio", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 1,
      minToStart: 1,
      minSquad: 1,
      maxSquad: 4,
      maxSubstitutions: 0,
      mandatoryRoles: [],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 },
    },
    sanityLimits: { maxScorePerPeriod: 40, maxTotalScore: 150, maxCardsPerMatch: 6 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  carrom: {
    id: "tpl-carrom-aicf",
    sport: "carrom",
    name: "Carrom — 25 Points / 8 Boards (AICF/ICF)",
    tamilName: "கேரம் — 25 புள்ளிகள் / 8 போர்டு (AICF/ICF)",
    scoringModel: "boards",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "All India Carrom Federation (AICF) / International Carrom Federation (ICF) Laws of Carrom (first to 25 pts or after 8 boards; Queen 3 pts if covered and score < 22).",
    sourceDate: "2024-01",
    structure: {
      periodType: "boards",
      periods: 8,
      periodDurationMinutes: 8,
      intervalMinutes: 1,
      targetPoints: 25,
      maxBoards: 8,
    },
    points: { win: 2, draw: 1, loss: 0 },
    walkover: { homeScore: 25, awayScore: 0, winnerPoints: 2, loserPoints: 0 },
    overtime: { method: "extra_time_penalties", description: "If tied after 8 boards, play 1 extra board (toss decides break)." },
    tieBreakOrder: ["points", "head_to_head", "goal_difference", "goals_scored", "draw_of_lots"],
    useMiniLeagueForHeadToHead: true,
    roster: {
      onField: 1,
      minToStart: 1,
      minSquad: 1,
      maxSquad: 2,
      maxSubstitutions: 0,
      mandatoryRoles: [],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 },
    },
    sanityLimits: { maxScorePerPeriod: 12, maxTotalScore: 40, maxCardsPerMatch: 4 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  cricket: {
    id: "tpl-cricket-simple",
    sport: "cricket",
    name: "Cricket — Simple Limited Overs (MCC/ICC)",
    tamilName: "கிரிக்கெட் — எளிய ஓவர் முறை (MCC/ICC)",
    scoringModel: "innings",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "MCC Laws of Cricket & ICC Standard Limited-Overs Playing Conditions (NRR uses full quota overs if a team is bowled out). Default 20 overs; customise for 10/12/16-over local tournaments.",
    sourceDate: "2024-10",
    structure: {
      periodType: "innings",
      periods: 2,
      periodDurationMinutes: 85,
      intervalMinutes: 15,
      maxOvers: 20,
    },
    points: { win: 2, draw: 1, tie: 1, noResult: 1, loss: 0 },
    walkover: { homeScore: 1, awayScore: 0, winnerPoints: 2, loserPoints: 0, defaultOvers: 20 },
    overtime: { method: "super_over", description: "One-over eliminator (Super Over) for tied knockout matches." },
    tieBreakOrder: ["points", "matches_won", "net_run_rate", "head_to_head", "fair_play", "draw_of_lots"],
    useMiniLeagueForHeadToHead: false,
    roster: {
      onField: 11,
      minToStart: 7,
      minSquad: 11,
      maxSquad: 16,
      maxSubstitutions: 0,
      mandatoryRoles: ["wicketkeeper"],
      genderRequirement: "open",
      allowMultiTeamPlayer: false,
    },
    discipline: {
      yellowCardLimitForSuspension: 2,
      redCardSuspensionMatches: 1,
      fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 },
    },
    sanityLimits: { maxScorePerPeriod: 400, maxTotalScore: 800, maxCardsPerMatch: 10, maxWickets: 10, maxOvers: 50 },
    confirmationRequirements: { scorer: true, homeCaptain: true, awayCaptain: true, organiser: false },
  },

  athletics: {
    id: "tpl-athletics-wa",
    sport: "athletics",
    name: "Athletics — Timed Heats & Finals (WA)",
    tamilName: "தடகளம் — நேர அளவீடு (WA)",
    scoringModel: "timed",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "World Athletics Competition & Technical Rules (heats, lanes, hand/electronic timing, top-N & fastest-losers qualification).",
    sourceDate: "2024-01",
    structure: { periodType: "heats", periods: 1, periodDurationMinutes: 15, intervalMinutes: 5 },
    points: { win: 5, draw: 3, loss: 1 },
    walkover: { homeScore: 0, awayScore: 0, winnerPoints: 0, loserPoints: 0 },
    overtime: { method: "none", description: "Ties broken to thousandths of a second or dead-heat recorded." },
    tieBreakOrder: ["points", "draw_of_lots"],
    useMiniLeagueForHeadToHead: false,
    roster: { onField: 1, minToStart: 1, minSquad: 1, maxSquad: 1, maxSubstitutions: 0, mandatoryRoles: [], genderRequirement: "open", allowMultiTeamPlayer: true },
    discipline: { yellowCardLimitForSuspension: 2, redCardSuspensionMatches: 1, fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 } },
    sanityLimits: { maxScorePerPeriod: 100000, maxTotalScore: 100000, maxCardsPerMatch: 4 },
    confirmationRequirements: { scorer: true, homeCaptain: false, awayCaptain: false, organiser: true },
  },

  swimming: {
    id: "tpl-swimming-waq",
    sport: "swimming",
    name: "Swimming — Timed Heats & Finals (World Aquatics)",
    tamilName: "நீச்சல் — நேர அளவீடு (World Aquatics)",
    scoringModel: "timed",
    isStarterTemplate: true,
    requiresOrganiserConfirmation: true,
    confirmedByOrganiser: false,
    sourceNote: "World Aquatics Competition Regulations (timed finals/heats, lane assignments, false-start rule).",
    sourceDate: "2024-01",
    structure: { periodType: "heats", periods: 1, periodDurationMinutes: 10, intervalMinutes: 3 },
    points: { win: 5, draw: 3, loss: 1 },
    walkover: { homeScore: 0, awayScore: 0, winnerPoints: 0, loserPoints: 0 },
    overtime: { method: "none", description: "Swim-off only if tied for last qualifying place in a final." },
    tieBreakOrder: ["points", "draw_of_lots"],
    useMiniLeagueForHeadToHead: false,
    roster: { onField: 1, minToStart: 1, minSquad: 1, maxSquad: 1, maxSubstitutions: 0, mandatoryRoles: [], genderRequirement: "open", allowMultiTeamPlayer: true },
    discipline: { yellowCardLimitForSuspension: 2, redCardSuspensionMatches: 1, fairPlayWeights: { yellow: 1, secondYellowRed: 3, directRed: 5 } },
    sanityLimits: { maxScorePerPeriod: 100000, maxTotalScore: 100000, maxCardsPerMatch: 4 },
    confirmationRequirements: { scorer: true, homeCaptain: false, awayCaptain: false, organiser: true },
  },
};

export function cloneRuleTemplate(sport: SportId): RuleSet {
  return structuredClone(STARTER_RULE_TEMPLATES[sport]);
}

export function validateRuleSet(rules: RuleSet): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!rules.name.trim()) errors.push("Rule set name is required.");
  if (!rules.sourceNote.trim()) errors.push("Source note (rulebook or competition regulation) is required.");
  if (rules.structure.periods < 1) errors.push("Periods must be at least 1.");
  if (rules.structure.periodDurationMinutes < 1) errors.push("Period duration must be at least 1 minute.");
  if (rules.points.win < rules.points.loss) errors.push("Win points cannot be less than loss points.");
  if (rules.points.draw > 0 && rules.points.draw < rules.points.loss) {
    errors.push("Draw points cannot be less than loss points when draws are enabled.");
  }
  if (rules.roster.onField < 1) errors.push("On-field players must be at least 1.");
  if (rules.roster.minToStart > rules.roster.onField) errors.push("minToStart cannot exceed onField.");
  if (rules.roster.minSquad > rules.roster.maxSquad) errors.push("minSquad cannot exceed maxSquad.");
  if (rules.roster.onField > rules.roster.maxSquad) errors.push("onField cannot exceed maxSquad.");
  if (rules.tieBreakOrder.length === 0) errors.push("At least one tie-break criterion is required.");
  if (rules.scoringModel === "sets" && (!rules.structure.targetPoints || rules.structure.targetPoints < 1)) {
    errors.push("Set-based sports require a positive targetPoints.");
  }
  if (rules.scoringModel === "innings" && rules.sport === "cricket" && (!rules.structure.maxOvers || rules.structure.maxOvers < 1)) {
    errors.push("Cricket requires a positive maxOvers value.");
  }
  return { valid: errors.length === 0, errors };
}

export function applyRuleOverride(
  rules: RuleSet,
  field: string,
  newValue: unknown,
  reason: string,
  overriddenBy: string,
): RuleSet {
  if (!reason.trim()) {
    throw new Error("A reason is required to override a rule.");
  }
  const updated = structuredClone(rules);
  const parts = field.split(".");
  let target: Record<string, unknown> = updated as unknown as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!(key in target) || typeof target[key] !== "object" || target[key] === null) {
      throw new Error(`Unknown rule field: ${field}`);
    }
    target = target[key] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  const originalValue = target[leaf];
  target[leaf] = newValue;
  const override: RuleOverride = {
    field,
    originalValue,
    newValue,
    reason,
    overriddenBy,
    overriddenAt: new Date().toISOString(),
  };
  updated.overrides = [...(updated.overrides ?? []), override];
  return updated;
}
