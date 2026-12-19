import { spawn } from "node:child_process";
import { resolve } from "node:path";
import type { Match, Official, Team, Venue } from "../shared/types.ts";

export interface ScheduleRequest {
  matches: Match[];
  teams: Team[];
  venues: Venue[];
  officials?: Official[];
  sharedPlayerTeamGroups?: string[][];
  previousAssignments?: Record<string, { venueId: string; date: string; start: string }>;
  matchDurationMinutes: number;
  changeoverMinutes?: number;
  minRestMinutes?: number;
  maxMatchesPerDay?: number;
  eveningStart?: string;
  timeLimitSeconds?: number;
  movePenalty?: number;
  assignOfficials?: boolean;
}

export interface ScheduleAssignment {
  matchId: string;
  venueId: string;
  venueName: string;
  date: string;
  dayIndex: number;
  start: string;
  end: string;
  officialIds: string[];
  moved: boolean;
}

export interface ScheduleRelaxation {
  action: string;
  label: string;
  params: Record<string, unknown>;
  estimatedImpact: string;
}

export interface FairnessReport {
  totalBreaks: number;
  theoreticalMinBreaks: number;
  venueUtilizationPct: number;
  tournamentSpanDays: number;
  lateSlotSpread: number;
  restSpreadMinutes: number;
  venues: { venueId: string; name: string; usedSlots: number; availableSlots: number; utilizationPct: number }[];
  teams: {
    teamId: string;
    teamName: string;
    matches: number;
    homeAwayPattern: string;
    breaks: number;
    lateSlots: number;
    maxMatchesInOneDay: number;
    minRestMinutes: number | null;
    avgRestMinutes: number | null;
  }[];
}

export interface ScheduleResponse {
  feasible: boolean;
  status: string;
  solveTimeMs: number;
  assignments: ScheduleAssignment[];
  movedCount: number;
  fairness?: FairnessReport;
  diagnosis: string[];
  relaxations: ScheduleRelaxation[];
}

const SOLVER_PATH = resolve(process.cwd(), "scheduler/cp_sat_solver.py");

