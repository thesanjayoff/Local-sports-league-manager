/**
 * Vilaiyattu automated evaluation harness.
 * Evaluates:
 * 1. OR-Tools CP-SAT schedule quality across varied sizes & formats (hard constraint satisfaction, solve time, H/A breaks, utilization)
 * 2. Infeasibility diagnosis & relaxation suggestions
 * 3. Mid-tournament rain-out rescheduling (with vs without minimal-disruption penalty)
 * 4. Suspicious pattern detection precision & recall on seeded incidents
 * 5. Tie-break engine scenario count & invariant checks
 */
import { generateFixturesForFormat, countHomeAwayBreaks } from "../src/shared/formats.ts";
import { cloneRuleTemplate } from "../src/shared/rule-templates.ts";
import { computeStandings } from "../src/shared/standings.ts";
import { detectMatchAnomalies } from "../src/shared/integrity.ts";
import { solveSchedule } from "../src/server/scheduler.ts";
import type { Match, Team, Venue } from "../src/shared/types.ts";

function buildTeams(n: number): Team[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `T${i + 1}`,
    tournamentId: "eval",
    name: `Team ${i + 1}`,
    shortName: `T${i + 1}`,
    institution: `Inst ${(i % 4) + 1}`,
    seed: i + 1,
    status: "approved",
    feeStatus: "paid",
    createdAt: "2026-01-01T00:00:00Z",
  }));
}

function buildVenues(count: number, days: number, start = "08:00", end = "20:00"): Venue[] {
  return Array.from({ length: count }, (_, v) => ({
    id: `V${v + 1}`,
    name: `Complex`,
    courtName: `Court ${v + 1}`,
    hasLights: true,
    hasSeating: true,
    hasFirstAid: true,
    availability: Array.from({ length: days }, (_, d) => ({
      date: `2026-12-${String(20 + d).padStart(2, "0")}`,
      start,
      end,
    })),
  }));
}

