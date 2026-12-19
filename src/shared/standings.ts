import { createHash } from "node:crypto";
import type { Match, RuleSet, StandingRow, Team, TieBreakCriterion } from "./types.ts";

export interface StandingsOptions {
  includeProvisional?: boolean;
  groupName?: string;
  drawSeed?: number | string;
}

interface TeamAccum {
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
  setsWon: number;
  setsLost: number;
  setPointsFor: number;
  setPointsAgainst: number;
  cricketRunsFor: number;
  cricketBallsFaced: number;
  cricketRunsAgainst: number;
  cricketBallsBowled: number;
  fairPlayPenalty: number;
  bonusPoints: number;
  points: number;
  opponents: string[];
}

export function cricketOversToBalls(overs: number): number {
  const whole = Math.floor(overs);
  const part = Math.round((overs - whole) * 10);
  if (part >= 6) {
    throw new Error(`Invalid cricket overs notation: ${overs} (balls part must be 0..5).`);
  }
  return whole * 6 + part;
}

export function computeRatio(num: number, den: number): number {
  if (num === 0 && den === 0) return 0;
  if (den === 0) return Number.POSITIVE_INFINITY;
  return num / den;
}

function deterministicDrawValue(teamId: string, seed: number | string): number {
  const hex = createHash("sha256").update(`${seed}::${teamId}`).digest("hex").slice(0, 8);
  return parseInt(hex, 16);
}

function initAccum(team: Team): TeamAccum {
  return {
    teamId: team.id,
    teamName: team.name,
    tamilName: team.tamilName,
    groupName: team.groupName,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    walkoversWon: 0,
    walkoversLost: 0,
    abandoned: 0,
    scoredFor: 0,
    scoredAgainst: 0,
    setsWon: 0,
    setsLost: 0,
    setPointsFor: 0,
    setPointsAgainst: 0,
    cricketRunsFor: 0,
    cricketBallsFaced: 0,
    cricketRunsAgainst: 0,
    cricketBallsBowled: 0,
    fairPlayPenalty: 0,
    bonusPoints: 0,
    points: 0,
    opponents: [],
  };
}