export function solveSchedule(request: ScheduleRequest): Promise<ScheduleResponse> {
  const pythonBin = process.env.PYTHON_BIN ?? "python";
  return new Promise((resolvePromise, rejectPromise) => {
    const proc = spawn(pythonBin, [SOLVER_PATH], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    proc.on("error", (err) => rejectPromise(new Error(`Failed to launch OR-Tools solver: ${err.message}`)));
    proc.on("close", (code) => {
      if (code !== 0) {
        rejectPromise(new Error(`OR-Tools solver exited with code ${code}: ${stderr.trim()}`));
        return;
      }
      try {
        resolvePromise(JSON.parse(stdout) as ScheduleResponse);
      } catch (e) {
        rejectPromise(new Error(`Invalid JSON from OR-Tools solver: ${(e as Error).message}`));
      }
    });
    proc.stdin.write(JSON.stringify(request));
    proc.stdin.end();
  });
}

export function applyScheduleToMatches(matches: Match[], assignments: ScheduleAssignment[]): Match[] {
  const byId = new Map(assignments.map((a) => [a.matchId, a]));
  return matches.map((m) => {
    const a = byId.get(m.id);
    if (!a) return m;
    return {
      ...m,
      venueId: a.venueId,
      scheduledDate: a.date,
      scheduledStart: a.start,
      scheduledEnd: a.end,
      officialIds: a.officialIds.length ? a.officialIds : m.officialIds,
    };
  });
}

export interface ScheduleDiffItem {
  matchId: string;
  matchNumber: number;
  changeType: "moved" | "venue_changed" | "time_changed" | "added" | "removed";
  before?: { venueId?: string; date?: string; start?: string; end?: string };
  after?: { venueId?: string; date?: string; start?: string; end?: string };
}

export function diffSchedules(before: Match[], after: Match[]): ScheduleDiffItem[] {
  const bMap = new Map(before.map((m) => [m.id, m]));
  const aMap = new Map(after.map((m) => [m.id, m]));
  const diffs: ScheduleDiffItem[] = [];

  for (const m of after) {
    const prev = bMap.get(m.id);
    if (!prev) {
      diffs.push({
        matchId: m.id,
        matchNumber: m.matchNumber,
        changeType: "added",
        after: { venueId: m.venueId, date: m.scheduledDate, start: m.scheduledStart, end: m.scheduledEnd },
      });
      continue;
    }
    const venueChanged = prev.venueId !== m.venueId;
    const timeChanged = prev.scheduledDate !== m.scheduledDate || prev.scheduledStart !== m.scheduledStart;
    if (venueChanged || timeChanged) {
      diffs.push({
        matchId: m.id,
        matchNumber: m.matchNumber,
        changeType: venueChanged && timeChanged ? "moved" : venueChanged ? "venue_changed" : "time_changed",
        before: { venueId: prev.venueId, date: prev.scheduledDate, start: prev.scheduledStart, end: prev.scheduledEnd },
        after: { venueId: m.venueId, date: m.scheduledDate, start: m.scheduledStart, end: m.scheduledEnd },
      });
    }
  }
  for (const m of before) {
    if (!aMap.has(m.id)) {
      diffs.push({
        matchId: m.id,
        matchNumber: m.matchNumber,
        changeType: "removed",
        before: { venueId: m.venueId, date: m.scheduledDate, start: m.scheduledStart, end: m.scheduledEnd },
      });
    }
  }
  return diffs;
}

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Instant validation for manual drag-and-drop match moves on the calendar.
 */
export function validateManualMove(
  match: Match,
  target: { venueId: string; date: string; start: string; end: string },
  allMatches: Match[],
  teamsById: Map<string, Team>,
  minRestMinutes: number,
  maxMatchesPerDay: number,
): { valid: boolean; conflicts: string[] } {
  const conflicts: string[] = [];
  if (match.isLocked) conflicts.push("Match is locked. Unlock before moving.");
  const ns = toMin(target.start);
  const ne = toMin(target.end);

  const teamIds = [match.homeTeamId, match.awayTeamId].filter(Boolean) as string[];
  for (const tid of teamIds) {
    const team = teamsById.get(tid);
    for (const bw of team?.blockedWindows ?? []) {
      if (bw.date === target.date && ns < toMin(bw.end) && toMin(bw.start) < ne) {
        conflicts.push(`Team "${team?.name ?? tid}" is blocked during ${bw.date} ${bw.start}-${bw.end}.`);
      }
    }
  }

  const sameDayCount = new Map<string, number>();
  for (const other of allMatches) {
    if (other.id === match.id || !other.scheduledDate || !other.scheduledStart || !other.scheduledEnd) continue;
    if (other.scheduledDate !== target.date) continue;
    const os = toMin(other.scheduledStart);
    const oe = toMin(other.scheduledEnd);

    if (other.venueId === target.venueId && ns < oe && os < ne) {
      conflicts.push(`Venue overlap with Match #${other.matchNumber} (${other.scheduledStart}-${other.scheduledEnd}).`);
    }

    const otherTeams = [other.homeTeamId, other.awayTeamId].filter(Boolean) as string[];
    const shared = teamIds.filter((t) => otherTeams.includes(t));
    for (const tid of shared) {
      sameDayCount.set(tid, (sameDayCount.get(tid) ?? 0) + 1);
      const gap = os >= ne ? os - ne : ns >= oe ? ns - oe : -1;
      if (gap < minRestMinutes) {
        conflicts.push(
          `Team "${teamsById.get(tid)?.name ?? tid}" has less than ${minRestMinutes} min rest against Match #${other.matchNumber}.`,
        );
      }
    }
  }

  for (const [tid, cnt] of sameDayCount.entries()) {
    if (cnt + 1 > maxMatchesPerDay) {
      conflicts.push(`Team "${teamsById.get(tid)?.name ?? tid}" exceeds max ${maxMatchesPerDay} matches on ${target.date}.`);
    }
  }

  return { valid: conflicts.length === 0, conflicts };
}
