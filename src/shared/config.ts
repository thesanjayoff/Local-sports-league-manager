/**
 * Single configuration constant for application branding and defaults.
 * Change APP_CONFIG.name (and APP_CONFIG.tamilName) here to rename the app everywhere.
 */
export const APP_CONFIG = {
  name: "Vilaiyattu",
  tamilName: "விளையாட்டு",
  slug: "vilaiyattu",
  version: "1.0.0",
  defaultLocale: "en" as const,
  supportedLocales: ["en", "ta"] as const,
  defaultTimezone: "Asia/Kolkata",
  defaultPort: Number(process.env.PORT ?? 3000),
  dataDir: process.env.DATA_DIR ?? "data",
  dbPath: process.env.DB_PATH ?? "data/vilaiyattu.db",
  backupDir: process.env.BACKUP_DIR ?? "data/backups",
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 5 * 1024 * 1024),
  defaultRetentionDays: Number(process.env.RETENTION_DAYS ?? 365),
  aiEnabledByDefault: false,
  telemetryEnabled: false,
  adsEnabled: false,
  bettingFeaturesEnabled: false,
  paymentHandlingEnabled: false,
} as const;

export type Locale = (typeof APP_CONFIG.supportedLocales)[number];

export function formatAppTitle(locale: Locale = "en"): string {
  return locale === "ta" ? `${APP_CONFIG.tamilName} (${APP_CONFIG.name})` : `${APP_CONFIG.name} (${APP_CONFIG.tamilName})`;
}