function aggregateMatches(teams: Team[], matches: Match[], rules: RuleSet): Map<string, TeamAccum> {
  const map = new Map<string, TeamAccum>();
  for (const t of teams) map.set(t.id, initAccum(t));

  for (const m of matches) {
    if (!m.homeTeamId || !m.awayTeamId) continue;
    const h = map.get(m.homeTeamId);
    const a = map.get(m.awayTeamId);
    if (!h || !a) continue;
    const res = m.result;
    if (!res) continue;

    h.opponents.push(a.teamId);
    a.opponents.push(h.teamId);

    // Fair play penalties from cards
    const fp = rules.discipline.fairPlayWeights;
    if (res.homeCards) {
      h.fairPlayPenalty +=
        (res.homeCards.green ?? 0) * (fp.green ?? 0) +
        (res.homeCards.yellow ?? 0) * fp.yellow +
        (res.homeCards.secondYellowRed ?? 0) * fp.secondYellowRed +
        (res.homeCards.directRed ?? 0) * fp.directRed;
    }
    if (res.awayCards) {
      a.fairPlayPenalty +=
        (res.awayCards.green ?? 0) * (fp.green ?? 0) +
        (res.awayCards.yellow ?? 0) * fp.yellow +
        (res.awayCards.secondYellowRed ?? 0) * fp.secondYellowRed +
        (res.awayCards.directRed ?? 0) * fp.directRed;
    }

    // Abandoned / No Result
    if (res.isAbandoned || res.noResult || m.status === "abandoned") {
      h.abandoned++;
      a.abandoned++;
      h.played++;
      a.played++;
      const nrPts = rules.points.noResult ?? rules.points.draw;
      h.points += nrPts;
      a.points += nrPts;
      continue;
    }

    // Walkover / Forfeit
    if (res.isWalkover || res.isForfeit || m.status === "walkover" || m.status === "forfeit") {
      const homeWon = res.winnerId ? res.winnerId === h.teamId : res.homeScore >= res.awayScore;
      const w = homeWon ? h : a;
      const l = homeWon ? a : h;
      w.played++;
      l.played++;
      w.won++;
      l.lost++;
      w.walkoversWon++;
      l.walkoversLost++;
      w.points += rules.walkover.winnerPoints;
      l.points += rules.points.forfeitLoss ?? rules.walkover.loserPoints;
      if (rules.scoringModel === "sets") {
        const defaultSets = rules.walkover.defaultSetScore ?? [];
        const ws = homeWon ? res.homeScore : res.awayScore;
        const ls = homeWon ? res.awayScore : res.homeScore;
        w.setsWon += ws;
        w.setsLost += ls;
        l.setsWon += ls;
        l.setsLost += ws;
        w.scoredFor += ws;
        w.scoredAgainst += ls;
        l.scoredFor += ls;
        l.scoredAgainst += ws;
        for (const [spW, spL] of defaultSets) {
          w.setPointsFor += spW;
          w.setPointsAgainst += spL;
          l.setPointsFor += spL;
          l.setPointsAgainst += spW;
        }
      } else {
        const wScore = homeWon ? res.homeScore : res.awayScore;
        const lScore = homeWon ? res.awayScore : res.homeScore;
        w.scoredFor += wScore;
        w.scoredAgainst += lScore;
        l.scoredFor += lScore;
        l.scoredAgainst += wScore;
      }
      continue;
    }

    // Regular match
    h.played++;
    a.played++;

    let hSets = 0;
    let aSets = 0;
    if (rules.scoringModel === "sets" && res.sets && res.sets.length > 0) {
      for (const s of res.sets) {
        if (s.home > s.away) hSets++;
        else if (s.away > s.home) aSets++;
        h.setPointsFor += s.home;
        h.setPointsAgainst += s.away;
        a.setPointsFor += s.away;
        a.setPointsAgainst += s.home;
      }
      h.setsWon += hSets;
      h.setsLost += aSets;
      a.setsWon += aSets;
      a.setsLost += hSets;
      h.scoredFor += hSets;
      h.scoredAgainst += aSets;
      a.scoredFor += aSets;
      a.scoredAgainst += hSets;
    } else if (rules.scoringModel === "innings" && res.homeInnings && res.awayInnings) {
      const hi = res.homeInnings;
      const ai = res.awayInnings;
      h.scoredFor += hi.runs;
      h.scoredAgainst += ai.runs;
      a.scoredFor += ai.runs;
      a.scoredAgainst += hi.runs;
      // ICC NRR rule: if a team is ALL OUT, they are deemed to have faced the full quota of overs.
      const hBalls = hi.allOut ? hi.quotaOvers * 6 : hi.ballsFaced;
      const aBalls = ai.allOut ? ai.quotaOvers * 6 : ai.ballsFaced;
      h.cricketRunsFor += hi.runs;
      h.cricketBallsFaced += hBalls;
      h.cricketRunsAgainst += ai.runs;
      h.cricketBallsBowled += aBalls;
      a.cricketRunsFor += ai.runs;
      a.cricketBallsFaced += aBalls;
      a.cricketRunsAgainst += hi.runs;
      a.cricketBallsBowled += hBalls;
    } else {
      h.scoredFor += res.homeScore;
      h.scoredAgainst += res.awayScore;
      a.scoredFor += res.awayScore;
      a.scoredAgainst += res.homeScore;
    }

    // Outcome points
    const hVal = rules.scoringModel === "sets" && res.sets?.length ? hSets : res.homeScore;
    const aVal = rules.scoringModel === "sets" && res.sets?.length ? aSets : res.awayScore;

    if (hVal > aVal) {
      h.won++;
      a.lost++;
      if (rules.points.setWin30or31 !== undefined && rules.points.setWin32 !== undefined && rules.scoringModel === "sets") {
        const isFiveSet = (hSets === 3 && aSets === 2);
        h.points += isFiveSet ? rules.points.setWin32 : rules.points.setWin30or31;
        a.points += isFiveSet ? (rules.points.setLoss23 ?? 1) : (rules.points.setLoss03or13 ?? 0);
      } else {
        h.points += rules.points.win;
        a.points += rules.points.loss;
      }
      // Close-loss bonus (e.g. Kabaddi <= 7 pts margin)
      if (rules.points.bonusCloseLoss && rules.points.closeLossMargin && hVal - aVal <= rules.points.closeLossMargin) {
        a.bonusPoints += rules.points.bonusCloseLoss;
        a.points += rules.points.bonusCloseLoss;
      }
    } else if (aVal > hVal) {
      a.won++;
      h.lost++;
      if (rules.points.setWin30or31 !== undefined && rules.points.setWin32 !== undefined && rules.scoringModel === "sets") {
        const isFiveSet = (aSets === 3 && hSets === 2);
        a.points += isFiveSet ? rules.points.setWin32 : rules.points.setWin30or31;
        h.points += isFiveSet ? (rules.points.setLoss23 ?? 1) : (rules.points.setLoss03or13 ?? 0);
      } else {
        a.points += rules.points.win;
        h.points += rules.points.loss;
      }
      if (rules.points.bonusCloseLoss && rules.points.closeLossMargin && aVal - hVal <= rules.points.closeLossMargin) {
        h.bonusPoints += rules.points.bonusCloseLoss;
        h.points += rules.points.bonusCloseLoss;
      }
    } else {
      h.drawn++;
      a.drawn++;
      const drawPts = rules.points.tie ?? rules.points.draw;
      h.points += drawPts;
      a.points += drawPts;
    }

    // High-score bonus
    if (rules.points.bonusHighScore && rules.points.highScoreThreshold) {
      if (res.homeScore >= rules.points.highScoreThreshold) {
        h.bonusPoints += rules.points.bonusHighScore;
        h.points += rules.points.bonusHighScore;
      }
      if (res.awayScore >= rules.points.highScoreThreshold) {
        a.bonusPoints += rules.points.bonusHighScore;
        a.points += rules.points.bonusHighScore;
      }
    }
  }

  return map;
}

