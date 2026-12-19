import { randomUUID } from "node:crypto";
import type { Match, Team, TournamentFormat } from "./types.ts";

/**
 * Deterministic seeded PRNG (Mulberry32) so every random draw/seed is reproducible and auditable.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  const rng = createSeededRng(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export type SeedingMethod = "manual" | "random" | "previous_ranking" | "regional_balanced";

export function seedTeams(
  teams: Team[],
  method: SeedingMethod = "manual",
  seed: number = 42,
): Team[] {
  const copy = teams.map((t) => ({ ...t }));
  if (method === "random") {
    return seededShuffle(copy, seed).map((t, i) => ({ ...t, seed: i + 1 }));
  }
  if (method === "previous_ranking") {
    return copy
      .sort((a, b) => (a.previousRank ?? 9999) - (b.previousRank ?? 9999) || a.name.localeCompare(b.name))
      .map((t, i) => ({ ...t, seed: i + 1 }));
  }
  if (method === "regional_balanced") {
    // Interleave teams across regions/institutions so same region/institution spreads across bracket halves.
    const buckets = new Map<string, Team[]>();
    for (const t of copy) {
      const key = (t.institution || t.region || "default").toLowerCase();
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(t);
    }
    const keys = [...buckets.keys()].sort();
    const out: Team[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const k of keys) {
        const b = buckets.get(k)!;
        if (b.length > 0) {
          out.push(b.shift()!);
          added = true;
        }
      }
    }
    return out.map((t, i) => ({ ...t, seed: i + 1 }));
  }
  // manual
  return copy
    .sort((a, b) => (a.seed ?? 9999) - (b.seed ?? 9999) || a.name.localeCompare(b.name))
    .map((t, i) => ({ ...t, seed: t.seed ?? i + 1 }));
}

function makeMatch(partial: Partial<Match> & Pick<Match, "tournamentId" | "stageId" | "stageType" | "round" | "matchNumber">): Match {
  return {
    id: partial.id ?? randomUUID(),
    tournamentId: partial.tournamentId,
    stageId: partial.stageId,
    stageType: partial.stageType,
    groupName: partial.groupName,
    round: partial.round,
    matchNumber: partial.matchNumber,
    bracketSlot: partial.bracketSlot,
    homeTeamId: partial.homeTeamId ?? null,
    awayTeamId: partial.awayTeamId ?? null,
    homePlaceholder: partial.homePlaceholder,
    awayPlaceholder: partial.awayPlaceholder,
    nextMatchId: partial.nextMatchId,
    nextMatchSlot: partial.nextMatchSlot,
    loserNextMatchId: partial.loserNextMatchId,
    loserNextMatchSlot: partial.loserNextMatchSlot,
    isPreferredSlot: partial.isPreferredSlot ?? false,
    isLocked: partial.isLocked ?? false,
    status: partial.status ?? "scheduled",
    revision: 1,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Standard circle method round-robin generator with home/away alternation.
 * For even n, theoretical minimum home/away breaks is n - 2 (de Werra's theorem).
 */
export function generateRoundRobin(
  tournamentId: string,
  teams: Team[],
  options: {
    stageId?: string;
    stageType?: "group" | "league";
    groupName?: string;
    doubleRound?: boolean;
    mirrorSecondRound?: boolean;
    startMatchNumber?: number;
  } = {},
): Match[] {
  const stageId = options.stageId ?? (options.groupName ? `group-${options.groupName}` : "league-1");
  const stageType = options.stageType ?? (options.groupName ? "group" : "league");
  const ids: (string | null)[] = teams.map((t) => t.id);
  if (ids.length < 2) return [];
  if (ids.length % 2 === 1) {
    ids.push(null); // Bye
  }

  const n = ids.length;
  const numRounds = n - 1;
  const half = n / 2;
  const rotation = [...ids];
  const leg1: Match[] = [];
  let matchNo = options.startMatchNumber ?? 1;

  for (let r = 0; r < numRounds; r++) {
    for (let i = 0; i < half; i++) {
      let home = rotation[i];
      let away = rotation[n - 1 - i];
      if (!home || !away) continue;
      // Canonical home/away balancing following circle-method parity to approach n-2 breaks
      if (i === 0) {
        if (r % 2 === 1) [home, away] = [away, home];
      } else if (i % 2 === 1) {
        [home, away] = [away, home];
      }
      leg1.push(
        makeMatch({
          tournamentId,
          stageId,
          stageType,
          groupName: options.groupName,
          round: r + 1,
          matchNumber: matchNo++,
          homeTeamId: home,
          awayTeamId: away,
        }),
      );
    }
    // Rotate all except index 0 clockwise
    const last = rotation.pop()!;
    rotation.splice(1, 0, last);
  }

  if (!options.doubleRound) return leg1;

  const leg2: Match[] = [];
  const roundsOrder = options.mirrorSecondRound
    ? Array.from({ length: numRounds }, (_, i) => numRounds - i)
    : Array.from({ length: numRounds }, (_, i) => i + 1);

  roundsOrder.forEach((srcRound, idx) => {
    const srcMatches = leg1.filter((m) => m.round === srcRound);
    for (const m of srcMatches) {
      leg2.push(
        makeMatch({
          tournamentId,
          stageId,
          stageType,
          groupName: options.groupName,
          round: numRounds + idx + 1,
          matchNumber: matchNo++,
          homeTeamId: m.awayTeamId,
          awayTeamId: m.homeTeamId,
        }),
      );
    }
  });

  return [...leg1, ...leg2];
}

