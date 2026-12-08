"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type * as BlocklyType from "blockly";
import { defineNcBlocks } from "./define-blocks";
import { getAdikaraTheme } from "./theme";
import { buildToolbox, buildVariableFlyout, CREATE_VARIABLE_BUTTON_KEY, VARIABEL_CATEGORY_KEY } from "./toolbox";
import { fillEmptySlots } from "./value-fields";

export interface BlockEditorHandle {
  /** Returns the current serialized workspace JSON immediately (bypassing the 300 ms debounce). */
  getWorkspaceJson: () => Record<string, unknown> | null;
  /** Resets the workspace back to an empty nc_function hat block for the current fn/params. */
  reset: () => void;
  /** Replaces everything on the workspace with a saved program and zooms so all of it is visible. False while still loading. */
  load: (json: Record<string, unknown>) => boolean;
  /** Forces Blockly to recalculate SVG dimensions. */
  resize: () => void;
}

/**
 * Blockly's save() can return objects that are not plain, which a server action cannot send (it arrives as a
 * reference, not the workspace). A JSON round-trip gives a plain object.
 */
function plainJson(saved: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
}

export interface BlockEditorProps {
  fn: string;
  params: string[];
  toolbox: string[];
  initial: unknown | null;
  readOnly?: boolean;
  onChange?: (json: Record<string, unknown>) => void;
  highlightBlockId?: string | null;
  /** No frame of its own, for when it fills a whole area edge to edge. */
  bare?: boolean;
  ref?: Ref<BlockEditorHandle>;
}

const SAVE_DEBOUNCE_MS = 300;
const START_SCALE = 1;

function createDefaultFunctionBlock(
  workspace: BlocklyType.WorkspaceSvg,
  fn: string,
  params: string[],
): void {
  const varMap = workspace.getVariableMap();
  for (const p of params) {
    if (!varMap.getVariable(p)) varMap.createVariable(p);
  }
  const block = workspace.newBlock("nc_function");
  block.loadExtraState?.({ fn, params });
  block.initSvg();
  block.render();
  block.moveBy(24, 24);
}

/**
 * Client-only Blockly workspace using Zelos renderer, Indonesian locale, and custom "nc_" blocks.
 * Dynamically imports Blockly inside `useEffect` so it never runs on the server.
 */
