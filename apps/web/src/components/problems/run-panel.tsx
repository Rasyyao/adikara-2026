"use client";

import { AlertTriangle, CheckCircle2, Pause, Play, RotateCcw, SkipForward, XCircle } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import type { Json, StudentExample } from "@/lib/api/types";
import { canonical, formatValue, parseWorkspace, runProgram, type RunResult, type Value } from "@/lib/block-program";
import { argsEqual, formatInput, parseInput } from "./run-input";

const SPEEDS = [
  { label: "Lambat", ms: 1100 },
  { label: "Normal", ms: 600 },
  { label: "Cepat", ms: 280 },
] as const;

export interface RunPanelProps {
  fn: string;
  params: string[];
  examples: StudentExample[];
  /** Returns the latest Blockly workspace JSON to parse and run. */
  getWorkspace: () => unknown;
  /** Incremented whenever the workspace changes so stale playback clears. */
  workspaceVersion: number;
  onHighlightBlock: (blockId: string | null) => void;
}

interface Playback {
  version: number;
  result: RunResult;
  args: Json[];
  stepIndex: number;
  playing: boolean;
  finished: boolean;
}

function initialInputsFor(params: string[], examples: StudentExample[]): string[] {
  const first = examples[0]?.args;
  return params.map((_, i) => (first && i < first.length ? formatInput(first[i]) : ""));
}

/**
 * Interactive "Coba jalankan" runner: lets students type custom inputs or pick example chips,
 * animate or step through their block program, and inspect variables, output, and return values.
 */
