import type { ScoringEvent } from "./types.ts";

export interface SyncMergeResult {
  merged: ScoringEvent[];
  insertedCount: number;
  duplicateCount: number;
  conflicts: {
    eventIdA: string;
    eventIdB: string;
    matchId: string;
    reason: string;
  }[];
}

/**
 * Conflict-safe, idempotent event-log merge for offline-first scoring.
 * - Deduplicates by globally unique `eventId`.
 * - Orders deterministically by `(recordedAt, deviceId, seq)`.
 * - Flags concurrent correction conflicts from different devices for human review.
 */
export function mergeEventLogs(existing: ScoringEvent[], incoming: ScoringEvent[]): SyncMergeResult {
  const byId = new Map<string, ScoringEvent>();
  for (const e of existing) {
    byId.set(e.eventId, e);
  }

  let insertedCount = 0;
  let duplicateCount = 0;
  const conflicts: SyncMergeResult["conflicts"] = [];
  const serverNow = new Date().toISOString();

  for (const ev of incoming) {
    if (byId.has(ev.eventId)) {
      duplicateCount++;
      continue;
    }

    // Check if another device submitted a conflicting correction for the same match within 60 seconds
    if (ev.isCorrection) {
      for (const cur of byId.values()) {
        if (
          cur.matchId === ev.matchId &&
          cur.isCorrection &&
          cur.deviceId !== ev.deviceId &&
          Math.abs(Date.parse(cur.recordedAt) - Date.parse(ev.recordedAt)) < 60_000
        ) {
          conflicts.push({
            eventIdA: cur.eventId,
            eventIdB: ev.eventId,
            matchId: ev.matchId,
            reason: `Concurrent corrections from devices ${cur.deviceId} and ${ev.deviceId} within 60s. Both preserved for organiser review.`,
          });
        }
      }
    }

    byId.set(ev.eventId, { ...ev, receivedAt: ev.receivedAt ?? serverNow });
    insertedCount++;
  }

  const merged = [...byId.values()].sort(
    (a, b) =>
      a.recordedAt.localeCompare(b.recordedAt) ||
      a.deviceId.localeCompare(b.deviceId) ||
      a.seq - b.seq,
  );

  return { merged, insertedCount, duplicateCount, conflicts };
}
