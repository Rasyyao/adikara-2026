"use client";

import { Code2, Focus, MousePointerClick, PanelLeftClose, PanelLeftOpen, Play, SlidersHorizontal, Sparkles, Workflow, X } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { boundsOf } from "./geometry";
import type { DiagramStep, PartInfo } from "./diagram";
import { PartDetail, PartHeader, PlaybackBar, PseudocodeView, StepCaption, type Playback } from "./diagram-playback";
import { CodeTracerView } from "@/components/tracer/code-tracer-view";
import type { PseudoLine } from "./pseudocode";
import type { BoardElement, View } from "./types";

const POPUP_W = 312;

/**
 * The diagram the teacher clicked, in a sidebar along the left of the board: the board keeps the diagram centred in
 * the room to its right. Two tabs share the full height: the animation of the flow with its pseudocode, and the code
 * tracer (inputs, the line running, variables and output) whose steps light the diagram up.
 */
export function DiagramPanel({
  title,
  target,
  steps,
  lines,
  playback,
  marked,
  onChange,
  onHoverNode,
  onClose,
  onFocus,
  code,
  lineNodes,
  wide,
  onToggleWide,
  part,
  onUpdateInput,
}: {
  /** The part of this diagram the teacher clicked, explained at the top of the sidebar instead of over the board. */
  part?: { info: PartInfo; onGo: (element: string) => void; onPlayFrom?: (step: number) => void; onClose: () => void } | null;
  /** Zooms the board so the diagram fills the room beside the sidebar. */
  onFocus?: () => void;
  title: string;
  target: string;
  steps: DiagramStep[];
  lines: PseudoLine[];
  playback: Playback | null;
  /** The node a popup is explaining, marked in the pseudocode too. */
  marked: string | null;
  onChange: (next: Playback | null) => void;
  onHoverNode: (node: string | null) => void;
  onClose: () => void;
  /** The program the tracer runs: the diagram's own code, or JavaScript written from its flow. */
  code?: string;
  /** The flow node of each line of `code` (line n at n - 1), to light the diagram while tracing. */
  lineNodes?: (string | null)[];
  wide: boolean;
  onToggleWide: () => void;
  /** Called when an input variable in the diagram is changed by the teacher. */
  onUpdateInput?: (varName: string, newValue: string) => void;
}) {
  const [tab, setTab] = useState<"animation" | "tracer">("animation");
  const showTracer = tab === "tracer" && Boolean(code);

  const detectedInputs = useMemo(() => {
    const list: { name: string; value: string; full: string }[] = [];
    const seen = new Set<string>();
    const ASSIGN_REGEX = /^(?:let|var|const|int|string|float|double|bool|char)?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(-?\d+(?:\.\d+)?|"[^"]*"|'[^']*'|true|false);?$/i;

    for (const s of steps) {
      const match = ASSIGN_REGEX.exec(s.title.trim());
      if (match && !seen.has(match[1])) {
        seen.add(match[1]);
        list.push({ name: match[1], value: match[2], full: s.title.trim() });
      }
    }

    if (code) {
      for (const line of code.split("\n")) {
        const match = ASSIGN_REGEX.exec(line.trim());
        if (match && !seen.has(match[1])) {
          seen.add(match[1]);
          list.push({ name: match[1], value: match[2], full: line.trim() });
        }
      }
    }
    return list;
  }, [steps, code]);

  const step = playback?.target === target ? playback.step : -1;
  const current = steps[step];
  const visited = new Set(steps.slice(0, step).flatMap((s) => (s.node ? [s.node] : [])));
  /** A click on a line goes to the first step on its node, paused, so the teacher can talk it through. */
  const goToLine = (line: PseudoLine) => {
    const at = steps.findIndex((s) => s.node === line.node);
    if (at >= 0) onChange({ target, step: at, playing: false, speed: playback?.speed });
  };
  const onTraceLine = useCallback((line: number | null) => onHoverNode(line && lineNodes ? (lineNodes[line - 1] ?? null) : null), [lineNodes, onHoverNode]);

  const tabClass = (on: boolean) =>
    `inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-caption font-semibold transition-colors ${
      on ? "bg-surface text-primary shadow-sm" : "text-muted hover:text-ink"
    }`;

  return (
    <section aria-label={`Animasi ${title}`} className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border bg-surface shadow-[8px_0_24px_-16px_rgb(15_23_42/0.25)]">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-tint text-primary">
          <Workflow size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-small font-semibold text-ink">{title}</p>
          <p className="text-caption text-muted">{steps.length} langkah</p>
        </div>
        {onFocus && (
          <button
            type="button"
            onClick={onFocus}
            title="Pusatkan diagram di papan"
            aria-label="Pusatkan diagram"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted transition-colors hover:border-primary hover:text-primary"
          >
            <Focus size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleWide}
          title={wide ? "Persempit panel" : "Lebarkan panel"}
          aria-label={wide ? "Persempit panel" : "Lebarkan panel"}
          className="hidden size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted transition-colors hover:border-primary hover:text-primary sm:inline-flex"
        >
          {wide ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
        </button>
        <button type="button" onClick={onClose} aria-label="Tutup animasi" className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-bg hover:text-ink">
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </header>

      {code && (
        <div role="tablist" aria-label="Tampilan diagram" className="mx-3 mt-3 flex shrink-0 gap-1 rounded-lg border border-border bg-bg p-1">
          <button type="button" role="tab" aria-selected={tab === "animation"} onClick={() => setTab("animation")} className={tabClass(tab === "animation")}>
            <Play size={13} strokeWidth={2} aria-hidden="true" />
            Animasi
          </button>
          <button type="button" role="tab" aria-selected={tab === "tracer"} onClick={() => setTab("tracer")} className={tabClass(tab === "tracer")}>
            <Code2 size={13} strokeWidth={2} aria-hidden="true" />
            Tracing kode
          </button>
        </div>
      )}

      {detectedInputs.length > 0 && onUpdateInput && (
        <div className="mx-3 mt-2.5 flex flex-col gap-1.5 rounded-lg border border-primary/30 bg-primary-tint/30 p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
              <SlidersHorizontal size={12} />
              <span>Input Variabel Diagram</span>
            </span>
            <span className="text-[10px] text-muted">Tekan Enter untuk ubah diagram</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {detectedInputs.map((inp) => {
              const isNum = /^-?\d+(?:\.\d+)?$/.test(inp.value);
              const numVal = isNum ? Number(inp.value) : 0;
              const presets = isNum
                ? [numVal > 0 ? -numVal : Math.abs(numVal) || 5, 0, numVal].filter(
                    (v, i, a) => a.indexOf(v) === i,
                  )
                : [];

              return (
                <div key={inp.name} className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 rounded-md border border-border/80 bg-surface px-2.5 py-1 shadow-2xs">
                    <span className="font-mono text-caption font-bold text-ink">{inp.name} =</span>
                    <input
                      type="text"
                      key={`${inp.name}-${inp.value}`}
                      defaultValue={inp.value}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const val = (e.target as HTMLInputElement).value.trim();
                          if (val && val !== inp.value) {
                            onUpdateInput(inp.name, val);
                          }
                        }
                      }}
                      onBlur={(e) => {
                        const val = e.target.value.trim();
                        if (val && val !== inp.value) {
                          onUpdateInput(inp.name, val);
                        }
                      }}
                      className="w-16 rounded border border-border/80 bg-bg px-1.5 py-0.5 font-mono text-caption font-bold text-primary outline-none focus:border-primary"
                    />
                  </div>

                  {presets.length > 0 && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-muted">Uji cepat:</span>
                      {presets.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => onUpdateInput(inp.name, String(p))}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                            String(p) === inp.value
                              ? "border-primary bg-primary text-white"
                              : "border-border/80 bg-surface text-ink hover:border-primary/50"
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showTracer ? (
        <div className="mt-3 min-h-0 flex-1 border-t border-border">
          <CodeTracerView key={code} initialCode={code!} title={title} fill onActiveLineChange={lineNodes ? onTraceLine : undefined} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <PlaybackBar target={target} steps={steps} playback={playback} onChange={onChange} />
          {current ? (
            <StepCaption step={current} index={step} />
          ) : part ? (
            <div role="region" aria-label={`Penjelasan ${part.info.title}`} className="diagram-caption flex max-h-[50%] shrink-0 flex-col gap-3 overflow-y-auto rounded-lg border border-primary/30 bg-primary-tint/30 p-3">
              <PartHeader info={part.info} onClose={part.onClose} />
              <PartDetail info={part.info} lines={[]} onGo={part.onGo} onPlayFrom={part.onPlayFrom} />
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-caption text-muted">
              <MousePointerClick size={14} strokeWidth={1.75} aria-hidden="true" />
              Klik bagian diagram untuk melihat penjelasannya.
            </p>
          )}
          {lines.length > 0 && (
            <div className="flex min-h-0 flex-1 flex-col">
              <PseudocodeView lines={lines} step={current} visited={visited} marked={current ? null : marked} onLine={goToLine} onHover={onHoverNode} fill />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** The explanation of one clicked part, beside it on the board (left of it when there is no room on the right). */
export function DiagramPartPopup({
  info,
  element,
  lines,
  view,
  area,
  reserveRight,
  reserveLeft = 0,
  onGo,
  onPlayFrom,
  onClose,
}: {
  info: PartInfo;
  element: BoardElement;
  lines: PseudoLine[];
  view: View;
  /** Size of the board in pixels, to keep the popup inside it. */
  area: { w: number; h: number };
  /** Pixels on the right covered by something else (the material panel). */
  reserveRight: number;
  /** Pixels on the left covered by the diagram sidebar. */
  reserveLeft?: number;
  onGo: (element: string) => void;
  /** Absent for a diagram with no code: it is only shown, not played. */
  onPlayFrom?: (step: number) => void;
  onClose: () => void;
}) {
  const b = boundsOf(element);
  const left = view.x + b.x * view.zoom;
  const right = view.x + (b.x + b.w) * view.zoom;
  const top = view.y + b.y * view.zoom;
  const room = area.w - reserveRight;
  const min = reserveLeft + 12;
  const x = right + 14 + POPUP_W <= room - 12 ? right + 14 : left - 14 - POPUP_W >= min ? left - 14 - POPUP_W : Math.max(min, Math.min(room - POPUP_W - 12, left));
  const y = Math.max(64, Math.min(top - 8, area.h - 360));
  return (
    <div
      role="dialog"
      aria-label={`Penjelasan ${info.title}`}
      className="diagram-caption absolute z-20 flex max-h-[min(34rem,calc(100%-80px))] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-surface p-3 shadow-[var(--shadow-overlay)]"
      style={{ left: x, top: y, width: POPUP_W }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <PartHeader info={info} onClose={onClose} />
      <PartDetail info={info} lines={lines} onGo={onGo} onPlayFrom={onPlayFrom} />
    </div>
  );
}
