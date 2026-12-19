export type SportId =
  | "kabaddi"
  | "kho_kho"
  | "volleyball"
  | "throwball"
  | "football"
  | "hockey"
  | "basketball"
  | "badminton"
  | "table_tennis"
  | "carrom"
  | "cricket"
  | "athletics"
  | "swimming";

export type ScoringModel = "goals" | "points_kabaddi" | "points_basketball" | "points_khokho" | "sets" | "innings" | "boards" | "timed";

export type TournamentFormat =
  | "single_round_robin"
  | "double_round_robin"
  | "home_away"
  | "single_elimination"
  | "double_elimination"
  | "group_knockout"
  | "swiss"
  | "ladder"
  | "chained";

export type MatchStatus =
  | "scheduled"
  | "in_progress"
  | "half_time"
  | "provisional"
  | "confirmed"
  | "disputed"
  | "corrected"
  | "postponed"
  | "abandoned"
  | "walkover"
  | "forfeit"
  | "cancelled";

export type Role =
  | "super_admin"
  | "organiser"
  | "co_organiser"
  | "scorer"
  | "referee"
  | "team_manager"
  | "public_viewer";

export type TieBreakCriterion =
  | "points"
  | "matches_won"
  | "head_to_head"
  | "head_to_head_diff"
  | "head_to_head_scored"
  | "goal_difference"
  | "score_diff_per_match"
  | "goals_scored"
  | "set_ratio"
  | "point_ratio"
  | "game_difference"
  | "match_ratio"
  | "net_run_rate"
  | "fair_play"
  | "buchholz"
  | "draw_of_lots";

export type PublicNameDisplay = "full_name" | "first_initial" | "jersey_only";

export type GenderCategory = "men" | "women" | "mixed" | "open" | "boys" | "girls";

export interface RuleSet {
  id: string;
  sport: SportId;
  name: string;
  tamilName: string;
  scoringModel: ScoringModel;
  isStarterTemplate: boolean;
  requiresOrganiserConfirmation: boolean;
  confirmedByOrganiser: boolean;
  sourceNote: string;
  sourceDate: string;
  structure: {
    periodType: "halves" | "quarters" | "sets" | "innings" | "boards" | "heats";
    periods: number;
    periodDurationMinutes: number;
    intervalMinutes: number;
    decidingPeriodTarget?: number;
    targetPoints?: number;
    minLeadPoints?: number;
    capPoints?: number;
    maxOvers?: number;
    maxBoards?: number;
    raidClockSeconds?: number;
    serveRotateEvery?: number;
  };
  points: {
    win: number;
    draw: number;
    loss: number;
    tie?: number;
    noResult?: number;
    setWin30or31?: number;
    setWin32?: number;
    setLoss23?: number;
    setLoss03or13?: number;
    forfeitLoss?: number;
    bonusCloseLoss?: number;
    closeLossMargin?: number;
    bonusHighScore?: number;
    highScoreThreshold?: number;
    bonusSuperWin?: number;
  };
  walkover: {
    homeScore: number;
    awayScore: number;
    winnerPoints: number;
    loserPoints: number;
    defaultSetScore?: [number, number][];
    defaultOvers?: number;
  };
  overtime: {
    method: "extra_time_penalties" | "golden_raid_shootout" | "overtime_periods" | "shootout" | "super_over" | "none" | "replay";
    durationMinutes?: number;
    description: string;
  };
  tieBreakOrder: TieBreakCriterion[];
  useMiniLeagueForHeadToHead: boolean;
  roster: {
    onField: number;
    minToStart: number;
    minSquad: number;
    maxSquad: number;
    maxSubstitutions: number | null; // null = unlimited / rolling
    mandatoryRoles: string[];
    genderRequirement: GenderCategory;
    allowMultiTeamPlayer: boolean;
  };
  discipline: {
    yellowCardLimitForSuspension: number;
    redCardSuspensionMatches: number;
    fairPlayWeights: {
      yellow: number;
      secondYellowRed: number;
      directRed: number;
      green?: number;
    };
  };
  sanityLimits: {
    maxScorePerPeriod: number;
    maxTotalScore: number;
    maxCardsPerMatch: number;
    maxWickets?: number;
    maxOvers?: number;
  };
  confirmationRequirements: {
    scorer: boolean;
    homeCaptain: boolean;
    awayCaptain: boolean;
    organiser: boolean;
  };
  overrides?: RuleOverride[];
}

