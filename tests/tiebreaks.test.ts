import test from "node:test";
import assert from "node:assert/strict";
import { cloneRuleTemplate } from "../src/shared/rule-templates.ts";
import { computeStandings, cricketOversToBalls } from "../src/shared/standings.ts";
import type { Match, Team } from "../src/shared/types.ts";

function teamsOf(names: string[]): Team[] {
  return names.map((n, i) => ({
    id: n,
    tournamentId: "t",
    name: n,
    shortName: n,
    seed: i + 1,
    status: "approved",
    feeStatus: "paid",
    createdAt: "2026-01-01T00:00:00Z",
  }));
}

function game(
  id: string,
  home: string,
  away: string,
  hs: number,
  as: number,
  extra: Partial<Match> = {},
): Match {
  return {
    id,
    tournamentId: "t",
    stageId: "g1",
    stageType: "league",
    round: 1,
    matchNumber: 1,
    homeTeamId: home,
    awayTeamId: away,
    status: extra.status ?? "confirmed",
    result: extra.result ?? {
      homeScore: hs,
      awayScore: as,
      winnerId: hs > as ? home : as > hs ? away : null,
    },
    revision: 1,
    createdAt: "2026-01-01T00:00:00Z",
  };
}

test("two-team tie separated by head-to-head when H2H precedes GD", () => {
  const rules = cloneRuleTemplate("kabaddi"); // W=2, T=1, L=0, tie-break: points -> head_to_head
  const teams4 = teamsOf(["A", "B", "C", "D"]);
  // Genuine 2-way tie on 3 pts:
  // A: beat B (22-20), drew C (20-20), lost to D (10-30) -> 3 pts, diff -18
  // B: lost to A (20-22), beat C (50-10), drew D (20-20) -> 3 pts, diff +38
  // D: beat A (30-10), drew B (20-20), beat C (30-10) -> 5 pts
  // C: drew A (20-20), lost B, lost D -> 1 pt
  const matches = [
    game("1", "A", "B", 22, 20), // A beat B H2H!
    game("2", "A", "C", 20, 20),
    game("3", "B", "C", 50, 10), // B has massive +38 diff
    game("4", "A", "D", 10, 30),
    game("5", "B", "D", 20, 20),
    game("6", "D", "C", 30, 10),
  ];
  const table = computeStandings(teams4, matches, rules);
  assert.equal(table[0].teamId, "D"); // 5 pts
  assert.equal(table[1].teamId, "A"); // 3 pts, beats B on H2H!
  assert.equal(table[2].teamId, "B"); // 3 pts
  assert.ok(table[1].explanation.toLowerCase().includes("head-to-head"));
});

test("three-team circular tie uses mini-league diff then scored", () => {
  const rules = cloneRuleTemplate("basketball"); // W=2, L=1, H2H -> H2H diff -> H2H scored
  const teams = teamsOf(["A", "B", "C"]);
  const matches = [
    game("1", "A", "B", 80, 70), // A +10, B -10
    game("2", "B", "C", 75, 70), // B +5, C -5
    game("3", "C", "A", 72, 70), // C +2, A -2  => Totals: A +8, C -3, B -5
  ];
  const table = computeStandings(teams, matches, rules);
  assert.deepEqual(table.map((r) => r.teamId), ["A", "C", "B"]);
});

test("volleyball FIVB 3-2-1-0 points, set ratio, and point ratio tie-break", () => {
  const rules = cloneRuleTemplate("volleyball");
  const teams = teamsOf(["A", "B", "C"]);
  const matches: Match[] = [
    game("1", "A", "C", 3, 0, {
      result: { homeScore: 3, awayScore: 0, winnerId: "A", sets: [{ home: 25, away: 15 }, { home: 25, away: 18 }, { home: 25, away: 20 }] },
    }), // A: 3 pts, 3-0
    game("2", "B", "C", 3, 2, {
      result: { homeScore: 3, awayScore: 2, winnerId: "B", sets: [{ home: 25, away: 20 }, { home: 20, away: 25 }, { home: 25, away: 20 }, { home: 20, away: 25 }, { home: 15, away: 12 }] },
    }), // B: 2 pts, 3-2; C: 1 pt
  ];
  const table = computeStandings(teams, matches, rules);
  assert.equal(table[0].teamId, "A");
  assert.equal(table[0].points, 3);
  assert.equal(table[1].teamId, "B");
  assert.equal(table[1].points, 2);
  assert.equal(table[2].teamId, "C");
  assert.equal(table[2].points, 1);
  assert.equal(table[0].setRatio, Number.POSITIVE_INFINITY);
});

test("cricket NRR uses base-6 balls and full quota overs when bowled out", () => {
  assert.equal(cricketOversToBalls(19.4), 118);
  assert.throws(() => cricketOversToBalls(19.6));

  const rules = cloneRuleTemplate("cricket");
  const teams = teamsOf(["Ind", "Aus"]);
  const matches: Match[] = [
    game("1", "Ind", "Aus", 180, 120, {
      result: {
        homeScore: 180,
        awayScore: 120,
        winnerId: "Ind",
        homeInnings: { runs: 180, wickets: 5, oversFaced: 20, ballsFaced: 120, allOut: false, quotaOvers: 20 },
        // Aus bowled out in 15 overs -> NRR must divide by FULL 20 overs (120 balls), NOT 15!
        awayInnings: { runs: 120, wickets: 10, oversFaced: 15, ballsFaced: 90, allOut: true, quotaOvers: 20 },
      },
    }),
  ];
  const table = computeStandings(teams, matches, rules);
  assert.equal(table[0].teamId, "Ind");
  // Ind NRR = 180/20 - 120/20 = 9.0 - 6.0 = +3.000
  assert.equal(table[0].netRunRate, 3);
  assert.equal(table[1].netRunRate, -3);
});

