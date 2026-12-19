import type { CricketInningsSummary, MatchResultSummary, MatchSetScore, RuleSet, ScoringEvent } from "./types.ts";

export interface DerivedMatchState {
  homeScore: number;
  awayScore: number;
  currentPeriod: number;
  sets: MatchSetScore[];
  currentSetIndex: number;
  setPointStatus: "normal" | "deuce" | "game_point_home" | "game_point_away" | "match_point_home" | "match_point_away";
  servingSide: "home" | "away";
  emptyRaidStreak: { home: number; away: number };
  homeCards: { green: number; yellow: number; secondYellowRed: number; directRed: number };
  awayCards: { green: number; yellow: number; secondYellowRed: number; directRed: number };
  homeInnings: CricketInningsSummary;
  awayInnings: CricketInningsSummary;
  battingSide: "home" | "away";
  targetRuns: number | null;
  matchComplete: boolean;
  winnerSide: "home" | "away" | "draw" | null;
  boardCount: number;
  activeEvents: ScoringEvent[];
  playerStats: Record<string, { goals: number; assists: number; raidPoints: number; tacklePoints: number; bonusPoints: number; runs: number; wickets: number; yellowCards: number; redCards: number; points: number }>;
  timedResults: { participantId: string; teamId?: string; timeMs: number; lane?: number; dq?: boolean; place?: number; qualified?: boolean }[];
}

function emptyPlayerStat() {
  return { goals: 0, assists: 0, raidPoints: 0, tacklePoints: 0, bonusPoints: 0, runs: 0, wickets: 0, yellowCards: 0, redCards: 0, points: 0 };
}

function ballsToOversDecimal(balls: number): number {
  return Math.floor(balls / 6) + (balls % 6) / 10;
}

/**
 * Filter out events that were undone by a later `undo` event.
 * Keeps the complete immutable event log intact.
 */
export function resolveActiveEvents(events: ScoringEvent[]): ScoringEvent[] {
  const sorted = [...events].sort((a, b) =>
    a.recordedAt.localeCompare(b.recordedAt) || a.deviceId.localeCompare(b.deviceId) || a.seq - b.seq,
  );
  const undoneIds = new Set<string>();
  for (const e of sorted) {
    if (e.undoneByEventId) undoneIds.add(e.eventId);
    if (e.type === "undo" && typeof e.meta?.targetEventId === "string") {
      undoneIds.add(e.meta.targetEventId);
    }
  }
  return sorted.filter((e) => e.type !== "undo" && !undoneIds.has(e.eventId));
}

function checkSetWon(home: number, away: number, target: number, minLead: number, cap?: number): "home" | "away" | null {
  if (cap && home >= cap && home > away) return "home";
  if (cap && away >= cap && away > home) return "away";
  if (home >= target && home - away >= minLead) return "home";
  if (away >= target && away - home >= minLead) return "away";
  return null;
}

/**
 * Event-sourced scoring state machine covering all sport models in Vilaiyattu.
 */
