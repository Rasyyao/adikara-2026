"use client";

import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Code2,
  GitBranch,
  KeyRound,
  Lightbulb,
  Lock,
  Play,
  Puzzle,
  type LucideIcon,
  RotateCcw,
  Trophy,
  XCircle,
} from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { ActionResult } from "@/app/actions/sessions";
import { Button } from "@/components/ui/button";
import type { BlockCheck, SolvedWith, StudentChallenge } from "@/lib/api/types";
import { BlockEditor, type BlockEditorHandle } from "./blockly/block-editor";
import { CodeEditor } from "./code-editor";
import { CodeResults } from "./code-results";
import { runCode, type RunResult } from "./code-runner";
import { ExamplesTable } from "./examples-table";
import { ProgramFlow } from "./program-flow";
import { RunPanel } from "./run-panel";
import type { Solution } from "./solution";

export { asStudentChallenge, DEFAULT_TOOLBOX } from "./student-challenge";

type Mode = SolvedWith;
/** What the middle shows. The flowchart is a second view of the blocks, not a way to answer. */
type View = Mode | "flow";

const VIEWS: { id: View; label: string; Icon: LucideIcon }[] = [
  { id: "blocks", label: "Susun blok", Icon: Puzzle },
  { id: "flow", label: "Diagram alur", Icon: GitBranch },
  { id: "code", label: "Tulis JavaScript", Icon: Code2 },
];

const MODE_LABEL: Record<Mode, string> = { blocks: "Blok", code: "JavaScript" };

export interface SolverProps {
  title: string;
  story: string;
  challenge: StudentChallenge;
  /** Saved state where the student left off. */
  initial?: { workspace?: unknown | null; code?: string | null; solved?: Mode[] };
  /** Grades the student's Blockly workspace JSON on the server (or teacher preview). */
  checkBlocks: (workspace: unknown) => Promise<ActionResult<{ data: BlockCheck }>>;
  /** After each JavaScript run in the browser sandbox; the session records it. */
  onCodeRun?: (code: string, passed: number, total: number) => void | Promise<unknown>;
  /** The teacher closed this problem: editor is read-only and checking is disabled. */
  closed?: boolean;
  /** The full answer in blocks, shown on request. Only for the teacher's screens; leave it out for students. */
  solution?: Solution | null;
}