function getMetric(acc: TeamAccum, criterion: TieBreakCriterion, overallMap: Map<string, TeamAccum>, drawSeed: number | string): number {
  switch (criterion) {
    case "points":
    case "head_to_head":
      return acc.points;
    case "matches_won":
      return acc.won;
    case "goal_difference":
    case "head_to_head_diff":
      return acc.scoredFor - acc.scoredAgainst;
    case "score_diff_per_match":
      return acc.played > 0 ? (acc.scoredFor - acc.scoredAgainst) / acc.played : 0;
    case "goals_scored":
    case "head_to_head_scored":
      return acc.scoredFor;
    case "game_difference":
      return acc.setsWon - acc.setsLost;
    case "set_ratio":
      return computeRatio(acc.setsWon, acc.setsLost);
    case "point_ratio":
      return computeRatio(acc.setPointsFor || acc.scoredFor, acc.setPointsAgainst || acc.scoredAgainst);
    case "match_ratio":
      return computeRatio(acc.won, acc.lost);
    case "net_run_rate": {
      const forRate = acc.cricketBallsFaced > 0 ? acc.cricketRunsFor / (acc.cricketBallsFaced / 6) : 0;
      const againstRate = acc.cricketBallsBowled > 0 ? acc.cricketRunsAgainst / (acc.cricketBallsBowled / 6) : 0;
      return forRate - againstRate;
    }
    case "fair_play":
      // Lower penalty is better, so negate for descending sort
      return -acc.fairPlayPenalty;
    case "buchholz":
      return acc.opponents.reduce((sum, oppId) => sum + (overallMap.get(oppId)?.points ?? 0), 0);
    case "draw_of_lots":
      return -deterministicDrawValue(acc.teamId, drawSeed);
  }
}

function roundNum(v: number, digits = 3): number {
  if (!Number.isFinite(v)) return v;
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

function criterionLabelEn(c: TieBreakCriterion): string {
  const labels: Record<TieBreakCriterion, string> = {
    points: "points",
    matches_won: "matches won",
    head_to_head: "head-to-head",
    head_to_head_diff: "head-to-head diff",
    head_to_head_scored: "head-to-head scored",
    goal_difference: "score difference",
    score_diff_per_match: "score diff/match",
    goals_scored: "scored",
    set_ratio: "set ratio",
    point_ratio: "point ratio",
    game_difference: "game diff",
    match_ratio: "match ratio",
    net_run_rate: "NRR",
    fair_play: "fair play",
    buchholz: "Buchholz",
    draw_of_lots: "draw of lots",
  };
  return labels[c];
}

function criterionLabelTa(c: TieBreakCriterion): string {
  const labels: Record<TieBreakCriterion, string> = {
    points: "புள்ளிகள்",
    matches_won: "வெற்றிகள்",
    head_to_head: "நேருக்கு நேர்",
    head_to_head_diff: "நேருக்கு நேர் வித்தியாசம்",
    head_to_head_scored: "நேருக்கு நேர் எடுத்தவை",
    goal_difference: "புள்ளி வித்தியாசம்",
    score_diff_per_match: "போட்டிக்கு வித்தியாசம்",
    goals_scored: "எடுத்தவை",
    set_ratio: "செட் விகிதம்",
    point_ratio: "புள்ளி விகிதம்",
    game_difference: "ஆட்ட வித்தியாசம்",
    match_ratio: "போட்டி விகிதம்",
    net_run_rate: "நிகர ரன் வீதம்",
    fair_play: "நியாய ஆட்டம்",
    buchholz: "புச்சோல்ஸ்",
    draw_of_lots: "குலுக்கல்",
  };
  return labels[c];
}

function valuesEqual(a: number, b: number): boolean {
  if (a === b) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) < 1e-9;
}

