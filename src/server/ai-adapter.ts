import type { Match, Team } from "../shared/types.ts";

/**
 * Optional AI assistance adapter — strictly OFF by default.
 * Guardrails:
 * 1. Never modifies results, standings, or schedules.
 * 2. Strips/blocks children's personal data before constructing any prompt.
 * 3. Treats imported text/images as untrusted data (defends against prompt injection).
 * 4. Returns a preview of exactly what would be sent, requiring organiser confirmation.
 */
export interface AiConfig {
  enabled: boolean;
  provider: "disabled" | "local_ollama";
  endpoint?: string;
  model?: string;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  provider: "disabled",
};

export interface AiDraftResult {
  draftEn: string;
  draftTa: string;
  payloadPreview: Record<string, unknown>;
  requiresOrganiserReview: true;
  externalDataSent: false;
}

/**
 * Strip potential prompt-injection markers from untrusted imported sheets or announcements.
 */
export function sanitizeUntrustedText(raw: string): string {
  return raw
    .replace(/(ignore previous instructions|system:|assistant:|disregard above|<\/?script[^>]*>)/gi, "[filtered]")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .trim()
    .slice(0, 8000);
}

/**
 * Deterministic factual match summary draft (works locally with zero external API calls).
 */
export function draftMatchSummary(
  match: Match,
  homeTeam: Pick<Team, "name" | "tamilName">,
  awayTeam: Pick<Team, "name" | "tamilName">,
  isMinorTournament: boolean,
): AiDraftResult {
  const res = match.result;
  if (!res) {
    return {
      draftEn: `Match #${match.matchNumber}: ${homeTeam.name} vs ${awayTeam.name} is scheduled (${match.status}).`,
      draftTa: `போட்டி #${match.matchNumber}: ${homeTeam.tamilName ?? homeTeam.name} மற்றும் ${awayTeam.tamilName ?? awayTeam.name} (${match.status}).`,
      payloadPreview: {
        matchNumber: match.matchNumber,
        homeTeam: homeTeam.name,
        awayTeam: awayTeam.name,
        status: match.status,
        minorPiiExcluded: isMinorTournament,
      },
      requiresOrganiserReview: true,
      externalDataSent: false,
    };
  }
  const winnerNameEn = res.winnerId === match.homeTeamId ? homeTeam.name : res.winnerId === match.awayTeamId ? awayTeam.name : null;
  const winnerNameTa =
    res.winnerId === match.homeTeamId
      ? (homeTeam.tamilName ?? homeTeam.name)
      : res.winnerId === match.awayTeamId
        ? (awayTeam.tamilName ?? awayTeam.name)
        : null;

  const draftEn = winnerNameEn
    ? `Match #${match.matchNumber} (${match.status}): ${homeTeam.name} ${res.homeScore}–${res.awayScore} ${awayTeam.name}. Winner: ${winnerNameEn}.`
    : `Match #${match.matchNumber} (${match.status}): ${homeTeam.name} ${res.homeScore}–${res.awayScore} ${awayTeam.name} (Draw/Tie).`;

  const draftTa = winnerNameTa
    ? `போட்டி #${match.matchNumber} (${match.status}): ${homeTeam.tamilName ?? homeTeam.name} ${res.homeScore}–${res.awayScore} ${awayTeam.tamilName ?? awayTeam.name}. வெற்றி: ${winnerNameTa}.`
    : `போட்டி #${match.matchNumber} (${match.status}): ${homeTeam.tamilName ?? homeTeam.name} ${res.homeScore}–${res.awayScore} ${awayTeam.tamilName ?? awayTeam.name} (சமநிலை).`;

  return {
    draftEn,
    draftTa,
    payloadPreview: {
      matchNumber: match.matchNumber,
      homeTeam: homeTeam.name,
      awayTeam: awayTeam.name,
      homeScore: res.homeScore,
      awayScore: res.awayScore,
      status: match.status,
      minorPiiExcluded: true,
    },
    requiresOrganiserReview: true,
    externalDataSent: false,
  };
}

/**
 * Parse untrusted pasted team sheet text (CSV/TSV/lines) into structured draft rows
 * requiring mandatory organiser confirmation before import.
 */
export function parseUntrustedTeamSheet(rawText: string): {
  rows: { name: string; jerseyNumber: number; role: string }[];
  sanitizedLength: number;
  requiresOrganiserConfirmation: true;
  warning: string;
} {
  const clean = sanitizeUntrustedText(rawText);
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: { name: string; jerseyNumber: number; role: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(/[,\t|]+/).map((p) => p.trim());
    if (parts.length === 0 || !parts[0]) continue;
    const jersey = Number(parts[1]);
    rows.push({
      name: parts[0].slice(0, 80),
      jerseyNumber: Number.isFinite(jersey) && jersey > 0 ? Math.floor(jersey) : i + 1,
      role: (parts[2] ?? "player").slice(0, 40),
    });
  }
  return {
    rows,
    sanitizedLength: clean.length,
    requiresOrganiserConfirmation: true,
    warning: "Untrusted input parsed as a draft only. Confirm every row before saving.",
  };
}