test("cricket abandoned/no-result match excluded from NRR and awards 1 point each", () => {
  const rules = cloneRuleTemplate("cricket");
  const teams = teamsOf(["A", "B"]);
  const matches = [
    game("1", "A", "B", 0, 0, { status: "abandoned", result: { homeScore: 0, awayScore: 0, isAbandoned: true } }),
  ];
  const table = computeStandings(teams, matches, rules);
  assert.equal(table[0].points, 1);
  assert.equal(table[1].points, 1);
  assert.equal(table[0].netRunRate, 0);
});

test("basketball FIBA forfeit gives 0 pts while normal loss gives 1 pt", () => {
  const rules = cloneRuleTemplate("basketball");
  const teams = teamsOf(["A", "B", "C"]);
  const matches = [
    game("1", "A", "B", 80, 70), // A=2, B=1
    game("2", "A", "C", 20, 0, { status: "forfeit", result: { homeScore: 20, awayScore: 0, winnerId: "A", isForfeit: true } }), // A=4, C=0
  ];
  const table = computeStandings(teams, matches, rules);
  assert.equal(table[0].points, 4);
  assert.equal(table[1].teamId, "B");
  assert.equal(table[1].points, 1);
  assert.equal(table[2].teamId, "C");
  assert.equal(table[2].points, 0);
});

test("150+ randomized and edge-case tie-break scenarios satisfy invariants and determinism", () => {
  const sports = ["football", "kabaddi", "basketball", "volleyball", "badminton", "table_tennis", "hockey", "carrom"] as const;
  let scenarioCount = 0;

  for (let s = 0; s < 160; s++) {
    const sport = sports[s % sports.length];
    const rules = cloneRuleTemplate(sport);
    const nTeams = 3 + (s % 4); // 3..6 teams
    const teams = teamsOf(Array.from({ length: nTeams }, (_, i) => `S${s}-T${i}`));
    const matches: Match[] = [];
    let mid = 1;

    for (let i = 0; i < nTeams; i++) {
      for (let j = i + 1; j < nTeams; j++) {
        if ((i + j + s) % 5 === 0) continue; // some unplayed games
        const hs = (s * 7 + i * 3 + j) % (sport === "football" ? 4 : sport === "basketball" ? 90 : sport === "volleyball" ? 4 : 30);
        const as = (s * 5 + j * 4 + i) % (sport === "football" ? 4 : sport === "basketball" ? 90 : sport === "volleyball" ? 4 : 30);
        if (sport === "volleyball") {
          const sets = hs >= as ? [{ home: 25, away: 18 }, { home: 25, away: 20 }, { home: 25, away: 19 }] : [{ home: 18, away: 25 }, { home: 20, away: 25 }, { home: 19, away: 25 }];
          matches.push(game(`${mid++}`, teams[i].id, teams[j].id, hs >= as ? 3 : 0, hs >= as ? 0 : 3, {
            result: { homeScore: hs >= as ? 3 : 0, awayScore: hs >= as ? 0 : 3, winnerId: hs >= as ? teams[i].id : teams[j].id, sets },
          }));
        } else {
          matches.push(game(`${mid++}`, teams[i].id, teams[j].id, hs, as, {
            result: {
              homeScore: hs,
              awayScore: as,
              winnerId: hs > as ? teams[i].id : as > hs ? teams[j].id : null,
              homeCards: { green: 0, yellow: (s + i) % 3, secondYellowRed: 0, directRed: (s + i) % 7 === 0 ? 1 : 0 },
              awayCards: { green: 0, yellow: (s + j) % 3, secondYellowRed: 0, directRed: 0 },
            },
          }));
        }
      }
    }

    const run1 = computeStandings(teams, matches, rules, { drawSeed: `seed-${s}` });
    const run2 = computeStandings(teams, matches, rules, { drawSeed: `seed-${s}` });
    // Exact determinism
    assert.deepEqual(run1.map((r) => r.teamId), run2.map((r) => r.teamId), `scenario ${s} not deterministic`);
    // Ranks strictly 1..nTeams
    assert.deepEqual(run1.map((r) => r.rank), Array.from({ length: nTeams }, (_, i) => i + 1));
    // Sum of wins equals sum of losses (non-walkover/abandoned)
    const sumW = run1.reduce((acc, r) => acc + r.won, 0);
    const sumL = run1.reduce((acc, r) => acc + r.lost, 0);
    assert.equal(sumW, sumL, `scenario ${s}: total wins must equal total losses`);
    // Total played matches = 2 * eligible match count
    assert.equal(run1.reduce((acc, r) => acc + r.played, 0), matches.length * 2);
    // Primary criterion non-increasing
    if (rules.tieBreakOrder[0] === "points") {
      for (let k = 1; k < run1.length; k++) {
        assert.ok(run1[k - 1].points >= run1[k].points, `scenario ${s}: points must be sorted desc`);
      }
    }
    scenarioCount++;
  }
  assert.ok(scenarioCount >= 150);
});

test("provisional results excluded by default and included when toggled", () => {
  const rules = cloneRuleTemplate("football");
  const teams = teamsOf(["A", "B"]);
  const matches = [game("1", "A", "B", 2, 0, { status: "provisional" })];
  assert.equal(computeStandings(teams, matches, rules).find((r) => r.teamId === "A")?.points, 0);
  assert.equal(computeStandings(teams, matches, rules, { includeProvisional: true }).find((r) => r.teamId === "A")?.points, 3);
});