/**
 * Count total home/away breaks across all teams (consecutive H-H or A-A games).
 */
export function countHomeAwayBreaks(matches: Match[]): {
  totalBreaks: number;
  theoreticalMinimum: number;
  byTeam: Record<string, { pattern: string; breaks: number }>;
} {
  const byTeamSeq = new Map<string, { round: number; side: "H" | "A" }[]>();
  const sorted = [...matches].sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);
  for (const m of sorted) {
    if (!m.homeTeamId || !m.awayTeamId) continue;
    if (!byTeamSeq.has(m.homeTeamId)) byTeamSeq.set(m.homeTeamId, []);
    if (!byTeamSeq.has(m.awayTeamId)) byTeamSeq.set(m.awayTeamId, []);
    byTeamSeq.get(m.homeTeamId)!.push({ round: m.round, side: "H" });
    byTeamSeq.get(m.awayTeamId)!.push({ round: m.round, side: "A" });
  }
  let totalBreaks = 0;
  const byTeam: Record<string, { pattern: string; breaks: number }> = {};
  for (const [teamId, seq] of byTeamSeq.entries()) {
    const pattern = seq.map((s) => s.side).join("");
    let breaks = 0;
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].side === seq[i - 1].side) breaks++;
    }
    totalBreaks += breaks;
    byTeam[teamId] = { pattern, breaks };
  }
  const teamCount = byTeamSeq.size;
  const theoreticalMinimum = teamCount >= 2 && teamCount % 2 === 0 ? teamCount - 2 : 0;
  return { totalBreaks, theoreticalMinimum, byTeam };
}

/**
 * Standard tournament bracket seed order so seed 1 meets seed 2 only in the final.
 * e.g. size 8 -> [1, 8, 4, 5, 2, 7, 3, 6]
 */
export function bracketSeedOrder(bracketSize: number): number[] {
  let order = [1, 2];
  while (order.length < bracketSize) {
    const nextSize = order.length * 2;
    const expanded: number[] = [];
    for (const s of order) {
      expanded.push(s, nextSize + 1 - s);
    }
    order = expanded;
  }
  return order;
}

/**
 * Single elimination bracket generator with seeding, byes, optional 3rd-place match,
 * and institution protection swap in round 1.
 */