export interface RuleOverride {
  field: string;
  originalValue: unknown;
  newValue: unknown;
  reason: string;
  overriddenBy: string;
  overriddenAt: string;
}

export interface Team {
  id: string;
  tournamentId: string;
  name: string;
  tamilName?: string;
  shortName: string;
  institution?: string;
  region?: string;
  groupName?: string;
  division?: string;
  seed?: number;
  previousRank?: number;
  captainName?: string;
  managerName?: string;
  contactPhone?: string;
  contactEmail?: string;
  status: "pending" | "approved" | "waitlisted" | "rejected" | "withdrawn";
  feeStatus: "unpaid" | "partial" | "paid" | "waived";
  feeAmount?: number;
  feePaidAmount?: number;
  feeReceipt?: string;
  feeNotes?: string;
  blockedWindows?: TimeWindow[];
  createdAt: string;
}

export interface Player {
  id: string;
  teamId: string;
  tournamentId: string;
  fullName: string;
  tamilName?: string;
  jerseyNumber: number;
  role: string;
  category?: string;
  dateOfBirth?: string; // PRIVATE: never exposed on public endpoints
  isMinor: boolean;
  guardianName?: string;
  guardianConsentForName: boolean;
  guardianConsentForPhoto: boolean;
  guardianConsentAt?: string;
  publicDisplayMode: PublicNameDisplay;
  studentIdStatus: "not_required" | "pending" | "verified" | "rejected";
  institution?: string;
  suspendedMatchesRemaining: number;
  anonymized: boolean;
  createdAt: string;
}

export interface TimeWindow {
  date: string; // YYYY-MM-DD
  start: string; // HH:MM
  end: string; // HH:MM
  reason?: string;
}

export interface Venue {
  id: string;
  tournamentId?: string;
  name: string;
  tamilName?: string;
  courtName: string;
  hasLights: boolean;
  hasSeating: boolean;
  hasFirstAid: boolean;
  mapUrl?: string;
  address?: string;
  availability: TimeWindow[];
}

export interface Official {
  id: string;
  tournamentId?: string;
  name: string;
  tamilName?: string;
  role: "referee" | "umpire" | "scorer" | "volunteer";
  qualification?: string;
  institution?: string; // Conflict of interest check
  availability: TimeWindow[];
  blockedWindows: TimeWindow[];
  evaluationNotes?: string;
}

export interface MatchSetScore {
  home: number;
  away: number;
}

export interface CricketInningsSummary {
  runs: number;
  wickets: number;
  oversFaced: number; // decimal notation converted carefully via balls
  ballsFaced: number;
  allOut: boolean;
  quotaOvers: number;
  extras?: {
    wide: number;
    noBall: number;
    bye: number;
    legBye: number;
  };
}

export interface MatchResultSummary {
  homeScore: number;
  awayScore: number;
  sets?: MatchSetScore[];
  homeInnings?: CricketInningsSummary;
  awayInnings?: CricketInningsSummary;
  homeCards?: { green: number; yellow: number; secondYellowRed: number; directRed: number };
  awayCards?: { green: number; yellow: number; secondYellowRed: number; directRed: number };
  penalties?: { home: number; away: number };
  winnerId?: string | null; // null = draw/tie
  isWalkover?: boolean;
  isForfeit?: boolean;
  isAbandoned?: boolean;
  noResult?: boolean;
  note?: string;
}

