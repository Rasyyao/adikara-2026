"use client";

import { AlertTriangle, CheckCircle2, ChevronRight, Info, XCircle } from "lucide-react";
import { useState } from "react";
import type { TeacherInsights } from "@/lib/api/types";
import { contextLine, optionLine, wrongSummary } from "./insight-format";
import { EmptyNote, InsightCard, RateBar } from "./insight-panels";

const INITIAL_VISIBLE = 5;

/**
 * The questions most of the class got wrong, ranked by confidence so widely missed questions come before
 * low-sample ones. Shows the first 5 with a toggle to reveal the rest.
 */
export function HardestQuestions({ items }: { items: TeacherInsights["hardest_questions"] }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, INITIAL_VISIBLE);

  return (
    <InsightCard
      title="Soal Paling Banyak Salah"
      hint="Diurutkan dari yang paling pasti sulit: soal yang salah oleh banyak siswa didahulukan dari soal yang baru dijawab satu-dua siswa."
      icon={<AlertTriangle size={18} strokeWidth={2} className="text-rose-600" aria-hidden="true" />}
    >
      {items.length === 0 ? (
        <EmptyNote>Belum ada soal yang salah dijawab. Hasil analisis muncul setelah kuis dinilai.</EmptyNote>
      ) : (
        <>
          <ol className="divide-y divide-border/70">
            {visible.map((q) => {
              const wrongRate = q.wrong_rate ?? (q.answered > 0 ? q.wrong / q.answered : 0);
              const lowSample = q.low_sample ?? false;
              const context = contextLine(q) || q.topic;

              return (
                <li
                  key={`${q.quiz_id}:${q.question_id}`}
                  className="grid gap-4 px-5 py-5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6 sm:px-6"
                >
                  {/* Left column: wrong ratio, rose bar, and low-sample indicator */}
                  <div className="w-36 shrink-0" aria-label={wrongSummary(q)}>
                    <p className="font-heading text-h2 font-semibold tabular-nums leading-tight text-ink">
                      {q.wrong}/{q.answered}
                    </p>
                    <p className="mt-0.5 text-caption text-muted">siswa salah</p>
                    {/* a full red bar from one or two answers overstates the problem: few answers get a neutral bar */}
                    <RateBar rate={wrongRate} tone={lowSample ? "none" : "poor"} className="mt-2.5 h-2" />
                    {lowSample && (
                      <span className="mt-2.5 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-caption font-semibold text-amber-800">
                        <Info size={13} strokeWidth={2} aria-hidden="true" />
                        <span>Data sedikit</span>
                      </span>
                    )}
                  </div>

                  {/* Right column: source context, question, answer comparison, and missed students */}
                  <div className="min-w-0">
                    {context && <p className="text-caption text-muted">{context}</p>}

                    <p className="mt-1 max-w-[70ch] whitespace-pre-wrap text-body font-semibold text-ink">
                      {q.question}
                    </p>

                    <div className="mt-3.5 flex flex-col gap-2.5">
                      <div className="flex items-start gap-2">
                        <CheckCircle2
                          size={16}
                          strokeWidth={2.2}
                          className="mt-0.5 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                        <p className="min-w-0 max-w-[70ch] text-small text-ink">
                          <span className="mr-2 text-caption font-semibold uppercase tracking-wide text-emerald-700">
                            Jawaban benar
                          </span>
                          <span>{optionLine(q.answer, q.answer_text)}</span>
                        </p>
                      </div>

                      {q.top_wrong && (
                        <div className="flex items-start gap-2">
                          <XCircle
                            size={16}
                            strokeWidth={2.2}
                            className="mt-0.5 shrink-0 text-rose-600"
                            aria-hidden="true"
                          />
                          <p className="min-w-0 max-w-[70ch] text-small text-ink">
                            <span className="mr-2 text-caption font-semibold uppercase tracking-wide text-rose-700">
                              Paling banyak dipilih
                            </span>
                            <span>
                              {optionLine(q.top_wrong.key, q.top_wrong.text)}
                              <span className="text-muted"> · {q.top_wrong.count} siswa</span>
                            </span>
                          </p>
                        </div>
                      )}
                    </div>

                    {q.missed_by.length > 0 && (
                      <details className="group mt-3">
                        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md px-1 text-caption font-semibold text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                          <ChevronRight
                            size={14}
                            strokeWidth={2.2}
                            className="shrink-0 transition-transform duration-150 group-open:rotate-90"
                            aria-hidden="true"
                          />
                          <span>Siswa yang salah ({q.missed_by.length})</span>
                        </summary>
                        <p className="mt-1 max-w-[70ch] pl-5 text-small text-ink">{q.missed_by.join(", ")}</p>
                      </details>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {items.length > INITIAL_VISIBLE && (
            <div className="border-t border-border/60 px-5 py-3 sm:px-6">
              <button
                type="button"
                aria-expanded={showAll}
                onClick={() => setShowAll((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-surface px-4 text-small font-semibold text-ink transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {showAll ? "Tampilkan lebih sedikit" : `Tampilkan semua (${items.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </InsightCard>
  );
}
