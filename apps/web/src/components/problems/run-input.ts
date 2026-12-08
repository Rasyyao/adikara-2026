import type { Json } from "@/lib/api/types";
import { canonical } from "@/lib/block-program";

const NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;

/**
 * Parses a student's typed parameter input into a JSON value for running their block program:
 * - numbers (e.g. `75`, `-3.5`) -> number
 * - `true`/`false` (or `benar`/`salah`) -> boolean
 * - `null` -> null
 * - quoted JSON strings (e.g. `"75"`, `"halo"`) -> string
 * - JSON arrays (e.g. `[1, 2, 3]`) -> array
 * - anything else (plain text) -> string
 */
export function parseInput(text: string): Json {
  const trimmed = text.trim();
  if (trimmed === "") return "";

  if (trimmed === "true" || trimmed === "benar") return true;
  if (trimmed === "false" || trimmed === "salah") return false;
  if (trimmed === "null") return null;

  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string") return parsed;
    } catch {
      // Fall through to plain text.
    }
  }

  if (NUMBER_PATTERN.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed as Json[];
    } catch {
      // Fall through to plain text.
    }
  }

  return trimmed;
}

/** Formats a Json value back into an input string that round-trips cleanly through `parseInput`. */
export function formatInput(value: Json): string {
  if (typeof value === "string") {
    return parseInput(value) === value ? value : JSON.stringify(value);
  }
  return JSON.stringify(value);
}

/** Compares two argument lists structurally using the interpreter's canonical serialization. */
export function argsEqual(a: readonly Json[], b: readonly Json[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (canonical(a[i]) !== canonical(b[i])) return false;
  }
  return true;
}
