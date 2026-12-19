import { createHash, randomUUID } from "node:crypto";
import type { AuditEntry, Role } from "./types.ts";

export const GENESIS_HASH = "0".repeat(64);

export function computeAuditHash(entry: Omit<AuditEntry, "hash">): string {
  const canonical = JSON.stringify({
    id: entry.id,
    seq: entry.seq,
    tournamentId: entry.tournamentId,
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    deviceId: entry.deviceId ?? null,
    reason: entry.reason ?? null,
    payloadJson: entry.payloadJson,
    prevHash: entry.prevHash,
    createdAt: entry.createdAt,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function createAuditEntry(input: {
  seq: number;
  prevHash: string;
  tournamentId: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: string;
  actorRole: Role;
  deviceId?: string;
  reason?: string;
  payload: unknown;
  createdAt?: string;
}): AuditEntry {
  const base: Omit<AuditEntry, "hash"> = {
    id: randomUUID(),
    seq: input.seq,
    tournamentId: input.tournamentId,
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    actorId: input.actorId,
    actorRole: input.actorRole,
    deviceId: input.deviceId,
    reason: input.reason,
    payloadJson: JSON.stringify(input.payload ?? {}),
    prevHash: input.prevHash || GENESIS_HASH,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  return {
    ...base,
    hash: computeAuditHash(base),
  };
}

export interface AuditVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq?: number;
  reason?: string;
}

/**
 * Verify the integrity of a sequential hash-chained audit log.
 * Detects any modification, insertion, deletion, or reordering of entries.
 */
export function verifyAuditChain(entries: AuditEntry[]): AuditVerificationResult {
  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenAtSeq: e.seq,
        reason: `Broken prevHash link at seq ${e.seq}: expected ${expectedPrev.slice(0, 12)}…, got ${e.prevHash.slice(0, 12)}….`,
      };
    }
    const { hash, ...rest } = e;
    const recomputed = computeAuditHash(rest);
    if (recomputed !== hash) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenAtSeq: e.seq,
        reason: `Payload or metadata tampered at seq ${e.seq}: recomputed hash mismatch.`,
      };
    }
    expectedPrev = hash;
  }
  return { valid: true, checkedCount: entries.length };
}
