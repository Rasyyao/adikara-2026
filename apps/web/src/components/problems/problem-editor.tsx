"use client";

import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  CircleDashed,
  CloudCheck,
  CloudUpload,
  Code2,
  Eye,
  FlaskConical,
  Lightbulb,
  Puzzle,
  RotateCcw,
  Sparkles,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  checkProblemAction,
  regenerateProblemAction,
  saveProblemAction,
  setProblemStatusAction,
} from "@/app/actions/problems";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import type {
  Challenge,
  CodeTask,
  CodeTest,
  Json,
  Problem,
  ProblemIssueCode,
  ProblemMaterial,
} from "@/lib/api/types";
import {
  TOOLBOX_GROUPS,
  gradeProgram,
  parseWorkspace,
  runProgram,
  type Program,
  type Value,
} from "@/lib/block-program";
import { BlockEditor, type BlockEditorHandle } from "./blockly/block-editor";
import { CodeEditor } from "./code-editor";
import { CodeResults } from "./code-results";
import { runCode, type RunResult } from "./code-runner";
import { ProblemDialog } from "./problem-dialog";
import { ProblemSolver, asStudentChallenge } from "./problem-solver";
import { problemSteps } from "./problem-steps";
import { solutionFor } from "./solution";
import { TestsTable } from "./tests-table";
import { ToolboxPicker } from "./toolbox-picker";

type Draft = { title: string; story: string; challenge: Challenge; material_id: string | null };
type SaveState = "saved" | "dirty" | "saving" | "error";
type KeyTab = "blocks" | "code";
type IssueTarget = "story" | "prompt" | "spec" | "tests" | "key";

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]{0,39}$/;
const ALL_TOOLBOX: string[] = [...TOOLBOX_GROUPS];

/** Membuat templat fungsi JavaScript kosong sesuai nama fungsi dan daftar parameter. */
const starterFor = (fn: string, params: string[]) =>
  `function ${fn}(${params.join(", ")}) {\n  // tulis kodemu di sini\n  \n}\n`;

const ISSUE_TEXT: Record<ProblemIssueCode, string> = {
  story_missing: "Cerita masalah belum diisi.",
  prompt_missing: "Tugas untuk siswa belum diisi.",
  function_missing: "Nama fungsi belum diisi.",
  tests_missing: "Tambahkan minimal 2 kasus uji.",
  examples_missing: "Perlu minimal 1 contoh dan 1 tes tersembunyi.",
  key_failing: "Kunci jawaban blok belum lolos semua kasus uji.",
};

const ISSUE_TARGET: Record<ProblemIssueCode, IssueTarget> = {
  story_missing: "story",
  prompt_missing: "prompt",
  function_missing: "spec",
  tests_missing: "tests",
  examples_missing: "tests",
  key_failing: "key",
};

/** Memeriksa apakah nama fungsi dan parameter program blok sama persis dengan tugas soal. */
function programMatchesTask(program: Program, task: Pick<CodeTask, "fn" | "params">): boolean {
  return (
    program.fn === task.fn &&
    program.params.length === task.params.length &&
    program.params.every((p, i) => p === task.params[i])
  );
}

/** Pemeriksaan kelengkapan soal yang sama dengan API agar daftar periksa langsung diperbarui saat guru mengetik. */
function issuesOf(draft: Draft): Problem["issues"] {
  const { challenge } = draft;
  const { code } = challenge;
  const issues: Problem["issues"] = [];
  if (!draft.story.trim()) issues.push({ code: "story_missing" });
  if (!challenge.prompt.trim()) issues.push({ code: "prompt_missing" });
  if (!code || !code.fn || !IDENTIFIER.test(code.fn)) {
    issues.push({ code: "function_missing" });
  } else if (code.tests.length < 2) {
    issues.push({ code: "tests_missing" });
  } else {
    const hasExample = code.tests.some((t) => t.example === true);
    const hasHidden = code.tests.some((t) => t.example !== true);
    if (!hasExample || !hasHidden) issues.push({ code: "examples_missing" });
  }
  if (challenge.blockKey !== null) {
    const parsed = parseWorkspace(challenge.blockKey);
    if (parsed.errors.length > 0 || !parsed.program) {
      issues.push({ code: "key_failing" });
    } else if (code) {
      if (!programMatchesTask(parsed.program, code)) {
        issues.push({ code: "key_failing" });
      } else if (code.tests.length > 0) {
        const results = gradeProgram(
          parsed.program,
          code.tests.map((t) => ({ args: t.args as Value[], expected: t.expected })),
        );
        if (results.some((r) => !r.pass)) issues.push({ code: "key_failing" });
      }
    }
  }
  return issues;
}

/** Memeriksa apakah workspace Blockly hanya berisi blok fungsi kosong tanpa pernyataan di dalamnya. */
function isEmptyFunctionWorkspace(workspace: unknown): boolean {
  const parsed = parseWorkspace(workspace);
  if (parsed.errors.length > 0 || !parsed.program || parsed.program.body.length > 0) return false;
  if (typeof workspace !== "object" || workspace === null) return false;
  const blocks = (workspace as { blocks?: { blocks?: unknown[] } }).blocks?.blocks;
  return Array.isArray(blocks) && blocks.length === 1;
}

