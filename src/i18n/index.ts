import { en } from "./en.ts";
import { ta } from "./ta.ts";
import type { Locale } from "../shared/config.ts";

export const dictionaries = { en, ta } as const;

export function getDict(locale: Locale = "en") {
  return locale === "ta" ? ta : en;
}

export function t(locale: Locale, path: string, vars?: Record<string, string | number>): string {
  const parts = path.split(".");
  let node: unknown = getDict(locale);
  for (const p of parts) {
    if (node && typeof node === "object" && p in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[p];
    } else {
      // Fallback to English
      let fallback: unknown = en;
      for (const fp of parts) {
        if (fallback && typeof fallback === "object" && fp in (fallback as Record<string, unknown>)) {
          fallback = (fallback as Record<string, unknown>)[fp];
        } else {
          return path;
        }
      }
      node = fallback;
      break;
    }
  }
  let text = typeof node === "string" ? node : path;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