export function RunPanel({ fn, params, examples, getWorkspace, workspaceVersion, onHighlightBlock }: RunPanelProps) {
  const idPrefix = useId();
  const [rawInputs, setRawInputs] = useState<string[]>(() => initialInputsFor(params, examples));
  const [parseErrorState, setParseErrorState] = useState<{ version: number; errors: string[] }>({
    version: -1,
    errors: [],
  });
  const [playbackState, setPlaybackState] = useState<Playback | null>(null);
  const [speed, setSpeed] = useState(1);

  // Playback and parse errors belong to the workspace revision they were started on.
  const playback = playbackState && playbackState.version === workspaceVersion ? playbackState : null;
  const parseErrors = parseErrorState.version === workspaceVersion ? parseErrorState.errors : [];

  const parsedArgs = useMemo(() => params.map((_, i) => parseInput(rawInputs[i] ?? "")), [params, rawInputs]);

  // Clear highlight on unmount.
  useEffect(() => {
    return () => onHighlightBlock(null);
  }, [onHighlightBlock]);

  // Advance playback timer while animating.
  useEffect(() => {
    if (!playback || !playback.playing || playback.finished) return;
    const timer = setTimeout(() => {
      setPlaybackState((prev) => {
        if (!prev || prev.version !== workspaceVersion || !prev.playing) return prev;
        if (prev.stepIndex < prev.result.steps.length - 1) {
          return { ...prev, stepIndex: prev.stepIndex + 1 };
        }
        return { ...prev, playing: false, finished: true };
      });
    }, SPEEDS[speed].ms);
    return () => clearTimeout(timer);
  }, [playback, speed, workspaceVersion]);

  // Sync the active block highlight in the workspace and flowchart.
  useEffect(() => {
    if (!playback || playback.result.steps.length === 0) {
      onHighlightBlock(null);
      return;
    }
    const step = playback.result.steps[playback.stepIndex];
    onHighlightBlock(step ? step.blockId : null);
  }, [playback, onHighlightBlock]);

  const startRun = (autoPlay: boolean): Playback | null => {
    const parsed = parseWorkspace(getWorkspace());
    if (!parsed.program || parsed.errors.length > 0) {
      setParseErrorState({
        version: workspaceVersion,
        errors: parsed.errors.length > 0 ? parsed.errors : ["Program belum bisa dijalankan."],
      });
      setPlaybackState(null);
      onHighlightBlock(null);
      return null;
    }

    setParseErrorState({ version: workspaceVersion, errors: [] });
    const args = params.map((_, i) => parseInput(rawInputs[i] ?? ""));
    const result = runProgram(parsed.program, args as Value[], { recordSteps: true });
    const emptySteps = result.steps.length === 0;
    const singleStepFinish = !autoPlay && result.steps.length <= 1;
    const next: Playback = {
      version: workspaceVersion,
      result,
      args,
      stepIndex: 0,
      playing: autoPlay && !emptySteps,
      finished: emptySteps || singleStepFinish,
    };
    setPlaybackState(next);
    return next;
  };

  const handlePlayToggle = () => {
    if (playback && playback.playing) {
      setPlaybackState({ ...playback, playing: false });
      return;
    }
    if (playback && !playback.finished) {
      setPlaybackState({ ...playback, playing: true });
      return;
    }
    startRun(true);
  };

  const handleStep = () => {
    if (!playback || playback.finished) {
      startRun(false);
      return;
    }
    const nextIndex = playback.stepIndex + 1;
    if (nextIndex >= playback.result.steps.length) {
      setPlaybackState({ ...playback, playing: false, finished: true });
    } else {
      const reachedEnd = nextIndex === playback.result.steps.length - 1;
      setPlaybackState({ ...playback, stepIndex: nextIndex, playing: false, finished: reachedEnd });
    }
  };

  const handleReset = () => {
    setPlaybackState(null);
    setParseErrorState({ version: workspaceVersion, errors: [] });
    onHighlightBlock(null);
  };

  const applyExample = (ex: StudentExample) => {
    setRawInputs(params.map((_, i) => (i < ex.args.length ? formatInput(ex.args[i]) : "")));
    setPlaybackState(null);
    setParseErrorState({ version: workspaceVersion, errors: [] });
    onHighlightBlock(null);
  };

  const currentStep = playback && playback.result.steps.length > 0 ? playback.result.steps[playback.stepIndex] : null;
  const varsEntries = currentStep ? Object.entries(currentStep.vars) : [];
  const currentOutput = currentStep ? currentStep.output : playback?.finished ? playback.result.output : [];

  const matchedExample = useMemo(() => {
    if (!playback?.finished) return null;
    return examples.find((ex) => argsEqual(playback.args, ex.args)) ?? null;
  }, [playback, examples]);

  const matchesExampleExpected =
    matchedExample !== null &&
    playback !== null &&
    playback.result.error === null &&
    playback.result.returned &&
    canonical(playback.result.result) === canonical(matchedExample.expected);

  const secondary =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border bg-surface text-small font-semibold text-ink transition-colors hover:bg-primary-tint disabled:opacity-50";

  return (
    <section aria-label="Coba jalankan" className="flex flex-col gap-4">
      <h2 className="text-body font-semibold">Coba jalankan</h2>

      {/* Parameter inputs */}
      {params.length > 0 ? (
        <div className="flex flex-col gap-2">
          {params.map((param, i) => (
            <div key={param} className="flex flex-col gap-1">
              <label htmlFor={`${idPrefix}-p-${i}`} className="break-words text-small text-muted">
                Isi <span className="font-mono font-semibold text-ink">{param}</span>
              </label>
              <input
                id={`${idPrefix}-p-${i}`}
                type="text"
                value={rawInputs[i] ?? ""}
                onChange={(e) => {
                  const next = [...rawInputs];
                  next[i] = e.target.value;
                  setRawInputs(next);
                  setPlaybackState(null);
                }}
                placeholder='75, "teks", true, [1,2]'
                className="min-h-11 w-full min-w-0 rounded-md border border-border bg-surface px-3 font-mono text-body text-ink outline-none placeholder:text-small placeholder:text-muted focus:border-primary"
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="text-small text-muted">Fungsi {fn} tidak membutuhkan masukan.</p>
      )}

      {/* Inputs of the worked examples */}
      {examples.length > 0 && params.length > 0 && (
        <div role="group" aria-label="Isi dari contoh" className="flex flex-wrap items-center gap-2">
          <span className="text-small text-muted">Isi dari contoh</span>
          {examples.map((ex, i) => {
            const active = argsEqual(parsedArgs, ex.args);
            return (
              <button
                key={i}
                type="button"
                onClick={() => applyExample(ex)}
                aria-label={`Pakai contoh ${i + 1}`}
                aria-pressed={active}
                className={`size-11 rounded-md border text-small font-semibold transition-colors ${
                  active ? "border-primary bg-primary-tint text-primary" : "border-border bg-surface text-ink hover:bg-primary-tint"
                }`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      )}

      {/* Playback controls */}
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handlePlayToggle}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-primary bg-primary-tint px-3 text-small font-semibold text-primary transition-colors hover:bg-primary hover:text-white"
          >
            {playback?.playing ? <Pause size={18} strokeWidth={2} aria-hidden="true" /> : <Play size={18} strokeWidth={2} aria-hidden="true" />}
            {playback?.playing ? "Jeda" : "Jalankan"}
          </button>
          <button type="button" onClick={handleStep} disabled={Boolean(playback?.playing)} className={`${secondary} px-3`}>
            <SkipForward size={18} strokeWidth={1.75} aria-hidden="true" />
            Langkah
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={!playback && parseErrors.length === 0}
            aria-label="Ulang dari awal"
            title="Ulang dari awal"
            className={`${secondary} w-11 shrink-0`}
          >
            <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <div role="group" aria-label="Kecepatan animasi" className="grid grid-cols-3 rounded-md bg-bg">
          {SPEEDS.map((s, i) => (
            <button
              key={s.label}
              type="button"
              aria-pressed={speed === i}
              onClick={() => setSpeed(i)}
              className={`min-h-11 rounded-md border text-small transition-colors ${
                speed === i ? "border-border bg-surface font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Parse errors */}
      {parseErrors.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 rounded-md bg-danger/5 p-3 text-small text-danger">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            Program belum lengkap
          </p>
          <ul className="list-disc space-y-1 pl-6">
            {parseErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Runtime error */}
      {playback?.finished && playback.result.error && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger/5 p-3 text-small font-semibold text-danger">
          <AlertTriangle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{playback.result.error}</span>
        </p>
      )}

      {/* Final result */}
      {playback?.finished && !playback.result.error && (
        <div
          aria-live="polite"
          className={`flex flex-col gap-1 rounded-md p-4 ${
            matchedExample ? (matchesExampleExpected ? "bg-success/10" : "bg-danger/5") : "bg-bg"
          }`}
        >
          <p className="text-small text-ink">Hasil</p>
          {playback.result.returned ? (
            <code className="break-words font-mono text-h1 font-semibold text-ink">{formatValue(playback.result.result)}</code>
          ) : (
            <p className="text-body font-semibold text-ink">Belum ada. Tambahkan blok kembalikan.</p>
          )}
          {matchedExample && (
            <p className={`flex items-center gap-2 text-small font-semibold ${matchesExampleExpected ? "text-success" : "text-danger"}`}>
              {matchesExampleExpected ? (
                <CheckCircle2 size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              ) : (
                <XCircle size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              )}
              {matchesExampleExpected ? (
                "Sama dengan contoh"
              ) : (
                <span>
                  Seharusnya <code className="font-mono">{formatValue(matchedExample.expected as Value)}</code>
                </span>
              )}
            </p>
          )}
        </div>
      )}

      {!playback && parseErrors.length === 0 && <p className="text-small text-muted">Hasil program akan muncul di sini.</p>}

      {/* Current step */}
      {currentStep && playback && (
        <div aria-live="polite" className="flex flex-col gap-1 border-t border-border pt-4">
          <h3 className="text-small font-semibold">
            Langkah {playback.stepIndex + 1} dari {playback.result.steps.length}
          </h3>
          <p className="break-words font-mono text-small text-ink">{currentStep.detail}</p>
        </div>
      )}

      {/* Variables */}
      {varsEntries.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border pt-4">
          <h3 className="text-small font-semibold">Isi variabel</h3>
          <dl className="font-mono text-small text-ink">
            {varsEntries.map(([name, val]) => (
              <div key={name} className="flex justify-between gap-3 py-1">
                <dt className="break-words">{name}</dt>
                <dd className="min-w-0 break-words text-right font-semibold">{formatValue(val)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* What the program printed */}
      {currentOutput.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border pt-4">
          <h3 className="text-small font-semibold">Yang ditampilkan</h3>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-small text-ink">{currentOutput.join("\n")}</pre>
        </div>
      )}
    </section>
  );
}