export function generateSingleElimination(
  tournamentId: string,
  teams: Team[],
  options: {
    stageId?: string;
    thirdPlaceMatch?: boolean;
    protectSameInstitution?: boolean;
    startMatchNumber?: number;
    placeholders?: string[];
  } = {},
): Match[] {
  const stageId = options.stageId ?? "knockout-1";
  const count = options.placeholders ? options.placeholders.length : teams.length;
  if (count < 2) return [];

  let size = 2;
  while (size < count) size *= 2;
  const totalRounds = Math.log2(size);
  const seedOrder = bracketSeedOrder(size);

  const orderedTeams: (Team | null)[] = options.placeholders
    ? options.placeholders.map((p, idx) => ({
        id: `PLACEHOLDER:${idx}`,
        tournamentId,
        name: p,
        shortName: p,
        status: "approved",
        feeStatus: "waived",
        seed: idx + 1,
        createdAt: "",
      }))
    : seedTeams(teams, "manual");

  // Optional protection: swap round-1 opponents if same institution collides
  const slotTeam: (Team | null)[] = seedOrder.map((s) => orderedTeams[s - 1] ?? null);
  if (options.protectSameInstitution && !options.placeholders) {
    for (let i = 0; i < size; i += 2) {
      const a = slotTeam[i];
      const b = slotTeam[i + 1];
      if (a && b && a.institution && b.institution && a.institution.toLowerCase() === b.institution.toLowerCase()) {
        for (let j = 0; j < size; j += 2) {
          if (j === i) continue;
          const c = slotTeam[j + 1];
          const d = slotTeam[j];
          const safe1 = !c || !a.institution || c.institution?.toLowerCase() !== a.institution.toLowerCase();
          const safe2 = !d || !b.institution || d.institution?.toLowerCase() !== b.institution.toLowerCase();
          if (safe1 && safe2) {
            slotTeam[i + 1] = c;
            slotTeam[j + 1] = b;
            break;
          }
        }
      }
    }
  }

  let matchNo = options.startMatchNumber ?? 1;
  const rounds: Match[][] = [];

  // Build rounds from 1..totalRounds
  for (let r = 1; r <= totalRounds; r++) {
    const matchCount = size / Math.pow(2, r);
    const roundMatches: Match[] = [];
    for (let m = 0; m < matchCount; m++) {
      const isFinal = r === totalRounds;
      roundMatches.push(
        makeMatch({
          tournamentId,
          stageId,
          stageType: isFinal ? "final" : "knockout",
          round: r,
          matchNumber: matchNo++,
          bracketSlot: `R${r}-M${m + 1}`,
          isPreferredSlot: r >= totalRounds - 1,
        }),
      );
    }
    rounds.push(roundMatches);
  }

  // Wire nextMatchId links
  for (let r = 0; r < rounds.length - 1; r++) {
    for (let m = 0; m < rounds[r].length; m++) {
      const next = rounds[r + 1][Math.floor(m / 2)];
      rounds[r][m].nextMatchId = next.id;
      rounds[r][m].nextMatchSlot = m % 2 === 0 ? "home" : "away";
    }
  }

  // Optional 3rd-place match wired from semifinals
  let thirdPlace: Match | undefined;
  if (options.thirdPlaceMatch && totalRounds >= 2) {
    thirdPlace = makeMatch({
      tournamentId,
      stageId,
      stageType: "third_place",
      round: totalRounds,
      matchNumber: matchNo++,
      bracketSlot: "3RD",
      homePlaceholder: "Loser SF1",
      awayPlaceholder: "Loser SF2",
      isPreferredSlot: true,
    });
    const semis = rounds[totalRounds - 2];
    if (semis[0]) {
      semis[0].loserNextMatchId = thirdPlace.id;
      semis[0].loserNextMatchSlot = "home";
    }
    if (semis[1]) {
      semis[1].loserNextMatchId = thirdPlace.id;
      semis[1].loserNextMatchSlot = "away";
    }
  }

  // Populate Round 1 and auto-advance byes (structural bracket seeding, not an automated cancellation)
  for (let m = 0; m < rounds[0].length; m++) {
    const tA = slotTeam[m * 2];
    const tB = slotTeam[m * 2 + 1];
    const match = rounds[0][m];
    if (options.placeholders) {
      match.homePlaceholder = tA?.name;
      match.awayPlaceholder = tB?.name;
    } else {
      match.homeTeamId = tA?.id ?? null;
      match.awayTeamId = tB?.id ?? null;
      match.homePlaceholder = tA ? undefined : "BYE";
      match.awayPlaceholder = tB ? undefined : "BYE";
      if ((tA && !tB) || (!tA && tB)) {
        const advTeam = tA ?? tB!;
        match.status = "confirmed";
        match.result = {
          homeScore: tA ? 1 : 0,
          awayScore: tB ? 1 : 0,
          winnerId: advTeam.id,
          note: "First-round seeding bye",
        };
        if (match.nextMatchId) {
          const next = rounds[1].find((nm) => nm.id === match.nextMatchId);
          if (next) {
            if (match.nextMatchSlot === "home") next.homeTeamId = advTeam.id;
            else next.awayTeamId = advTeam.id;
          }
        }
      }
    }
  }

  const all = rounds.flat();
  if (thirdPlace) all.push(thirdPlace);
  return all;
}

/**
 * Double Elimination generator: Winners bracket + Losers bracket + Grand Final.
 */