export function reduceScoringEvents(
  events: ScoringEvent[],
  rules: RuleSet,
  homeTeamId: string,
  awayTeamId: string,
): DerivedMatchState {
  const activeEvents = resolveActiveEvents(events);
  const quotaOvers = rules.structure.maxOvers ?? 20;

  const state: DerivedMatchState = {
    homeScore: 0,
    awayScore: 0,
    currentPeriod: 1,
    sets: rules.scoringModel === "sets" ? [{ home: 0, away: 0 }] : [],
    currentSetIndex: 0,
    setPointStatus: "normal",
    servingSide: "home",
    emptyRaidStreak: { home: 0, away: 0 },
    homeCards: { green: 0, yellow: 0, secondYellowRed: 0, directRed: 0 },
    awayCards: { green: 0, yellow: 0, secondYellowRed: 0, directRed: 0 },
    homeInnings: { runs: 0, wickets: 0, oversFaced: 0, ballsFaced: 0, allOut: false, quotaOvers, extras: { wide: 0, noBall: 0, bye: 0, legBye: 0 } },
    awayInnings: { runs: 0, wickets: 0, oversFaced: 0, ballsFaced: 0, allOut: false, quotaOvers, extras: { wide: 0, noBall: 0, bye: 0, legBye: 0 } },
    battingSide: "home",
    targetRuns: null,
    matchComplete: false,
    winnerSide: null,
    boardCount: 0,
    activeEvents,
    playerStats: {},
    timedResults: [],
  };

  const setsNeededToWin = Math.floor(rules.structure.periods / 2) + 1;
  let totalPointsInCurrentSet = 0;

  function ensurePlayer(pid?: string) {
    if (!pid) return null;
    if (!state.playerStats[pid]) state.playerStats[pid] = emptyPlayerStat();
    return state.playerStats[pid];
  }

  for (const ev of activeEvents) {
    const side: "home" | "away" | null =
      ev.teamId === homeTeamId ? "home" : ev.teamId === awayTeamId ? "away" : null;
    const val = ev.value ?? 1;
    const pStat = ensurePlayer(ev.playerId);

    // Common period/card events
    if (ev.type === "period_start" || ev.type === "period_end") {
      if (ev.period >= 1) state.currentPeriod = ev.period;
      continue;
    }
    if (ev.type === "match_end") {
      state.matchComplete = true;
      continue;
    }
    if (ev.type === "toss" && ev.meta?.firstBatting === "away") {
      state.battingSide = "away";
      continue;
    }
    if (ev.type === "toss" && ev.meta?.firstServer === "away") {
      state.servingSide = "away";
      continue;
    }
    if (side && (ev.type === "green_card" || ev.type === "yellow_card" || ev.type === "second_yellow_red" || ev.type === "red_card")) {
      const cards = side === "home" ? state.homeCards : state.awayCards;
      if (ev.type === "green_card") cards.green++;
      if (ev.type === "yellow_card") {
        cards.yellow++;
        if (pStat) pStat.yellowCards++;
      }
      if (ev.type === "second_yellow_red") {
        cards.secondYellowRed++;
        if (pStat) pStat.redCards++;
      }
      if (ev.type === "red_card") {
        cards.directRed++;
        if (pStat) pStat.redCards++;
      }
      continue;
    }

    // Sport-model-specific reducers
    if (rules.scoringModel === "goals") {
      if (ev.type === "goal" && side) {
        if (side === "home") state.homeScore += val;
        else state.awayScore += val;
        if (pStat) {
          pStat.goals += val;
          pStat.points += val;
        }
        if (typeof ev.meta?.assistPlayerId === "string") {
          const ap = ensurePlayer(ev.meta.assistPlayerId);
          if (ap) ap.assists += 1;
        }
      } else if (ev.type === "own_goal" && side) {
        // Own goal credits the opposing team
        if (side === "home") state.awayScore += val;
        else state.homeScore += val;
      } else if (ev.type === "assist" && pStat) {
        pStat.assists += val;
      }
    } else if (rules.scoringModel === "points_kabaddi") {
      if (side) {
        if (ev.type === "empty_raid") {
          state.emptyRaidStreak[side]++;
        } else if (["raid_point", "bonus_point", "super_raid", "tackle_point", "super_tackle", "all_out", "technical_point"].includes(ev.type)) {
          const pts = ev.type === "all_out" || ev.type === "super_tackle" ? (ev.value ?? 2) : val;
          if (side === "home") state.homeScore += pts;
          else state.awayScore += pts;
          if (ev.type !== "bonus_point" && ev.type !== "tackle_point" && ev.type !== "super_tackle") {
            state.emptyRaidStreak[side] = 0;
          }
          if (pStat) {
            pStat.points += pts;
            if (ev.type === "raid_point" || ev.type === "super_raid") pStat.raidPoints += pts;
            if (ev.type === "bonus_point") pStat.bonusPoints += pts;
            if (ev.type === "tackle_point" || ev.type === "super_tackle") pStat.tacklePoints += pts;
          }
        }
      }
    } else if (rules.scoringModel === "points_basketball" || rules.scoringModel === "points_khokho") {
      if (side && ["point", "ft", "fg2", "fg3", "out"].includes(ev.type)) {
        const pts = ev.type === "fg3" ? 3 : ev.type === "fg2" ? 2 : val;
        if (side === "home") state.homeScore += pts;
        else state.awayScore += pts;
        if (pStat) pStat.points += pts;
      }
    } else if (rules.scoringModel === "sets") {
      if (ev.type === "point" && side && !state.matchComplete) {
        const curSet = state.sets[state.currentSetIndex];
        if (side === "home") curSet.home += val;
        else curSet.away += val;
        totalPointsInCurrentSet += val;
        if (pStat) pStat.points += val;

        const isDeciding = state.currentSetIndex === rules.structure.periods - 1;
        const target = isDeciding
          ? (rules.structure.decidingPeriodTarget ?? rules.structure.targetPoints ?? 25)
          : (rules.structure.targetPoints ?? 25);
        const minLead = rules.structure.minLeadPoints ?? 2;
        const cap = rules.structure.capPoints;

        // Serve rotation (table tennis: every 2 points, every point at deuce)
        if (rules.structure.serveRotateEvery) {
          const inDeuce = curSet.home >= target - 1 && curSet.away >= target - 1;
          if (inDeuce || totalPointsInCurrentSet % rules.structure.serveRotateEvery === 0) {
            state.servingSide = state.servingSide === "home" ? "away" : "home";
          }
        } else {
          // Rally-point sports: winner of rally serves
          state.servingSide = side;
        }

        const setWinner = checkSetWon(curSet.home, curSet.away, target, minLead, cap);
        if (setWinner) {
          if (setWinner === "home") state.homeScore++;
          else state.awayScore++;
          if (state.homeScore >= setsNeededToWin || state.awayScore >= setsNeededToWin) {
            state.matchComplete = true;
            state.winnerSide = state.homeScore > state.awayScore ? "home" : "away";
            state.setPointStatus = "normal";
          } else {
            state.currentSetIndex++;
            state.currentPeriod = state.currentSetIndex + 1;
            state.sets.push({ home: 0, away: 0 });
            totalPointsInCurrentSet = 0;
            state.setPointStatus = "normal";
          }
        } else {
          // Compute deuce / game point / match point indicator
          const homeCanWin = checkSetWon(curSet.home + 1, curSet.away, target, minLead, cap) === "home";
          const awayCanWin = checkSetWon(curSet.home, curSet.away + 1, target, minLead, cap) === "away";
          if (curSet.home >= target - 1 && curSet.away >= target - 1 && curSet.home === curSet.away) {
            state.setPointStatus = "deuce";
          } else if (homeCanWin) {
            state.setPointStatus = state.homeScore + 1 >= setsNeededToWin ? "match_point_home" : "game_point_home";
          } else if (awayCanWin) {
            state.setPointStatus = state.awayScore + 1 >= setsNeededToWin ? "match_point_away" : "game_point_away";
          } else {
            state.setPointStatus = "normal";
          }
        }
      }
    } else if (rules.scoringModel === "boards") {
      // Carrom: first to 25 or max 8 boards; Queen (+3) only counts if player score < 22
      if (side && ev.type === "board_score") {
        if (side === "home") state.homeScore += val;
        else state.awayScore += val;
        state.boardCount++;
        state.currentPeriod = state.boardCount + 1;
        if (state.homeScore >= (rules.structure.targetPoints ?? 25) || state.awayScore >= (rules.structure.targetPoints ?? 25) || state.boardCount >= (rules.structure.maxBoards ?? 8)) {
          state.matchComplete = true;
        }
      } else if (side && ev.type === "queen_covered") {
        const curScore = side === "home" ? state.homeScore : state.awayScore;
        if (curScore < 22) {
          if (side === "home") state.homeScore += 3;
          else state.awayScore += 3;
        }
      }
    } else if (rules.scoringModel === "innings" && rules.sport === "cricket") {
      const inn = state.battingSide === "home" ? state.homeInnings : state.awayInnings;
      if (ev.type === "end_innings") {
        if (state.currentPeriod === 1) {
          state.targetRuns = inn.runs + 1;
          state.battingSide = state.battingSide === "home" ? "away" : "home";
          state.currentPeriod = 2;
        } else {
          state.matchComplete = true;
        }
      } else if (ev.type === "run") {
        inn.runs += val;
        inn.ballsFaced += 1;
        inn.oversFaced = ballsToOversDecimal(inn.ballsFaced);
        if (pStat) pStat.runs += val;
      } else if (ev.type === "wide") {
        inn.runs += val;
        if (inn.extras) inn.extras.wide += val;
      } else if (ev.type === "no_ball") {
        inn.runs += val;
        if (inn.extras) inn.extras.noBall += val;
      } else if (ev.type === "bye" || ev.type === "leg_bye") {
        inn.runs += val;
        inn.ballsFaced += 1;
        inn.oversFaced = ballsToOversDecimal(inn.ballsFaced);
        if (inn.extras) {
          if (ev.type === "bye") inn.extras.bye += val;
          else inn.extras.legBye += val;
        }
      } else if (ev.type === "wicket") {
        inn.wickets += 1;
        inn.ballsFaced += 1;
        inn.oversFaced = ballsToOversDecimal(inn.ballsFaced);
        if (typeof ev.meta?.bowlerId === "string") {
          const bp = ensurePlayer(ev.meta.bowlerId);
          if (bp) bp.wickets += 1;
        }
        const maxWickets = rules.sanityLimits.maxWickets ?? 10;
        if (inn.wickets >= maxWickets) {
          inn.allOut = true;
          if (state.currentPeriod === 1) {
            state.targetRuns = inn.runs + 1;
            state.battingSide = state.battingSide === "home" ? "away" : "home";
            state.currentPeriod = 2;
          } else {
            state.matchComplete = true;
          }
        }
      }
      // Sync top-level scores for cricket
      state.homeScore = state.homeInnings.runs;
      state.awayScore = state.awayInnings.runs;
      if (state.currentPeriod === 2 && state.targetRuns !== null && inn.runs >= state.targetRuns) {
        state.matchComplete = true;
      }
    } else if (rules.scoringModel === "timed") {
      if (ev.type === "heat_time" && ev.playerId) {
        state.timedResults.push({
          participantId: ev.playerId,
          teamId: ev.teamId,
          timeMs: Number(ev.value ?? 0),
          lane: typeof ev.meta?.lane === "number" ? ev.meta.lane : undefined,
          dq: Boolean(ev.meta?.dq),
        });
      }
    }
  }

  // Sort timed results and assign placings
  if (rules.scoringModel === "timed" && state.timedResults.length > 0) {
    state.timedResults.sort((a, b) => {
      if (a.dq && !b.dq) return 1;
      if (!a.dq && b.dq) return -1;
      return a.timeMs - b.timeMs;
    });
    state.timedResults.forEach((r, idx) => {
      r.place = r.dq ? undefined : idx + 1;
      r.qualified = !r.dq && idx < 8;
    });
  }

  if (state.homeScore > state.awayScore) state.winnerSide = "home";
  else if (state.awayScore > state.homeScore) state.winnerSide = "away";
  else state.winnerSide = "draw";

  return state;
}

export function derivedStateToResultSummary(
  state: DerivedMatchState,
  homeTeamId: string,
  awayTeamId: string,
  rules: RuleSet,
): MatchResultSummary {
  const winnerId =
    state.winnerSide === "home" ? homeTeamId : state.winnerSide === "away" ? awayTeamId : null;
  const summary: MatchResultSummary = {
    homeScore: state.homeScore,
    awayScore: state.awayScore,
    homeCards: state.homeCards,
    awayCards: state.awayCards,
    winnerId,
  };
  if (rules.scoringModel === "sets") {
    summary.sets = state.sets.filter((s) => s.home > 0 || s.away > 0);
  }
  if (rules.scoringModel === "innings" && rules.sport === "cricket") {
    summary.homeInnings = state.homeInnings;
    summary.awayInnings = state.awayInnings;
  }
  return summary;
}
