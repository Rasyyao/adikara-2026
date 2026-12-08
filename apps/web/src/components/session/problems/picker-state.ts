// Pure state derivation for Soal Blok items shown in the live-session picker.

export type PickerItemState =
  | { kind: "ready" }
  | { kind: "complete-draft" }
  | { kind: "incomplete-draft"; reason: string };

const ISSUE_LABELS: Record<string, string> = {
  story_missing: "Cerita soal belum diisi",
  prompt_missing: "Perintah soal belum diisi",
  no_mode: "Cara menjawab belum dipilih",
  solution_missing: "Kunci jawaban belum lengkap",
  container_empty: "Ada blok wadah yang masih kosong",
  code_tests_missing: "Kasus uji JavaScript belum lengkap",
};

/** Returns whether a Soal Blok is ready to send, a complete draft that can be marked ready and sent, or an incomplete draft with a reason. */
export function pickerItemState(p: { status: "draft" | "ready"; issues: number | string[] }): PickerItemState {
  if (p.status === "ready") return { kind: "ready" };

  if (Array.isArray(p.issues)) {
    const cleaned = p.issues.map((item) => item.trim()).filter(Boolean);
    if (cleaned.length === 0) return { kind: "complete-draft" };
    if (cleaned.length === 1) {
      return { kind: "incomplete-draft", reason: ISSUE_LABELS[cleaned[0]] ?? cleaned[0] };
    }
    return { kind: "incomplete-draft", reason: `Masih ada ${cleaned.length} bagian yang belum lengkap` };
  }

  const count = Number.isFinite(p.issues) ? Math.max(0, Math.floor(p.issues)) : 0;
  if (count === 0) return { kind: "complete-draft" };
  return { kind: "incomplete-draft", reason: `Masih ada ${count} bagian yang belum lengkap` };
}