export function generateDoubleElimination(tournamentId: string, teams: Team[]): Match[] {
  const winners = generateSingleElimination(tournamentId, teams, {
    stageId: "de-winners",
    thirdPlaceMatch: false,
  });
  if (winners.length === 0) return [];

  const maxWRound = Math.max(...winners.map((m) => m.round));
  let matchNo = Math.max(...winners.map((m) => m.matchNumber)) + 1;
  const losers: Match[] = [];

  // Build simplified symmetric losers bracket rounds wired to winners drops
  let prevRoundIds: string[] = [];
  let lRound = 1;
  for (let wr = 1; wr < maxWRound; wr++) {
    const wMatches = winners.filter((m) => m.round === wr);
    const count = Math.max(1, Math.ceil(wMatches.length / 2));
    const currentRound: Match[] = [];
    for (let i = 0; i < count; i++) {
      const lm = makeMatch({
        tournamentId,
        stageId: "de-losers",
        stageType: "knockout",
        round: lRound,
        matchNumber: matchNo++,
        bracketSlot: `L-R${lRound}-M${i + 1}`,
        homePlaceholder: prevRoundIds[i * 2] ? `Winner L-R${lRound - 1}` : `Loser W-R${wr}-M${i * 2 + 1}`,
        awayPlaceholder: `Loser W-R${wr}-M${i * 2 + 2}`,
      });
      currentRound.push(lm);
      if (wMatches[i * 2]) {
        wMatches[i * 2].loserNextMatchId = lm.id;
        wMatches[i * 2].loserNextMatchSlot = "home";
      }
      if (wMatches[i * 2 + 1]) {
        wMatches[i * 2 + 1].loserNextMatchId = lm.id;
        wMatches[i * 2 + 1].loserNextMatchSlot = "away";
      }
      if (prevRoundIds[i]) {
        const prev = losers.find((x) => x.id === prevRoundIds[i]);
        if (prev) {
          prev.nextMatchId = lm.id;
          prev.nextMatchSlot = "home";
        }
      }
    }
    losers.push(...currentRound);
    prevRoundIds = currentRound.map((x) => x.id);
    lRound++;
  }

  const grandFinal = makeMatch({
    tournamentId,
    stageId: "de-final",
    stageType: "final",
    round: maxWRound + 1,
    matchNumber: matchNo++,
    bracketSlot: "GF",
    homePlaceholder: "Winners Bracket Champion",
    awayPlaceholder: "Losers Bracket Champion",
    isPreferredSlot: true,
  });

  const wFinal = winners.find((m) => m.round === maxWRound);
  if (wFinal) {
    wFinal.nextMatchId = grandFinal.id;
    wFinal.nextMatchSlot = "home";
    wFinal.stageType = "knockout";
  }
  const lFinal = losers[losers.length - 1];
  if (lFinal) {
    lFinal.nextMatchId = grandFinal.id;
    lFinal.nextMatchSlot = "away";
  }

  return [...winners, ...losers, grandFinal];
}

/**
 * Group Stage + Knockout generator with balanced snake seeding, configurable qualifiers,
 * and support for best third-placed teams.
 */
export function generateGroupKnockout(
  tournamentId: string,
  teams: Team[],
  options: {
    groupCount?: number;
    qualifiersPerGroup?: number;
    bestThirdCount?: number;
    doubleRoundGroups?: boolean;
    thirdPlaceMatch?: boolean;
  } = {},
): { teams: Team[]; matches: Match[]; groupNames: string[] } {
  const groupCount = options.groupCount ?? Math.max(2, Math.floor(teams.length / 4));
  const qualifiersPerGroup = options.qualifiersPerGroup ?? 2;
  const bestThirdCount = options.bestThirdCount ?? 0;
  const seeded = seedTeams(teams, "manual");
  const groupNames = Array.from({ length: groupCount }, (_, i) => String.fromCharCode(65 + i));
  const groupBuckets: Record<string, Team[]> = {};
  for (const gn of groupNames) groupBuckets[gn] = [];

  // Snake draft distribution across groups
  const assignedTeams: Team[] = [];
  seeded.forEach((team, idx) => {
    const row = Math.floor(idx / groupCount);
    const col = idx % groupCount;
    const gIdx = row % 2 === 0 ? col : groupCount - 1 - col;
    const gn = groupNames[gIdx];
    const updated = { ...team, groupName: gn };
    groupBuckets[gn].push(updated);
    assignedTeams.push(updated);
  });

  const matches: Match[] = [];
  let matchNo = 1;
  for (const gn of groupNames) {
    const gMatches = generateRoundRobin(tournamentId, groupBuckets[gn], {
      stageId: `group-${gn}`,
      stageType: "group",
      groupName: gn,
      doubleRound: options.doubleRoundGroups,
      startMatchNumber: matchNo,
    });
    matches.push(...gMatches);
    matchNo += gMatches.length;
  }

  // Build knockout placeholders with cross-group pairing (A1 vs B2, B1 vs A2, etc.)
  const placeholders: string[] = [];
  for (let q = 1; q <= qualifiersPerGroup; q++) {
    for (let i = 0; i < groupNames.length; i++) {
      const gn = groupNames[i];
      placeholders.push(`${ordinal(q)} Group ${gn}`);
    }
  }
  for (let k = 1; k <= bestThirdCount; k++) {
    placeholders.push(`Best 3rd #${k}`);
  }

  const koMatches = generateSingleElimination(tournamentId, [], {
    stageId: "knockout",
    thirdPlaceMatch: options.thirdPlaceMatch ?? true,
    startMatchNumber: matchNo,
    placeholders,
  });
  matches.push(...koMatches);

  return { teams: assignedTeams, matches, groupNames };
}