/** A part of the problem column that opens on request. */
function Foldout({ label, Icon, children }: { label: string; Icon: LucideIcon; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border pt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 text-left text-body font-semibold text-ink transition-colors hover:text-primary"
      >
        <Icon size={20} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden="true" />
        {label}
        <ChevronDown
          size={20}
          strokeWidth={1.75}
          className={`ml-auto shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && <p className="whitespace-pre-line pb-2 pt-1 text-body text-ink">{children}</p>}
    </div>
  );
}

/**
 * Student experience for Soal Blok v2: students build their own function with free Blockly blocks,
 * test custom inputs with live animation & mini flowchart, and submit for server-side grading
 * (with an optional JavaScript tab when `challenge.allow_code` is enabled).
 */
export function ProblemSolver({ title, story, challenge, initial, checkBlocks, onCodeRun, closed, solution }: SolverProps) {
  const [view, setView] = useState<View>("blocks");
  const mode: Mode = view === "code" ? "code" : "blocks";
  const [solved, setSolved] = useState<Set<Mode>>(() => new Set(initial?.solved ?? []));

  // Free-block editor & server check state
  const editorRef = useRef<BlockEditorHandle>(null);
  const workspaceRef = useRef<unknown>(initial?.workspace ?? null);
  const [workspace, setWorkspace] = useState<unknown>(initial?.workspace ?? null);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [highlightBlockId, setHighlightBlockId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<BlockCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  // What was on the workspace before the solution took its place; null while the solution is not shown
  const [ownAnswer, setOwnAnswer] = useState<Record<string, unknown> | null>(null);

  const toggleSolution = () => {
    const editor = editorRef.current;
    if (!editor || !solution?.workspace) return;
    setView("blocks");
    if (ownAnswer) {
      if (editor.load(ownAnswer)) setOwnAnswer(null);
      return;
    }
    const current = editor.getWorkspaceJson();
    if (current && editor.load(solution.workspace)) setOwnAnswer(current);
  };

  // JavaScript tab state (unchanged browser sandbox runner + reportCode)
  const [code, setCode] = useState(initial?.code ?? challenge.starter);
  const [codeRun, setCodeRun] = useState<RunResult | null>(null);
  const [runningCode, setRunningCode] = useState(false);

  const markSolved = useCallback((m: Mode) => {
    setSolved((prev) => {
      if (prev.has(m)) return prev;
      const next = new Set(prev);
      next.add(m);
      return next;
    });
  }, []);

  const handleWorkspaceChange = useCallback((json: Record<string, unknown>) => {
    workspaceRef.current = json;
    setWorkspace(json);
    setWorkspaceVersion((v) => v + 1);
    setCheckResult(null);
    setCheckError(null);
  }, []);

  const getLiveWorkspace = useCallback(() => {
    const live = editorRef.current?.getWorkspaceJson();
    return live ?? workspaceRef.current;
  }, []);

  const switchView = (next: View) => {
    if (view === "blocks" && next !== "blocks") {
      const live = editorRef.current?.getWorkspaceJson();
      if (live) {
        workspaceRef.current = live;
        setWorkspace(live);
      }
    }
    setView(next);
  };

  const handleCheck = async () => {
    if (closed || checking) return;
    setChecking(true);
    setCheckError(null);
    const current = getLiveWorkspace();
    const res = await checkBlocks(current);
    setChecking(false);
    if (!res.ok) {
      setCheckError(res.message);
      return;
    }
    setCheckResult(res.data);
    if (res.data.solved) markSolved("blocks");
  };

  const runCodeTests = async () => {
    if (!challenge.allow_code || closed) return;
    setRunningCode(true);
    const result = await runCode(code, challenge.fn, challenge.examples);
    setRunningCode(false);
    setCodeRun(result);
    const passed = result.error ? 0 : result.results.filter((r) => r.pass).length;
    const total = challenge.examples.length;
    if (total > 0 && passed === total) markSolved("code");
    void onCodeRun?.(code, passed, total);
  };

  const examplePassedCount = checkResult ? checkResult.examples.filter((e) => e.pass).length : 0;

  return (
    <div className="flex min-h-full flex-col bg-bg lg:h-full lg:min-h-0">
      {closed && (
        <div
          role="status"
          className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-4 py-2.5 text-small font-semibold text-muted"
        >
          <Lock size={16} strokeWidth={2} className="shrink-0" aria-hidden="true" />
          Soal sudah ditutup guru
        </div>
      )}

      {/* Main 3-column workspace on desktop (>= lg), stacked vertically on mobile/tablet */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left column: the problem, as a page to read */}
        <aside
          aria-label="Soal"
          className="flex min-w-0 shrink-0 flex-col gap-4 border-b border-border bg-surface p-4 lg:w-72 lg:overflow-y-auto lg:border-b-0 lg:border-r xl:w-80 2xl:w-96 2xl:p-6"
        >
          <div className="flex flex-col gap-3">
            <h2 className={`break-words font-semibold ${(challenge.prompt || title).length > 160 ? "text-body" : "text-h2"}`}>
              {challenge.prompt || title}
            </h2>
            <p className="text-small text-muted">
              Nama fungsinya{" "}
              <code className="break-words font-mono font-semibold text-ink">
                {challenge.fn}({challenge.params.join(", ")})
              </code>
            </p>
          </div>

          <ExamplesTable
            params={challenge.params}
            examples={challenge.examples}
            hiddenCount={challenge.hidden_tests}
            check={checkResult}
          />

          {solved.size > 0 && (
            <ul aria-label="Status kelulusan" className="flex flex-col gap-1">
              {[...solved].map((m) => (
                <li key={m} className="flex items-center gap-2 text-small font-semibold text-success">
                  <CheckCircle2 size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                  Lulus dengan {MODE_LABEL[m]}
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-2">
            {story.trim() && (
              <Foldout label="Cerita" Icon={BookOpen}>
                {story}
              </Foldout>
            )}
            {challenge.hint.trim() && (
              <Foldout label="Petunjuk" Icon={Lightbulb}>
                {challenge.hint}
              </Foldout>
            )}
            {solution && mode === "blocks" && !closed && (
              <section aria-label="Solusi" className="flex flex-col gap-2 border-t border-border pt-4">
                <h3 className="flex items-center gap-2 text-body font-semibold">
                  <KeyRound size={20} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden="true" />
                  Solusi
                  <span className="ml-auto font-sans text-small font-normal text-muted">Hanya untuk guru</span>
                </h3>
                <p aria-live="polite" className="break-words text-small text-muted">
                  {!solution.workspace
                    ? solution.reason
                    : ownAnswer
                      ? "Solusi sedang ditampilkan. Susunanmu sebelumnya masih tersimpan."
                      : solution.fromCode
                        ? "Disusun otomatis dari kunci JavaScript dan sudah lolos semua tes."
                        : "Kunci blok yang disusun di editor soal."}
                </p>
                {solution.workspace && (
                  <Button variant="secondary" full onClick={toggleSolution} disabled={checking}>
                    {ownAnswer ? "Kembali ke susunan saya" : "Tampilkan solusi"}
                  </Button>
                )}
              </section>
            )}
          </div>
        </aside>

        {/* Centre column: the blocks edge to edge, their flowchart, or the optional JavaScript */}
        <section aria-label="Area jawaban" className="flex h-[80vh] min-h-[480px] min-w-0 shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
          <div role="tablist" aria-label="Tampilan jawaban" className="flex shrink-0 overflow-x-auto border-b border-border bg-surface px-2">
            {VIEWS.filter((v) => v.id !== "code" || challenge.allow_code).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => switchView(id)}
                className={`inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-3 text-small font-semibold -outline-offset-2 transition-colors ${
                  view === id ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                {label}
                {id !== "flow" && solved.has(id) && <CheckCircle2 size={16} strokeWidth={2} className="text-success" aria-label="lulus" />}
              </button>
            ))}
          </div>

          {mode === "blocks" ? (
            <div className="relative min-h-0 flex-1">
              {/* stays mounted under the flowchart, so the answer, its undo steps and the running block are kept */}
              <div className="absolute inset-0" inert={view === "flow"}>
                <BlockEditor
                  ref={editorRef}
                  fn={challenge.fn}
                  params={challenge.params}
                  toolbox={challenge.toolbox}
                  initial={workspace}
                  readOnly={Boolean(closed)}
                  onChange={handleWorkspaceChange}
                  highlightBlockId={highlightBlockId}
                  bare
                />
              </div>
              {view === "flow" && (
                <div className="absolute inset-0 z-[80]">
                  <ProgramFlow workspace={workspace} activeBlockId={highlightBlockId} />
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
              <p className="text-small text-muted">
                Lengkapi fungsi{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-ink">
                  {challenge.fn}({challenge.params.join(", ")})
                </code>{" "}
                agar mengembalikan (<code className="font-mono">return</code>) hasil yang benar. Kodemu dijalankan di peramban ini.
              </p>
              <CodeEditor
                id="solver-code"
                label={`Kode JavaScript untuk ${challenge.fn}`}
                value={code}
                onChange={setCode}
                readOnly={closed}
                onRun={closed ? undefined : runCodeTests}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  onClick={() => setCode(challenge.starter)}
                  disabled={closed || code === challenge.starter}
                >
                  <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
                  Kode awal
                </Button>
                <Button onClick={runCodeTests} loading={runningCode} disabled={closed || !code.trim()}>
                  <Play size={18} strokeWidth={1.75} aria-hidden="true" />
                  Jalankan tes
                </Button>
              </div>
              <CodeResults fn={challenge.fn} tests={challenge.examples} run={codeRun} />
              {solved.has("code") && codeRun && !codeRun.error && (
                <div
                  aria-live="polite"
                  className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-body font-semibold text-success"
                >
                  <Trophy size={20} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                  Semua tes lulus!
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right column: try the program */}
        {mode === "blocks" && (
          <aside
            aria-label="Coba jalankan"
            className="min-w-0 shrink-0 border-t border-border bg-surface p-4 lg:w-72 lg:overflow-y-auto lg:border-l lg:border-t-0 xl:w-80 2xl:w-96 2xl:p-6"
          >
            <RunPanel
              fn={challenge.fn}
              params={challenge.params}
              examples={challenge.examples}
              getWorkspace={getLiveWorkspace}
              workspaceVersion={workspaceVersion}
              onHighlightBlock={setHighlightBlockId}
            />
          </aside>
        )}
      </div>

      {/* Footer bar (blocks mode): check status + primary "Periksa jawaban" */}
      {mode === "blocks" && (
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-4 py-3 2xl:px-6">
          <div aria-live="polite" className="min-w-0 flex-1">
            {checkError ? (
              <p role="alert" className="flex items-center gap-2 text-small font-semibold text-danger">
                <AlertTriangle size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                <span>{checkError}</span>
              </p>
            ) : checkResult?.solved ? (
              <p className="flex items-center gap-2 text-body font-semibold text-success">
                <Trophy size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                Semua tes lulus!
              </p>
            ) : checkResult && checkResult.errors.length > 0 ? (
              <div role="alert" className="flex items-start gap-2 text-small text-danger">
                <XCircle size={18} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{checkResult.errors.join(" · ")}</span>
              </div>
            ) : checkResult ? (
              <p className="flex items-center gap-2 text-small text-ink">
                <XCircle size={18} strokeWidth={2} className="shrink-0 text-danger" aria-hidden="true" />
                <span>
                  Belum semua tes lulus. Contoh: {examplePassedCount} dari {checkResult.examples.length} benar
                  {checkResult.hidden.total > 0
                    ? `, tes tersembunyi: ${checkResult.hidden.passed} dari ${checkResult.hidden.total} lulus`
                    : ""}
                </span>
              </p>
            ) : solved.has("blocks") ? (
              <p className="flex items-center gap-1.5 text-small font-semibold text-success">
                <CheckCircle2 size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                Sudah lulus dengan blok.
              </p>
            ) : (
              <p className="text-small text-muted">
                Susun bloknya, coba jalankan, lalu periksa jawabanmu.
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!closed && (
              <Button
                variant="secondary"
                onClick={() => {
                  editorRef.current?.reset();
                  setOwnAnswer(null);
                }}
                disabled={checking}
              >
                <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
                Ulangi blok
              </Button>
            )}
            <Button onClick={handleCheck} loading={checking} disabled={Boolean(closed)}>
              <CheckCircle2 size={18} strokeWidth={1.75} aria-hidden="true" />
              Periksa jawaban
            </Button>
          </div>
        </footer>
      )}
    </div>
  );
}
