
"use client";

import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Variable,
  Workflow,
} from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { executeCode, type ExecutionResult, type ExecutionStep } from "./runner";
import type { InputLiteral } from "./instrument";

interface CodeTracerViewProps {
  initialCode: string;
  onActiveNodeChange?: (nodeId: string | null) => void;
  onActiveLineChange?: (line: number | null) => void;
  className?: string;
  title?: string;
  /** Fills a tall sidebar: no title of its own, the inputs open, the code and the variables sharing the height. */
  fill?: boolean;
}

export function CodeTracerView({
  initialCode,
  onActiveNodeChange,
  onActiveLineChange,
  className = "",
  title = "Simulasi & Tracing Kode",
  fill = false,
}: CodeTracerViewProps) {
  const [code, setCode] = useState(initialCode.trim());
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [showConfig, setShowConfig] = useState(fill);
  const [paneView, setPaneView] = useState<"auto" | "code" | "inspector">("auto");

  const codeListRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync state when initialCode changes from outside (e.g. diagram variable edit)
  useEffect(() => {
    setCode(initialCode.trim());
    setActiveStepIndex(0);
    setIsPlaying(false);
  }, [initialCode]);

  // Execute and trace the code
  const result: ExecutionResult = useMemo(() => {
    return executeCode(code, { customInputs, maxSteps: 600 });
  }, [code, customInputs]);

  const steps = result.steps;
  const currentStep: ExecutionStep | undefined = steps[activeStepIndex];

  // Notify the parent when the active node or line moves, for external SVG flowchart synchronization. The callbacks are
  // read through effect events, so a parent passing a new inline function on every render does not re-fire this (that
  // re-fire, setting the parent's state, looped forever: "Maximum update depth exceeded").
  const activeNodeId = currentStep?.nodeId ?? null;
  const activeLine = currentStep?.line ?? null;
  const notifyNode = useEffectEvent((nodeId: string | null) => onActiveNodeChange?.(nodeId));
  const notifyLine = useEffectEvent((line: number | null) => onActiveLineChange?.(line));
  useEffect(() => {
    notifyNode(activeNodeId);
  }, [activeNodeId]);
  useEffect(() => {
    notifyLine(activeLine);
  }, [activeLine]);

  // Keep active code line in view
  useEffect(() => {
    if (!currentStep || !codeListRef.current) return;
    const list = codeListRef.current;
    const row = list.querySelector(`[data-line="${currentStep.line}"]`) as HTMLElement | null;
    if (row) {
      row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [currentStep]);

  // Playback loop timer
  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    const interval = Math.max(400, Math.round(1400 / playbackSpeed));
    timerRef.current = setInterval(() => {
      setActiveStepIndex((prev) => {
        if (prev + 1 >= steps.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, interval);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, steps.length, playbackSpeed]);

  const handlePlayToggle = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (activeStepIndex + 1 >= steps.length) {
      setActiveStepIndex(0);
    }
    setIsPlaying(true);
  };

  const handleStepNext = () => {
    setIsPlaying(false);
    setActiveStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
  };

  const handleStepPrev = () => {
    setIsPlaying(false);
    setActiveStepIndex((prev) => Math.max(0, prev - 1));
  };

  const handleReset = () => {
    setIsPlaying(false);
    setActiveStepIndex(0);
  };

  const handleJumpToLine = (lineNumber: number) => {
    setIsPlaying(false);
    const stepIdx = steps.findIndex((s) => s.line === lineNumber);
    if (stepIdx >= 0) {
      setActiveStepIndex(stepIdx);
    }
  };

  const handleInputChange = (name: string, value: string) => {
    setCustomInputs((prev) => ({ ...prev, [name]: value }));
    setActiveStepIndex(0);
    setIsPlaying(false);
  };

  const codeLines = useMemo(() => result.sourceCode.split("\n"), [result.sourceCode]);

  return (
    <div className={`@container flex flex-col overflow-hidden ${fill ? "h-full min-h-0" : "rounded-xl border border-border/80 shadow-xs"} bg-surface ${className}`}>
      {/* Top Header: Title, Input Customization Toggle & Compile Status */}
      <div className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-bg/50 ${fill ? "px-3 py-2" : "px-3.5 py-2.5"}`}>
        <div className={fill ? "hidden" : "flex items-center gap-2"}>
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-white shadow-2xs">
            <Code2 size={15} strokeWidth={2.2} />
          </span>
          <div>
            <h3 className="font-heading text-caption font-bold text-ink sm:text-small">{title}</h3>
            <p className="text-[11px] text-muted">
              {steps.length} langkah eksekusi · {codeLines.length} baris kode
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Pane View Selector for compact screens */}
          <div className="flex items-center rounded-lg border border-border/70 bg-surface p-0.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={() => setPaneView("code")}
              title="Tampilkan hanya Kode"
              className={`rounded px-1.5 py-0.5 transition-colors ${paneView === "code" ? "bg-primary text-white shadow-2xs font-bold" : "text-muted hover:text-ink"
                }`}
            >
              Kode
            </button>
            <button
              type="button"
              onClick={() => setPaneView("inspector")}
              title="Tampilkan hanya Status Variabel & Log"
              className={`rounded px-1.5 py-0.5 transition-colors ${paneView === "inspector" ? "bg-primary text-white shadow-2xs font-bold" : "text-muted hover:text-ink"
                }`}
            >
              Variabel
            </button>
            <button
              type="button"
              onClick={() => setPaneView("auto")}
              title="Tampilkan Keduanya"
              className={`rounded px-1.5 py-0.5 transition-colors ${paneView === "auto" ? "bg-primary text-white shadow-2xs font-bold" : "text-muted hover:text-ink"
                }`}
            >
              Keduanya
            </button>
          </div>

          {/* Customizable parameters indicator button */}
          {result.inputs.length > 0 && (
            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-caption font-medium transition-colors ${showConfig
                ? "border-primary bg-primary-tint text-primary"
                : "border-border/80 bg-surface text-ink hover:border-primary/50"
                }`}
            >
              <SlidersHorizontal size={12} />
              <span className="hidden sm:inline">Input ({result.inputs.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Input Customizer Drawer */}
      {showConfig && result.inputs.length > 0 && (
        <div className="shrink-0 border-b border-border/70 bg-primary-tint/30 p-3 sm:px-4 animate-in slide-in-from-top-2 duration-150">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-heading text-[11px] font-bold uppercase tracking-wider text-primary">
              Ubah Parameter Input & Uji Nilai Berbeda:
            </p>
            <button
              type="button"
              onClick={() => {
                setCustomInputs({});
                setActiveStepIndex(0);
              }}
              className="text-[11px] font-semibold text-muted hover:text-primary"
            >
              Reset ke Asli
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {result.inputs.map((inp) => (
              <div key={inp.name} className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-caption">
                <span className="font-mono font-semibold text-primary">{inp.name} =</span>
                <input
                  type="text"
                  value={customInputs[inp.name] ?? inp.raw}
                  onChange={(e) => handleInputChange(inp.name, e.target.value)}
                  className="w-20 rounded border border-border/80 bg-bg px-1.5 py-0.5 font-mono text-caption text-ink outline-none focus:border-primary"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error Banner if any */}
      {result.error && (
        <div className="flex shrink-0 items-center gap-2 border-b border-rose-200 bg-rose-50 px-3.5 py-2 text-caption text-rose-800">
          <AlertCircle size={15} className="shrink-0 text-rose-600" />
          <span>{result.error}</span>
        </div>
      )}

      {/* Playback Controls Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-surface px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleReset}
            title="Mulai Ulang (Langkah 1)"
            className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-bg hover:text-ink"
          >
            <RotateCcw size={15} />
          </button>

          <button
            type="button"
            onClick={handleStepPrev}
            disabled={activeStepIndex <= 0}
            title="Langkah Sebelumnya"
            className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-bg hover:text-ink disabled:opacity-40"
          >
            <ChevronLeft size={18} />
          </button>

          <button
            type="button"
            onClick={handlePlayToggle}
            title={isPlaying ? "Jeda" : "Putar Otomatis"}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-caption font-semibold text-white transition-colors hover:bg-primary-hover shadow-2xs"
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} className="fill-white" />}
            <span>{isPlaying ? "Jeda" : "Jalankan"}</span>
          </button>

          <button
            type="button"
            onClick={handleStepNext}
            disabled={activeStepIndex + 1 >= steps.length}
            title="Langkah Berikutnya"
            className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-bg hover:text-ink disabled:opacity-40"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {/* Speed Selector & Step Scrubber */}
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-lg border border-border/70 bg-bg p-0.5 text-[11px] font-semibold">
            {[0.5, 1, 2].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaybackSpeed(spd)}
                className={`rounded px-1.5 py-0.5 transition-colors ${playbackSpeed === spd ? "bg-surface text-primary shadow-2xs" : "text-muted hover:text-ink"
                  }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <span className="font-mono text-caption font-medium text-muted">
            <strong className="text-ink">{steps.length ? activeStepIndex + 1 : 0}</strong>/{steps.length}
          </span>
        </div>
      </div>

      {/* Main Split Body: Left = Code with Line Highlighter, Right = Variable State Watcher & Output */}
      <div
        className={fill ? "flex min-h-0 flex-1 flex-col divide-y divide-border/70" : `grid min-h-[260px] divide-border/70 ${paneView === "code"
          ? "grid-cols-1"
          : paneView === "inspector"
            ? "grid-cols-1"
            : "grid-cols-1 @xl:grid-cols-2 divide-y @xl:divide-y-0 @xl:divide-x"
          }`}
      >
        {/* Left Side: Code Viewer with active line highlights */}
        {(paneView === "auto" || paneView === "code") && (
          <div ref={codeListRef} className={`${fill ? "min-h-[120px] flex-1" : "max-h-80"} overflow-x-auto overflow-y-auto bg-[#1e1e2e] p-2.5 font-mono text-caption leading-relaxed`}>
            {codeLines.map((lineText, idx) => {
              const lineNum = idx + 1;
              const isCurrentLine = currentStep?.line === lineNum;
              const isInsideStep = currentStep && lineNum >= currentStep.line && lineNum <= currentStep.endLine;

              return (
                <div
                  key={lineNum}
                  data-line={lineNum}
                  onClick={() => handleJumpToLine(lineNum)}
                  className={`group flex items-center gap-2 rounded px-2 py-0.5 cursor-pointer transition-colors ${isCurrentLine
                    ? "bg-primary/30 text-white font-semibold shadow-[inset_3px_0_0_#a855f7]"
                    : isInsideStep
                      ? "bg-white/5 text-slate-200"
                      : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                    }`}
                >
                  <span className="w-5 shrink-0 select-none text-right tabular-nums text-slate-500 text-[11px]">
                    {lineNum}
                  </span>

                  <span className="w-3 shrink-0 select-none text-center text-primary font-bold text-[11px]">
                    {isCurrentLine ? "▶" : ""}
                  </span>

                  <pre className="min-w-0 flex-1 whitespace-pre font-mono text-caption leading-normal">
                    <code>{lineText || " "}</code>
                  </pre>
                </div>
              );
            })}
          </div>
        )}

        {/* Right Side: Variable Inspector & Console Log */}
        {(paneView === "auto" || paneView === "inspector") && (
          <div className={`flex flex-col justify-between bg-bg/40 ${fill ? (paneView === "inspector" ? "min-h-0 flex-1 overflow-y-auto" : "max-h-[55%] shrink-0 overflow-y-auto") : ""}`}>
            {/* Step Explanation Card */}
            <div className="border-b border-border/60 bg-surface p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                <Sparkles size={12} />
                <span>Status CPU / Interpreter</span>
              </div>
              <p className="mt-1 text-caption font-medium leading-relaxed text-ink">
                {currentStep ? currentStep.explanation : "Tekan Jalankan untuk memulai penelusuran alur."}
              </p>
            </div>

            {/* Variable State Table */}
            <div className="flex-1 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted">
                  <Variable size={13} />
                  <span>Isi Variabel Saat Ini</span>
                </span>
                <span className="text-[10px] text-muted">Diperbarui tiap langkah</span>
              </div>

              {currentStep && Object.keys(currentStep.vars).length > 0 ? (
                <div className="grid grid-cols-1 @xs:grid-cols-2 gap-2">
                  {Object.entries(currentStep.vars).map(([name, val]) => {
                    const wasChanged = currentStep.changedVars.includes(name);
                    const prevVal = currentStep.prevVars[name];

                    return (
                      <div
                        key={name}
                        className={`flex flex-col rounded-lg border p-2 transition-all ${wasChanged
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900 shadow-2xs"
                          : "border-border/80 bg-surface text-ink"
                          }`}
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-bold">{name}</span>
                          {wasChanged && (
                            <span className="inline-flex items-center gap-0.5 rounded px-1 text-[9px] font-bold uppercase bg-emerald-200/80 text-emerald-800">
                              Berubah
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-baseline gap-1 font-mono text-small font-bold">
                          <span>{val}</span>
                          {wasChanged && prevVal && prevVal !== val && (
                            <span className="text-[10px] font-normal text-muted line-through">
                              {prevVal}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-caption text-muted">
                  Belum ada variabel yang diinisialisasi pada langkah ini.
                </p>
              )}
            </div>

            {/* Console / Output Screen */}
            <div className="border-t border-border/70 bg-[#1e1e2e] p-3 text-white">
              <div className="mb-1.5 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Terminal size={12} />
                <span>🖥️ Layar Output Konsol</span>
              </div>
              <div className="min-h-12 max-h-24 overflow-y-auto rounded bg-black/40 p-2 font-mono text-caption text-emerald-400">
                {result.totalOutput ? (
                  <pre className="whitespace-pre-wrap">{result.totalOutput}</pre>
                ) : (
                  <span className="italic text-slate-500">{"// Belum ada output tercetak"}</span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