/** Menyelaraskan nama fungsi dan parameter pada blok nc_function ketika tanda tangan fungsi diubah. */
function syncBlockKeySignature(blockKey: unknown | null, fn: string, params: string[]): unknown | null {
  if (typeof blockKey !== "object" || blockKey === null || Array.isArray(blockKey)) return blockKey;
  const copy = JSON.parse(JSON.stringify(blockKey)) as {
    blocks?: { blocks?: Array<{ type?: string; extraState?: Record<string, unknown> }> };
    variables?: Array<{ id: string; name: string }>;
  };
  const topBlocks = copy.blocks?.blocks;
  if (Array.isArray(topBlocks)) {
    for (const block of topBlocks) {
      if (block && block.type === "nc_function") {
        block.extraState = { ...(block.extraState ?? {}), fn, params };
      }
    }
  }
  const existing = new Set((copy.variables ?? []).map((v) => v.name));
  const vars = Array.isArray(copy.variables) ? [...copy.variables] : [];
  for (const param of params) {
    if (!existing.has(param)) {
      vars.push({ id: `param_${param}`, name: param });
      existing.add(param);
    }
  }
  copy.variables = vars;
  return copy;
}

/** Menilai kunci jawaban blok secara lokal menggunakan interpreter agar guru langsung melihat hasil per kasus uji. */
function gradeBlockKeyLocally(workspace: unknown, task: CodeTask): RunResult {
  const parsed = parseWorkspace(workspace);
  if (parsed.errors.length > 0 || !parsed.program) {
    return {
      error: parsed.errors.join(" · ") || "Format workspace blok belum valid.",
      logs: [],
      results: [],
    };
  }
  if (!programMatchesTask(parsed.program, task)) {
    return {
      error: "Nama fungsi atau parameter pada blok tidak sesuai dengan soal.",
      logs: [],
      results: [],
    };
  }
  const graded = gradeProgram(
    parsed.program,
    task.tests.map((t) => ({ args: t.args as Value[], expected: t.expected })),
  );
  return {
    error: null,
    logs: [],
    results: graded.map((r) => ({
      pass: r.pass,
      actual: r.error ? null : r.got,
      error: r.error,
    })),
  };
}

