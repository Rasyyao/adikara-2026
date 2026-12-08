import type { ProblemSummary } from "@/lib/api/types";

export type StepState = "done" | "todo" | "current";

export const PROBLEM_STEPS = [
  { key: "story", label: "Isi soal", hint: "Cerita masalah, tugas, dan petunjuk untuk siswa." },
  { key: "spec", label: "Fungsi & contoh", hint: "Nama fungsi, parameter, kasus uji, dan kotak blok." },
  { key: "key", label: "Kunci & uji", hint: "Susun kunci jawaban lalu uji hingga semua kasus lolos." },
  { key: "ready", label: "Siap", hint: "Tandai siap, lalu kirim dari sesi langsung." },
] as const;

export type ProblemStepKey = (typeof PROBLEM_STEPS)[number]["key"];

export interface ProblemStepView {
  key: ProblemStepKey;
  label: string;
  hint: string;
  state: StepState;
}

const ISSUE_PART: Record<string, string> = {
  story_missing: "cerita",
  prompt_missing: "tugas",
  function_missing: "fungsi",
  tests_missing: "kasus uji",
  examples_missing: "contoh & tes tersembunyi",
  key_failing: "kunci jawaban",
};

/** Menghitung status 4 langkah penyusunan soal bagi guru. */
export function problemSteps(input: {
  issues: readonly string[];
  status: "draft" | "ready";
  tested: boolean;
}): ProblemStepView[] {
  const issues = new Set(input.issues);
  const doneByKey: Record<ProblemStepKey, boolean> = {
    story: !issues.has("story_missing") && !issues.has("prompt_missing"),
    spec: !issues.has("function_missing") && !issues.has("tests_missing") && !issues.has("examples_missing"),
    key: !issues.has("key_failing") && (input.tested || input.status === "ready"),
    ready: input.status === "ready",
  };

  let foundCurrent = false;
  return PROBLEM_STEPS.map((step) => {
    if (doneByKey[step.key]) return { ...step, state: "done" };
    if (!foundCurrent) {
      foundCurrent = true;
      return { ...step, state: "current" };
    }
    return { ...step, state: "todo" };
  });
}

/** Menghasilkan daftar label ringkas untuk kartu soal di halaman daftar guru. */
export function problemChips(
  summary: Pick<ProblemSummary, "modes" | "examples" | "hidden_tests">,
): string[] {
  const chips: string[] = [];
  if (summary.modes.blocks || summary.examples > 0 || summary.hidden_tests > 0) {
    chips.push("Blok bebas");
    if (summary.examples > 0) chips.push(`${summary.examples} contoh`);
    if (summary.hidden_tests > 0) chips.push(`${summary.hidden_tests} tes tersembunyi`);
  } else {
    chips.push("Belum ada kasus uji");
  }
  if (summary.modes.code) chips.push("JavaScript");
  return chips;
}

/** Panduan satu baris yang tampil di bawah lencana status soal. */
export function nextStepLine(status: "draft" | "ready", issues: readonly string[] | number): string {
  if (status === "ready") return "Siap · kirim dari sesi langsung";
  if (typeof issues === "number") {
    return issues > 0 ? `Draf · lengkapi ${issues} bagian lagi` : "Draf · uji lalu tandai siap";
  }
  if (issues.length === 0) return "Draf · uji lalu tandai siap";
  const part = ISSUE_PART[issues[0]] ?? "soal";
  return `Draf · lengkapi ${part}`;
}

/** Mengubah jumlah masalah pada ringkasan daftar menjadi nilai yang dapat dijelaskan oleh `nextStepLine`. */
export function summaryIssues(item: Pick<ProblemSummary, "story" | "issues">): string[] | number {
  if (item.issues <= 0) return [];
  if (!item.story.trim()) return ["story_missing"];
  return item.issues;
}
