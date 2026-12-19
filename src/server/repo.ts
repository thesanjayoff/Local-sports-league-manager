import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { Match, Official, Player, RuleSet, Team, Tournament, Venue } from "../shared/types.ts";

export function upsertTournament(db: DatabaseSync, t: Tournament): void {
  db.prepare(`
    INSERT OR REPLACE INTO tournaments (
      id, festival_id, season_id, name, tamil_name, slug, sport, format, gender_category,
      age_category, age_reference_date, min_birth_year, max_birth_year, is_minor_tournament,
      rules_json, status, is_locked, start_date, end_date, upi_id, entry_fee_amount,
      retention_days, protest_window_minutes, public_display_default, registration_open,
      registration_token, registration_expires_at, sponsors_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    t.id,
    t.festivalId ?? null,
    t.seasonId ?? null,
    t.name,
    t.tamilName ?? null,
    t.slug,
    t.sport,
    t.format,
    t.genderCategory,
    t.ageCategory,
    t.ageReferenceDate ?? null,
    t.minBirthYear ?? null,
    t.maxBirthYear ?? null,
    t.isMinorTournament ? 1 : 0,
    JSON.stringify(t.rules),
    t.status,
    t.isLocked ? 1 : 0,
    t.startDate,
    t.endDate,
    t.upiId ?? null,
    t.entryFeeAmount ?? null,
    t.retentionDays,
    t.protestWindowMinutes,
    t.publicDisplayDefault,
    t.registrationOpen ? 1 : 0,
    t.registrationToken ?? null,
    t.registrationExpiresAt ?? null,
    JSON.stringify(t.sponsors ?? []),
    t.createdAt,
  );
}

export function rowToTournament(r: Record<string, unknown>): Tournament {
  return {
    id: String(r.id),
    festivalId: r.festival_id ? String(r.festival_id) : undefined,
    seasonId: r.season_id ? String(r.season_id) : undefined,
    name: String(r.name),
    tamilName: r.tamil_name ? String(r.tamil_name) : undefined,
    slug: String(r.slug),
    sport: String(r.sport) as Tournament["sport"],
    format: String(r.format) as Tournament["format"],
    genderCategory: String(r.gender_category) as Tournament["genderCategory"],
    ageCategory: String(r.age_category),
    ageReferenceDate: r.age_reference_date ? String(r.age_reference_date) : undefined,
    minBirthYear: r.min_birth_year != null ? Number(r.min_birth_year) : undefined,
    maxBirthYear: r.max_birth_year != null ? Number(r.max_birth_year) : undefined,
    isMinorTournament: Boolean(r.is_minor_tournament),
    rules: JSON.parse(String(r.rules_json)) as RuleSet,
    status: String(r.status) as Tournament["status"],
    isLocked: Boolean(r.is_locked),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    upiId: r.upi_id ? String(r.upi_id) : undefined,
    entryFeeAmount: r.entry_fee_amount != null ? Number(r.entry_fee_amount) : undefined,
    retentionDays: Number(r.retention_days),
    protestWindowMinutes: Number(r.protest_window_minutes),
    publicDisplayDefault: String(r.public_display_default) as Tournament["publicDisplayDefault"],
    registrationOpen: Boolean(r.registration_open),
    registrationToken: r.registration_token ? String(r.registration_token) : undefined,
    registrationExpiresAt: r.registration_expires_at ? String(r.registration_expires_at) : undefined,
    sponsors: r.sponsors_json ? JSON.parse(String(r.sponsors_json)) : [],
    createdAt: String(r.created_at),
  };
}

export function listTournaments(db: DatabaseSync): Tournament[] {
  const rows = db.prepare("SELECT * FROM tournaments ORDER BY start_date DESC, created_at DESC").all() as Record<string, unknown>[];
  return rows.map(rowToTournament);
}

export function getTournamentBySlugOrId(db: DatabaseSync, key: string): Tournament | null {
  const row = db
    .prepare("SELECT * FROM tournaments WHERE id = ? OR slug = ? LIMIT 1")
    .get(key, key) as Record<string, unknown> | undefined;
  return row ? rowToTournament(row) : null;
}

export function upsertTeam(db: DatabaseSync, team: Team): void {
  db.prepare(`
    INSERT OR REPLACE INTO teams (
      id, tournament_id, name, tamil_name, short_name, institution, region, group_name, division,
      seed, previous_rank, captain_name, manager_name, contact_phone, contact_email, status,
      fee_status, fee_amount, fee_paid_amount, fee_receipt, fee_notes, blocked_windows_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    team.id,
    team.tournamentId,
    team.name,
    team.tamilName ?? null,
    team.shortName,
    team.institution ?? null,
    team.region ?? null,
    team.groupName ?? null,
    team.division ?? null,
    team.seed ?? null,
    team.previousRank ?? null,
    team.captainName ?? null,
    team.managerName ?? null,
    team.contactPhone ?? null,
    team.contactEmail ?? null,
    team.status,
    team.feeStatus,
    team.feeAmount ?? null,
    team.feePaidAmount ?? null,
    team.feeReceipt ?? null,
    team.feeNotes ?? null,
    JSON.stringify(team.blockedWindows ?? []),
    team.createdAt,
  );
}

export function listTeams(db: DatabaseSync, tournamentId: string): Team[] {
  const rows = db
    .prepare("SELECT * FROM teams WHERE tournament_id = ? ORDER BY COALESCE(seed, 9999), name ASC")
    .all(tournamentId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    tournamentId: String(r.tournament_id),
    name: String(r.name),
    tamilName: r.tamil_name ? String(r.tamil_name) : undefined,
    shortName: String(r.short_name),
    institution: r.institution ? String(r.institution) : undefined,
    region: r.region ? String(r.region) : undefined,
    groupName: r.group_name ? String(r.group_name) : undefined,
    division: r.division ? String(r.division) : undefined,
    seed: r.seed != null ? Number(r.seed) : undefined,
    previousRank: r.previous_rank != null ? Number(r.previous_rank) : undefined,
    captainName: r.captain_name ? String(r.captain_name) : undefined,
    managerName: r.manager_name ? String(r.manager_name) : undefined,
    contactPhone: r.contact_phone ? String(r.contact_phone) : undefined,
    contactEmail: r.contact_email ? String(r.contact_email) : undefined,
    status: String(r.status) as Team["status"],
    feeStatus: String(r.fee_status) as Team["feeStatus"],
    feeAmount: r.fee_amount != null ? Number(r.fee_amount) : undefined,
    feePaidAmount: r.fee_paid_amount != null ? Number(r.fee_paid_amount) : undefined,
    feeReceipt: r.fee_receipt ? String(r.fee_receipt) : undefined,
    feeNotes: r.fee_notes ? String(r.fee_notes) : undefined,
    blockedWindows: r.blocked_windows_json ? JSON.parse(String(r.blocked_windows_json)) : [],
    createdAt: String(r.created_at),
  }));
}

