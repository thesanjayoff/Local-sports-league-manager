import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { APP_CONFIG } from "../shared/config.ts";
import { createAuditEntry, GENESIS_HASH } from "../shared/audit.ts";
import type { AuditEntry, Role } from "../shared/types.ts";

let dbInstance: DatabaseSync | null = null;

export function openDatabase(path: string = APP_CONFIG.dbPath): DatabaseSync {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = openDatabase(APP_CONFIG.dbPath);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      tournament_id TEXT,
      team_id TEXT,
      match_id TEXT,
      device_id TEXT,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      tournament_id TEXT NOT NULL,
      team_id TEXT,
      match_id TEXT,
      role TEXT NOT NULL,
      pin_hash TEXT,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      used_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS festivals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tamil_name TEXT,
      slug TEXT UNIQUE NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      points_config_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seasons (
      id TEXT PRIMARY KEY,
      league_slug TEXT NOT NULL,
      name TEXT NOT NULL,
      tamil_name TEXT,
      year INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      promotion_count INTEGER NOT NULL DEFAULT 0,
      relegation_count INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      festival_id TEXT,
      season_id TEXT,
      name TEXT NOT NULL,
      tamil_name TEXT,
      slug TEXT UNIQUE NOT NULL,
      sport TEXT NOT NULL,
      format TEXT NOT NULL,
      gender_category TEXT NOT NULL,
      age_category TEXT NOT NULL,
      age_reference_date TEXT,
      min_birth_year INTEGER,
      max_birth_year INTEGER,
      is_minor_tournament INTEGER NOT NULL DEFAULT 0,
      rules_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      is_locked INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      upi_id TEXT,
      entry_fee_amount REAL,
      retention_days INTEGER NOT NULL DEFAULT 365,
      protest_window_minutes INTEGER NOT NULL DEFAULT 60,
      public_display_default TEXT NOT NULL DEFAULT 'full_name',
      registration_open INTEGER NOT NULL DEFAULT 1,
      registration_token TEXT,
      registration_expires_at TEXT,
      sponsors_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      tamil_name TEXT,
      short_name TEXT NOT NULL,
      institution TEXT,
      region TEXT,
      group_name TEXT,
      division TEXT,
      seed INTEGER,
      previous_rank INTEGER,
      captain_name TEXT,
      manager_name TEXT,
      contact_phone TEXT,
      contact_email TEXT,
      status TEXT NOT NULL DEFAULT 'approved',
      fee_status TEXT NOT NULL DEFAULT 'unpaid',
      fee_amount REAL,
      fee_paid_amount REAL,
      fee_receipt TEXT,
      fee_notes TEXT,
      blocked_windows_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      tamil_name TEXT,
      jersey_number INTEGER NOT NULL,
      role TEXT NOT NULL,
      category TEXT,
      date_of_birth TEXT,
      is_minor INTEGER NOT NULL DEFAULT 0,
      guardian_name TEXT,
      guardian_consent_name INTEGER NOT NULL DEFAULT 0,
      guardian_consent_photo INTEGER NOT NULL DEFAULT 0,
      guardian_consent_at TEXT,
      public_display_mode TEXT NOT NULL DEFAULT 'full_name',
      student_id_status TEXT NOT NULL DEFAULT 'not_required',
      institution TEXT,
      suspended_matches_remaining INTEGER NOT NULL DEFAULT 0,
      anonymized INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS venues (
      id TEXT PRIMARY KEY,
      tournament_id TEXT,
      name TEXT NOT NULL,
      tamil_name TEXT,
      court_name TEXT NOT NULL,
      has_lights INTEGER NOT NULL DEFAULT 0,
      has_seating INTEGER NOT NULL DEFAULT 0,
      has_first_aid INTEGER NOT NULL DEFAULT 1,
      map_url TEXT,
      address TEXT,
      availability_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS officials (
      id TEXT PRIMARY KEY,
      tournament_id TEXT,
      name TEXT NOT NULL,
      tamil_name TEXT,
      role TEXT NOT NULL,
      qualification TEXT,
      institution TEXT,
      availability_json TEXT NOT NULL,
      blocked_windows_json TEXT NOT NULL,
      evaluation_notes TEXT
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      stage_id TEXT NOT NULL,
      stage_type TEXT NOT NULL,
      group_name TEXT,
      round INTEGER NOT NULL,
      match_number INTEGER NOT NULL,
      bracket_slot TEXT,
      home_team_id TEXT,
      away_team_id TEXT,
      home_placeholder TEXT,
      away_placeholder TEXT,
      next_match_id TEXT,
      next_match_slot TEXT,
      loser_next_match_id TEXT,
      loser_next_match_slot TEXT,
      venue_id TEXT,
      official_ids_json TEXT,
      scheduled_date TEXT,
      scheduled_start TEXT,
      scheduled_end TEXT,
      is_locked INTEGER NOT NULL DEFAULT 0,
      is_preferred_slot INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled',
      result_json TEXT,
      confirmations_json TEXT,
      revision INTEGER NOT NULL DEFAULT 1,
      completed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scoring_events (
      event_id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      type TEXT NOT NULL,
      team_id TEXT,
      player_id TEXT,
      period INTEGER NOT NULL,
      clock_seconds INTEGER,
      value REAL,
      meta_json TEXT,
      recorded_at TEXT NOT NULL,
      received_at TEXT NOT NULL,
      undone_by_event_id TEXT,
      is_correction INTEGER NOT NULL DEFAULT 0,
      correction_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS schedule_versions (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      label TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      fairness_json TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      seq INTEGER NOT NULL UNIQUE,
      tournament_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      device_id TEXT,
      reason TEXT,
      payload_json TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS anomaly_flags (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      type TEXT NOT NULL,
      severity TEXT NOT NULL,
      summary TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      human_review_status TEXT NOT NULL DEFAULT 'open',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discipline_records (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      match_id TEXT,
      team_id TEXT NOT NULL,
      player_id TEXT,
      card_type TEXT NOT NULL,
      reason TEXT,
      fine_amount REAL,
      suspension_matches INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'proposed',
      approved_by TEXT,
      decision_notes TEXT,
      evidence_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protests (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      match_id TEXT NOT NULL,
      filed_by_team_id TEXT NOT NULL,
      filed_by_name TEXT NOT NULL,
      summary TEXT NOT NULL,
      evidence_text TEXT,
      evidence_files_json TEXT,
      status TEXT NOT NULL DEFAULT 'submitted',
      decision_notes TEXT,
      decided_by TEXT,
      decided_at TEXT,
      published INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      title TEXT NOT NULL,
      tamil_title TEXT,
      body TEXT NOT NULL,
      tamil_body TEXT,
      severity TEXT NOT NULL DEFAULT 'info',
      pinned INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS equipment_checklists (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      items_json TEXT NOT NULL,
      checked_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS awards (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      match_id TEXT,
      type TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      recipient_tamil_name TEXT,
      team_name TEXT NOT NULL,
      criteria TEXT,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      team_id TEXT,
      match_id TEXT,
      endpoint TEXT UNIQUE NOT NULL,
      keys_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS soft_deleted (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      deleted_by TEXT NOT NULL,
      deleted_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id);
    CREATE INDEX IF NOT EXISTS idx_teams_tournament ON teams(tournament_id);
    CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);
    CREATE INDEX IF NOT EXISTS idx_events_match ON scoring_events(match_id);
    CREATE INDEX IF NOT EXISTS idx_audit_tournament ON audit_log(tournament_id, seq);
  `);
}

export function appendAudit(
  db: DatabaseSync,
  input: {
    tournamentId: string;
    entityType: string;
    entityId: string;
    action: string;
    actorId: string;
    actorRole: Role;
    deviceId?: string;
    reason?: string;
    payload: unknown;
  },
): AuditEntry {
  const last = db
    .prepare("SELECT seq, hash FROM audit_log ORDER BY seq DESC LIMIT 1")
    .get() as { seq: number; hash: string } | undefined;
  const entry = createAuditEntry({
    seq: last ? last.seq + 1 : 1,
    prevHash: last ? last.hash : GENESIS_HASH,
    ...input,
  });
  db.prepare(`
    INSERT INTO audit_log (id, seq, tournament_id, entity_type, entity_id, action, actor_id, actor_role, device_id, reason, payload_json, prev_hash, hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.id,
    entry.seq,
    entry.tournamentId,
    entry.entityType,
    entry.entityId,
    entry.action,
    entry.actorId,
    entry.actorRole,
    entry.deviceId ?? null,
    entry.reason ?? null,
    entry.payloadJson,
    entry.prevHash,
    entry.hash,
    entry.createdAt,
  );
  return entry;
}

export function listAuditEntries(db: DatabaseSync, tournamentId?: string): AuditEntry[] {
  const rows = tournamentId
    ? (db.prepare("SELECT * FROM audit_log WHERE tournament_id = ? ORDER BY seq ASC").all(tournamentId) as Record<string, unknown>[])
    : (db.prepare("SELECT * FROM audit_log ORDER BY seq ASC").all() as Record<string, unknown>[]);
  return rows.map((r) => ({
    id: String(r.id),
    seq: Number(r.seq),
    tournamentId: String(r.tournament_id),
    entityType: String(r.entity_type),
    entityId: String(r.entity_id),
    action: String(r.action),
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role) as Role,
    deviceId: r.device_id ? String(r.device_id) : undefined,
    reason: r.reason ? String(r.reason) : undefined,
    payloadJson: String(r.payload_json),
    prevHash: String(r.prev_hash),
    hash: String(r.hash),
    createdAt: String(r.created_at),
  }));
}