/**
 * Compute official standings with recursive mini-league tie-breaking and human-readable
 * bilingual explanations for every team.
 */
export function computeStandings(
  teams: Team[],
  matches: Match[],
  rules: RuleSet,
  options: StandingsOptions = {},
): StandingRow[] {
  const includeProv = options.includeProvisional ?? false;
  const drawSeed = options.drawSeed ?? "vilaiyattu-draw-seed";
  const eligibleStatuses = new Set(
    includeProv
      ? ["confirmed", "corrected", "walkover", "forfeit", "abandoned", "provisional"]
      : ["confirmed", "corrected", "walkover", "forfeit", "abandoned"],
  );

  const filteredTeams = options.groupName
    ? teams.filter((t) => t.groupName === options.groupName)
    : teams;
  const teamIds = new Set(filteredTeams.map((t) => t.id));
  const eligibleMatches = matches.filter(
    (m) =>
      eligibleStatuses.has(m.status) &&
      m.homeTeamId &&
      m.awayTeamId &&
      teamIds.has(m.homeTeamId) &&
      teamIds.has(m.awayTeamId) &&
      (!options.groupName || m.groupName === options.groupName) &&
      m.stageType !== "knockout" &&
      m.stageType !== "final" &&
      m.stageType !== "third_place",
  );

  const overallMap = aggregateMatches(filteredTeams, eligibleMatches, rules);
  const explanations = new Map<string, { en: string[]; ta: string[]; steps: StandingRow["tieBreakSteps"] }>();
  for (const t of filteredTeams) {
    explanations.set(t.id, { en: [], ta: [], steps: [] });
  }

  function resolveGroup(groupIds: string[], criteriaIndex: number, inMiniLeague: boolean): string[] {
    if (groupIds.length <= 1) return groupIds;
    if (criteriaIndex >= rules.tieBreakOrder.length) {
      return [...groupIds].sort((a, b) => (overallMap.get(a)?.teamName ?? "").localeCompare(overallMap.get(b)?.teamName ?? ""));
    }

    const criterion = rules.tieBreakOrder[criteriaIndex];
    let metricMap = overallMap;
    let isMiniLeagueApplied = inMiniLeague;

    if (
      criterion === "head_to_head" ||
      criterion === "head_to_head_diff" ||
      criterion === "head_to_head_scored"
    ) {
      const tiedSet = new Set(groupIds);
      const miniTeams = filteredTeams.filter((t) => tiedSet.has(t.id));
      const miniMatches = eligibleMatches.filter(
        (m) => m.homeTeamId && m.awayTeamId && tiedSet.has(m.homeTeamId) && tiedSet.has(m.awayTeamId),
      );
      if (miniMatches.length > 0 && (rules.useMiniLeagueForHeadToHead || groupIds.length === 2)) {
        metricMap = aggregateMatches(miniTeams, miniMatches, rules);
        isMiniLeagueApplied = true;
      } else {
        // No head-to-head games played among tied teams; advance to next criterion.
        return resolveGroup(groupIds, criteriaIndex + 1, inMiniLeague);
      }
    }

    const scored = groupIds.map((id) => ({
      id,
      value: getMetric(metricMap.get(id)!, criterion, overallMap, drawSeed),
    }));
    scored.sort((a, b) => b.value - a.value);

    // Partition into tied buckets
    const buckets: { value: number; ids: string[] }[] = [];
    for (const s of scored) {
      const last = buckets[buckets.length - 1];
      if (last && valuesEqual(last.value, s.value)) {
        last.ids.push(s.id);
      } else {
        buckets.push({ value: s.value, ids: [s.id] });
      }
    }

    const didSplit = buckets.length > 1;
    if (didSplit && criteriaIndex > 0) {
      const prevLabelsEn = rules.tieBreakOrder.slice(0, criteriaIndex).map(criterionLabelEn).join(", ");
      const prevLabelsTa = rules.tieBreakOrder.slice(0, criteriaIndex).map(criterionLabelTa).join(", ");
      for (const b of buckets) {
        if (b.ids.length < groupIds.length) {
          for (const id of b.ids) {
            const exp = explanations.get(id)!;
            if (criterion === "draw_of_lots") {
              exp.en.push(`Tied on ${prevLabelsEn}; separated by draw of lots (seed: ${drawSeed})`);
              exp.ta.push(`${prevLabelsTa} சமநிலை; குலுக்கல் மூலம் பிரிக்கப்பட்டது (விதை: ${drawSeed})`);
            } else {
              const miniSuffixEn = isMiniLeagueApplied ? " (mini-league)" : "";
              const miniSuffixTa = isMiniLeagueApplied ? " (மினி-லீக்)" : "";
              exp.en.push(`Tied on ${prevLabelsEn}; separated by ${criterionLabelEn(criterion)}${miniSuffixEn}`);
              exp.ta.push(`${prevLabelsTa} சமநிலை; ${criterionLabelTa(criterion)}${miniSuffixTa} மூலம் பிரிக்கப்பட்டது`);
            }
            exp.steps.push({
              criterion,
              value: Number.isFinite(b.value) ? roundNum(b.value, 3) : "INF",
              appliedMiniLeague: isMiniLeagueApplied,
            });
          }
        }
      }
    }

    const ordered: string[] = [];
    for (const b of buckets) {
      if (b.ids.length === 1) {
        ordered.push(b.ids[0]);
      } else if (didSplit && isMiniLeagueApplied && b.ids.length < groupIds.length && rules.useMiniLeagueForHeadToHead) {
        // Recursive mini-league re-application for strict subset still tied (e.g., 3-way tie reduced to 2-way tie)
        const h2hIdx = rules.tieBreakOrder.indexOf("head_to_head");
        ordered.push(...resolveGroup(b.ids, h2hIdx >= 0 ? h2hIdx : criteriaIndex + 1, true));
      } else {
        ordered.push(...resolveGroup(b.ids, criteriaIndex + 1, isMiniLeagueApplied));
      }
    }
    return ordered;
  }

  const orderedIds = resolveGroup(
    filteredTeams.map((t) => t.id),
    0,
    false,
  );

  return orderedIds.map((id, idx) => {
    const a = overallMap.get(id)!;
    const exp = explanations.get(id)!;
    const forRate = a.cricketBallsFaced > 0 ? a.cricketRunsFor / (a.cricketBallsFaced / 6) : 0;
    const againstRate = a.cricketBallsBowled > 0 ? a.cricketRunsAgainst / (a.cricketBallsBowled / 6) : 0;
    return {
      rank: idx + 1,
      teamId: a.teamId,
      teamName: a.teamName,
      tamilName: a.tamilName,
      groupName: a.groupName,
      played: a.played,
      won: a.won,
      drawn: a.drawn,
      lost: a.lost,
      walkoversWon: a.walkoversWon,
      walkoversLost: a.walkoversLost,
      abandoned: a.abandoned,
      scoredFor: rules.scoringModel === "sets" ? a.setsWon : a.scoredFor,
      scoredAgainst: rules.scoringModel === "sets" ? a.setsLost : a.scoredAgainst,
      diff: rules.scoringModel === "sets" ? a.setsWon - a.setsLost : a.scoredFor - a.scoredAgainst,
      scoreDiffPerMatch: a.played > 0 ? roundNum((a.scoredFor - a.scoredAgainst) / a.played, 3) : 0,
      setsWon: a.setsWon,
      setsLost: a.setsLost,
      setRatio: roundNum(computeRatio(a.setsWon, a.setsLost), 3),
      pointRatio: roundNum(computeRatio(a.setPointsFor || a.scoredFor, a.setPointsAgainst || a.scoredAgainst), 3),
      netRunRate: roundNum(forRate - againstRate, 3),
      fairPlayPoints: a.fairPlayPenalty,
      buchholz: a.opponents.reduce((sum, oppId) => sum + (overallMap.get(oppId)?.points ?? 0), 0),
      bonusPoints: a.bonusPoints,
      points: a.points,
      explanation: exp.en.join(" → ") || "Ranked by primary criteria",
      explanationTamil: exp.ta.join(" → ") || "முதன்மை விதிகள் மூலம் தரவரிசை",
      tieBreakSteps: exp.steps,
    };
  });
}

/**
 * Pick best third-placed (or best Nth-placed) teams across groups.
 */
export function selectBestAcrossGroups(
  groupStandings: Record<string, StandingRow[]>,
  positionIndex: number, // 2 = 3rd place
  count: number,
): StandingRow[] {
  const candidates: StandingRow[] = [];
  for (const rows of Object.values(groupStandings)) {
    if (rows[positionIndex]) candidates.push(rows[positionIndex]);
  }
  return candidates
    .sort((a, b) => b.points - a.points || b.diff - a.diff || b.scoredFor - a.scoredFor || b.netRunRate - a.netRunRate)
    .slice(0, count);
}
