"use client";

import {
  AlertTriangle,
  BookOpenCheck,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  HelpCircle,
  ListChecks,
  RefreshCw,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getSessionFeedbackAction, requestSessionFeedbackAction } from "@/app/actions/insights";
import { Button } from "@/components/ui/button";
import type { PracticeQuestion, ReportFeedback, SessionReport } from "@/lib/api/types";
import { LETTERS, optionLine, practiceAsText } from "./insight-format";
import { InsightCard, dateTime } from "./insight-panels";

const POLL_MS = 3000;
const COPY_RESET_MS = 2000;
const CODE_HINT = /[;{}]|=>|\(\)|==|!=|console\.|Console\./;

const splitNames = (raw: string) =>
  raw
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);

function SectionBlock({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2 font-heading text-body font-semibold text-ink">
        <span className="text-primary">{icon}</span>
        <span>{title}</span>
      </h3>
      {children}
    </section>
  );
}

function LabeledRow({
  label,
  icon,
  tone = "default",
  children,
}: {
  label: string;
  icon?: ReactNode;
  tone?: "default" | "amber";
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p
        className={`flex items-center gap-1.5 text-caption font-semibold uppercase tracking-wide ${
          tone === "amber" ? "text-amber-800" : "text-muted"
        }`}
      >
        {icon}
        <span>{label}</span>
      </p>
      <p className="max-w-[70ch] text-small text-ink">{children}</p>
    </div>
  );
}

