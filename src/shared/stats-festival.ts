import type { Match, Player, ScoringEvent, StandingRow, Team, Tournament } from "./types.ts";
import { formatPublicPlayerName } from "./privacy.ts";

export interface PlayerLeaderboardRow {
  playerId: string;
  displayName: string;
  teamId: string;
  teamName: string;
  goals: number;
  assists: number;
  raidPoints: number;
  tacklePoints: number;
  bonusPoints: number;
  runs: number;
  wickets: number;
  points: number;
  yellowCards: number;
  redCards: number;
}

export function computePlayerLeaderboards(
  tournament: Pick<Tournament, "publicDisplayDefault">,
  players: Player[],
  teamsById: Map<string, Team>,
  events: ScoringEvent[],
  locale: "en" | "ta" = "en",
): PlayerLeaderboardRow[] {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const undone = new Set<string>();
  for (const e of events) {
    if (e.undoneByEventId) undone.add(e.eventId);
    if (e.type === "undo" && typeof e.meta?.targetEventId === "string") undone.add(e.meta.targetEventId);
  }

  const agg = new Map<string, PlayerLeaderboardRow>();
  const ensure = (pid: string) => {
    if (agg.has(pid)) return agg.get(pid)!;
    const p = playerMap.get(pid);
    const team = p ? teamsById.get(p.teamId) : undefined;
    const row: PlayerLeaderboardRow = {
      playerId: pid,
      displayName: p ? formatPublicPlayerName(p, locale, tournament.publicDisplayDefault) : pid,
      teamId: p?.teamId ?? "",
      teamName: team ? (locale === "ta" && team.tamilName ? team.tamilName : team.name) : "",
      goals: 0,
      assists: 0,
      raidPoints: 0,
      tacklePoints: 0,
      bonusPoints: 0,
      runs: 0,
      wickets: 0,
      points: 0,
      yellowCards: 0,
      redCards: 0,
    };
    agg.set(pid, row);
    return row;
  };

  for (const e of events) {
    if (e.type === "undo" || undone.has(e.eventId)) continue;
    const val = e.value ?? 1;
    if (e.playerId) {
      const r = ensure(e.playerId);
      if (e.type === "goal") {
        r.goals += val;
        r.points += val;
      } else if (e.type === "assist") {
        r.assists += val;
      } else if (e.type === "raid_point" || e.type === "super_raid") {
        r.raidPoints += val;
        r.points += val;
      } else if (e.type === "tackle_point" || e.type === "super_tackle") {
        r.tacklePoints += val;
        r.points += val;
      } else if (e.type === "bonus_point") {
        r.bonusPoints += val;
        r.points += val;
      } else if (e.type === "run") {
        r.runs += val;
      } else if (e.type === "yellow_card") {
        r.yellowCards++;
      } else if (e.type === "red_card" || e.type === "second_yellow_red") {
        r.redCards++;
      } else if (["point", "ft", "fg2", "fg3"].includes(e.type)) {
        const pts = e.type === "fg3" ? 3 : e.type === "fg2" ? 2 : val;
        r.points += pts;
      }
    }
    if (typeof e.meta?.assistPlayerId === "string") {
      ensure(e.meta.assistPlayerId).assists += 1;
    }
    if (e.type === "wicket" && typeof e.meta?.bowlerId === "string") {
      ensure(e.meta.bowlerId).wickets += 1;
    }
  }

  return [...agg.values()].sort((a, b) => b.points - a.points || b.runs - a.runs || b.goals - a.goals || b.wickets - a.wickets);
}

export function computeCleanSheets(matches: Match[], teamsById: Map<string, Team>): { teamId: string; teamName: string; cleanSheets: number }[] {
  const counts = new Map<string, number>();
  for (const m of matches) {
    if (!m.result || !["confirmed", "corrected"].includes(m.status)) continue;
    if (m.homeTeamId && m.result.awayScore === 0) {
      counts.set(m.homeTeamId, (counts.get(m.homeTeamId) ?? 0) + 1);
    }
    if (m.awayTeamId && m.result.homeScore === 0) {
      counts.set(m.awayTeamId, (counts.get(m.awayTeamId) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([teamId, cleanSheets]) => ({ teamId, teamName: teamsById.get(teamId)?.name ?? teamId, cleanSheets }))
    .sort((a, b) => b.cleanSheets - a.cleanSheets);
}

/**
 * Multi-sport Festival overall championship points table.
 * Configurable points per placement (default: 1st = 10, 2nd = 7, 3rd = 5, 4th = 3).
 */
export function computeFestivalChampionship(
  sportStandings: { sportName: string; weight: number; rows: StandingRow[] }[],
  placementPoints: number[] = [10, 7, 5, 3],
): { institution: string; totalPoints: number; gold: number; silver: number; bronze: number; breakdown: string[] }[] {
  const map = new Map<string, { institution: string; totalPoints: number; gold: number; silver: number; bronze: number; breakdown: string[] }>();

  for (const ev of sportStandings) {
    ev.rows.slice(0, placementPoints.length).forEach((row, idx) => {
      const key = row.teamName.trim();
      if (!map.has(key)) {
        map.set(key, { institution: key, totalPoints: 0, gold: 0, silver: 0, bronze: 0, breakdown: [] });
      }
      const entry = map.get(key)!;
      const pts = placementPoints[idx] * ev.weight;
      entry.totalPoints += pts;
      if (idx === 0) entry.gold++;
      if (idx === 1) entry.silver++;
      if (idx === 2) entry.bronze++;
      entry.breakdown.push(`${ev.sportName}: #${idx + 1} (+${pts})`);
    });
  }

  return [...map.values()].sort(
    (a, b) => b.totalPoints - a.totalPoints || b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze,
  );
}
