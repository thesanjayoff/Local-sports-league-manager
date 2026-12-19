import type { Player, PublicNameDisplay, Tournament } from "./types.ts";

/**
 * Compute exact age in completed years on a given reference date (YYYY-MM-DD).
 */
export function computeAgeOnDate(dateOfBirth: string, referenceDate: string): number {
  const dob = new Date(`${dateOfBirth}T00:00:00Z`);
  const ref = new Date(`${referenceDate}T00:00:00Z`);
  if (Number.isNaN(dob.getTime()) || Number.isNaN(ref.getTime())) {
    throw new Error("Invalid date format; expected YYYY-MM-DD.");
  }
  let age = ref.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = ref.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && ref.getUTCDate() < dob.getUTCDate())) {
    age--;
  }
  return age;
}

export function isMinorOnDate(dateOfBirth: string | undefined, referenceDate: string): boolean {
  if (!dateOfBirth) return false;
  return computeAgeOnDate(dateOfBirth, referenceDate) < 18;
}

/**
 * Format a player's name strictly respecting privacy display mode and minor consent.
 */
export function formatPublicPlayerName(
  player: Pick<Player, "fullName" | "tamilName" | "jerseyNumber" | "isMinor" | "guardianConsentForName" | "publicDisplayMode" | "anonymized">,
  locale: "en" | "ta" = "en",
  tournamentDefault: PublicNameDisplay = "full_name",
): string {
  if (player.anonymized) {
    return locale === "ta" ? `வீரர் #${player.jerseyNumber}` : `Player #${player.jerseyNumber}`;
  }
  // Minors without explicit guardian consent for name are ALWAYS displayed by jersey number only.
  if (player.isMinor && !player.guardianConsentForName) {
    return locale === "ta" ? `வீரர் #${player.jerseyNumber}` : `Player #${player.jerseyNumber}`;
  }
  const mode: PublicNameDisplay = player.publicDisplayMode ?? tournamentDefault;
  if (mode === "jersey_only") {
    return locale === "ta" ? `வீரர் #${player.jerseyNumber}` : `Player #${player.jerseyNumber}`;
  }
  const rawName = (locale === "ta" && player.tamilName ? player.tamilName : player.fullName).trim();
  if (mode === "first_initial") {
    const parts = rawName.split(/\s+/);
    if (parts.length === 1) return parts[0];
    const last = parts[parts.length - 1];
    return `${parts[0]} ${Array.from(last)[0] ?? ""}.`;
  }
  return rawName;
}

export interface PublicPlayerDTO {
  id: string;
  teamId: string;
  displayName: string;
  jerseyNumber: number;
  role: string;
  category?: string;
  suspendedMatchesRemaining: number;
  photoAllowed: boolean;
}

/**
 * Strip ALL private fields (dateOfBirth, guardianName, guardianConsentAt, studentIdStatus, raw fullName when restricted).
 */
export function toPublicPlayerDTO(
  player: Player,
  tournament: Pick<Tournament, "publicDisplayDefault">,
  locale: "en" | "ta" = "en",
): PublicPlayerDTO {
  return {
    id: player.id,
    teamId: player.teamId,
    displayName: formatPublicPlayerName(player, locale, tournament.publicDisplayDefault),
    jerseyNumber: player.jerseyNumber,
    role: player.role,
    category: player.category,
    suspendedMatchesRemaining: player.suspendedMatchesRemaining,
    photoAllowed: !player.anonymized && (!player.isMinor || player.guardianConsentForPhoto),
  };
}

/**
 * Anonymize a participant record after retention period or deletion request.
 * Preserves aggregate match statistics integrity without storing PII.
 */
export function anonymizePlayerRecord(player: Player): Player {
  return {
    ...player,
    fullName: `Anonymized Player #${player.jerseyNumber}`,
    tamilName: `அநாமதேய வீரர் #${player.jerseyNumber}`,
    dateOfBirth: undefined,
    guardianName: undefined,
    guardianConsentForName: false,
    guardianConsentForPhoto: false,
    guardianConsentAt: undefined,
    publicDisplayMode: "jersey_only",
    studentIdStatus: "not_required",
    institution: undefined,
    anonymized: true,
  };
}

export function isPastRetention(tournamentEndDate: string, retentionDays: number, nowDate = new Date()): boolean {
  const end = new Date(`${tournamentEndDate}T23:59:59Z`);
  if (Number.isNaN(end.getTime())) return false;
  const msPerDay = 86_400_000;
  return (nowDate.getTime() - end.getTime()) / msPerDay > retentionDays;
}