export function upsertPlayer(db: DatabaseSync, p: Player): void {
  db.prepare(`
    INSERT OR REPLACE INTO players (
      id, team_id, tournament_id, full_name, tamil_name, jersey_number, role, category,
      date_of_birth, is_minor, guardian_name, guardian_consent_name, guardian_consent_photo,
      guardian_consent_at, public_display_mode, student_id_status, institution,
      suspended_matches_remaining, anonymized, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    p.id,
    p.teamId,
    p.tournamentId,
    p.fullName,
    p.tamilName ?? null,
    p.jerseyNumber,
    p.role,
    p.category ?? null,
    p.dateOfBirth ?? null,
    p.isMinor ? 1 : 0,
    p.guardianName ?? null,
    p.guardianConsentForName ? 1 : 0,
    p.guardianConsentForPhoto ? 1 : 0,
    p.guardianConsentAt ?? null,
    p.publicDisplayMode,
    p.studentIdStatus,
    p.institution ?? null,
    p.suspendedMatchesRemaining,
    p.anonymized ? 1 : 0,
    p.createdAt,
  );
}

export function listPlayers(db: DatabaseSync, tournamentId: string): Player[] {
  const rows = db
    .prepare("SELECT * FROM players WHERE tournament_id = ? ORDER BY team_id, jersey_number ASC")
    .all(tournamentId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    teamId: String(r.team_id),
    tournamentId: String(r.tournament_id),
    fullName: String(r.full_name),
    tamilName: r.tamil_name ? String(r.tamil_name) : undefined,
    jerseyNumber: Number(r.jersey_number),
    role: String(r.role),
    category: r.category ? String(r.category) : undefined,
    dateOfBirth: r.date_of_birth ? String(r.date_of_birth) : undefined,
    isMinor: Boolean(r.is_minor),
    guardianName: r.guardian_name ? String(r.guardian_name) : undefined,
    guardianConsentForName: Boolean(r.guardian_consent_name),
    guardianConsentForPhoto: Boolean(r.guardian_consent_photo),
    guardianConsentAt: r.guardian_consent_at ? String(r.guardian_consent_at) : undefined,
    publicDisplayMode: String(r.public_display_mode) as Player["publicDisplayMode"],
    studentIdStatus: String(r.student_id_status) as Player["studentIdStatus"],
    institution: r.institution ? String(r.institution) : undefined,
    suspendedMatchesRemaining: Number(r.suspended_matches_remaining),
    anonymized: Boolean(r.anonymized),
    createdAt: String(r.created_at),
  }));
}

export function upsertVenue(db: DatabaseSync, v: Venue): void {
  db.prepare(`
    INSERT OR REPLACE INTO venues (id, tournament_id, name, tamil_name, court_name, has_lights, has_seating, has_first_aid, map_url, address, availability_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    v.id,
    v.tournamentId ?? null,
    v.name,
    v.tamilName ?? null,
    v.courtName,
    v.hasLights ? 1 : 0,
    v.hasSeating ? 1 : 0,
    v.hasFirstAid ? 1 : 0,
    v.mapUrl ?? null,
    v.address ?? null,
    JSON.stringify(v.availability),
  );
}

export function listVenues(db: DatabaseSync, tournamentId?: string): Venue[] {
  const rows = tournamentId
    ? (db.prepare("SELECT * FROM venues WHERE tournament_id = ? OR tournament_id IS NULL").all(tournamentId) as Record<string, unknown>[])
    : (db.prepare("SELECT * FROM venues").all() as Record<string, unknown>[]);
  return rows.map((r) => ({
    id: String(r.id),
    tournamentId: r.tournament_id ? String(r.tournament_id) : undefined,
    name: String(r.name),
    tamilName: r.tamil_name ? String(r.tamil_name) : undefined,
    courtName: String(r.court_name),
    hasLights: Boolean(r.has_lights),
    hasSeating: Boolean(r.has_seating),
    hasFirstAid: Boolean(r.has_first_aid),
    mapUrl: r.map_url ? String(r.map_url) : undefined,
    address: r.address ? String(r.address) : undefined,
    availability: JSON.parse(String(r.availability_json)),
  }));
}

export function upsertOfficial(db: DatabaseSync, o: Official): void {
  db.prepare(`
    INSERT OR REPLACE INTO officials (id, tournament_id, name, tamil_name, role, qualification, institution, availability_json, blocked_windows_json, evaluation_notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    o.id,
    o.tournamentId ?? null,
    o.name,
    o.tamilName ?? null,
    o.role,
    o.qualification ?? null,
    o.institution ?? null,
    JSON.stringify(o.availability),
    JSON.stringify(o.blockedWindows),
    o.evaluationNotes ?? null,
  );
}

export function listOfficials(db: DatabaseSync, tournamentId?: string): Official[] {
  const rows = tournamentId
    ? (db.prepare("SELECT * FROM officials WHERE tournament_id = ? OR tournament_id IS NULL").all(tournamentId) as Record<string, unknown>[])
    : (db.prepare("SELECT * FROM officials").all() as Record<string, unknown>[]);
  return rows.map((r) => ({
    id: String(r.id),
    tournamentId: r.tournament_id ? String(r.tournament_id) : undefined,
    name: String(r.name),
    tamilName: r.tamil_name ? String(r.tamil_name) : undefined,
    role: String(r.role) as Official["role"],
    qualification: r.qualification ? String(r.qualification) : undefined,
    institution: r.institution ? String(r.institution) : undefined,
    availability: JSON.parse(String(r.availability_json)),
    blockedWindows: JSON.parse(String(r.blocked_windows_json)),
    evaluationNotes: r.evaluation_notes ? String(r.evaluation_notes) : undefined,
  }));
}

export function upsertMatch(db: DatabaseSync, m: Match): void {
  db.prepare(`
    INSERT OR REPLACE INTO matches (
      id, tournament_id, stage_id, stage_type, group_name, round, match_number, bracket_slot,
      home_team_id, away_team_id, home_placeholder, away_placeholder, next_match_id, next_match_slot,
      loser_next_match_id, loser_next_match_slot, venue_id, official_ids_json, scheduled_date,
      scheduled_start, scheduled_end, is_locked, is_preferred_slot, status, result_json,
      confirmations_json, revision, completed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    m.id,
    m.tournamentId,
    m.stageId,
    m.stageType,
    m.groupName ?? null,
    m.round,
    m.matchNumber,
    m.bracketSlot ?? null,
    m.homeTeamId ?? null,
    m.awayTeamId ?? null,
    m.homePlaceholder ?? null,
    m.awayPlaceholder ?? null,
    m.nextMatchId ?? null,
    m.nextMatchSlot ?? null,
    m.loserNextMatchId ?? null,
    m.loserNextMatchSlot ?? null,
    m.venueId ?? null,
    JSON.stringify(m.officialIds ?? []),
    m.scheduledDate ?? null,
    m.scheduledStart ?? null,
    m.scheduledEnd ?? null,
    m.isLocked ? 1 : 0,
    m.isPreferredSlot ? 1 : 0,
    m.status,
    m.result ? JSON.stringify(m.result) : null,
    m.confirmations ? JSON.stringify(m.confirmations) : null,
    m.revision,
    m.completedAt ?? null,
    m.createdAt,
  );
}

export function rowToMatch(r: Record<string, unknown>): Match {
  return {
    id: String(r.id),
    tournamentId: String(r.tournament_id),
    stageId: String(r.stage_id),
    stageType: String(r.stage_type) as Match["stageType"],
    groupName: r.group_name ? String(r.group_name) : undefined,
    round: Number(r.round),
    matchNumber: Number(r.match_number),
    bracketSlot: r.bracket_slot ? String(r.bracket_slot) : undefined,
    homeTeamId: r.home_team_id ? String(r.home_team_id) : null,
    awayTeamId: r.away_team_id ? String(r.away_team_id) : null,
    homePlaceholder: r.home_placeholder ? String(r.home_placeholder) : undefined,
    awayPlaceholder: r.away_placeholder ? String(r.away_placeholder) : undefined,
    nextMatchId: r.next_match_id ? String(r.next_match_id) : undefined,
    nextMatchSlot: r.next_match_slot ? (String(r.next_match_slot) as "home" | "away") : undefined,
    loserNextMatchId: r.loser_next_match_id ? String(r.loser_next_match_id) : undefined,
    loserNextMatchSlot: r.loser_next_match_slot ? (String(r.loser_next_match_slot) as "home" | "away") : undefined,
    venueId: r.venue_id ? String(r.venue_id) : undefined,
    officialIds: r.official_ids_json ? JSON.parse(String(r.official_ids_json)) : [],
    scheduledDate: r.scheduled_date ? String(r.scheduled_date) : undefined,
    scheduledStart: r.scheduled_start ? String(r.scheduled_start) : undefined,
    scheduledEnd: r.scheduled_end ? String(r.scheduled_end) : undefined,
    isLocked: Boolean(r.is_locked),
    isPreferredSlot: Boolean(r.is_preferred_slot),
    status: String(r.status) as Match["status"],
    result: r.result_json ? JSON.parse(String(r.result_json)) : undefined,
    confirmations: r.confirmations_json ? JSON.parse(String(r.confirmations_json)) : undefined,
    revision: Number(r.revision),
    completedAt: r.completed_at ? String(r.completed_at) : undefined,
    createdAt: String(r.created_at),
  };
}

export function listMatches(db: DatabaseSync, tournamentId: string): Match[] {
  const rows = db
    .prepare("SELECT * FROM matches WHERE tournament_id = ? ORDER BY match_number ASC")
    .all(tournamentId) as Record<string, unknown>[];
  return rows.map(rowToMatch);
}

export function getMatch(db: DatabaseSync, matchId: string): Match | null {
  const row = db.prepare("SELECT * FROM matches WHERE id = ? LIMIT 1").get(matchId) as Record<string, unknown> | undefined;
  return row ? rowToMatch(row) : null;
}

export function saveScheduleVersion(
  db: DatabaseSync,
  tournamentId: string,
  label: string,
  matches: Match[],
  fairness: unknown,
  createdBy: string,
): number {
  const last = db
    .prepare("SELECT COALESCE(MAX(version_number), 0) AS v FROM schedule_versions WHERE tournament_id = ?")
    .get(tournamentId) as { v: number };
  const nextVer = last.v + 1;
  db.prepare(`
    INSERT INTO schedule_versions (id, tournament_id, version_number, label, snapshot_json, fairness_json, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), tournamentId, nextVer, label, JSON.stringify(matches), JSON.stringify(fairness ?? null), createdBy, new Date().toISOString());
  return nextVer;
}