function PracticeCard({ item }: { item: PracticeQuestion }) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const answerIdx = LETTERS.indexOf(item.answer);
  const answerText = answerIdx >= 0 ? item.options[answerIdx] : undefined;

  const copyQuestion = async () => {
    try {
      await navigator.clipboard.writeText(practiceAsText(item));
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), COPY_RESET_MS);
    } catch {
      // Clipboard may be blocked in non-secure contexts; ignore silently.
    }
  };

  return (
    <article className="flex flex-col gap-4 rounded-lg border border-border/70 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {item.topic ? (
          <p className="text-caption font-semibold uppercase tracking-wide text-muted">{item.topic}</p>
        ) : (
          <span />
        )}
        <div aria-live="polite" className="shrink-0">
          <button
            type="button"
            onClick={copyQuestion}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-small font-semibold text-ink transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {copied ? (
              <Check size={15} strokeWidth={2.2} className="text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy size={15} strokeWidth={2} aria-hidden="true" />
            )}
            <span>{copied ? "Tersalin" : "Salin"}</span>
          </button>
        </div>
      </div>

      <p className="max-w-[70ch] whitespace-pre-wrap text-body font-semibold text-ink">{item.question}</p>

      {/* short options sit two per row so a card stays scannable; long ones (code, sentences) keep the full width */}
      {item.options.length > 0 && (
        <ol className={`grid gap-2 ${item.options.every((o) => o.length <= 40) ? "sm:grid-cols-2" : ""}`}>
          {item.options.map((opt, idx) => {
            const letter = LETTERS[idx] ?? String.fromCharCode(65 + idx);
            const isCorrect = revealed && letter === item.answer;
            return (
              <li
                key={`${letter}-${idx}`}
                className={`flex items-baseline gap-2.5 rounded-lg px-3.5 py-2.5 text-small text-ink ${
                  isCorrect ? "bg-emerald-50 font-semibold text-emerald-900" : "bg-bg/60"
                }`}
              >
                <span className="shrink-0 font-semibold text-muted">{letter}.</span>
                <span className={CODE_HINT.test(opt) ? "font-mono text-small" : ""}>{opt}</span>
              </li>
            );
          })}
        </ol>
      )}

      <div>
        <button
          type="button"
          aria-expanded={revealed}
          onClick={() => setRevealed((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-small font-semibold text-ink transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronDown
            size={16}
            strokeWidth={2}
            className={`transition-transform duration-150 ${revealed ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
          <span>{revealed ? "Sembunyikan jawaban" : "Lihat jawaban"}</span>
        </button>

        {revealed && (
          <div className="mt-3 space-y-2 border-l-2 border-emerald-500 bg-emerald-50/40 px-4 py-3">
            <p className="flex items-start gap-2 text-small font-semibold text-emerald-800">
              <CheckCircle2 size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>Jawaban: {optionLine(item.answer, answerText)}</span>
            </p>
            {item.explanation && <p className="max-w-[70ch] text-small text-ink">{item.explanation}</p>}
            {item.misconception && (
              <p className="max-w-[70ch] text-small text-ink">
                <span className="font-semibold text-muted">Miskonsepsi yang disasar: </span>
                {item.misconception}
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function NamePills({ raw }: { raw: string }) {
  const names = splitNames(raw);
  return (
    <div className="flex flex-wrap gap-1.5">
      {names.map((name, idx) => (
        <span
          key={`${name}-${idx}`}
          className="inline-flex items-center rounded-full bg-primary-tint px-2.5 py-0.5 text-caption font-semibold text-primary"
        >
          {name}
        </span>
      ))}
    </div>
  );
}

function Feedback({ feedback }: { feedback: ReportFeedback }) {
  const dataNote = feedback.data_note?.trim() ?? "";
  const focusTopics = feedback.focus_topics ?? [];
  const questions = feedback.questions ?? [];
  const practiceQuestions = feedback.practice_questions ?? [];
  const students = feedback.students ?? [];
  const nextSteps = feedback.next_steps ?? [];
  const hasReviewItems = focusTopics.length > 0 || questions.length > 0;

  return (
    <div className="space-y-8 px-5 py-6 sm:px-6">
      {(feedback.summary || dataNote) && (
        <div className="space-y-3">
          {feedback.summary && (
            <div className="rounded-xl border border-primary/20 bg-primary-tint/50 p-5">
              <p className="max-w-[75ch] text-body leading-relaxed text-ink">{feedback.summary}</p>
            </div>
          )}
          {dataNote && (
            <div
              role="note"
              className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5"
            >
              <AlertTriangle size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
              <div className="min-w-0 max-w-[70ch]">
                <p className="text-caption font-semibold uppercase tracking-wide text-amber-800">Data masih sedikit</p>
                <p className="mt-0.5 text-small text-ink">{dataNote}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {hasReviewItems && (
        <SectionBlock
          icon={<BookOpenCheck size={18} strokeWidth={2} aria-hidden="true" />}
          title="Yang paling perlu diulang"
        >
          <div className="grid gap-4 lg:grid-cols-2">
            {focusTopics.map((t, i) => (
              <article key={`topic-${i}-${t.topic}`} className="flex flex-col gap-3 rounded-lg border border-border/70 p-4">
                <h4 className="font-sans text-small font-semibold text-ink">{t.topic}</h4>
                {t.finding && <LabeledRow label="Temuan">{t.finding}</LabeledRow>}
                {t.suggestion && <LabeledRow label="Yang bisa Bapak/Ibu lakukan">{t.suggestion}</LabeledRow>}
              </article>
            ))}

            {questions.map((q, i) => (
              <article
                key={`question-${i}-${q.question}`}
                className="flex flex-col gap-3 rounded-lg border border-border/70 p-4"
              >
                <h4 className="font-sans text-small font-semibold text-ink">{q.question}</h4>
                {q.misconception && (
                  <LabeledRow
                    label="Kemungkinan miskonsepsi"
                    tone="amber"
                    icon={<AlertTriangle size={14} strokeWidth={2.2} className="shrink-0 text-amber-600" aria-hidden="true" />}
                  >
                    {q.misconception}
                  </LabeledRow>
                )}
                {q.suggestion && <LabeledRow label="Yang bisa Bapak/Ibu lakukan">{q.suggestion}</LabeledRow>}
              </article>
            ))}
          </div>
        </SectionBlock>
      )}

      {practiceQuestions.length > 0 && (
        <SectionBlock
          icon={<HelpCircle size={18} strokeWidth={2} aria-hidden="true" />}
          title="Soal latihan untuk kelas"
        >
          <div className="flex flex-col gap-4">
            {practiceQuestions.map((p, i) => (
              <PracticeCard key={`practice-${i}-${p.topic}`} item={p} />
            ))}
          </div>
        </SectionBlock>
      )}

      {students.length > 0 && (
        <SectionBlock
          icon={<UserRound size={18} strokeWidth={2} aria-hidden="true" />}
          title="Siswa yang perlu didampingi"
        >
          <table className="hidden w-full border-collapse text-left md:table">
            <thead>
              <tr className="border-b border-border/70">
                <th scope="col" className="w-48 pb-2.5 pr-4 text-caption font-semibold uppercase tracking-wide text-muted">
                  Siswa
                </th>
                <th scope="col" className="pb-2.5 pr-4 text-caption font-semibold uppercase tracking-wide text-muted">
                  Alasan
                </th>
                <th scope="col" className="pb-2.5 text-caption font-semibold uppercase tracking-wide text-muted">
                  Tindakan
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {students.map((s, i) => (
                <tr key={`student-row-${i}-${s.name}`}>
                  <td className="py-3.5 pr-4 align-top text-small text-ink">
                    <NamePills raw={s.name} />
                  </td>
                  <td className="max-w-[40ch] py-3.5 pr-4 align-top text-small text-ink">{s.reason}</td>
                  <td className="max-w-[40ch] py-3.5 align-top text-small text-ink">{s.action}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="flex flex-col divide-y divide-border/60 md:hidden">
            {students.map((s, i) => (
              <li key={`student-card-${i}-${s.name}`} className="space-y-3 py-4 first:pt-0 last:pb-0">
                <NamePills raw={s.name} />
                {s.reason && <LabeledRow label="Alasan">{s.reason}</LabeledRow>}
                {s.action && <LabeledRow label="Tindakan">{s.action}</LabeledRow>}
              </li>
            ))}
          </ul>
        </SectionBlock>
      )}

      {nextSteps.length > 0 && (
        <SectionBlock
          icon={<ListChecks size={18} strokeWidth={2} aria-hidden="true" />}
          title="Langkah pertemuan berikutnya"
        >
          <ol className="flex flex-col gap-3">
            {nextSteps.map((step, i) => (
              <li key={`step-${i}-${step}`} className="flex items-start gap-3 text-body text-ink">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-caption font-bold text-white">
                  {i + 1}
                </span>
                <span className="max-w-[70ch]">{step}</span>
              </li>
            ))}
          </ol>
        </SectionBlock>
      )}
    </div>
  );
}

/**
 * The AI's reading of a finished session's results: where most students fail, the likely misconception behind it, and
 * what to do next. Analysis is queued automatically when the session ends; the button handles older sessions or asks
 * again, polling until the worker has written the report.
 */
export function AiFeedback({ sessionId, initial, hasResults }: { sessionId: string; initial: SessionReport | null; hasResults: boolean }) {
  const [report, setReport] = useState<SessionReport | null>(initial);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = report?.status === "pending";

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(async () => {
      const result = await getSessionFeedbackAction(sessionId);
      if (result.ok && result.data && result.data.status !== "pending") setReport(result.data);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, sessionId]);

  const ask = async () => {
    setAsking(true);
    setError(null);
    const result = await requestSessionFeedbackAction(sessionId);
    setAsking(false);
    if (!result.ok) return setError(result.message);
    setReport(result.data);
  };

  const action = hasResults && !pending && (
    <Button variant={report ? "secondary" : "primary"} onClick={ask} loading={asking} className="shrink-0">
      {report ? <RefreshCw size={17} strokeWidth={1.85} aria-hidden="true" /> : <Sparkles size={17} strokeWidth={1.85} aria-hidden="true" />}
      {report ? "Analisis ulang" : "Buat analisis AI"}
    </Button>
  );

  return (
    <InsightCard
      title="Analisis & Umpan Balik AI"
      hint={
        report?.status === "done" && report.finished_at
          ? `Dibuat ${dateTime(report.finished_at)} dari hasil kuis dan kehadiran sesi ini.`
          : "AI membaca hasil kuis, soal yang paling banyak salah, dan kehadiran di sesi ini, lalu menyarankan apa yang perlu diulang."
      }
      icon={<Brain size={18} strokeWidth={2} aria-hidden="true" />}
      action={action}
    >
      {error && (
        <p role="alert" className="mx-5 mt-4 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-small text-danger sm:mx-6">
          {error}
        </p>
      )}
      <div aria-live="polite">
        {pending ? (
          <div className="flex items-center gap-3 px-5 py-8 sm:px-6">
            <span className="size-5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" aria-hidden="true" />
            <p className="text-small text-ink">AI sedang menganalisis hasil sesi… Biasanya kurang dari satu menit.</p>
          </div>
        ) : report?.status === "done" && report.feedback ? (
          <Feedback feedback={report.feedback} />
        ) : report?.status === "failed" ? (
          <p className="mx-5 my-5 rounded-md border border-danger/30 bg-danger/5 px-3 py-2.5 text-small text-ink sm:mx-6">
            {report.error ?? "Analisis gagal dibuat."} Tekan &ldquo;Analisis ulang&rdquo; untuk mencoba lagi.
          </p>
        ) : (
          <p className="px-5 py-8 text-center text-small text-muted sm:px-6">
            {hasResults
              ? "Belum ada analisis. Tekan “Buat analisis AI” untuk melihat di mana siswa paling banyak gagal dan apa yang sebaiknya dilakukan."
              : "Tidak ada kuis yang dikumpulkan di sesi ini, jadi tidak ada yang bisa dianalisis."}
          </p>
        )}
      </div>
    </InsightCard>
  );
}