export interface Match {
  id: string;
  tournamentId: string;
  stageId: string;
  stageType: "group" | "league" | "knockout" | "swiss" | "third_place" | "final" | "heat";
  groupName?: string;
  round: number;
  matchNumber: number;
  bracketSlot?: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homePlaceholder?: string; // e.g. "Winner A1", "1st Group A"
  awayPlaceholder?: string;
  nextMatchId?: string;
  nextMatchSlot?: "home" | "away";
  loserNextMatchId?: string;
  loserNextMatchSlot?: "home" | "away";
  venueId?: string;
  officialIds?: string[];
  scheduledDate?: string; // YYYY-MM-DD
  scheduledStart?: string; // HH:MM
  scheduledEnd?: string; // HH:MM
  isLocked?: boolean;
  isPreferredSlot?: boolean;
  status: MatchStatus;
  result?: MatchResultSummary;
  confirmations?: {
    scorer?: { by: string; at: string; deviceId?: string };
    homeCaptain?: { by: string; at: string; method: "pin" | "link" | "in_person" };
    awayCaptain?: { by: string; at: string; method: "pin" | "link" | "in_person" };
    organiser?: { by: string; at: string };
  };
  revision: number;
  completedAt?: string;
  createdAt: string;
}

export interface ScoringEvent {
  eventId: string; // Globally unique ID (UUID / ULID) for idempotent offline sync
  matchId: string;
  seq: number; // Monotonic sequence number per device/match
  deviceId: string;
  actorId: string;
  actorRole: Role;
  type: string;
  teamId?: string;
  playerId?: string;
  period: number;
  clockSeconds?: number;
  value?: number;
  meta?: Record<string, unknown>;
  recordedAt: string; // Device ISO timestamp
  receivedAt?: string; // Server ISO timestamp
  undoneByEventId?: string;
  isCorrection?: boolean;
  correctionReason?: string;
}

export interface StandingRow {
  rank: number;
  teamId: string;
  teamName: string;
  tamilName?: string;
  groupName?: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  walkoversWon: number;
  walkoversLost: number;
  abandoned: number;
  scoredFor: number;
  scoredAgainst: number;
  diff: number;
  scoreDiffPerMatch: number;
  setsWon: number;
  setsLost: number;
  setRatio: number;
  pointRatio: number;
  netRunRate: number;
  fairPlayPoints: number;
  buchholz: number;
  bonusPoints: number;
  points: number;
  explanation: string;
  explanationTamil: string;
  tieBreakSteps: { criterion: TieBreakCriterion; value: number | string; appliedMiniLeague: boolean }[];
}

export interface AuditEntry {
  id: string;
  seq: number;
  tournamentId: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: string;
  actorRole: Role;
  deviceId?: string;
  reason?: string;
  payloadJson: string;
  prevHash: string;
  hash: string;
  createdAt: string;
}

export interface AnomalyFlag {
  id: string;
  matchId: string;
  tournamentId: string;
  type: "late_edits" | "unusual_account" | "impossible_score" | "rapid_reversals" | "excessive_cards";
  severity: "info" | "warning" | "high";
  summary: string;
  evidence: Record<string, unknown>;
  humanReviewStatus: "open" | "dismissed" | "escalated";
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
}

export interface Tournament {
  id: string;
  festivalId?: string;
  seasonId?: string;
  name: string;
  tamilName?: string;
  slug: string;
  sport: SportId;
  format: TournamentFormat;
  genderCategory: GenderCategory;
  ageCategory: string;
  ageReferenceDate?: string;
  minBirthYear?: number;
  maxBirthYear?: number;
  isMinorTournament: boolean;
  rules: RuleSet;
  status: "draft" | "registration" | "active" | "completed" | "archived";
  isLocked: boolean;
  startDate: string;
  endDate: string;
  upiId?: string;
  entryFeeAmount?: number;
  retentionDays: number;
  protestWindowMinutes: number;
  publicDisplayDefault: PublicNameDisplay;
  registrationOpen: boolean;
  registrationToken?: string;
  registrationExpiresAt?: string;
  sponsors?: { name: string; logoUrl?: string; url?: string }[];
  createdAt: string;
}
