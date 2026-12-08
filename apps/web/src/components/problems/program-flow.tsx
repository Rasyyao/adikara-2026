"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BoxShape, ElementView } from "@/components/session/board/element-view";
import { boundsOfAll } from "@/components/session/board/geometry";
import type { BoardElement, BoxElement } from "@/components/session/board/types";
import { visualElements } from "@/components/session/board/visual";
import { parseWorkspace, programFlow } from "@/lib/block-program";

export interface ProgramFlowProps {
  workspace: unknown;
  activeBlockId?: string | null;
}

const DEBOUNCE_MS = 250;
const SVG_PADDING = 28;
/** Smallest zoom: labels are 20 units, so they never get smaller than 14px. A bigger diagram scrolls instead. */
const MIN_SCALE = 0.7;

function isBoxElement(el: BoardElement): el is BoxElement {
  return el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond";
}

function buildFlowElements(workspace: unknown): BoardElement[] | null {
  const parsed = parseWorkspace(workspace);
  if (!parsed.program || parsed.errors.length > 0) return null;
  const graph = programFlow(parsed.program);
  if (graph.nodes.length === 0) return null;
  const raw = visualElements({ type: "flow", title: "", nodes: graph.nodes, edges: graph.edges });
  // Drop empty title text and wide board legend so the flowchart stays compact and readable.
  return raw.filter((el) => {
    if (el.diagram?.node === "legend") return false;
    if (el.diagram?.node === "title" && el.type === "text" && !el.text.trim()) return false;
    return true;
  });
}

/**
 * Flowchart of the student's Blockly program, filling the area it is put in. While the program runs, the node of
 * `activeBlockId` has a ring and the view follows it.
 */
export function ProgramFlow({ workspace, activeBlockId = null }: ProgramFlowProps) {
  const [elements, setElements] = useState<BoardElement[] | null>(() => buildFlowElements(workspace));
  const [stale, setStale] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = buildFlowElements(workspace);
      if (next) {
        setElements(next);
        setStale(false);
      } else {
        setStale(true);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [workspace]);

  useEffect(() => {
    const area = scroller.current;
    const node = activeBlockId ? area?.querySelector('[data-active="true"]') : null;
    if (!area || !node) return;
    const a = area.getBoundingClientRect();
    const n = node.getBoundingClientRect();
    area.scrollBy({
      left: n.left + n.width / 2 - (a.left + a.width / 2),
      top: n.top + n.height / 2 - (a.top + a.height / 2),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [activeBlockId, elements]);

  const view = useMemo(() => {
    const b = elements && elements.length > 0 ? boundsOfAll(elements) : null;
    if (!b) return null;
    return {
      x: b.x - SVG_PADDING,
      y: b.y - SVG_PADDING,
      w: Math.max(100, b.w + SVG_PADDING * 2),
      h: Math.max(100, b.h + SVG_PADDING * 2),
    };
  }, [elements]);

  return (
    <section aria-label="Diagram alur program" className="flex h-full flex-col bg-surface">
      {stale && elements && (
        <p role="status" className="shrink-0 border-b border-border px-4 py-2 text-small text-muted">
          Ada blok yang belum lengkap. Diagram ini dari susunan terakhir yang lengkap.
        </p>
      )}
      {!elements || !view ? (
        <p className="m-auto max-w-sm p-6 text-center text-body text-muted">
          Susun blok di dalam fungsi untuk melihat diagram alur programmu.
        </p>
      ) : (
        <div ref={scroller} tabIndex={0} aria-label="Gulir diagram" role="group" className="min-h-0 flex-1 overflow-auto p-4">
          <svg
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            role="img"
            aria-label="Diagram alur program"
            className="mx-auto h-auto select-none"
            style={{ width: `min(100%, ${view.w}px)`, minWidth: view.w * MIN_SCALE }}
          >
            {elements.map((el) => {
              const isActive = Boolean(activeBlockId) && el.diagram?.node === activeBlockId;
              const drawRing = isActive && !el.diagram?.deco && isBoxElement(el);
              return (
                <g key={el.id} data-active={drawRing || undefined}>
                  {drawRing && (
                    <>
                      <BoxShape el={el} fill="none" stroke="var(--primary)" strokeWidth={14} strokeOpacity={0.22} />
                      <BoxShape el={el} fill="none" stroke="var(--primary)" strokeWidth={6} className="diagram-pulse" />
                    </>
                  )}
                  <ElementView el={el} />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
}
