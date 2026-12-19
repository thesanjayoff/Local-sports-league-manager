import { randomUUID } from "node:crypto";
import type { AnomalyFlag, Match, MatchResultSummary, MatchStatus, Role, RuleSet, ScoringEvent } from "./types.ts";

const ALLOWED_TRANSITIONS: Record<MatchStatus, MatchStatus[]> = {
  scheduled: ["in_progress", "provisional", "postponed", "walkover", "forfeit", "abandoned", "cancelled"],
  in_progress: ["half_time", "provisional", "abandoned", "postponed", "forfeit"],
  half_time: ["in_progress", "provisional", "abandoned", "postponed"],
  provisional: ["confirmed", "disputed", "in_progress", "corrected"],
  confirmed: ["disputed", "corrected"],
  disputed: ["confirmed", "corrected"],
  corrected: ["confirmed", "disputed", "corrected"],
  postponed: ["scheduled", "cancelled"],
  abandoned: ["scheduled", "confirmed", "disputed", "corrected"],
  walkover: ["confirmed", "disputed", "corrected"],
  forfeit: ["confirmed", "disputed", "corrected"],
  cancelled: ["scheduled"],
};

export function canTransitionMatchStatus(from: MatchStatus, to: MatchStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isConfirmationComplete(match: Match, rules: RuleSet): { complete: boolean; missing: string[] } {
  const req = rules.confirmationRequirements;
  const conf = match.confirmations ?? {};
  const missing: string[] = [];
  if (req.scorer && !conf.scorer) missing.push("scorer");
  if (req.homeCaptain && !conf.homeCaptain) missing.push("homeCaptain");
  if (req.awayCaptain && !conf.awayCaptain) missing.push("awayCaptain");
  if (req.organiser && !conf.organiser) missing.push("organiser");
  return { complete: missing.length === 0, missing };
}

/**
 * Suspicious-pattern detector strictly for HUMAN REVIEW (never automatic punishment).
 */
export function detectMatchAnomalies(input: {
  match: Match;
  result: MatchResultSummary;
  rules: RuleSet;
  events: ScoringEvent[];
  assignedScorerIds: string[];
  postConfirmEditCount: number;
  actorId: string;
  actorRole: Role;
  nowIso?: string;
}): AnomalyFlag[] {
  const flags: AnomalyFlag[] = [];
  const nowIso = input.nowIso ?? new Date().toISOString();
  const { match, result, rules } = input;

  // 1. Impossible scores for sport sanity limits
  const totalScore = result.homeScore + result.awayScore;
  if (result.homeScore < 0 || result.awayScore < 0 || totalScore > rules.sanityLimits.maxTotalScore) {
    flags.push({
      id: randomUUID(),
      matchId: match.id,
      tournamentId: match.tournamentId,
      type: "impossible_score",
      severity: "high",
      summary: `Score ${result.homeScore}–${result.awayScore} exceeds sanity limit (${rules.sanityLimits.maxTotalScore}) for ${rules.name}.`,
      evidence: { homeScore: result.homeScore, awayScore: result.awayScore, limit: rules.sanityLimits.maxTotalScore },
      humanReviewStatus: "open",
      createdAt: nowIso,
    });
  }

  // 2. Many late edits after confirmation
  if (input.postConfirmEditCount >= 2) {
    flags.push({
      id: randomUUID(),
      matchId: match.id,
      tournamentId: match.tournamentId,
      type: "late_edits",
      severity: input.postConfirmEditCount >= 3 ? "high" : "warning",
      summary: `${input.postConfirmEditCount} edits recorded after match confirmation. Human review recommended.`,
      evidence: { postConfirmEditCount: input.postConfirmEditCount },
      humanReviewStatus: "open",
      createdAt: nowIso,
    });
  }

  // 3. Edit by unusual / unassigned account
  if (
    input.assignedScorerIds.length > 0 &&
    !input.assignedScorerIds.includes(input.actorId) &&
    input.actorRole !== "organiser" &&
    input.actorRole !== "super_admin"
  ) {
    flags.push({
      id: randomUUID(),
      matchId: match.id,
      tournamentId: match.tournamentId,
      type: "unusual_account",
      severity: "high",
      summary: `Account "${input.actorId}" (${input.actorRole}) submitted result outside assigned scorers.`,
      evidence: { actorId: input.actorId, actorRole: input.actorRole, assignedScorerIds: input.assignedScorerIds },
      humanReviewStatus: "open",
      createdAt: nowIso,
    });
  }

  // 4. Rapid undo/reversals burst
  const undoCount = input.events.filter((e) => e.type === "undo" || e.isCorrection).length;
  if (undoCount >= 5) {
    flags.push({
      id: randomUUID(),
      matchId: match.id,
      tournamentId: match.tournamentId,
      type: "rapid_reversals",
      severity: "warning",
      summary: `${undoCount} undo/correction events logged on Match #${match.matchNumber}.`,
      evidence: { undoCount },
      humanReviewStatus: "open",
      createdAt: nowIso,
    });
  }

  // 5. Excessive cards vs sport limit
  const totalCards =
    (result.homeCards?.green ?? 0) +
    (result.homeCards?.yellow ?? 0) +
    (result.homeCards?.secondYellowRed ?? 0) +
    (result.homeCards?.directRed ?? 0) +
    (result.awayCards?.green ?? 0) +
    (result.awayCards?.yellow ?? 0) +
    (result.awayCards?.secondYellowRed ?? 0) +
    (result.awayCards?.directRed ?? 0);
  if (totalCards > rules.sanityLimits.maxCardsPerMatch) {
    flags.push({
      id: randomUUID(),
      matchId: match.id,
      tournamentId: match.tournamentId,
      type: "excessive_cards",
      severity: "warning",
      summary: `${totalCards} cards recorded, above configured review threshold (${rules.sanityLimits.maxCardsPerMatch}).`,
      evidence: { totalCards, limit: rules.sanityLimits.maxCardsPerMatch },
      humanReviewStatus: "open",
      createdAt: nowIso,
    });
  }

  return flags;
}