/** Editor Soal Blok v2 bagi guru: isi soal, fungsi & contoh kasus uji, kunci blok/JavaScript, uji kunci, dan status siap. */
export function ProblemEditor({ problem, materials }: { problem: Problem; materials: ProblemMaterial[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const [draft, setDraft] = useState<Draft>({
    title: problem.title,
    story: problem.story,
    challenge: problem.challenge,
    material_id: problem.material?.id ?? null,
  });
  const [fnInput, setFnInput] = useState(problem.challenge.code?.fn ?? "");
  const [paramsInput, setParamsInput] = useState(problem.challenge.code?.params.join(", ") ?? "");
  const [regenerating, setRegenerating] = useState<"ask" | "busy" | null>(null);
  const [status, setStatus] = useState(problem.status);
  const [keyTab, setKeyTab] = useState<KeyTab>("blocks");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"status" | "try" | null>(null);
  // Buka pratinjau siswa langsung saat halaman dibuka melalui ?coba=1
  const [trying, setTrying] = useState(
    () =>
      searchParams.get("coba") === "1" &&
      Boolean(problem.title.trim()) &&
      Boolean(problem.challenge.code && problem.challenge.code.tests.length > 0),
  );
  const [testedFlag, setTestedFlag] = useState(false);
  const [blockRun, setBlockRun] = useState<RunResult | null>(null);
  const [jsRun, setJsRun] = useState<RunResult | null>(null);
  const [runningJs, setRunningJs] = useState(false);
  const [fillingExpected, setFillingExpected] = useState(false);
  const [testsSyncKey, setTestsSyncKey] = useState(0);
  const [blockResetTick, setBlockResetTick] = useState(0);

  const blockEditorRef = useRef<BlockEditorHandle>(null);
  const lastBlockKeyJsonRef = useRef<string | null>(
    problem.challenge.blockKey ? JSON.stringify(problem.challenge.blockKey) : null,
  );
  const version = useRef(0);
  const savedVersion = useRef(0);
  const inflight = useRef<Promise<boolean> | null>(null);

  const material =
    materials.find((m) => m.id === draft.material_id) ??
    (problem.material && problem.material.id === draft.material_id
      ? { ...problem.material, ready_files: 0, pending_files: 0, problems: 0 }
      : null);

  const issues = issuesOf(draft);
  const { challenge } = draft;
  const code = challenge.code;
  const previewSolution = useMemo(() => (trying ? solutionFor(challenge) : null), [trying, challenge]);
  const titleMissing = !draft.title.trim();
  // Soal lama tanpa fungsi juga belum punya kasus uji, jadi tawarkan jalan yang sama.
  const hasTestsMissing = issues.some((i) => i.code === "tests_missing" || i.code === "function_missing");

  const trimmedFn = fnInput.trim();
  const fnValid = trimmedFn.length > 0 && IDENTIFIER.test(trimmedFn);
  const parsedParams = paramsInput
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const paramsValid =
    parsedParams.length <= 6 &&
    parsedParams.every((p) => IDENTIFIER.test(p)) &&
    new Set(parsedParams).size === parsedParams.length;

  const storyRows = Math.min(
    14,
    Math.max(4, draft.story.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 72)), 0)),
  );
  const steps = problemSteps({ issues: issues.map((i) => i.code), status, tested: testedFlag });
  const statusDisabled = titleMissing || (status === "draft" && issues.length > 0);
  const statusDisabledReason = titleMissing
    ? "Judul soal wajib diisi."
    : status === "draft" && issues.length > 0
      ? ISSUE_TEXT[issues[0].code]
      : null;

  const change = useCallback((fn: (d: Draft) => Draft) => {
    version.current += 1;
    setDraft(fn);
    setSaveState("dirty");
  }, []);

  const changeChallenge = useCallback(
    (fn: (c: Challenge) => Challenge) => change((d) => ({ ...d, challenge: fn(d.challenge) })),
    [change],
  );

  const changeCode = useCallback(
    (fn: (c: CodeTask) => CodeTask) =>
      changeChallenge((c) => {
        if (!c.code) return c;
        return { ...c, code: fn(c.code) };
      }),
    [changeChallenge],
  );

  /** Memperbarui nama fungsi dan parameter sekaligus menyelaraskan templat, argumen kasus uji, dan kunci blok. */
  const applySignature = (nextFn: string, nextParams: string[]) => {
    setBlockRun(null);
    setJsRun(null);
    const nextBlockKey = syncBlockKeySignature(challenge.blockKey, nextFn, nextParams);
    lastBlockKeyJsonRef.current = nextBlockKey ? JSON.stringify(nextBlockKey) : null;
    changeChallenge((c) => {
      const prev = c.code;
      const nextTests: CodeTest[] = (prev?.tests ?? []).map((t) => ({
        ...t,
        args: nextParams.map((_, idx) => (idx < t.args.length ? t.args[idx] : 0)),
      }));
      const prevDefault = prev ? starterFor(prev.fn, prev.params).trim() : "";
      const nextStarter =
        !prev || prev.starter.trim() === prevDefault || !prev.starter.trim()
          ? starterFor(nextFn, nextParams)
          : prev.starter;
      const nextReference =
        !prev || prev.reference.trim() === prevDefault || !prev.reference.trim()
          ? starterFor(nextFn, nextParams)
          : prev.reference;
      return {
        ...c,
        blockKey: nextBlockKey,
        code: {
          fn: nextFn,
          params: nextParams,
          starter: nextStarter,
          reference: nextReference,
          tests: nextTests,
        },
      };
    });
  };

  const handleFnChange = (raw: string) => {
    setFnInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      if (!code || code.tests.length === 0) {
        changeChallenge((c) => ({ ...c, code: null }));
      }
      return;
    }
    if (IDENTIFIER.test(trimmed)) {
      const nextParams = paramsValid ? parsedParams : (code?.params ?? []);
      applySignature(trimmed, nextParams);
    }
  };

  const handleParamsChange = (raw: string) => {
    setParamsInput(raw);
    const next = raw
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    const ok = next.length <= 6 && next.every((p) => IDENTIFIER.test(p)) && new Set(next).size === next.length;
    if (!ok) return;
    const activeFn = fnValid ? trimmedFn : code?.fn;
    if (activeFn) applySignature(activeFn, next);
  };

  const handleTestsChange = (nextTests: CodeTest[]) => {
    setBlockRun(null);
    setJsRun(null);
    const fallbackFn = fnValid ? trimmedFn : "selesaikan";
    const fallbackParams = paramsValid ? parsedParams : [];
    if (!code) setFnInput(fallbackFn);
    changeChallenge((c) => {
      if (c.code) return { ...c, code: { ...c.code, tests: nextTests } };
      // Jika guru menambah kasus uji sebelum mengisi nama fungsi, gunakan nama bawaan yang valid.
      return {
        ...c,
        code: {
          fn: fallbackFn,
          params: fallbackParams,
          starter: starterFor(fallbackFn, fallbackParams),
          reference: starterFor(fallbackFn, fallbackParams),
          tests: nextTests,
        },
      };
    });
  };

  const handleBlockKeyChange = useCallback(
    (json: Record<string, unknown>) => {
      if (isEmptyFunctionWorkspace(json)) {
        if (lastBlockKeyJsonRef.current === null) return;
        lastBlockKeyJsonRef.current = null;
        setBlockRun(null);
        changeChallenge((c) => (c.blockKey === null ? c : { ...c, blockKey: null }));
        return;
      }
      const serialized = JSON.stringify(json);
      if (serialized === lastBlockKeyJsonRef.current) return;
      lastBlockKeyJsonRef.current = serialized;
      setBlockRun(null);
      changeChallenge((c) => ({ ...c, blockKey: json }));
    },
    [changeChallenge],
  );

  const clearBlockKey = () => {
    lastBlockKeyJsonRef.current = null;
    setBlockRun(null);
    setBlockResetTick((t) => t + 1);
    changeChallenge((c) => ({ ...c, blockKey: null }));
  };

  const save = async (snapshot: Draft): Promise<boolean> => {
    if (!snapshot.title.trim()) return false;
    const at = version.current;
    setSaveState("saving");
    const run = saveProblemAction(problem.id, snapshot).then((result) => {
      if (!result.ok) {
        setSaveState("error");
        setSaveError(result.message);
        return false;
      }
      setSaveError(null);
      setStatus(result.data.status);
      savedVersion.current = Math.max(savedVersion.current, at);
      setSaveState(version.current === at ? "saved" : "dirty");
      return true;
    });
    inflight.current = run;
    return run;
  };

  // Simpan otomatis 1 detik setelah perubahan terakhir
  useEffect(() => {
    if (saveState !== "dirty" || titleMissing) return;
    const timer = setTimeout(() => void save(draft), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, saveState, titleMissing]);

  useEffect(() => {
    if (saveState === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState]);

  /** Menyimpan segera jika ada perubahan tertunda; mengembalikan false jika gagal disimpan. */
  const flush = async () => {
    if (inflight.current) await inflight.current;
    if (version.current === savedVersion.current) return true;
    return save(draft);
  };

  const regenerate = async () => {
    setRegenerating("busy");
    if (!(await flush())) return setRegenerating(null);
    const result = await regenerateProblemAction(problem.id);
    setRegenerating(null);
    if (!result.ok) return toast.error(result.message);
    router.refresh();
  };

  // Pratinjau siswa menilai blok di server berdasarkan versi tersimpan, jadi simpan terlebih dahulu
  const tryIt = async () => {
    setBusy("try");
    const ok = await flush();
    setBusy(null);
    if (ok) setTrying(true);
  };

  const toggleStatus = async () => {
    setBusy("status");
    if (!(await flush())) return setBusy(null);
    const next = status === "ready" ? "draft" : "ready";
    const result = await setProblemStatusAction(problem.id, next);
    setBusy(null);
    if (!result.ok) return toast.error(result.message);
    setStatus(result.data.status);
    toast.success(next === "ready" ? "Soal siap dikirim ke kelas." : "Soal dikembalikan ke draf.");
  };

  /** Menguji kunci blok secara lokal untuk umpan balik instan. */
  const testBlockKey = () => {
    if (!code || code.tests.length === 0) return;
    const live = blockEditorRef.current?.getWorkspaceJson() ?? challenge.blockKey;
    if (live && !isEmptyFunctionWorkspace(live)) {
      const serialized = JSON.stringify(live);
      if (serialized !== lastBlockKeyJsonRef.current) {
        lastBlockKeyJsonRef.current = serialized;
        changeChallenge((c) => ({ ...c, blockKey: live }));
      }
    }
    const result = gradeBlockKeyLocally(live, code);
    setBlockRun(result);
    if (!result.error && result.results.length > 0 && result.results.every((r) => r.pass)) {
      setTestedFlag(true);
    }
  };

  /** Menguji kunci jawaban JavaScript di sandbox peramban. */
  const testJsKey = async () => {
    if (!code || code.tests.length === 0) return;
    setRunningJs(true);
    const result = await runCode(code.reference, code.fn, code.tests);
    setJsRun(result);
    setRunningJs(false);
    if (!result.error && result.results.length > 0 && result.results.every((r) => r.pass)) {
      setTestedFlag(true);
    }
  };

  /** Mengisi kolom hasil pada setiap kasus uji dengan keluaran dari kunci blok atau kunci JavaScript. */
  const fillExpectedFromKey = async () => {
    if (!code || code.tests.length === 0) return;
    setFillingExpected(true);

    // Gunakan kunci blok terlebih dahulu jika sedang aktif dan valid.
    const liveWorkspace =
      keyTab === "blocks" ? (blockEditorRef.current?.getWorkspaceJson() ?? challenge.blockKey) : challenge.blockKey;
    const parsedBlock = liveWorkspace && !isEmptyFunctionWorkspace(liveWorkspace) ? parseWorkspace(liveWorkspace) : null;
    if (parsedBlock?.program && parsedBlock.errors.length === 0 && programMatchesTask(parsedBlock.program, code)) {
      const program = parsedBlock.program;
      const nextTests = code.tests.map((t) => {
        const outcome = runProgram(program, t.args as Value[], { recordSteps: false });
        if (outcome.error || !outcome.returned || outcome.result === undefined) return t;
        return { ...t, expected: outcome.result as Json };
      });
      changeCode((c) => ({ ...c, tests: nextTests }));
      setTestsSyncKey((k) => k + 1);
      setFillingExpected(false);
      toast.success("Hasil kasus uji diisi dari kunci blok.");
      return;
    }

    // Jika kunci blok belum siap, jalankan kunci JavaScript.
    if (!code.reference.trim()) {
      setFillingExpected(false);
      toast.error("Susun kunci blok atau tulis kunci JavaScript terlebih dahulu.");
      return;
    }
    const result = await runCode(code.reference, code.fn, code.tests);
    setFillingExpected(false);
    if (result.error) {
      setJsRun(result);
      toast.error("Kunci JavaScript belum bisa dijalankan. Periksa tab Kunci JavaScript.");
      return;
    }
    changeCode((c) => ({
      ...c,
      tests: c.tests.map((t, i) => {
        const actual = result.results[i]?.actual;
        if (!actual || actual === "undefined" || result.results[i]?.error) return t;
        try {
          return { ...t, expected: JSON.parse(actual) as Json };
        } catch {
          return t;
        }
      }),
    }));
    setTestsSyncKey((k) => k + 1);
    setJsRun(null);
    toast.success("Hasil kasus uji diisi dari kunci JavaScript.");
  };

  const goTo = (target: IssueTarget) => {
    if (target === "story") return document.getElementById("problem-story")?.focus();
    if (target === "prompt") return document.getElementById("challenge-prompt")?.focus();
    if (target === "spec") {
      document.getElementById("step-spec")?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("code-fn")?.focus();
      return;
    }
    if (target === "tests") {
      document.getElementById("step-tests")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setKeyTab("blocks");
    document.getElementById("step-key")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const starterIsBlank = code ? code.starter.trim() === starterFor(code.fn, code.params).trim() : true;
  const canTryAsStudent = !titleMissing && Boolean(code && code.tests.length > 0);

  return (
    <div className="flex flex-col gap-6">
      {/* Bagian atas halaman */}
      <div className="flex flex-col gap-3">
        <Link
          href={draft.material_id ? `/teacher/problems?materi=${draft.material_id}` : "/teacher/problems"}
          className="inline-flex min-h-11 w-fit items-center gap-2 text-small font-semibold text-muted hover:text-ink"
        >
          <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
          Semua soal
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <label htmlFor="problem-title" className="sr-only">
              Judul soal
            </label>
            <input
              id="problem-title"
              value={draft.title}
              maxLength={120}
              onChange={(e) => change((d) => ({ ...d, title: e.target.value }))}
              placeholder="Judul soal"
              aria-invalid={titleMissing || undefined}
              className="focus-bare w-full rounded-md border border-transparent bg-transparent px-2 py-1 font-heading text-h1 font-semibold text-ink outline-none hover:border-border focus:border-primary"
            />
            <div className="mt-1 flex flex-wrap items-center gap-3 px-2">
              <StatusChip status={status} />
              <SaveIndicator state={titleMissing ? "error" : saveState} message={titleMissing ? "Judul wajib diisi." : saveError} />
              <label className="inline-flex items-center gap-1.5 text-caption text-muted">
                <BookOpen size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Materi:</span>
                <select
                  value={draft.material_id ?? ""}
                  onChange={(e) => change((d) => ({ ...d, material_id: e.target.value || null }))}
                  aria-label="Materi soal ini"
                  className="max-w-56 truncate rounded-sm border border-transparent bg-transparent py-0.5 text-caption font-semibold text-ink outline-none hover:border-border focus:border-primary"
                >
                  <option value="">Tanpa materi</option>
                  {material && !materials.some((m) => m.id === material.id) && (
                    <option value={material.id}>{material.title}</option>
                  )}
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={tryIt} loading={busy === "try"} disabled={!canTryAsStudent}>
              <Eye size={20} strokeWidth={1.75} aria-hidden="true" />
              Coba sebagai siswa
            </Button>
          </div>
        </div>
      </div>

      {problem.origin === "ai" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary-tint px-4 py-3">
          <p className="flex items-start gap-2 text-small text-ink">
            <Sparkles size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Dibuat AI{problem.material ? ` dari materi “${problem.material.title}”` : ""}
              {problem.ai_focus ? ` dengan fokus ${problem.ai_focus}` : ""}. Periksa cerita, fungsi, kasus uji, dan kunci
              jawaban, lalu uji sebelum menandai siap.
            </span>
          </p>
          {draft.material_id && (
            <Button variant="secondary" onClick={() => setRegenerating("ask")} loading={regenerating === "busy"}>
              <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" />
              Buat ulang dengan AI
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={regenerating === "ask"}
        title="Buat ulang dengan AI?"
        confirmLabel="Buat ulang"
        onConfirm={regenerate}
        onCancel={() => setRegenerating(null)}
      >
        Cerita, fungsi, kasus uji, dan kunci jawaban soal ini akan diganti dengan susunan baru dari AI. Perubahan yang Anda
        buat akan hilang.
      </ConfirmDialog>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Langkah 1: Isi soal */}
          <section id="step-story" className="grid scroll-mt-6 gap-4 rounded-lg bg-surface p-4 sm:p-6">
            <div>
              <h2 className="text-h3 font-semibold text-ink">1. Isi soal</h2>
              <p className="mt-0.5 text-small text-muted">
                Cerita masalah sehari-hari yang dibaca siswa. Sebutkan angka dan aturan yang dibutuhkan.
              </p>
            </div>
            <div>
              <label htmlFor="problem-story" className="mb-1 block text-small font-semibold text-ink">
                Cerita masalah
              </label>
              <textarea
                id="problem-story"
                value={draft.story}
                maxLength={4000}
                rows={storyRows}
                onChange={(e) => change((d) => ({ ...d, story: e.target.value }))}
                placeholder="Contoh: Sekolah menetapkan nilai ketuntasan minimal 75…"
                className="w-full resize-y rounded-md border border-border bg-bg px-3 py-2 text-body text-ink outline-none placeholder:text-muted focus:border-primary"
              />
            </div>
            <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div>
                <label htmlFor="challenge-prompt" className="mb-1 block text-small font-semibold text-ink">
                  Tugas untuk siswa
                </label>
                <textarea
                  id="challenge-prompt"
                  rows={2}
                  maxLength={500}
                  value={challenge.prompt}
                  onChange={(e) => changeChallenge((c) => ({ ...c, prompt: e.target.value }))}
                  className="w-full resize-y rounded-md border border-border bg-bg px-3 py-2 text-body text-ink outline-none focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor="challenge-hint" className="mb-1 flex items-center gap-1.5 text-small font-semibold text-ink">
                  <Lightbulb size={16} strokeWidth={1.75} className="text-warning" aria-hidden="true" />
                  Petunjuk <span className="font-normal text-muted">(opsional)</span>
                </label>
                <textarea
                  id="challenge-hint"
                  rows={2}
                  maxLength={500}
                  value={challenge.hint}
                  onChange={(e) => changeChallenge((c) => ({ ...c, hint: e.target.value }))}
                  placeholder="Muncul saat siswa menekan Petunjuk"
                  className="w-full resize-y rounded-md border border-border bg-bg px-3 py-2 text-body text-ink outline-none placeholder:text-muted focus:border-primary"
                />
              </div>
            </div>
          </section>

          {/* Langkah 2: Fungsi & contoh */}
          <section id="step-spec" aria-label="Fungsi dan contoh" className="flex scroll-mt-6 flex-col gap-5 rounded-lg bg-surface p-4 sm:p-6">
            <div>
              <h2 className="text-h3 font-semibold text-ink">2. Fungsi & contoh</h2>
              <p className="mt-0.5 text-small text-muted">
                Tentukan nama fungsi, parameter masukan, kasus uji contoh dan tersembunyi, serta kategori blok siswa.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-small font-semibold text-ink">Nama fungsi</span>
                <input
                  id="code-fn"
                  value={fnInput}
                  maxLength={40}
                  onChange={(e) => handleFnChange(e.target.value)}
                  placeholder="Contoh: statusNilai"
                  aria-invalid={trimmedFn.length > 0 && !fnValid ? true : undefined}
                  className="h-11 rounded-md border border-border bg-bg px-3 font-mono text-body text-ink outline-none placeholder:text-muted focus:border-primary aria-[invalid=true]:border-danger"
                />
                {trimmedFn.length > 0 && !fnValid && (
                  <span className="text-caption text-danger">
                    Huruf, angka, atau _, tidak diawali angka. Contoh: statusNilai
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-small font-semibold text-ink">Parameter (pisahkan dengan koma)</span>
                <input
                  id="code-params"
                  value={paramsInput}
                  onChange={(e) => handleParamsChange(e.target.value)}
                  placeholder="Contoh: nilai atau sisi, panjang"
                  aria-invalid={!paramsValid || undefined}
                  className="h-11 rounded-md border border-border bg-bg px-3 font-mono text-body text-ink outline-none placeholder:text-muted focus:border-primary aria-[invalid=true]:border-danger"
                />
                {!paramsValid && (
                  <span className="text-caption text-danger">
                    Nama parameter tidak valid atau kembar (maksimal 6).
                  </span>
                )}
              </label>
            </div>

            <div id="step-tests" className="scroll-mt-6">
              <TestsTable
                params={code?.params ?? (paramsValid ? parsedParams : [])}
                tests={code?.tests ?? []}
                onChange={handleTestsChange}
                onFillExpected={code && code.tests.length > 0 ? fillExpectedFromKey : undefined}
                filling={fillingExpected}
                syncKey={testsSyncKey}
              />
            </div>

            <ToolboxPicker
              value={challenge.toolbox}
              onChange={(toolbox) => changeChallenge((c) => ({ ...c, toolbox }))}
            />

            <label className="flex min-h-11 w-fit cursor-pointer items-start gap-3 rounded-md border border-border bg-bg px-3.5 py-2.5">
              <input
                type="checkbox"
                checked={challenge.allowCode}
                onChange={(e) => changeChallenge((c) => ({ ...c, allowCode: e.target.checked }))}
                className="mt-1 size-4 accent-[var(--primary)]"
              />
              <span>
                <span className="block text-small font-semibold text-ink">Siswa boleh menulis JavaScript</span>
                <span className="block text-caption text-muted">
                  Tampilkan tab JavaScript di samping blok bebas bagi siswa yang ingin langsung menulis kode.
                </span>
              </span>
            </label>
          </section>

          {/* Langkah 3: Kunci & uji */}
          <section id="step-key" aria-label="Kunci dan uji" className="flex scroll-mt-6 flex-col gap-4 rounded-lg bg-surface p-4 sm:p-6">
            <div>
              <h2 className="text-h3 font-semibold text-ink">3. Kunci & uji</h2>
              <p className="mt-0.5 text-small text-muted">
                Susun kunci jawaban dengan blok atau JavaScript, lalu jalankan uji untuk memastikan semua kasus uji lolos.
              </p>
            </div>

            {hasTestsMissing && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3"
              >
                <p className="flex items-start gap-2 text-small text-ink">
                  <AlertTriangle size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                  <span>
                    Soal ini belum punya fungsi atau kasus uji yang cukup (minimal 2: contoh dan tes tersembunyi) untuk
                    menilai jawaban siswa.
                  </span>
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setRegenerating("ask")}
                    loading={regenerating === "busy"}
                    disabled={!draft.material_id}
                    title={!draft.material_id ? "Pilih materi terlebih dahulu agar AI bisa membuat ulang soal" : undefined}
                  >
                    <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
                    Buat ulang dengan AI
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => goTo("tests")}>
                    Isi kasus uji
                  </Button>
                </div>
              </div>
            )}

            <div role="tablist" aria-label="Mode kunci jawaban" className="inline-flex w-fit gap-1 rounded-lg border border-border bg-bg p-1">
              <button
                type="button"
                role="tab"
                aria-selected={keyTab === "blocks"}
                onClick={() => setKeyTab("blocks")}
                className={`inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-small font-semibold transition-colors ${
                  keyTab === "blocks" ? "bg-primary-tint text-primary" : "text-muted hover:text-ink"
                }`}
              >
                <Puzzle size={18} strokeWidth={1.75} aria-hidden="true" />
                Kunci blok
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={keyTab === "code"}
                onClick={() => setKeyTab("code")}
                className={`inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-small font-semibold transition-colors ${
                  keyTab === "code" ? "bg-primary-tint text-primary" : "text-muted hover:text-ink"
                }`}
              >
                <Code2 size={18} strokeWidth={1.75} aria-hidden="true" />
                Kunci JavaScript
              </button>
            </div>

            {!code ? (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border bg-bg p-5">
                <p className="text-small text-ink">
                  Isi nama fungsi terlebih dahulu pada bagian <strong>Fungsi & contoh</strong> agar kunci jawaban dapat
                  disusun dan diuji.
                </p>
                <Button type="button" variant="secondary" onClick={() => goTo("spec")}>
                  Isi nama fungsi
                </Button>
              </div>
            ) : keyTab === "blocks" ? (
              <div role="tabpanel" aria-label="Kunci blok" className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-caption text-muted">
                    Kunci blok bersifat opsional dan tidak ditampilkan kepada siswa. Semua kategori blok tersedia di sini.
                  </p>
                  {challenge.blockKey !== null && (
                    <Button type="button" variant="ghost" onClick={clearBlockKey}>
                      <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
                      Kosongkan kunci blok
                    </Button>
                  )}
                </div>

                <div className="h-[460px]">
                  <BlockEditor
                    ref={blockEditorRef}
                    key={`${code.fn}:${code.params.join(",")}:${blockResetTick}`}
                    fn={code.fn}
                    params={code.params}
                    toolbox={ALL_TOOLBOX}
                    initial={challenge.blockKey}
                    onChange={handleBlockKeyChange}
                  />
                </div>

                <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-small text-muted">
                      Uji kunci blok terhadap semua kasus uji (contoh dan tes tersembunyi).
                    </p>
                    <Button type="button" onClick={testBlockKey} disabled={code.tests.length === 0}>
                      <FlaskConical size={18} strokeWidth={1.75} aria-hidden="true" />
                      Uji kunci jawaban
                    </Button>
                  </div>
                  {blockRun && <CodeResults fn={code.fn} tests={code.tests} run={blockRun} />}
                </div>
              </div>
            ) : (
              <div role="tabpanel" aria-label="Kunci JavaScript" className="flex flex-col gap-4">
                <div className={`grid gap-4 ${challenge.allowCode ? "lg:grid-cols-2" : ""}`}>
                  {challenge.allowCode && (
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-small font-semibold text-ink">Kode awal untuk siswa</span>
                        {!starterIsBlank && (
                          <button
                            type="button"
                            onClick={() => changeCode((c) => ({ ...c, starter: starterFor(c.fn, c.params) }))}
                            className="text-caption font-semibold text-primary hover:underline"
                          >
                            Kosongkan
                          </button>
                        )}
                      </div>
                      <CodeEditor
                        id="code-starter"
                        label="Kode awal untuk siswa"
                        value={code.starter}
                        onChange={(starter) => changeCode((c) => ({ ...c, starter }))}
                        minRows={7}
                        maxRows={16}
                      />
                    </div>
                  )}
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-small font-semibold text-ink">
                      Kunci jawaban JavaScript <span className="font-normal text-muted">(tidak terlihat siswa)</span>
                    </span>
                    <CodeEditor
                      id="code-reference"
                      label="Kunci jawaban JavaScript"
                      value={code.reference}
                      onChange={(reference) => {
                        setJsRun(null);
                        changeCode((c) => ({ ...c, reference }));
                      }}
                      minRows={7}
                      maxRows={16}
                      onRun={() => void testJsKey()}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-small text-muted">
                      Pastikan kunci jawaban lolos semua kasus uji sebelum menandai siap.
                    </p>
                    <Button
                      type="button"
                      onClick={() => void testJsKey()}
                      loading={runningJs}
                      disabled={code.tests.length === 0}
                    >
                      <FlaskConical size={18} strokeWidth={1.75} aria-hidden="true" />
                      Uji kunci jawaban
                    </Button>
                  </div>
                  {jsRun && <CodeResults fn={code.fn} tests={code.tests} run={jsRun} />}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Panel kanan tetap: 4 langkah penyusunan soal + daftar bagian yang perlu dilengkapi */}
        <aside aria-label="Langkah membuat soal" className="top-24 flex flex-col gap-4 lg:sticky">
          <section className="rounded-lg border border-border bg-surface p-4">
            <h2 className="text-h3 font-semibold text-ink">Langkah membuat soal</h2>
            <ol className="mt-3 flex flex-col gap-4">
              {steps.map((step, i) => (
                <li
                  key={step.key}
                  aria-current={step.state === "current" ? "step" : undefined}
                  className="flex items-start gap-3"
                >
                  {step.state === "done" ? (
                    <span
                      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success/10 text-success"
                      aria-hidden="true"
                    >
                      <Check size={15} strokeWidth={2.5} />
                    </span>
                  ) : step.state === "current" ? (
                    <span
                      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-caption font-semibold text-white"
                      aria-hidden="true"
                    >
                      {i + 1}
                    </span>
                  ) : (
                    <span
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-caption font-semibold text-muted"
                      aria-hidden="true"
                    >
                      {i + 1}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className={`text-small font-semibold ${step.state === "todo" ? "text-muted" : "text-ink"}`}>
                      {step.label}
                    </p>
                    <p className={`mt-0.5 text-caption ${step.state === "current" ? "text-ink" : "text-muted"}`}>
                      {step.hint}
                    </p>
                    {step.key === "ready" && (
                      <div className="mt-2.5 flex flex-col gap-1.5">
                        <Button
                          variant={status === "ready" ? "secondary" : "primary"}
                          full
                          onClick={toggleStatus}
                          loading={busy === "status"}
                          disabled={statusDisabled}
                        >
                          {status === "ready" ? (
                            <Undo2 size={18} strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <CheckCircle2 size={18} strokeWidth={1.75} aria-hidden="true" />
                          )}
                          {status === "ready" ? "Kembalikan ke draf" : "Tandai siap"}
                        </Button>
                        {statusDisabledReason && <p className="text-caption text-muted">{statusDisabledReason}</p>}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {issues.length > 0 && (
            <section className="rounded-lg border border-border bg-surface p-4">
              <h2 className="text-h3 font-semibold text-ink">Perlu dilengkapi</h2>
              <ul className="mt-2 flex flex-col gap-1.5">
                {issues.map((issue) => (
                  <li key={issue.code}>
                    <button
                      type="button"
                      onClick={() => goTo(ISSUE_TARGET[issue.code])}
                      className="flex min-h-11 w-full items-start gap-2 rounded-md px-2 py-2 text-left text-small text-ink hover:bg-bg"
                    >
                      <CircleDashed size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                      {ISSUE_TEXT[issue.code]}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      {trying && (
        <ProblemDialog
          eyebrow="Pratinjau siswa, jawaban tidak disimpan"
          title={draft.title}
          onClose={() => setTrying(false)}
          fill
        >
          <ProblemSolver
            title={draft.title}
            story={draft.story}
            challenge={asStudentChallenge(challenge)}
            solution={previewSolution}
            checkBlocks={async (workspace) => {
              const result = await checkProblemAction(problem.id, workspace);
              if (result.ok && result.data.solved) setTestedFlag(true);
              return result;
            }}
            onCodeRun={(_code, passed, total) => {
              if (total > 0 && passed === total) setTestedFlag(true);
            }}
          />
        </ProblemDialog>
      )}
    </div>
  );
}

function StatusChip({ status }: { status: Problem["status"] }) {
  return status === "ready" ? (
    <span className="inline-flex items-center gap-1 rounded-sm bg-success/10 px-2 py-0.5 text-caption font-semibold text-success">
      <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
      Siap
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-0.5 text-caption font-semibold text-muted">
      <CircleDashed size={14} strokeWidth={2} aria-hidden="true" />
      Draf
    </span>
  );
}

function SaveIndicator({ state, message }: { state: SaveState; message: string | null }) {
  const view = {
    saved: { Icon: CloudCheck, text: "Tersimpan", tone: "text-muted" },
    dirty: { Icon: CloudUpload, text: "Belum disimpan…", tone: "text-muted" },
    saving: { Icon: CloudUpload, text: "Menyimpan…", tone: "text-muted" },
    error: { Icon: AlertCircle, text: message ?? "Gagal menyimpan.", tone: "text-danger" },
  }[state];
  return (
    <span role="status" className={`inline-flex items-center gap-1 text-caption ${view.tone}`}>
      <view.Icon size={14} strokeWidth={1.75} aria-hidden="true" />
      {view.text}
    </span>
  );
}
