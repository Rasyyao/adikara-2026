import type { Json } from "@/lib/api/types";

const NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;

/** Memeriksa apakah sebuah nilai dapat disimpan sebagai JSON yang valid. */
function isJsonValue(value: unknown, depth = 0): value is Json {
  if (depth > 8) return false;
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1));
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).every((item) => isJsonValue(item, depth + 1));
  return false;
}

/**
 * Mengurai teks masukan kasus uji menjadi nilai JSON:
 * - angka (mis. `75`, `-3.5`) menjadi number
 * - `true` / `false` menjadi boolean, `null` menjadi null
 * - teks bertanda kutip ganda (`"75"`, `"tuntas"`) menjadi string
 * - daftar JSON (`[1, 2]`) menjadi array
 * - teks biasa lainnya menjadi string
 */
export function parseLiteral(text: string): Json {
  const trimmed = text.trim();
  if (trimmed === "") return "";

  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;

  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string") return parsed;
    } catch {
      // Lanjutkan sebagai teks biasa jika kutip tidak valid.
    }
  }

  if (NUMBER_PATTERN.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed) && isJsonValue(parsed)) return parsed;
    } catch {
      // Lanjutkan sebagai teks biasa jika daftar tidak valid.
    }
  }

  return trimmed;
}

/** Memformat nilai JSON ke bentuk teks yang kembali ke nilai sama saat diurai dengan `parseLiteral`. */
export function formatLiteral(value: Json): string {
  if (typeof value === "string") {
    if (value === "") return "";
    return parseLiteral(value) === value ? value : JSON.stringify(value);
  }
  return JSON.stringify(value);
}
