import type { Player, Team, Tournament } from "./types.ts";
import { computeAgeOnDate } from "./privacy.ts";

export interface EligibilityIssue {
  code:
    | "SQUAD_TOO_SMALL"
    | "SQUAD_TOO_LARGE"
    | "MISSING_MANDATORY_ROLE"
    | "AGE_OUT_OF_RANGE"
    | "MISSING_DOB"
    | "MINOR_CONSENT_MISSING"
    | "DUPLICATE_PLAYER_ACROSS_TEAMS"
    | "STUDENT_ID_UNVERIFIED"
    | "PLAYER_SUSPENDED"
    | "DUPLICATE_JERSEY_NUMBER"
    | "INSTITUTION_MISMATCH";
  severity: "error" | "warning";
  playerId?: string;
  message: string;
}

export interface EligibilityResult {
  eligible: boolean;
  issues: EligibilityIssue[];
}

export function checkTeamEligibility(
  tournament: Tournament,
  team: Team,
  teamPlayers: Player[],
  allTournamentPlayers: Player[],
  requireVerifiedStudentId = false,
): EligibilityResult {
  const issues: EligibilityIssue[] = [];
  const rules = tournament.rules.roster;
  const refDate = tournament.ageReferenceDate ?? tournament.startDate;

  if (teamPlayers.length < rules.minSquad) {
    issues.push({
      code: "SQUAD_TOO_SMALL",
      severity: "error",
      message: `Team "${team.name}" has ${teamPlayers.length} players, below minimum squad size of ${rules.minSquad}.`,
    });
  }
  if (teamPlayers.length > rules.maxSquad) {
    issues.push({
      code: "SQUAD_TOO_LARGE",
      severity: "error",
      message: `Team "${team.name}" has ${teamPlayers.length} players, above maximum squad size of ${rules.maxSquad}.`,
    });
  }

  for (const role of rules.mandatoryRoles) {
    const hasRole = teamPlayers.some((p) => p.role.toLowerCase() === role.toLowerCase());
    if (!hasRole) {
      issues.push({
        code: "MISSING_MANDATORY_ROLE",
        severity: "error",
        message: `Team "${team.name}" is missing mandatory role: ${role}.`,
      });
    }
  }

  const jerseySeen = new Set<number>();
  for (const player of teamPlayers) {
    if (jerseySeen.has(player.jerseyNumber)) {
      issues.push({
        code: "DUPLICATE_JERSEY_NUMBER",
        severity: "error",
        playerId: player.id,
        message: `Duplicate jersey number #${player.jerseyNumber} in team "${team.name}".`,
      });
    }
    jerseySeen.add(player.jerseyNumber);

    if (player.suspendedMatchesRemaining > 0) {
      issues.push({
        code: "PLAYER_SUSPENDED",
        severity: "warning",
        playerId: player.id,
        message: `Player #${player.jerseyNumber} has ${player.suspendedMatchesRemaining} suspended match(es) remaining.`,
      });
    }

    if (requireVerifiedStudentId && player.studentIdStatus !== "verified") {
      issues.push({
        code: "STUDENT_ID_UNVERIFIED",
        severity: "error",
        playerId: player.id,
        message: `Player #${player.jerseyNumber} student ID is "${player.studentIdStatus}" (verification required).`,
      });
    }

    if (tournament.minBirthYear || tournament.maxBirthYear || tournament.isMinorTournament) {
      if (!player.dateOfBirth) {
        issues.push({
          code: "MISSING_DOB",
          severity: "warning",
          playerId: player.id,
          message: `Player #${player.jerseyNumber} is missing date of birth for age-category check.`,
        });
      } else {
        const year = Number(player.dateOfBirth.slice(0, 4));
        const age = computeAgeOnDate(player.dateOfBirth, refDate);
        if (tournament.minBirthYear && year < tournament.minBirthYear) {
          issues.push({
            code: "AGE_OUT_OF_RANGE",
            severity: "error",
            playerId: player.id,
            message: `Player #${player.jerseyNumber} (age ${age} on ${refDate}) exceeds the age limit (born before ${tournament.minBirthYear}).`,
          });
        }
        if (tournament.maxBirthYear && year > tournament.maxBirthYear) {
          issues.push({
            code: "AGE_OUT_OF_RANGE",
            severity: "error",
            playerId: player.id,
            message: `Player #${player.jerseyNumber} (age ${age} on ${refDate}) is below the minimum age (born after ${tournament.maxBirthYear}).`,
          });
        }
        if (age < 18 && !player.guardianConsentForName && player.publicDisplayMode !== "jersey_only") {
          issues.push({
            code: "MINOR_CONSENT_MISSING",
            severity: "warning",
            playerId: player.id,
            message: `Minor player #${player.jerseyNumber} lacks guardian consent to publish name; will show jersey number only.`,
          });
        }
      }
    }

    if (!rules.allowMultiTeamPlayer && !player.anonymized) {
      const normalized = player.fullName.trim().toLowerCase();
      const dup = allTournamentPlayers.find(
        (other) =>
          other.id !== player.id &&
          other.teamId !== team.id &&
          !other.anonymized &&
          other.fullName.trim().toLowerCase() === normalized &&
          (other.dateOfBirth && player.dateOfBirth ? other.dateOfBirth === player.dateOfBirth : true),
      );
      if (dup) {
        issues.push({
          code: "DUPLICATE_PLAYER_ACROSS_TEAMS",
          severity: "error",
          playerId: player.id,
          message: `Player "${player.fullName}" appears on another team in the same tournament.`,
        });
      }
    }

    if (team.institution && player.institution && player.institution.toLowerCase() !== team.institution.toLowerCase()) {
      issues.push({
        code: "INSTITUTION_MISMATCH",
        severity: "warning",
        playerId: player.id,
        message: `Player #${player.jerseyNumber} institution ("${player.institution}") differs from team institution ("${team.institution}").`,
      });
    }
  }

  return {
    eligible: !issues.some((i) => i.severity === "error"),
    issues,
  };
}
