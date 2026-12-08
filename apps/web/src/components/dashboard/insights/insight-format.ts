import type { PracticeQuestion } from "@/lib/api/types";

export const LETTERS = ["A", "B", "C", "D"] as const;

/** Human-readable Indonesian summary of how many students missed a question. */
export function wrongSummary(q: { wrong: number; answered: number }): string {
  return `${q.wrong} dari ${q.answered} siswa salah`;
}

/** Format an option letter with its full text, or just the letter when text is empty. */
export function optionLine(key: string, text?: string | null): string {
  const cleanKey = key.trim();
  const cleanText = text?.trim() ?? "";
  return cleanText ? `${cleanKey}. ${cleanText}` : cleanKey;
}

/** Build a single metadata line from material title, page and quiz title, skipping empties and duplicates. */
export function contextLine(q: {
  material_title?: string | null;
  page?: string | null;
  quiz_title?: string | null;
}): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const raw of [q.material_title, q.page, q.quiz_title]) {
    const clean = raw?.trim();
    if (!clean) continue;
    const normalized = clean.toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    parts.push(clean);
  }
  return parts.join(" · ");
}

/** Render a practice question as plain text ready for the clipboard. */
export function practiceAsText(
  p: Pick<PracticeQuestion, "question" | "options" | "answer" | "explanation">,
): string {
  const lines: string[] = [p.question.trim()];
  if (p.options.length > 0) {
    lines.push("");
    p.options.forEach((opt, i) => {
      const letter = LETTERS[i] ?? String.fromCharCode(65 + i);
      lines.push(optionLine(letter, opt));
    });
  }
  lines.push("");
  lines.push(`Jawaban: ${p.answer.trim()}`);
  const explanation = p.explanation.trim();
  if (explanation) {
    lines.push(explanation);
  }
  return lines.join("\n");
}