export function BlockEditor({
  fn,
  params,
  toolbox,
  initial,
  readOnly = false,
  onChange,
  highlightBlockId = null,
  bare = false,
  ref,
}: BlockEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const blocklyRef = useRef<typeof BlocklyType | null>(null);
  const workspaceRef = useRef<BlocklyType.WorkspaceSvg | null>(null);
  const onChangeRef = useRef(onChange);
  const highlightRef = useRef(highlightBlockId);
  const latestSavedRef = useRef<Record<string, unknown> | null>(
    initial !== null && typeof initial === "object" && !Array.isArray(initial)
      ? (initial as Record<string, unknown>)
      : null,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    highlightRef.current = highlightBlockId;
    workspaceRef.current?.highlightBlock(highlightBlockId ?? null);
  }, [highlightBlockId]);

  const paramsKey = params.join("\u0000");
  const toolboxKey = toolbox.join("\u0000");

  useImperativeHandle(
    ref,
    () => ({
      getWorkspaceJson: () => {
        const Blockly = blocklyRef.current;
        const ws = workspaceRef.current;
        if (!Blockly || !ws) return latestSavedRef.current;
        Blockly.WidgetDiv.hide(); // finish what is still being typed, e.g. a variable's name
        const saved = plainJson(Blockly.serialization.workspaces.save(ws));
        latestSavedRef.current = saved;
        return saved;
      },
      reset: () => {
        const Blockly = blocklyRef.current;
        const ws = workspaceRef.current;
        if (!Blockly || !ws || ws.isReadOnly()) return;
        Blockly.Events.disable();
        try {
          ws.clear();
          createDefaultFunctionBlock(ws, fn, params);
        } finally {
          Blockly.Events.enable();
        }
        const saved = plainJson(Blockly.serialization.workspaces.save(ws));
        latestSavedRef.current = saved;
        onChangeRef.current?.(saved);
      },
      load: (json) => {
        const Blockly = blocklyRef.current;
        const ws = workspaceRef.current;
        if (!Blockly || !ws || ws.isReadOnly()) return false;
        Blockly.hideChaff();
        Blockly.Events.disable();
        try {
          Blockly.serialization.workspaces.load(json, ws, { recordUndo: false });
          for (const b of ws.getBlocksByType("nc_function", false)) {
            b.setDeletable(false);
            b.setMovable(false);
          }
          fillEmptySlots(Blockly, ws);
        } finally {
          Blockly.Events.enable();
        }
        ws.clearUndo(); // the steps before belong to blocks that are gone
        ws.zoomToFit();
        if (ws.getScale() > START_SCALE) {
          ws.setScale(START_SCALE);
          ws.scrollCenter();
        }
        const saved = plainJson(Blockly.serialization.workspaces.save(ws));
        latestSavedRef.current = saved;
        onChangeRef.current?.(saved);
        return true;
      },
      resize: () => {
        const Blockly = blocklyRef.current;
        const ws = workspaceRef.current;
        if (Blockly && ws) Blockly.svgResize(ws);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fn, paramsKey],
  );

  useEffect(() => {
    let alive = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let observer: ResizeObserver | null = null;
    let ws: BlocklyType.WorkspaceSvg | null = null;
    let BlocklyMod: typeof BlocklyType | null = null;

    const mount = async () => {
      const container = containerRef.current;
      if (!container) return;

      const [Blockly, idLocale] = await Promise.all([import("blockly"), import("blockly/msg/id")]);
      if (!alive || !containerRef.current) return;

      // Apply Indonesian Blockly UI strings (keep only string entries from the module namespace).
      const localeMap: Record<string, string> = {};
      for (const [key, value] of Object.entries(idLocale)) {
        if (typeof value === "string") localeMap[key] = value;
      }
      Blockly.setLocale(localeMap);
      defineNcBlocks(Blockly);

      const theme = getAdikaraTheme(Blockly);
      const toolboxDef = buildToolbox(toolbox, params);

      ws = Blockly.inject(containerRef.current, {
        renderer: "zelos",
        theme,
        readOnly,
        toolbox: readOnly ? undefined : toolboxDef,
        trashcan: !readOnly,
        sounds: false,
        // our own copy of Blockly's icons and cursors: the security policy blocks its website
        media: "/blockly/",
        // type on the block itself on tablets too; the browser prompt would hide the variable choices
        modalInputs: false,
        zoom: {
          controls: true,
          wheel: false,
          startScale: START_SCALE,
          maxScale: 1.6,
          minScale: 0.5,
          scaleSpeed: 1.15,
        },
        grid: {
          spacing: 20,
          length: 2,
          colour: "#E7E2EE",
          snap: true,
        },
        move: {
          scrollbars: { horizontal: true, vertical: true },
          drag: true,
          wheel: true,
        },
      });

      BlocklyMod = Blockly;
      blocklyRef.current = Blockly;
      workspaceRef.current = ws;

      if (!readOnly) {
        ws.registerToolboxCategoryCallback(VARIABEL_CATEGORY_KEY, buildVariableFlyout);
        ws.registerButtonCallback(CREATE_VARIABLE_BUTTON_KEY, (button) => {
          Blockly.Variables.createVariableButtonHandler(button.getTargetWorkspace());
        });
      }

      // Load saved workspace JSON if available, otherwise start with the nc_function hat block.
      const source = latestSavedRef.current;
      Blockly.Events.disable();
      try {
        const varMap = ws.getVariableMap();
        for (const p of params) {
          if (!varMap.getVariable(p)) varMap.createVariable(p);
        }

        const hasSavedBlocks =
          source !== null &&
          typeof source === "object" &&
          typeof (source as Record<string, unknown>).blocks === "object" &&
          (source as Record<string, unknown>).blocks !== null;

        if (hasSavedBlocks) {
          try {
            Blockly.serialization.workspaces.load(source as Record<string, unknown>, ws, { recordUndo: false });
          } catch {
            ws.clear();
          }
        }

        const fnBlocks = ws.getBlocksByType("nc_function", false);
        if (fnBlocks.length === 0) {
          createDefaultFunctionBlock(ws, fn, params);
        } else {
          // Ensure loaded hat block stays pinned and matches the current signature.
          for (const b of fnBlocks) {
            b.setDeletable(false);
            b.setMovable(false);
          }
        }

        // Re-ensure parameter variables exist after loading.
        for (const p of params) {
          if (!varMap.getVariable(p)) varMap.createVariable(p);
        }
      } finally {
        Blockly.Events.enable();
      }

      if (!readOnly) fillEmptySlots(Blockly, ws);

      const initialSaved = plainJson(Blockly.serialization.workspaces.save(ws));
      latestSavedRef.current = initialSaved;
      onChangeRef.current?.(initialSaved);

      if (highlightRef.current) {
        ws.highlightBlock(highlightRef.current);
      }

      ws.addChangeListener((event) => {
        if (!alive || !ws || !BlocklyMod) return;
        if (event.isUiEvent || event.type === BlocklyMod.Events.FINISHED_LOADING) return;
        if (!readOnly && !ws.isDragging()) fillEmptySlots(BlocklyMod, ws);
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          if (!alive || !ws || !BlocklyMod) return;
          const saved = BlocklyMod.serialization.workspaces.save(ws) as Record<string, unknown>;
          latestSavedRef.current = saved;
          onChangeRef.current?.(saved);
        }, SAVE_DEBOUNCE_MS);
      });

      observer = new ResizeObserver(() => {
        if (ws && BlocklyMod) BlocklyMod.svgResize(ws);
      });
      observer.observe(containerRef.current);
      Blockly.svgResize(ws);
      setLoading(false);
    };

    void mount();

    return () => {
      alive = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      observer?.disconnect();
      if (ws && BlocklyMod) {
        try {
          latestSavedRef.current = BlocklyMod.serialization.workspaces.save(ws) as Record<string, unknown>;
        } catch {
          // ignore serialization errors during unmount
        }
        ws.dispose();
      }
      workspaceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn, paramsKey, toolboxKey, readOnly]);

  return (
    <div
      role="region"
      aria-label="Area menyusun blok"
      className={`relative h-full min-h-[420px] w-full overflow-hidden bg-surface ${bare ? "" : "rounded-lg border border-border"}`}
    >
      <div ref={containerRef} className="absolute inset-0" />
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface text-small text-muted">
          Memuat editor blok…
        </div>
      )}
    </div>
  );
}