function ordinal(n: number): string {
  if (n === 1) return "1st";
  if (n === 2) return "2nd";
  if (n === 3) return "3rd";
  return `${n}th`;
}

/**
 * Swiss system pairing for a single round:
 * pairs teams with closest points while avoiding rematches; odd team gets a bye.
 */
export function generateSwissRound(
  tournamentId: string,
  teams: Team[],
  pointsByTeam: Record<string, number>,
  previousMatches: Match[],
  roundNumber: number,
  startMatchNumber = 1,
): { matches: Match[]; byeTeamId: string | null } {
  const playedPairs = new Set<string>();
  const hadBye = new Set<string>();
  for (const m of previousMatches) {
    if (m.homeTeamId && m.awayTeamId) {
      playedPairs.add([m.homeTeamId, m.awayTeamId].sort().join("::"));
    } else if (m.homeTeamId && !m.awayTeamId) {
      hadBye.add(m.homeTeamId);
    }
  }

  const sorted = [...teams].sort((a, b) => {
    const pd = (pointsByTeam[b.id] ?? 0) - (pointsByTeam[a.id] ?? 0);
    if (pd !== 0) return pd;
    return (a.seed ?? 9999) - (b.seed ?? 9999);
  });

  let byeTeamId: string | null = null;
  if (sorted.length % 2 === 1) {
    // Lowest-ranked team that hasn't had a bye yet
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (!hadBye.has(sorted[i].id)) {
        byeTeamId = sorted[i].id;
        sorted.splice(i, 1);
        break;
      }
    }
    if (!byeTeamId) {
      byeTeamId = sorted.pop()!.id;
    }
  }

  const matches: Match[] = [];
  const used = new Set<string>();
  let matchNo = startMatchNumber;

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (used.has(a.id)) continue;
    let opponent: Team | undefined;
    // Prefer closest opponent not yet played
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (used.has(b.id)) continue;
      const key = [a.id, b.id].sort().join("::");
      if (!playedPairs.has(key)) {
        opponent = b;
        break;
      }
    }
    // Fallback if all remaining opponents were already played
    if (!opponent) {
      opponent = sorted.slice(i + 1).find((b) => !used.has(b.id));
    }
    if (!opponent) break;
    used.add(a.id);
    used.add(opponent.id);
    matches.push(
      makeMatch({
        tournamentId,
        stageId: "swiss-1",
        stageType: "swiss",
        round: roundNumber,
        matchNumber: matchNo++,
        homeTeamId: a.id,
        awayTeamId: opponent.id,
      }),
    );
  }

  if (byeTeamId) {
    matches.push(
      makeMatch({
        tournamentId,
        stageId: "swiss-1",
        stageType: "swiss",
        round: roundNumber,
        matchNumber: matchNo++,
        homeTeamId: byeTeamId,
        awayTeamId: null,
        awayPlaceholder: "BYE",
        status: "confirmed",
        result: { homeScore: 1, awayScore: 0, winnerId: byeTeamId, note: "Swiss bye" },
      }),
    );
  }

  return { matches, byeTeamId };
}

/**
 * Multi-division ladder / promotion-relegation generator.
 */
