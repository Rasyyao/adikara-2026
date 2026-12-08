"use client";

import { Activity, CheckCircle2, Code2, Loader2, Lock, Play, Puzzle, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { checkProblemAction, getProblemAction } from "@/app/actions/problems";
import { closeSessionProblemAction, problemResultsAction } from "@/app/actions/session-problems";
import { ProblemDialog } from "@/components/problems/problem-dialog";
import { asStudentChallenge, ProblemSolver } from "@/components/problems/problem-solver";
import { solutionFor } from "@/components/problems/solution";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { BlockCheck, Challenge, ProblemResults } from "@/lib/api/types";
import { gradeProgram, parseWorkspace, type Value } from "@/lib/block-program";
import type { LiveChannel } from "../board/live-sync";
import type { ProblemElement } from "../board/types";
import { useLiveRefresh } from "../use-live-refresh";

interface CachedBoardProblem {
  results?: ProblemResults;
  fallback?: { title: string; story: string; challenge: Challenge };
}

const problemCache = new Map<string, CachedBoardProblem>();
const inflightPrefetch = new Set<string>();

/** Pre-warms the problem data when a Soal Blok card is on the board so clicking it opens in 0ms without any loading flash. */
export function prefetchBoardProblem(sessionId: string, sessionProblemId: string, problemId?: string | null) {
  const key = `${sessionId}:${sessionProblemId}`;
  if (problemCache.has(key) || inflightPrefetch.has(key)) return;
  inflightPrefetch.add(key);
  void (async () => {
    try {
      const r = await problemResultsAction(sessionId, sessionProblemId);
      if (r.ok) {
        problemCache.set(key, { results: r.data });
        return;
      }
      if (problemId) {
        const p = await getProblemAction(problemId);
        if (p.ok) {
          problemCache.set(key, { fallback: { title: p.data.title, story: p.data.story, challenge: p.data.challenge } });
        }
      }
    } finally {
      inflightPrefetch.delete(key);
    }
  })();
}

export function gradeLocally(challenge: Challenge, workspace: unknown): BlockCheck {
  const allTests = challenge.code?.tests ?? [];
  const hasFlagged = allTests.some((t) => t.example === true);
  const exampleTests = hasFlagged ? allTests.filter((t) => t.example === true) : allTests.slice(0, 2);
  const hiddenTests = hasFlagged ? allTests.filter((t) => t.example !== true) : allTests.slice(2);

  const parsed = parseWorkspace(workspace);
  if (!parsed.program || parsed.errors.length > 0) {
    return {
      solved: false,
      errors: parsed.errors.length > 0 ? parsed.errors : ["Program belum valid."],
      examples: exampleTests.map((t) => ({ args: t.args, expected: t.expected, got: "", pass: false, error: null })),
      hidden: { passed: 0, total: hiddenTests.length },
    };
  }

  const exResults = gradeProgram(
    parsed.program,
    exampleTests.map((t) => ({ args: t.args as Value[], expected: t.expected })),
  );
  const hiddenResults = gradeProgram(
    parsed.program,
    hiddenTests.map((t) => ({ args: t.args as Value[], expected: t.expected })),
  );
  const examples = exampleTests.map((t, i) => ({
    args: t.args,
    expected: t.expected,
    got: exResults[i]?.got ?? "",
    pass: exResults[i]?.pass ?? false,
    error: exResults[i]?.error ?? null,
  }));
  const hiddenPassed = hiddenResults.filter((r) => r.pass).length;
  const totalTests = exampleTests.length + hiddenTests.length;
  const solved = totalTests > 0 && examples.every((e) => e.pass) && hiddenPassed === hiddenTests.length;
  return { solved, errors: [], examples, hidden: { passed: hiddenPassed, total: hiddenTests.length } };
}

const STATUS = {
  solved: { label: "Selesai", tone: "bg-success/10 text-success" },
  working: { label: "Mengerjakan", tone: "bg-primary-tint text-primary" },
  waiting: { label: "Belum membuka", tone: "bg-bg text-muted" },
} as const;

const duration = (ms: number | null) =>
  ms === null ? "–" : ms < 60_000 ? `${Math.round(ms / 1000)} dtk` : `${Math.floor(ms / 60_000)} mnt ${Math.round((ms % 60_000) / 1000)} dtk`;

/**
 * Opens when a Soal Blok card on the whiteboard is clicked on the teacher's board:
 * - "Pantau siswa" tab (default): shows live student progress and results for this problem.
 * - "Coba kerjakan" tab: loads the interactive BlockWorkspace & CodeEditor so the teacher can try or demonstrate solving it.
 */
export function BoardProblemDialog({
  sessionId,
  card,
  channel,
  sessionEnded = false,
  onClosedProblem,
  onClose,
}: {
  sessionId: string;
  card: ProblemElement;
  channel: LiveChannel | null;
  sessionEnded?: boolean;
  onClosedProblem: (sessionProblemId: string) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const cacheKey = `${sessionId}:${card.sessionProblemId}`;
  const cached = problemCache.get(cacheKey);
  const [tab, setTab] = useState<"results" | "solve">("results");
  const [results, setResults] = useState<ProblemResults | null>(() => cached?.results ?? null);
  const [fallbackProblem, setFallbackProblem] = useState<{ title: string; story: string; challenge: Challenge } | null>(() => cached?.fallback ?? null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [codeOf, setCodeOf] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await problemResultsAction(sessionId, card.sessionProblemId);
    if (r.ok) {
      problemCache.set(cacheKey, { results: r.data });
      setResults(r.data);
      setError(null);
      return;
    }
    if (card.problemId) {
      const p = await getProblemAction(card.problemId);
      if (p.ok) {
        const fb = { title: p.data.title, story: p.data.story, challenge: p.data.challenge };
        problemCache.set(cacheKey, { fallback: fb });
        setFallbackProblem(fb);
        setError(null);
        return;
      }
    }
    setError(r.message);
  }, [cacheKey, card.problemId, card.sessionProblemId, sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  useLiveRefresh(
    channel,
    (e) => (e.type === "problem" ? e.problemId === card.sessionProblemId : e.type === "presence"),
    () => void load(),
  );

  const closeProblem = async () => {
    setClosing(true);
    const res = await closeSessionProblemAction(sessionId, card.sessionProblemId);
    setClosing(false);
    if (!res.ok) return toast.error(res.message);
    toast.success("Soal Blok ditutup. Siswa tidak bisa menjawab lagi.");
    onClosedProblem(card.sessionProblemId);
    void load();
  };

  const problemData = results?.problem ?? fallbackProblem;
  const studentChallenge = useMemo(() => (problemData ? asStudentChallenge(problemData.challenge) : null), [problemData]);
  const solution = useMemo(() => (problemData ? solutionFor(problemData.challenge) : null), [problemData]);
  const problemClosed = results ? results.problem.status === "closed" : card.closed === true;
  const canClose = !sessionEnded && Boolean(results) && results?.problem.status === "open";
  const s = results?.summary;
  const share = s && s.joined ? Math.round((s.solved / s.joined) * 100) : 0;

  return (
    <ProblemDialog
      eyebrow={tab === "solve" ? "Soal Blok di Papan Tulis" : canClose ? "Pantau langsung" : "Hasil Soal Blok"}
      title={problemData?.title ?? card.title}
      onClose={onClose}
      fill={tab === "solve" && !error}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Mode tampilan Soal Blok" className="flex rounded-lg border border-border bg-bg p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "results"}
              onClick={() => setTab("results")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-caption font-semibold transition-colors ${
                tab === "results" ? "bg-primary text-white shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              <Activity size={13} strokeWidth={2.2} aria-hidden="true" />
              Pantau siswa ({s?.solved ?? 0}/{s?.joined ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "solve"}
              onClick={() => setTab("solve")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-caption font-semibold transition-colors ${
                tab === "solve" ? "bg-primary text-white shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              <Play size={13} strokeWidth={2.2} aria-hidden="true" />
              Coba kerjakan
            </button>
          </div>
          {canClose ? (
            <Button variant="secondary" onClick={closeProblem} loading={closing}>
              <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
              Tutup soal
            </Button>
          ) : sessionEnded ? (
            <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-bg px-2.5 py-1 text-caption font-semibold text-muted">
              <Lock size={13} strokeWidth={2} aria-hidden="true" />
              Sesi selesai
            </span>
          ) : problemClosed ? (
            <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-bg px-2.5 py-1 text-caption font-semibold text-muted">
              <Lock size={13} strokeWidth={2} aria-hidden="true" />
              Ditutup
            </span>
          ) : null}
        </div>
      }
    >
      {error ? (
        <p role="alert" className="p-5 text-small text-danger">
          {error}
        </p>
      ) : !problemData || !studentChallenge ? (
        <p className="flex items-center gap-2 p-5 text-small text-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat Soal Blok…
        </p>
      ) : tab === "solve" ? (
        <ProblemSolver
          title={problemData.title}
          story={problemData.story}
          challenge={studentChallenge}
          solution={solution}
          checkBlocks={async (workspace) => {
            if (card.problemId) {
              const res = await checkProblemAction(card.problemId, workspace);
              if (res.ok) return res;
            }
            return { ok: true, data: gradeLocally(problemData.challenge, workspace) };
          }}
        />
      ) : !results || !s ? (
        fallbackProblem ? (
          <p className="p-5 text-small text-muted">Hasil siswa tidak tersedia untuk kartu ini. Buka tab Coba kerjakan untuk melihat soal.</p>
        ) : (
          <p className="flex items-center gap-2 text-small text-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Memuat hasil siswa…
          </p>
        )
      ) : (
        <div className="mx-auto flex max-w-5xl flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
                <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
                Selesai
              </p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-success">
                {s.solved}/{s.joined}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
                <Puzzle size={14} strokeWidth={2} aria-hidden="true" />
                Dengan blok
              </p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-ink">{s.solved_blocks}</p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
                <Code2 size={14} strokeWidth={2} aria-hidden="true" />
                Dengan JavaScript
              </p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-ink">{s.solved_code}</p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
                <Users size={14} strokeWidth={2} aria-hidden="true" />
                Belum membuka
              </p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-ink">{Math.max(0, s.joined - s.opened)}</p>
            </div>
          </div>
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface">
              <span className="block h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${share}%` }} />
            </span>
            <span className="text-caption font-semibold tabular-nums text-muted">{share}% kelas selesai</span>
          </div>

          <section aria-label="Siswa" className="overflow-hidden rounded-lg border border-border bg-surface">
            {results.students.length === 0 ? (
              <p className="p-6 text-center text-small text-muted">Belum ada siswa di sesi ini.</p>
            ) : (
              <table className="w-full text-left text-small">
                <thead className="bg-bg text-caption font-semibold uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2">Siswa</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Tes lulus</th>
                    <th className="hidden px-4 py-2 sm:table-cell">Cara</th>
                    <th className="px-4 py-2">Percobaan</th>
                    <th className="hidden px-4 py-2 md:table-cell">Waktu</th>
                  </tr>
                </thead>
                <tbody>
                  {results.students.map((row) => {
                    const status = STATUS[row.status];
                    const tries = [
                      row.block_checks ? `${row.block_checks}× periksa` : null,
                      row.code_runs ? `${row.code_runs}× jalankan JS` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    const allPassed = Boolean(
                      row.last_check && row.last_check.total > 0 && row.last_check.passed === row.last_check.total,
                    );
                    const expanded = codeOf === row.student_id;
                    return (
                      <tr key={row.student_id} className="border-t border-border">
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-2 font-semibold text-ink">
                            <span className={`size-2 shrink-0 rounded-full ${row.online ? "bg-success" : "bg-border"}`} />
                            {row.name}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-caption font-semibold ${status.tone}`}>{status.label}</span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                          {row.last_check ? (
                            <span className={allPassed ? "font-semibold text-success" : "text-ink"}>
                              Tes lulus {row.last_check.passed}/{row.last_check.total}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="hidden px-4 py-2.5 sm:table-cell">
                          {row.solved_with === "blocks" ? (
                            <span className="inline-flex items-center gap-1 rounded-sm bg-primary-tint px-2 py-0.5 text-caption font-semibold text-primary">
                              <Puzzle size={12} strokeWidth={2} aria-hidden="true" />
                              Blok
                            </span>
                          ) : row.solved_with === "code" ? (
                            <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-bg px-2 py-0.5 text-caption font-semibold text-ink">
                              <Code2 size={12} strokeWidth={2} aria-hidden="true" />
                              JavaScript
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-muted">
                          <span className="block">{tries || "—"}</span>
                          {row.code_total !== null && (
                            <span className="block text-caption">
                              JS lulus {row.code_passed}/{row.code_total}
                            </span>
                          )}
                          {row.code && (
                            <button type="button" onClick={() => setCodeOf((c) => (c === row.student_id ? null : row.student_id))} className="text-caption font-semibold text-primary hover:underline">
                              {expanded ? "Sembunyikan kode" : "Lihat kode"}
                            </button>
                          )}
                          {expanded && row.code && <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-ink p-2.5 font-mono text-caption text-surface">{row.code}</pre>}
                        </td>
                        <td className="hidden px-4 py-2.5 tabular-nums text-muted md:table-cell">{duration(row.duration_ms)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </ProblemDialog>
  );
}