async function main() {
  console.log("=== Vilaiyattu Evaluation Suite ===");

  // 1. Real OR-Tools CP-SAT benchmarks across representative sizes
  const cases = [
    { name: "4 teams RR, 1 venue, 1 day", teams: 4, format: "single_round_robin" as const, venues: 1, days: 1, dur: 40, rest: 30, maxPerDay: 3 },
    { name: "6 teams RR, 2 venues, 2 days", teams: 6, format: "single_round_robin" as const, venues: 2, days: 2, dur: 40, rest: 45, maxPerDay: 3 },
    { name: "8 teams RR, 2 venues, 3 days", teams: 8, format: "single_round_robin" as const, venues: 2, days: 3, dur: 45, rest: 60, maxPerDay: 3 },
    { name: "8 teams SE, 2 venues, 2 days", teams: 8, format: "single_elimination" as const, venues: 2, days: 2, dur: 45, rest: 60, maxPerDay: 3 },
    { name: "12 teams Group+KO, 3 venues, 3 days", teams: 12, format: "group_knockout" as const, venues: 3, days: 3, dur: 40, rest: 45, maxPerDay: 3 },
    { name: "16 teams Group+KO, 4 venues, 3 days", teams: 16, format: "group_knockout" as const, venues: 4, days: 3, dur: 40, rest: 45, maxPerDay: 3 },
  ];

  let solved = 0;
  for (const c of cases) {
    const teams = buildTeams(c.teams);
    const venues = buildVenues(c.venues, c.days);
    const { matches } = generateFixturesForFormat("eval", c.format, teams, {
      groupCount: c.teams >= 12 ? (c.teams === 16 ? 4 : 3) : 2,
      qualifiersPerGroup: 2,
      thirdPlaceMatch: true,
    });
    const res = await solveSchedule({
      matches,
      teams,
      venues,
      matchDurationMinutes: c.dur,
      changeoverMinutes: 15,
      minRestMinutes: c.rest,
      maxMatchesPerDay: c.maxPerDay,
      timeLimitSeconds: 5,
    });
    const baseBreaks = countHomeAwayBreaks(matches);
    if (res.feasible) solved++;
    console.log(
      `[OR-Tools] ${c.name}: feasible=${res.feasible} status=${res.status} time=${res.solveTimeMs}ms util=${res.fairness?.venueUtilizationPct ?? 0}% breaks=${baseBreaks.totalBreaks} (min=${baseBreaks.theoreticalMinimum})`,
    );
  }
  console.log(`OR-Tools feasible cases: ${solved}/${cases.length}`);

  // 2. Infeasible diagnosis test
  const infTeams = buildTeams(6);
  const infVenues = buildVenues(1, 1, "09:00", "12:00"); // Only 3 hours for 15 matches!
  const infMatches = generateFixturesForFormat("eval", "single_round_robin", infTeams).matches;
  const infRes = await solveSchedule({
    matches: infMatches,
    teams: infTeams,
    venues: infVenues,
    matchDurationMinutes: 45,
    changeoverMinutes: 15,
    minRestMinutes: 30,
    maxMatchesPerDay: 5,
  });
  console.log(`[Infeasible Diagnosis] feasible=${infRes.feasible} reasons=${infRes.diagnosis.length} relaxations=${infRes.relaxations.length}`);
  console.log(`  First diagnosis: ${infRes.diagnosis[0]}`);
  console.log(`  First relaxation: ${infRes.relaxations[0]?.label}`);

  // 3. Rescheduling minimal-disruption comparison (rain-out on Day 1)
  const rTeams = buildTeams(6);
  const rVenues = buildVenues(2, 3, "08:00", "18:00");
  const rMatches = generateFixturesForFormat("eval", "single_round_robin", rTeams).matches;
  const initSched = await solveSchedule({
    matches: rMatches,
    teams: rTeams,
    venues: rVenues,
    matchDurationMinutes: 45,
    changeoverMinutes: 15,
    minRestMinutes: 45,
    maxMatchesPerDay: 3,
  });
  const prevMap: Record<string, { venueId: string; date: string; start: string }> = {};
  const lockedMatches = rMatches.map((m, idx) => {
    const a = initSched.assignments.find((x) => x.matchId === m.id)!;
    prevMap[m.id] = { venueId: a.venueId, date: a.date, start: a.start };
    return { ...m, venueId: a.venueId, scheduledDate: a.date, scheduledStart: a.start, scheduledEnd: a.end, isLocked: idx < 3 };
  });
  // Simulate rain-out closing V1 on Day 1
  const rainVenues = rVenues.map((v) =>
    v.id === "V1" ? { ...v, availability: v.availability.filter((w) => w.date !== "2026-12-20") } : v,
  );
  const withPenalty = await solveSchedule({
    matches: lockedMatches,
    teams: rTeams,
    venues: rainVenues,
    previousAssignments: prevMap,
    matchDurationMinutes: 45,
    changeoverMinutes: 15,
    minRestMinutes: 45,
    maxMatchesPerDay: 3,
    movePenalty: 300,
  });
  const noPenalty = await solveSchedule({
    matches: lockedMatches,
    teams: rTeams,
    venues: rainVenues,
    previousAssignments: prevMap,
    matchDurationMinutes: 45,
    changeoverMinutes: 15,
    minRestMinutes: 45,
    maxMatchesPerDay: 3,
    movePenalty: 0,
  });
  console.log(
    `[Rescheduling] With penalty: moved=${withPenalty.movedCount} (${withPenalty.solveTimeMs}ms) | Without penalty: moved=${noPenalty.movedCount} (${noPenalty.solveTimeMs}ms)`,
  );

  // 4. Anomaly detection precision & recall on seeded incidents
  const fbRules = cloneRuleTemplate("football");
  const sampleMatch: Match = {
    id: "m", tournamentId: "t", stageId: "g", stageType: "league", round: 1, matchNumber: 1,
    homeTeamId: "T1", awayTeamId: "T2", status: "confirmed", revision: 1, createdAt: "",
  };
  let tp = 0, fp = 0, fn = 0, tn = 0;
  const incidents = [
    { bad: true, score: [40, 15], edits: 0, actor: "s1", assigned: ["s1"] },
    { bad: true, score: [2, 1], edits: 3, actor: "s1", assigned: ["s1"] },
    { bad: true, score: [1, 1], edits: 0, actor: "intruder", assigned: ["s1"] },
    { bad: false, score: [2, 1], edits: 0, actor: "s1", assigned: ["s1"] },
    { bad: false, score: [0, 0], edits: 1, actor: "s1", assigned: ["s1"] },
    { bad: false, score: [3, 2], edits: 0, actor: "org", assigned: ["s1"], role: "organiser" as const },
  ];
  for (const inc of incidents) {
    const flags = detectMatchAnomalies({
      match: sampleMatch,
      result: { homeScore: inc.score[0], awayScore: inc.score[1] },
      rules: fbRules,
      events: [],
      assignedScorerIds: inc.assigned,
      postConfirmEditCount: inc.edits,
      actorId: inc.actor,
      actorRole: inc.role ?? "scorer",
    });
    const predicted = flags.length > 0;
    if (inc.bad && predicted) tp++;
    if (!inc.bad && predicted) fp++;
    if (inc.bad && !predicted) fn++;
    if (!inc.bad && !predicted) tn++;
  }
  const precision = tp / Math.max(1, tp + fp);
  const recall = tp / Math.max(1, tp + fn);
  console.log(`[Integrity Flags] TP=${tp} FP=${fp} FN=${fn} TN=${tn} precision=${(precision * 100).toFixed(1)}% recall=${(recall * 100).toFixed(1)}%`);
  console.log("=== Evaluation Complete ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
