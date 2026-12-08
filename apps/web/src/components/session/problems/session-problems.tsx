"use client";

import { Activity, BarChart3, CheckCircle2, ChevronDown, Code2, Loader2, Lock, Play, Plus, Puzzle, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { checkProblemAction } from "@/app/actions/problems";
import { closeSessionProblemAction, listSessionProblemsAction, problemResultsAction } from "@/app/actions/session-problems";
import { ProblemDialog } from "@/components/problems/problem-dialog";
import { asStudentChallenge, ProblemSolver } from "@/components/problems/problem-solver";
import { solutionFor } from "@/components/problems/solution";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { ProblemResults, SessionProblemView } from "@/lib/api/types";
import type { LiveChannel } from "../board/live-sync";
import { useLiveRefresh } from "../use-live-refresh";
import { gradeLocally } from "./board-problem-dialog";
import { ProblemPickerModal, type BoardProblemPayload } from "./problem-picker";

export type { BoardProblemPayload };

type Row = SessionProblemView & { opened: number; solved: number };

const ModeChips = ({ modes }: { modes: SessionProblemView["modes"] }) => (
  <span className="inline-flex gap-1">
    {modes.blocks && (
      <span className="inline-flex items-center gap-1 rounded-sm bg-bg px-1.5 py-0.5 text-caption font-semibold text-muted">
        <Puzzle size={12} strokeWidth={2} aria-hidden="true" />
        Blok
      </span>
    )}
    {modes.code && (
      <span className="inline-flex items-center gap-1 rounded-sm bg-bg px-1.5 py-0.5 font-mono text-caption font-semibold text-muted">
        <Code2 size={12} strokeWidth={2} aria-hidden="true" />
        JS
      </span>
    )}
  </span>
);

/**
 * Soal Blok controls in a live session: the teacher picks a problem, places it on the whiteboard (so it can be solved
 * on the board) and sends it to every student's screen.
 */
export function SessionProblems({
  sessionId,
  materialId,
  channel,
  live,
  sessionEnded = false,
  onPutOnBoard,
}: {
  sessionId: string;
  materialId: string | null;
  channel: LiveChannel | null;
  live: boolean;
  sessionEnded?: boolean;
  onPutOnBoard?: (problem: BoardProblemPayload) => void;
}) {
  const [items, setItems] = useState<Row[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [watching, setWatching] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => listSessionProblemsAction(sessionId).then((r) => r.ok && setItems(r.data.items)), [sessionId]);
  useEffect(() => {
    let alive = true;
    listSessionProblemsAction(sessionId).then((r) => alive && r.ok && setItems(r.data.items));
    return () => {
      alive = false;
    };
  }, [sessionId]);
  useLiveRefresh(channel, (e) => e.type === "problem", () => void load());

  const open = (items ?? []).filter((p) => p.status === "open").reverse();
  const closed = (items ?? []).filter((p) => p.status === "closed").reverse();

  // A compact bar that sits next to the session tabs, so the whiteboard keeps its height: the problems being worked on
  // as chips, the closed ones behind a small dropdown, and the send button.
  return (
    <section aria-label="Soal Blok" className="flex flex-wrap items-center justify-end gap-2">
      {open.length > 0 && (
        <ul aria-label="Soal Blok yang sedang dikerjakan" className="flex min-w-0 flex-wrap items-center gap-2">
          {open.map((p) => (
            <ProblemChip
              key={p.id}
              problem={p}
              onWatch={() => setWatching(p.id)}
              onPutOnBoard={
                onPutOnBoard
                  ? () =>
                      onPutOnBoard({
                        sessionProblemId: p.id,
                        problemId: p.problem_id,
                        title: p.title,
                        modes: p.modes,
                      })
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {closed.length > 0 && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowAll((s) => !s)}
            aria-expanded={showAll}
            className="inline-flex min-h-10 items-center gap-1 rounded-md px-2 text-caption font-semibold text-muted hover:bg-surface hover:text-ink"
          >
            <ChevronDown size={14} strokeWidth={2} className={`transition-transform ${showAll ? "rotate-180" : ""}`} aria-hidden="true" />
            {closed.length} soal sudah ditutup
          </button>
          {showAll && (
            <ul className="absolute right-0 top-full z-30 mt-1 flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-2 rounded-lg border border-border bg-surface p-2 shadow-[var(--shadow-overlay)]">
              {closed.map((p) => (
                <ProblemRow key={p.id} problem={p} onWatch={() => setWatching(p.id)} />
              ))}
            </ul>
          )}
        </div>
      )}
      {!sessionEnded && (
        <Button
          onClick={() => setPicking(true)}
          title={live ? "Kirim Soal Blok ke kelas dan tempel kartu di papan" : "Kirim Soal Blok ke sesi dan tempel kartu di papan"}
          className="min-h-10 px-3 text-small"
        >
          <Puzzle size={18} strokeWidth={1.75} aria-hidden="true" />
          Kirim Soal Blok
        </Button>
      )}

      {picking && (
        <ProblemPickerModal
          sessionId={sessionId}
          materialId={materialId}
          onClose={() => setPicking(false)}
          onPutOnBoard={(payload) => {
            setPicking(false);
            void load();
            onPutOnBoard?.(payload);
          }}
          onSent={(sent) => {
            setPicking(false);
            void load();
            setWatching(sent.id);
          }}
        />
      )}
      {watching && (
        <ProblemResultsPanel
          sessionId={sessionId}
          problemId={watching}
          channel={channel}
          sessionEnded={sessionEnded}
          onClosed={() => void load()}
          onClose={() => setWatching(null)}
        />
      )}
    </section>
  );
}

function ProblemChip({ problem, onWatch, onPutOnBoard }: { problem: Row; onWatch: () => void; onPutOnBoard?: () => void }) {
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-md border border-success/40 bg-success/5 py-1 pl-3 pr-1">
      <span className="size-2 shrink-0 rounded-full bg-success motion-safe:animate-pulse" aria-hidden="true" />
      <span className="min-w-0 max-w-[14rem] truncate text-small font-semibold text-ink" title={problem.title}>
        {problem.title}
      </span>
      <span className="shrink-0 text-caption text-muted">
        <b className="text-success">{problem.solved}</b>/{problem.opened} selesai
      </span>
      {onPutOnBoard && (
        <button
          type="button"
          onClick={onPutOnBoard}
          className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-primary/40 bg-primary-tint px-2 text-caption font-semibold text-primary transition-colors hover:bg-primary hover:text-white"
        >
          <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
          Ke papan
        </button>
      )}
      <button
        type="button"
        onClick={onWatch}
        className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 text-caption font-semibold text-white transition-colors hover:bg-primary-hover"
      >
        <Activity size={14} strokeWidth={2} aria-hidden="true" />
        Buka & Pantau
      </button>
    </li>
  );
}

function ProblemRow({ problem, onWatch }: { problem: Row; onWatch: () => void }) {
  const live = problem.status === "open";
  return (
    <li className={`flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 ${live ? "border-success/40 bg-success/5" : "border-border"}`}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-small font-semibold text-ink">
          {live && <span className="size-2 shrink-0 rounded-full bg-success motion-safe:animate-pulse" aria-hidden="true" />}
          <span className="truncate">{problem.title}</span>
          <ModeChips modes={problem.modes} />
        </p>
        <p className="text-caption text-muted">
          {problem.opened} membuka · <b className="text-success">{problem.solved} selesai</b> · {live ? "Dibuka" : "Ditutup"}
        </p>
      </div>
      <button
        type="button"
        onClick={onWatch}
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-caption font-semibold transition-colors ${live ? "bg-primary text-white hover:bg-primary-hover" : "border border-border text-ink hover:border-primary hover:text-primary"}`}
      >
        {live ? <Activity size={14} strokeWidth={2} aria-hidden="true" /> : <BarChart3 size={14} strokeWidth={2} aria-hidden="true" />}
        {live ? "Pantau langsung" : "Lihat hasil"}
      </button>
    </li>
  );
}

const STATUS = {
  solved: { label: "Selesai", tone: "bg-success/10 text-success" },
  working: { label: "Mengerjakan", tone: "bg-primary-tint text-primary" },
  waiting: { label: "Belum membuka", tone: "bg-bg text-muted" },
} as const;

const duration = (ms: number | null) => (ms === null ? "–" : ms < 60_000 ? `${Math.round(ms / 1000)} dtk` : `${Math.floor(ms / 60_000)} mnt ${Math.round((ms % 60_000) / 1000)} dtk`);

/** Live view of one sent Soal Blok: monitor who solved it (with blocks or JavaScript, tries, and code) or try solving it right here. */
export function ProblemResultsPanel({
  sessionId,
  problemId,
  channel,
  sessionEnded = false,
  onClosed,
  onClose,
}: {
  sessionId: string;
  problemId: string;
  channel: LiveChannel | null;
  sessionEnded?: boolean;
  onClosed: () => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<"results" | "solve">("results");
  const [data, setData] = useState<ProblemResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [codeOf, setCodeOf] = useState<string | null>(null);

  const load = useCallback(
    () =>
      problemResultsAction(sessionId, problemId).then((r) => {
        if (r.ok) setData(r.data);
        else setError(r.message);
      }),
    [problemId, sessionId],
  );
  useEffect(() => {
    let alive = true;
    problemResultsAction(sessionId, problemId).then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data);
      else setError(r.message);
    });
    return () => {
      alive = false;
    };
  }, [problemId, sessionId]);
  useLiveRefresh(channel, (e) => (e.type === "problem" ? e.problemId === problemId : e.type === "presence"), () => void load());

  const close = async () => {
    setClosing(true);
    const result = await closeSessionProblemAction(sessionId, problemId);
    setClosing(false);
    if (!result.ok) return toast.error(result.message);
    toast.success("Soal Blok ditutup. Siswa tidak bisa menjawab lagi.");
    onClosed();
    void load();
  };

  const s = data?.summary;
  const problemOpen = data?.problem.status === "open";
  const canClose = !sessionEnded && problemOpen;
  const share = s && s.joined ? Math.round((s.solved / s.joined) * 100) : 0;
  const studentChallenge = useMemo(() => (data ? asStudentChallenge(data.problem.challenge) : null), [data]);
  const solution = useMemo(() => (data ? solutionFor(data.problem.challenge) : null), [data]);

  return (
    <ProblemDialog
      eyebrow={tab === "solve" ? "Soal Blok" : canClose ? "Pantau langsung" : "Hasil Soal Blok"}
      title={data?.problem.title ?? "Memuat…"}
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
            <Button variant="secondary" onClick={close} loading={closing}>
              <Lock size={16} strokeWidth={1.75} aria-hidden="true" />
              Tutup soal
            </Button>
          ) : sessionEnded ? (
            <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-bg px-2.5 py-1 text-caption font-semibold text-muted">
              <Lock size={13} strokeWidth={2} aria-hidden="true" />
              Sesi selesai
            </span>
          ) : data ? (
            <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-bg px-2.5 py-1 text-caption font-semibold text-muted">
              <Lock size={13} strokeWidth={2} aria-hidden="true" />
              Ditutup
            </span>
          ) : null}
        </div>
      }
    >
      {error ? (
        <p className="p-5 text-small text-danger">{error}</p>
      ) : !data || !s || !studentChallenge ? (
        <p className="flex items-center gap-2 p-5 text-small text-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat…
        </p>
      ) : tab === "solve" ? (
        <ProblemSolver
          title={data.problem.title}
          story={data.problem.story}
          challenge={studentChallenge}
          solution={solution}
          checkBlocks={async (workspace) => {
            if (data.problem.problem_id) {
              const res = await checkProblemAction(data.problem.problem_id, workspace);
              if (res.ok) return res;
            }
            return { ok: true, data: gradeLocally(data.problem.challenge, workspace) };
          }}
        />
      ) : (
        <div className="mx-auto flex max-w-5xl flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Selesai" value={`${s.solved}/${s.joined}`} tone="text-success" Icon={CheckCircle2} />
            <Tile label="Dengan blok" value={s.solved_blocks} Icon={Puzzle} />
            <Tile label="Dengan JavaScript" value={s.solved_code} Icon={Code2} />
            <Tile label="Belum membuka" value={Math.max(0, s.joined - s.opened)} Icon={Users} />
          </div>
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface">
              <span className="block h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${share}%` }} />
            </span>
            <span className="text-caption font-semibold tabular-nums text-muted">{share}% kelas selesai</span>
          </div>

          <section aria-label="Siswa" className="overflow-hidden rounded-lg border border-border bg-surface">
            {data.students.length === 0 ? (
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
                  {data.students.map((row) => (
                    <StudentRow key={row.student_id} row={row} expanded={codeOf === row.student_id} onToggle={() => setCodeOf((c) => (c === row.student_id ? null : row.student_id))} />
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </ProblemDialog>
  );
}

function Tile({ label, value, tone = "text-ink", Icon }: { label: string; value: string | number; tone?: string; Icon: typeof Puzzle }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
        <Icon size={14} strokeWidth={2} aria-hidden="true" />
        {label}
      </p>
      <p className={`mt-1 text-h2 font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

function StudentRow({ row, expanded, onToggle }: { row: ProblemResults["students"][number]; expanded: boolean; onToggle: () => void }) {
  const status = STATUS[row.status];
  const tries = [
    row.block_checks ? `${row.block_checks}× periksa` : null,
    row.code_runs ? `${row.code_runs}× jalankan JS` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const allPassed = Boolean(row.last_check && row.last_check.total > 0 && row.last_check.passed === row.last_check.total);
  return (
    <>
      <tr className="border-t border-border">
        <td className="px-4 py-2.5">
          <span className="flex items-center gap-2 font-semibold text-ink">
            <span className={`size-2 shrink-0 rounded-full ${row.online ? "bg-success" : "bg-border"}`} aria-label={row.online ? "di sesi" : "keluar dari sesi"} />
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
            <button type="button" onClick={onToggle} aria-expanded={expanded} className="text-caption font-semibold text-primary hover:underline">
              {expanded ? "Sembunyikan kode" : "Lihat kode"}
            </button>
          )}
        </td>
        <td className="hidden px-4 py-2.5 tabular-nums text-muted md:table-cell">{duration(row.duration_ms)}</td>
      </tr>
      {expanded && row.code && (
        <tr>
          <td colSpan={6} className="px-4 pb-3">
            <pre className="max-h-64 overflow-auto rounded-md bg-ink p-3 font-mono text-caption text-surface">{row.code}</pre>
          </td>
        </tr>
      )}
    </>
  );
}