export function generateLadderDivisions(
  tournamentId: string,
  teams: Team[],
  divisionCount = 2,
): { teams: Team[]; matches: Match[] } {
  const sorted = seedTeams(teams, "previous_ranking");
  const divisions = Array.from({ length: divisionCount }, (_, i) => `Division ${i + 1}`);
  const perDiv = Math.ceil(sorted.length / divisionCount);
  const updatedTeams: Team[] = [];
  const matches: Match[] = [];
  let matchNo = 1;

  for (let d = 0; d < divisionCount; d++) {
    const slice = sorted.slice(d * perDiv, (d + 1) * perDiv).map((t) => ({
      ...t,
      division: divisions[d],
      groupName: divisions[d],
    }));
    updatedTeams.push(...slice);
    const dm = generateRoundRobin(tournamentId, slice, {
      stageId: `div-${d + 1}`,
      stageType: "league",
      groupName: divisions[d],
      doubleRound: true,
      startMatchNumber: matchNo,
    });
    matches.push(...dm);
    matchNo += dm.length;
  }

  return { teams: updatedTeams, matches };
}

/**
 * Unified format dispatcher.
 */
export function generateFixturesForFormat(
  tournamentId: string,
  format: TournamentFormat,
  teams: Team[],
  options: {
    groupCount?: number;
    qualifiersPerGroup?: number;
    bestThirdCount?: number;
    thirdPlaceMatch?: boolean;
    mirrorSecondRound?: boolean;
    protectSameInstitution?: boolean;
    divisionCount?: number;
  } = {},
): { teams: Team[]; matches: Match[] } {
  switch (format) {
    case "single_round_robin":
      return { teams, matches: generateRoundRobin(tournamentId, teams, { doubleRound: false }) };
    case "double_round_robin":
    case "home_away":
      return {
        teams,
        matches: generateRoundRobin(tournamentId, teams, {
          doubleRound: true,
          mirrorSecondRound: options.mirrorSecondRound ?? true,
        }),
      };
    case "single_elimination":
      return {
        teams,
        matches: generateSingleElimination(tournamentId, teams, {
          thirdPlaceMatch: options.thirdPlaceMatch ?? true,
          protectSameInstitution: options.protectSameInstitution ?? true,
        }),
      };
    case "double_elimination":
      return { teams, matches: generateDoubleElimination(tournamentId, teams) };
    case "group_knockout": {
      const gk = generateGroupKnockout(tournamentId, teams, options);
      return { teams: gk.teams, matches: gk.matches };
    }
    case "swiss": {
      const res = generateSwissRound(tournamentId, teams, {}, [], 1, 1);
      return { teams, matches: res.matches };
    }
    case "ladder":
      return generateLadderDivisions(tournamentId, teams, options.divisionCount ?? 2);
    case "chained": {
      // League phase followed by top-4 knockout playoffs
      const league = generateRoundRobin(tournamentId, teams, { stageId: "phase-1-league", stageType: "league" });
      const playoffs = generateSingleElimination(tournamentId, [], {
        stageId: "phase-2-playoffs",
        thirdPlaceMatch: true,
        startMatchNumber: league.length + 1,
        placeholders: ["1st League", "2nd League", "3rd League", "4th League"],
      });
      return { teams, matches: [...league, ...playoffs] };
    }
    default:
      return { teams, matches: generateRoundRobin(tournamentId, teams) };
  }
}

/**
 * Advance winner (and loser when applicable) through linked knockout bracket slots.
 */
export function advanceBracket(matches: Match[], completedMatch: Match): Match[] {
  const winnerId = completedMatch.result?.winnerId;
  if (!winnerId) return matches;
  const loserId =
    completedMatch.homeTeamId === winnerId ? completedMatch.awayTeamId : completedMatch.homeTeamId;

  return matches.map((m) => {
    if (completedMatch.nextMatchId && m.id === completedMatch.nextMatchId) {
      if (completedMatch.nextMatchSlot === "home") return { ...m, homeTeamId: winnerId };
      if (completedMatch.nextMatchSlot === "away") return { ...m, awayTeamId: winnerId };
    }
    if (loserId && completedMatch.loserNextMatchId && m.id === completedMatch.loserNextMatchId) {
      if (completedMatch.loserNextMatchSlot === "home") return { ...m, homeTeamId: loserId };
      if (completedMatch.loserNextMatchSlot === "away") return { ...m, awayTeamId: loserId };
    }
    return m;
  });
}
