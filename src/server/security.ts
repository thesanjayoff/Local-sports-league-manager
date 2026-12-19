import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { Role } from "../shared/types.ts";

export function hashSecret(secret: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? randomBytes(16).toString("hex");
  const derived = scryptSync(secret, actualSalt, 32).toString("hex");
  return { hash: derived, salt: actualSalt };
}

export function verifySecret(secret: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashSecret(secret, salt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * High-entropy unguessable token (256 bits) for registration links, invitations, and sessions.
 */
export function generateSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Fine-grained RBAC permissions matrix.
 */
export type Permission =
  | "tournament:create"
  | "tournament:edit"
  | "tournament:lock"
  | "rules:edit"
  | "team:manage_all"
  | "team:manage_own"
  | "player:view_private"
  | "schedule:generate"
  | "schedule:edit"
  | "match:score"
  | "match:confirm_organiser"
  | "match:correct_confirmed"
  | "discipline:decide"
  | "protest:file"
  | "protest:decide"
  | "audit:view"
  | "backup:export"
  | "privacy:delete"
  | "public:view";

const ROLE_PERMISSIONS: Record<Role, Set<Permission>> = {
  super_admin: new Set([
    "tournament:create",
    "tournament:edit",
    "tournament:lock",
    "rules:edit",
    "team:manage_all",
    "team:manage_own",
    "player:view_private",
    "schedule:generate",
    "schedule:edit",
    "match:score",
    "match:confirm_organiser",
    "match:correct_confirmed",
    "discipline:decide",
    "protest:file",
    "protest:decide",
    "audit:view",
    "backup:export",
    "privacy:delete",
    "public:view",
  ]),
  organiser: new Set([
    "tournament:create",
    "tournament:edit",
    "tournament:lock",
    "rules:edit",
    "team:manage_all",
    "team:manage_own",
    "player:view_private",
    "schedule:generate",
    "schedule:edit",
    "match:score",
    "match:confirm_organiser",
    "match:correct_confirmed",
    "discipline:decide",
    "protest:decide",
    "audit:view",
    "backup:export",
    "privacy:delete",
    "public:view",
  ]),
  co_organiser: new Set([
    "tournament:edit",
    "team:manage_all",
    "player:view_private",
    "schedule:edit",
    "match:score",
    "match:confirm_organiser",
    "audit:view",
    "public:view",
  ]),
  scorer: new Set(["match:score", "public:view"]),
  referee: new Set(["match:score", "match:confirm_organiser", "public:view"]),
  team_manager: new Set(["team:manage_own", "protest:file", "public:view"]),
  public_viewer: new Set(["public:view"]),
};

export function hasPermission(role: Role, perm: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(perm) ?? false;
}

export function canAccessTeamData(
  actor: { role: Role; teamId?: string | null },
  targetTeamId: string,
): boolean {
  if (hasPermission(actor.role, "team:manage_all")) return true;
  if (actor.role === "team_manager" && actor.teamId === targetTeamId) return true;
  return false;
}

/**
 * In-memory sliding-window rate limiter (zero external infra needed).
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private maxRequests: number;
  private windowMs: number;

  constructor(maxRequests = 120, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  allow(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= this.maxRequests) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }
}

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Neutralize spreadsheet formula injection (CSV/Excel cells starting with =, +, -, @, \t, \r).
 */
export function sanitizeCsvCell(input: unknown): string {
  let s = String(input ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replaceAll('"', '""')}"`;
}

/**
 * Validate uploaded image bytes via magic header (rejects SVG/HTML/EXE disguised as images).
 */
export function validateImageUpload(buffer: Buffer, maxBytes: number): { valid: boolean; mime?: string; error?: string } {
  if (buffer.length === 0) return { valid: false, error: "Empty upload." };
  if (buffer.length > maxBytes) return { valid: false, error: `File exceeds max size (${maxBytes} bytes).` };
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, mime: "image/jpeg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { valid: true, mime: "image/png" };
  }
  // WebP: RIFF....WEBP
  if (buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP") {
    return { valid: true, mime: "image/webp" };
  }
  return { valid: false, error: "Only JPEG, PNG, and WebP images are permitted." };
}

/**
 * AES-256-GCM end-to-end encrypted backup envelope with scrypt key derivation.
 */
export interface EncryptedBackupEnvelope {
  version: 1;
  algorithm: "aes-256-gcm";
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  createdAt: string;
}

export function encryptBackup(plaintextJson: string, passphrase: string): EncryptedBackupEnvelope {
  if (passphrase.length < 8) {
    throw new Error("Backup passphrase must be at least 8 characters.");
  }
  const salt = randomBytes(16);
  const key = scryptSync(passphrase, salt, 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextJson, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    version: 1,
    algorithm: "aes-256-gcm",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
    createdAt: new Date().toISOString(),
  };
}

export function decryptBackup(envelope: EncryptedBackupEnvelope, passphrase: string): string {
  const salt = Buffer.from(envelope.salt, "base64");
  const key = scryptSync(passphrase, salt, 32);
  const iv = Buffer.from(envelope.iv, "base64");
  const authTag = Buffer.from(envelope.authTag, "base64");
  const ciphertext = Buffer.from(envelope.ciphertext, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self';",
};
