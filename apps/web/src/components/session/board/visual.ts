// The AI's structured visualization (a ```visual block of JSON) as ordinary board shapes: flow, timeline, comparison.
// Shapes, not text, so the teacher can move, restyle and edit every part of it on the board.

import { boundsOfAll, LABEL_FONT, lineHeightOf, measureText, newId, overlaps, wrapToWidth } from "./geometry";
import { DEFAULT_STYLE, type BoardElement, type Bounds, type BoxElement, type DiagramKind, type DiagramTag, type FlowNodeKind, type ImageElement, type Point, type PointsElement } from "./types";

export type FlowKind = FlowNodeKind;
export interface FlowNode {
  id: string;
  kind: FlowKind;
  label: string;
  /** What the step means, in plain words for someone new to programming; shown while a playback is on it. */
  hint?: string | null;
}
export interface FlowEdge {
  from: string;
  to: string;
  label: string | null;
}

/** One line of a code simulation running: the line, what happens in plain words, and the variables after it. */
export interface TraceStep {
  /** 1-based line of `code`. */
  line: number;
  say: string | null;
  /** The variables this line gave a value; the others keep theirs. */
  vars: { name: string; value: string }[];
  /** What the line prints on the screen. */
  output: string | null;
}

export interface ConceptCard {
  icon?: string | null;
  title: string;
  subtitle?: string | null;
  points: string[];
}

export type Visual = (
  | { type: "flow"; title: string; nodes: FlowNode[]; edges: FlowEdge[]; code?: string | string[] }
  | { type: "timeline"; title: string; items: { label: string; detail: string | null }[] }
  | { type: "comparison"; title: string; columns: ConceptCard[] }
  | { type: "concept"; title: string; columns: ConceptCard[] }
  | {
      type: "trace";
      title: string;
      code: string[];
      steps: TraceStep[];
      /** What a variable is in the analogy ("kotak", "loker", "gelas"), and its icon: the board names the boxes so. */
      thing: string;
      icon: string;
    }
  | {
      type: "illustration";
      title: string;
      image: { key: string; alt?: string | null };
      mapping: { thing: string; means: string; detail: string | null }[];
      code?: string;
    }
) & {
  /** An everyday comparison ("a variable is a labelled box"), shown above the drawing so students grasp the idea first. */
  analogy?: string | null;
  /** Short plain-language introduction explaining the concept or comparison. */
  intro?: string | null;
};

export const VISUAL_LABELS: Record<Visual["type"], string> = {
  flow: "Diagram alur",
  timeline: "Linimasa",
  comparison: "Kartu perbandingan",
  concept: "Visualisasi konsep & analogi",
  trace: "Simulasi kode",
  illustration: "Ilustrasi analogi",
};

const KINDS: FlowKind[] = ["start", "step", "decision", "end"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** A value as a student reads it in a box: text as written, numbers and lists as code writes them. */
const valueText = (v: unknown): string => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

const MAX_CODE_LINES = 14;
const MAX_TRACE_STEPS = 12;

function parseTrace(raw: Record<string, unknown>, title: string): Visual | null {
  const code = (Array.isArray(raw.code) ? raw.code : typeof raw.code === "string" ? raw.code.split("\n") : [])
    .map((l) => (typeof l === "string" ? l.replace(/\s+$/, "") : ""))
    .filter((l, i, all) => l || (i > 0 && i < all.length - 1))
    .slice(0, MAX_CODE_LINES);
  if (code.length === 0) return null;
  const varsOf = (v: unknown): TraceStep["vars"] =>
    Array.isArray(v)
      ? v.flatMap((x) => (isObject(x) && str(x.name) ? [{ name: str(x.name), value: valueText(x.value) }] : []))
      : isObject(v)
        ? Object.entries(v).flatMap(([name, value]) => (name.trim() ? [{ name: name.trim(), value: valueText(value) }] : []))
        : [];
  let steps = (Array.isArray(raw.steps) ? raw.steps : []).flatMap((x, i): TraceStep[] => {
    if (!isObject(x)) return [];
    const n = Number(x.line);
    const line = Number.isInteger(n) && n >= 1 && n <= code.length ? n : Math.min(i + 1, code.length);
    const output = valueText(x.output);
    return [{ line, say: str(x.say) || str(x.explain) || str(x.detail) || null, vars: varsOf(x.vars ?? x.variables), output: output || null }];
  });
  // only the code: every non-empty line runs once, in order
  if (steps.length === 0) steps = code.flatMap((l, i) => (l.trim() ? [{ line: i + 1, say: null, vars: [], output: null }] : []));
  // the object of the analogy, a word or two; an icon only when it is a short symbol, never text
  const thing = str(raw.thing).toLowerCase().split(/\s+/).slice(0, 2).join(" ").slice(0, 16) || "kotak";
  const icon = /^[^\p{L}\p{N}\s]{1,4}$/u.test(str(raw.icon)) ? str(raw.icon) : "📦";
  return { type: "trace", title, code, steps: steps.slice(0, MAX_TRACE_STEPS), thing, icon };
}

/** A visualization read from the worker's JSON; null when it is not one (a malformed block is shown as plain text instead). */
export function parseVisual(raw: unknown): Visual | null {
  if (!isObject(raw)) return null;
  const normalized = typeof raw.type === "string" ? { ...raw, type: TYPE_ALIASES[raw.type.toLowerCase()] ?? raw.type } : raw;
  const visual = parseVisualShape(normalized);
  const analogy = visual ? str(raw.analogy) || str(raw.perumpamaan) : "";
  const intro = visual ? str(raw.intro) || str(raw.explanation) : "";
  return visual
    ? {
        ...visual,
        ...(analogy ? { analogy } : {}),
        ...(intro ? { intro } : {}),
      }
    : null;
}

const ILLUSTRATION_KEY = /^visuals\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/;

function parseVisualShape(raw: unknown): Visual | null {
  if (!isObject(raw)) return null;
  const title = str(raw.title) || "Visualisasi";
  if (raw.type === "trace") return parseTrace(raw, title);
  if (raw.type === "illustration" && isObject(raw.image) && Array.isArray(raw.mapping)) {
    const key = str(raw.image.key);
    if (!ILLUSTRATION_KEY.test(key)) return null;
    const alt = str(raw.image.alt) || null;
    const mapping = raw.mapping
      .flatMap((m) =>
        isObject(m) && str(m.thing) && str(m.means)
          ? [{ thing: str(m.thing), means: str(m.means), detail: str(m.detail) || null }]
          : [],
      )
      .slice(0, 6);
    if (mapping.length === 0) return null;
    const code = typeof raw.code === "string" ? raw.code.trim() : Array.isArray(raw.code) ? raw.code.filter((l): l is string => typeof l === "string").join("\n").trim() : "";
    return {
      type: "illustration",
      title,
      image: { key, ...(alt ? { alt } : {}) },
      mapping,
      ...(code ? { code } : {}),
    };
  }
  if (raw.type === "flow" && Array.isArray(raw.nodes) && Array.isArray(raw.edges)) {
    const nodes = raw.nodes.flatMap((n): FlowNode[] =>
      isObject(n) && str(n.id) && str(n.label) && KINDS.includes(n.kind as FlowKind)
        ? [{ id: str(n.id), kind: n.kind as FlowKind, label: str(n.label), hint: str(n.hint) || str(n.detail) || null }]
        : [],
    );
    const ids = new Set(nodes.map((n) => n.id));
    const edges = raw.edges.flatMap((e): FlowEdge[] =>
      isObject(e) && ids.has(str(e.from)) && ids.has(str(e.to)) && str(e.from) !== str(e.to) ? [{ from: str(e.from), to: str(e.to), label: str(e.label) || null }] : [],
    );
    const code = typeof raw.code === "string" ? raw.code : Array.isArray(raw.code) ? raw.code.join("\n") : undefined;
    return nodes.length > 0 ? { type: "flow", title, nodes, edges, ...(code ? { code } : {}) } : null;
  }
  if (raw.type === "timeline" && Array.isArray(raw.items)) {
    const items = raw.items.flatMap((i) => (isObject(i) && str(i.label) ? [{ label: str(i.label), detail: str(i.detail) || null }] : []));
    return items.length > 0 ? { type: "timeline", title, items } : null;
  }
  if ((raw.type === "comparison" || raw.type === "concept") && Array.isArray(raw.columns ?? raw.cards ?? raw.items)) {
    const list = (raw.columns ?? raw.cards ?? raw.items) as unknown[];
    const columns = list.flatMap((c): ConceptCard[] => {
      if (!isObject(c)) return [];
      const colTitle = str(c.title) || str(c.label) || str(c.name);
      if (!colTitle) return [];
      const rawPoints = Array.isArray(c.points) ? c.points : Array.isArray(c.items) ? c.items : [c.detail, c.description, c.example].filter(Boolean);
      const points = rawPoints.map(str).filter(Boolean);
      if (points.length === 0) return [];
      const icon = str(c.icon) || str(c.emoji) || null;
      const subtitle = str(c.subtitle) || str(c.analogy) || str(c.perumpamaan) || null;
      return [{ title: colTitle, points, ...(icon ? { icon } : {}), ...(subtitle ? { subtitle } : {}) }];
    });
    return columns.length > 0 ? { type: raw.type, title, columns } : null;
  }
  return null;
}

const TYPE_ALIASES: Record<string, Visual["type"]> = {
  flow: "flow",
  flowchart: "flow",
  diagram: "flow",
  timeline: "timeline",
  comparison: "comparison",
  compare: "comparison",
  perbandingan: "comparison",
  concept: "concept",
  konsep: "concept",
  analogy: "concept",
  analogi: "concept",
  cards: "concept",
  trace: "trace",
  simulation: "trace",
  simulasi: "trace",
  code: "trace",
  illustration: "illustration",
  ilustrasi: "illustration",
};
const TYPE_HINT = /"type"\s*:\s*"(flow|flowchart|diagram|timeline|comparison|compare|perbandingan|concept|konsep|analogy|analogi|cards|trace|simulation|simulasi|code|illustration|ilustrasi)"/i;

/** JSON as models write it: smart quotes, trailing commas, or cut off before the closing brackets. null when it still does not parse. */
function parseLooseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // repaired below
  }
  let fixed = text.replace(/[\u201c\u201d]/g, '"').replace(/,(\s*[}\]])/g, "$1");
  const closers: string[] = [];
  let inString = false;
  for (let i = 0; i < fixed.length; i++) {
    const c = fixed[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") closers.push("}");
    else if (c === "[") closers.push("]");
    else if (c === "}" || c === "]") closers.pop();
  }
  if (inString) fixed += '"';
  fixed = fixed.replace(/,\s*$/, "") + closers.reverse().join("");
  try {
    return JSON.parse(fixed.replace(/,(\s*[}\]])/g, "$1"));
  } catch {
    return null;
  }
}

/** The end of the JSON object that starts at `from` (the text length when it is cut off). */
function objectEnd(text: string, from: number): number {
  let depth = 0;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return text.length;
}

/** Where a visual's JSON sits in a reply: a ```visual / ```json / bare fence (closed or cut off), or bare JSON with no fence at all. */
function visualRegion(content: string): { json: string; start: number; end: number } | null {
  const fence = /```([\w-]*)[^\n]*\n?([\s\S]*?)(?:```|$)/g;
  for (const m of content.matchAll(fence)) {
    const lang = m[1].toLowerCase();
    if (lang === "mindmap" || lang === "assessment") continue;
    if (/"parent_id"\s*:/.test(m[2])) continue;
    if (lang !== "visual" && !TYPE_HINT.test(m[2])) continue;
    const start = m.index ?? 0;
    return { json: m[2].trim(), start, end: start + m[0].length };
  }
  if (/```(?:mindmap|assessment)\b/i.test(content) || /"parent_id"\s*:/.test(content)) return null;
  const hint = TYPE_HINT.exec(content);
  if (!hint) return null;
  const start = content.lastIndexOf("{", hint.index);
  if (start < 0) return null;
  const end = objectEnd(content, start);
  return { json: content.slice(start, end), start, end };
}

/** The raw JSON of a reply's visual with its type spelled the way `parseVisual` reads it; null when there is none. */
function rawVisualOf(content: string): { raw: Record<string, unknown>; start: number; end: number } | null {
  const found = visualRegion(content);
  if (!found) return null;
  const raw = parseLooseJson(found.json);
  if (!isObject(raw)) return null;
  if (typeof raw.type === "string") raw.type = TYPE_ALIASES[raw.type.toLowerCase()] ?? raw.type;
  return { raw, start: found.start, end: found.end };
}

/**
 * The visual block of a reply, with the text around it; the JSON itself is never part of that text. `saved` is the
 * teacher's mark that the visual is ready for class: it is listed on the board, to be put there without asking the AI.
 */
export function extractVisualFromContent(content: string): { visual: Visual; saved: boolean; introText: string; outroText: string } | null {
  const found = rawVisualOf(content);
  const visual = found ? parseVisual(found.raw) : null;
  return found && visual ? { visual, saved: found.raw.saved === true, introText: content.slice(0, found.start).trim(), outroText: content.slice(found.end).trim() } : null;
}

/** The reply with its visual marked (or no longer marked) as saved for class; null when it holds no visual. */
export function setVisualSaved(content: string, saved: boolean): string | null {
  const found = rawVisualOf(content);
  if (!found || !parseVisual(found.raw)) return null;
  const rest = { ...found.raw };
  delete rest.saved;
  const json = JSON.stringify(saved ? { ...rest, saved: true } : rest, null, 2);
  return `${content.slice(0, found.start)}\`\`\`visual\n${json}\n\`\`\`${content.slice(found.end)}`;
}

/** A reply with a visual's JSON taken out, for when the visual itself could not be read: the client never sees raw JSON. */
export function withoutVisualJson(content: string): string {
  const found = visualRegion(content);
  return found ? `${content.slice(0, found.start)}${content.slice(found.end)}`.trim() : content;
}

// ---- shapes -----------------------------------------------------------------------------------------------------------

/** Fill and outline pairs for the parts of a timeline or comparison; the outline doubles as the text colour. */
const PALETTE = [
  { fill: "#d0ebff", stroke: "#1971c2" },
  { fill: "#d3f9d8", stroke: "#2b8a3e" },
  { fill: "#fff3bf", stroke: "#e67700" },
  { fill: "#ffe3e3", stroke: "#c92a2a" },
  { fill: "#e5dbff", stroke: "#6741d9" },
];
/** Each kind of flow node has its own shape and colour, the same as in the legend under the flow. */
export const FLOW_STYLE: Record<FlowKind, { fill: string; stroke: string; name: string }> = {
  start: { fill: "#d3f9d8", stroke: "#2b8a3e", name: "Mulai" },
  step: { fill: "#dbe4ff", stroke: "#3b5bdb", name: "Langkah" },
  decision: { fill: "#fff3bf", stroke: "#e67700", name: "Keputusan" },
  end: { fill: "#ffe3e3", stroke: "#c92a2a", name: "Selesai" },
};
const ARROW_COLOR = "#495057";
const GAP_X = 56;
const GAP_Y = 88;
const LANE = 36;
const PILL_FONT = 16;
const BADGE = 34;
/** How far a decision's branch steps out of its corner before turning towards a target under the diamond. */
const CORNER_OUT = 28;
/** Labels of a flow's nodes: larger than a hand-drawn shape's, so the back of the class can read them. */
const FLOW_FONT = 20;

export function box(
  type: BoxElement["type"],
  x: number,
  y: number,
  width: number,
  height: number,
  label: string,
  backgroundColor: string,
  strokeColor = DEFAULT_STYLE.strokeColor,
  diagram?: DiagramTag,
  fontSize?: number,
): BoxElement {
  return {
    ...DEFAULT_STYLE,
    id: newId(),
    type,
    x,
    y,
    width,
    height,
    label,
    backgroundColor,
    strokeColor,
    version: 1,
    ...(diagram ? { diagram } : {}),
    ...(fontSize ? { fontSize } : {}),
  };
}

export function text(x: number, y: number, value: string, fontSize: number, strokeColor = DEFAULT_STYLE.strokeColor, diagram?: DiagramTag): BoardElement {
  return { ...DEFAULT_STYLE, id: newId(), type: "text", x, y, text: value, fontSize, strokeColor, version: 1, ...(diagram ? { diagram } : {}) };
}

export function path(type: "arrow" | "line", points: Point[], strokeWidth = DEFAULT_STYLE.strokeWidth, strokeColor = DEFAULT_STYLE.strokeColor, diagram?: DiagramTag): PointsElement {
  const [x, y] = points[0];
  return { ...DEFAULT_STYLE, id: newId(), type, x, y, points: points.map((p): Point => [p[0] - x, p[1] - y]), strokeWidth, strokeColor, version: 1, ...(diagram ? { diagram } : {}) };
}

/** A branch name ("Ya", "Tidak") as a small coloured pill, so a beginner sees at once which way each arrow goes. */
export function branchPill(x: number, y: number, label: string, diagram: DiagramTag): BoxElement {
  const tone = /^(ya|yes|benar|true)$/i.test(label) ? PALETTE[1] : /^(tidak|no|salah|false)$/i.test(label) ? PALETTE[3] : { fill: "#f1f3f5", stroke: "#495057" };
  return { ...box("rectangle", x, y, pillWidth(label), 30, label, tone.fill, tone.stroke, { ...diagram, deco: true }, PILL_FONT), strokeWidth: 2 };
}
export const pillWidth = (label: string) => measureText(label, PILL_FONT).w + 28;

const PILL_H = 30;
const PILL_MARGIN = 6;

/**
 * The number of a step, in a circle just outside the top-left of its shape's bounding box (never over its label):
 * the reading order a beginner should follow.
 */
function badge(shape: BoxElement, n: number, stroke: string, diagram: DiagramTag): BoxElement {
  // a diamond's bounding-box corner is empty space, far from the shape: its badge sits just left of the top vertex instead
  const [bx, by] =
    shape.type === "diamond" ? [shape.x + shape.width / 2 - BADGE - 16, shape.y - BADGE * 0.35] : [shape.x - BADGE * 0.6, shape.y - BADGE * 0.6];
  return {
    ...box("ellipse", bx, by, BADGE, BADGE, String(n), "#ffffff", stroke, { ...diagram, deco: true }, 16),
    strokeWidth: 2.5,
  };
}

/** Height a shape needs for its wrapped label; the label may use 85% of the width (55% in a diamond). */
function heightFor(label: string, width: number, min: number, diamond = false, font = LABEL_FONT): number {
  const lines = wrapToWidth(label, font, width * (diamond ? 0.55 : 0.85)).length;
  const textHeight = lines * lineHeightOf(font);
  return Math.max(min, diamond ? textHeight * 1.8 + 24 : textHeight + 28);
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const HAS_OPERATOR = /(?:^|\s)(===|!==|==|!=|<=|>=|\+=|-=|\*=|\/=|&&|\|\||[=<>])(?=\s|$)/;

/** Width of a flow node from its label, keeping short labels and code operator expressions on one line within clamps. */
function flowNodeWidth(kind: FlowKind, label: string): number {
  const m = measureText(label, FLOW_FONT).w;
  const hasOp = HAS_OPERATOR.test(label);
  const singleLine = label.length <= 28 || (hasOp && label.length <= 36);
  if (kind === "decision") {
    return clamp(Math.ceil(m / 0.55) + 24, 260, 460);
  }
  if (kind === "step") {
    const maxW = hasOp && label.length <= 36 ? 420 : 380;
    const desired = singleLine ? Math.max(m + 48, Math.ceil(m / 0.85) + 4) : m + 48;
    return clamp(desired, 220, maxW);
  }
  const desired = singleLine ? Math.max(m + 64, Math.ceil(m / 0.85) + 4) : m + 64;
  return clamp(desired, 180, 320);
}

/** Candidate top-left coordinates for a branch pill on a side-lane edge's vertical run (outer side first). */
function lanePillCandidates(side: "left" | "right", laneX: number, y1: number, y2: number, pw: number): Point[] {
  const midY = (y1 + y2) / 2 - PILL_H / 2;
  const outerX = side === "left" ? laneX - pw - 10 : laneX + 10;
  const innerX = side === "left" ? laneX + 10 : laneX - pw - 10;
  const cands: Point[] = [[outerX, midY]];
  for (const dy of [-44, 44, -88, 88, -132, 132]) cands.push([outerX, midY + dy]);
  cands.push([innerX, midY]);
  return cands;
}

/** Candidate top-left coordinates for a branch pill along a forward edge: near start, then midway along each segment. */
function edgePillCandidates(points: Point[], pw: number): Point[] {
  const cands: Point[] = [];
  const pad = 10;
  const addBeside = (mx: number, my: number, horiz: boolean, preferNeg: boolean) => {
    if (horiz) {
      cands.push([mx - pw / 2, my - PILL_H - 8], [mx - pw / 2, my + 8]);
    } else if (preferNeg) {
      cands.push([mx - pw - pad, my - PILL_H / 2], [mx + pad, my - PILL_H / 2]);
    } else {
      cands.push([mx + pad, my - PILL_H / 2], [mx - pw - pad, my - PILL_H / 2]);
    }
  };

  if (points.length >= 2) {
    const [x0, y0] = points[0];
    const [x1, y1] = points[1];
    const lastX = points[points.length - 1][0];
    const horiz = Math.abs(y1 - y0) <= Math.abs(x1 - x0);
    if (horiz) {
      const px = x1 < x0 ? x0 - pw - pad : x0 + pad;
      cands.push([px, y0 - PILL_H - 8], [px, y0 + 8]);
    } else {
      const py = y1 >= y0 ? y0 + 8 : y0 - PILL_H - 8;
      if (lastX < x0) cands.push([x0 - pw - pad, py], [x0 + pad, py]);
      else cands.push([x0 + pad, py], [x0 - pw - pad, py]);
    }
  }

  const preferNeg = points.length >= 2 && points[points.length - 1][0] < points[0][0];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    if (Math.hypot(x1 - x0, y1 - y0) < 4) continue;
    addBeside((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(y1 - y0) <= Math.abs(x1 - x0), preferNeg);
  }

  if (points.length >= 2) {
    let best = 0;
    let bestLen = -1;
    for (let i = 0; i < points.length - 1; i++) {
      const len = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
      if (len > bestLen) {
        bestLen = len;
        best = i;
      }
    }
    const [x0, y0] = points[best];
    const [x1, y1] = points[best + 1];
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const horiz = Math.abs(y1 - y0) <= Math.abs(x1 - x0);
    for (const d of [36, -36, 72, -72, 108, -108]) {
      if (horiz) cands.push([mx - pw / 2 + d, my - PILL_H - 8], [mx - pw / 2 + d, my + 8]);
      else cands.push([mx + pad, my - PILL_H / 2 + d], [mx - pw - pad, my - PILL_H / 2 + d]);
    }
  }

  return cands;
}

const pillCollides = (x: number, y: number, w: number, obstacles: Bounds[]) => {
  const padded: Bounds = { x: x - PILL_MARGIN, y: y - PILL_MARGIN, w: w + PILL_MARGIN * 2, h: PILL_H + PILL_MARGIN * 2 };
  return obstacles.some((o) => overlaps(padded, o));
};

const title = (value: string, centreX: number, y: number, id: string, kind: DiagramKind) =>
  text(centreX - measureText(value, 26).w / 2, y, value, 26, "#212529", { id, kind, node: "title", step: 0, deco: true });

/** A decision reads as a yes / no question. */
const asQuestion = (label: string) => (/[?？]$/.test(label) ? label : `${label}?`);

// ---- flow -------------------------------------------------------------------------------------------------------------

interface Placed {
  node: FlowNode;
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
}

export type FlowShape = { nodes: FlowNode[]; edges: FlowEdge[] };

function flowLayout(v: Extract<Visual, { type: "flow" }>, id: string): BoardElement[] {
  const outOf = new Map<string, FlowEdge[]>(v.nodes.map((n) => [n.id, []]));
  for (const e of v.edges) outOf.get(e.from)?.push(e);
  const labelOf = (n: FlowNode) => (n.kind === "decision" ? asQuestion(n.label) : n.label);

  // an edge into a node still being visited closes a loop: it is drawn on the side and does not count for the layers
  const start = v.nodes.find((n) => n.kind === "start") ?? v.nodes[0];
  const state = new Map<string, 1 | 2>();
  const back = new Set<FlowEdge>();
  const visit = (nodeId: string) => {
    state.set(nodeId, 1);
    for (const e of outOf.get(nodeId) ?? []) {
      const s = state.get(e.to);
      if (s === 1) back.add(e);
      else if (!s) visit(e.to);
    }
    state.set(nodeId, 2);
  };
  visit(start.id);
  const forward = v.edges.filter((e) => !back.has(e));

  const layerOf = new Map(v.nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < v.nodes.length; pass++) {
    let changed = false;
    for (const e of forward) {
      const next = (layerOf.get(e.from) ?? 0) + 1;
      if (next > (layerOf.get(e.to) ?? 0)) {
        layerOf.set(e.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const rows: FlowNode[][] = [];
  for (const n of v.nodes) (rows[layerOf.get(n.id) ?? 0] ??= []).push(n);

  const placed = new Map<string, Placed>();
  const layerTop: number[] = [];
  const layerBottom: number[] = [];
  let y = 0;
  rows.forEach((row, layer) => {
    if (!row) return;
    // a node goes under the average place of the nodes that lead to it, so branches do not cross needlessly
    const centre = (n: FlowNode) => {
      const xs = forward.filter((e) => e.to === n.id && placed.has(e.from)).map((e) => placed.get(e.from)!.x + placed.get(e.from)!.w / 2);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
    };
    row.sort((a, b) => centre(a) - centre(b));
    const sizes = row.map((n) => {
      const label = labelOf(n);
      const w = flowNodeWidth(n.kind, label);
      return { w, h: heightFor(label, w, n.kind === "decision" ? 128 : n.kind === "step" ? 72 : 64, n.kind === "decision", FLOW_FONT) };
    });
    const total = sizes.reduce((sum, s) => sum + s.w, 0) + GAP_X * (row.length - 1);
    const rowHeight = Math.max(...sizes.map((s) => s.h));
    // the row sits under the nodes that lead to it, so a branch is below its decision, not at the middle of the page
    const parentCentres = row.flatMap((n) => forward.filter((e) => e.to === n.id && placed.has(e.from)).map((e) => placed.get(e.from)!.x + placed.get(e.from)!.w / 2));
    const rowCentre = parentCentres.length ? parentCentres.reduce((a, b) => a + b, 0) / parentCentres.length : 0;
    let x = rowCentre - total / 2;
    row.forEach((node, i) => {
      placed.set(node.id, { node, x, y: y + (rowHeight - sizes[i].h) / 2, w: sizes[i].w, h: sizes[i].h, layer });
      x += sizes[i].w + GAP_X;
    });
    layerTop[layer] = y;
    layerBottom[layer] = y + rowHeight;
    y += rowHeight + GAP_Y;
  });

  const all = [...placed.values()];
  const maxX = Math.max(...all.map((p) => p.x + p.w));
  const minX = Math.min(...all.map((p) => p.x));
  const maxY = Math.max(...all.map((p) => p.y + p.h));
  const codeStr = v.code ? (typeof v.code === "string" ? v.code : v.code.join("\n")) : undefined;
  const tag = (extra: Omit<DiagramTag, "id" | "kind">): DiagramTag => ({
    id,
    kind: "flow",
    ...(codeStr ? { code: codeStr } : {}),
    ...extra,
  });

  // number nodes in top-to-bottom, left-to-right reading order
  const readingOrder = [...all].sort((a, b) => a.layer - b.layer || a.x - b.x);
  const nodeShapes: BoxElement[] = [];
  const badges: BoxElement[] = [];
  readingOrder.forEach((p, idx) => {
    const look = FLOW_STYLE[p.node.kind];
    const shape: BoxElement = {
      ...box(
        p.node.kind === "decision" ? "diamond" : p.node.kind === "step" ? "rectangle" : "ellipse",
        p.x,
        p.y,
        p.w,
        p.h,
        labelOf(p.node),
        look.fill,
        look.stroke,
        tag({ node: p.node.id, nodeKind: p.node.kind, step: p.layer * 2 + 1, ...(p.node.hint ? { hint: p.node.hint } : {}) }),
      ),
      strokeWidth: 2.5,
      fontSize: FLOW_FONT,
    };
    nodeShapes.push(shape);
    badges.push(badge(shape, idx + 1, look.stroke, tag({ node: p.node.id, step: p.layer * 2 + 2 })));
  });

  const middle = (minX + maxX) / 2;
  const lanes = { left: 0, right: 0 };
  const laneAt = (side: "left" | "right") => (side === "right" ? maxX + LANE + 28 * lanes.right++ : minX - LANE - 28 * lanes.left++);
  /** Nothing of the node's row on that side of it, so a run out of that side crosses no node. */
  const sideFree = (a: Placed, side: "left" | "right") =>
    !all.some((p) => p !== a && p.layer === a.layer && (side === "left" ? p.x + p.w <= a.x : p.x >= a.x + a.w));
  /** The side a loop or skipping edge uses: prefer a side clear for both source and target, else the nearer free side of the source. */
  const laneSide = (a: Placed, b: Placed): "left" | "right" => {
    const nearer = a.x + a.w / 2 < middle ? "left" : "right";
    const other = nearer === "left" ? "right" : "left";
    if (sideFree(a, nearer) && sideFree(b, nearer)) return nearer;
    if (sideFree(a, other) && sideFree(b, other)) return other;
    return sideFree(a, nearer) || !sideFree(a, other) ? nearer : other;
  };
  /** Whether the straight run from a decision's corner to its target crosses no other node of its row. */
  const cornerIsFree = (a: Placed, targetX: number) => {
    const [from, to] = targetX < a.x ? [targetX, a.x] : [a.x + a.w, targetX];
    return !all.some((p) => p !== a && p.layer === a.layer && p.x < to && p.x + p.w > from);
  };

  const isLane = (e: FlowEdge, a: Placed, b: Placed) => back.has(e) || b.layer - a.layer > 1;
  const forwardInto = new Map<string, FlowEdge[]>();
  for (const e of v.edges) {
    const a = placed.get(e.from);
    const b = placed.get(e.to);
    if (!a || !b || isLane(e, a, b)) continue;
    const list = forwardInto.get(e.to) ?? [];
    list.push(e);
    forwardInto.set(e.to, list);
  }

  // obstacles pills must avoid: all node boxes, badges, and previously placed pills
  const obstacles: Bounds[] = [
    ...all.map((p): Bounds => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
    ...badges.map((b): Bounds => ({ x: b.x, y: b.y, w: b.width, h: b.height })),
  ];

  // the side of each node a loop/skip arrow comes into: a decision never leaves by that vertex, so the two never share it
  const laneEntry = new Set<string>();
  for (const e of v.edges) {
    const a = placed.get(e.from);
    const b = placed.get(e.to);
    if (a && b && isLane(e, a, b)) laneEntry.add(`${e.to}:${laneSide(a, b)}`);
  }

  const arrows: BoardElement[] = [];
  const pills: BoardElement[] = [];
  for (const e of v.edges) {
    const a = placed.get(e.from);
    const b = placed.get(e.to);
    if (!a || !b) continue;
    const sx = a.x + a.w / 2;
    const dx = b.x + b.w / 2;
    const ay = a.y + a.h / 2;
    const decision = a.node.kind === "decision";
    const incoming = forwardInto.get(e.to);
    let points: Point[];
    let lineType: "arrow" | "line" = "arrow";
    let laneRun: { side: "left" | "right"; laneX: number; y1: number; y2: number } | null = null;

    if (isLane(e, a, b)) {
      // a loop back or row-skipping edge: out of the source's side, along an outer lane, then horizontally into the target's facing side
      const side = laneSide(a, b);
      const laneX = laneAt(side);
      const edgeX = side === "right" ? a.x + a.w : a.x;
      const targetSideX = side === "right" ? b.x + b.w : b.x;
      const targetMidY = b.y + b.h / 2;
      points = [[edgeX, ay], [laneX, ay], [laneX, targetMidY], [targetSideX, targetMidY]];
      laneRun = { side, laneX, y1: ay, y2: targetMidY };
    } else if (incoming && incoming.length > 1) {
      // multiple forward edges entering the same target merge at one shared junction above it; only the last carries the arrowhead
      const junctionY = layerTop[b.layer] - GAP_Y / 2;
      const isLast = incoming[incoming.length - 1] === e;
      if (isLast) {
        points = Math.abs(dx - sx) <= 1 ? [[sx, a.y + a.h], [dx, b.y]] : [[sx, a.y + a.h], [sx, junctionY], [dx, junctionY], [dx, b.y]];
      } else {
        lineType = "line";
        points = Math.abs(dx - sx) <= 1 ? [[sx, a.y + a.h], [dx, junctionY]] : [[sx, a.y + a.h], [sx, junctionY], [dx, junctionY]];
      }
    } else if (decision && Math.abs(dx - sx) > 1 && !laneEntry.has(`${e.from}:${dx < sx ? "left" : "right"}`) && cornerIsFree(a, dx < sx ? Math.min(a.x - CORNER_OUT, dx) : Math.max(a.x + a.w + CORNER_OUT, dx))) {
      // a decision leaves by the corner on its target's side, so "Ya" and "Tidak" visibly go different ways; a target that
      // lies under the diamond is reached by stepping out of the corner first, then down and across, never through the shape
      const left = dx < sx;
      const cornerX = left ? a.x : a.x + a.w;
      const outX = left ? Math.min(a.x - CORNER_OUT, dx) : Math.max(a.x + a.w + CORNER_OUT, dx);
      if (outX === dx) {
        points = [[cornerX, ay], [dx, ay], [dx, b.y]];
      } else {
        const midY = layerBottom[a.layer] + GAP_Y / 2;
        points = [[cornerX, ay], [outX, ay], [outX, midY], [dx, midY], [dx, b.y]];
      }
    } else if (Math.abs(dx - sx) <= 1) {
      points = [[sx, a.y + a.h], [dx, b.y]];
    } else {
      const midY = layerBottom[a.layer] + GAP_Y / 2;
      points = [[sx, a.y + a.h], [sx, midY], [dx, midY], [dx, b.y]];
    }

    const edgeTag = tag({ from: e.from, to: e.to, step: a.layer * 2 + 2, ...(e.label ? { label: e.label } : {}) });
    arrows.push(path(lineType, points, 3, ARROW_COLOR, edgeTag));
    if (e.label) {
      const pw = pillWidth(e.label);
      const cands = laneRun ? lanePillCandidates(laneRun.side, laneRun.laneX, laneRun.y1, laneRun.y2, pw) : edgePillCandidates(points, pw);
      const [px, py] = cands.find(([cx, cy]) => !pillCollides(cx, cy, pw, obstacles)) ?? cands[0];
      const pill = branchPill(px, py, e.label, edgeTag);
      pills.push(pill);
      obstacles.push({ x: pill.x, y: pill.y, w: pill.width, h: pill.height });
    }
  }

  // a legend of the shapes, so a newcomer knows what an oval, a box and a diamond stand for
  const used = (["start", "step", "decision"] as const).filter((k) => all.some((p) => p.node.kind === k || (k === "start" && p.node.kind === "end")));
  const legendStep = rows.length * 2 + 2;
  const legend: BoxElement[] = [];
  let lx = 0;
  for (const kind of used) {
    const look = FLOW_STYLE[kind];
    const name = kind === "start" ? "Mulai / Selesai" : kind === "decision" ? "Keputusan (Ya/Tidak)" : "Langkah / perintah";
    const w = measureText(name, 15).w + (kind === "decision" ? 72 : 44);
    legend.push(box(kind === "decision" ? "diamond" : kind === "step" ? "rectangle" : "ellipse", lx, 0, w, kind === "decision" ? 58 : 40, name, look.fill, look.stroke, tag({ deco: true, node: "legend", step: legendStep }), 15));
    lx += w + 16;
  }
  const legendLeft = (minX + maxX) / 2 - (lx - 16) / 2;
  const legendTop = maxY + 48;
  const legendPlaced: BoardElement[] = legend.map((el) => ({ ...el, x: el.x + legendLeft, y: legendTop + (58 - el.height) / 2 }));

  return [title(v.title, (minX + maxX) / 2, -64, id, "flow"), ...arrows, ...nodeShapes, ...legendPlaced, ...pills, ...badges];
}

/**
 * The order a playback walks a flow: start to end, then again down the branches not yet taken, so every side of each
 * decision is shown once ("Ya" first, then "Tidak"). Each step is a node, plus the edge taken to reach it.
 */
export function flowSteps(v: FlowShape): { node: string; edge: FlowEdge | null }[] {
  if (v.nodes.length === 0) return [];
  const outOf = new Map<string, FlowEdge[]>(v.nodes.map((n) => [n.id, []]));
  for (const e of v.edges) outOf.get(e.from)?.push(e);

  // Extract variable values from node labels (e.g. "int jumlah = 3;", "jumlah = -9", "let x = 10")
  const varMap: Record<string, string | number> = {};
  const assignRegex = /^(?:let|var|const|int|string|float|double|bool|char)?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(-?\d+(?:\.\d+)?|"[^"]*"|'[^']*'|true|false);?$/i;
  for (const n of v.nodes) {
    const match = assignRegex.exec((n.label ?? "").trim());
    if (match) {
      const valStr = match[2];
      varMap[match[1]] = /^-?\d+(?:\.\d+)?$/.test(valStr) ? Number(valStr) : valStr.replace(/^["']|["']$/g, "");
    }
  }

  const evalDecision = (condLabel: string): boolean | null => {
    let expr = condLabel.replace(/[?？\s]+$/, "").trim();
    expr = expr.replace(/^(?:apakah\s+|jika\s+|if\s*\(?)/i, "");
    expr = expr.replace(/\)?\s*(?:maka|then)?$/i, "");
    // Turn single '=' into '==' for comparison
    expr = expr.replace(/(?<![=<>!])=(?!=)/g, "==");
    for (const [name, val] of Object.entries(varMap)) {
      const regex = new RegExp(`\\b${name}\\b`, "g");
      expr = expr.replace(regex, typeof val === "string" ? JSON.stringify(val) : String(val));
    }
    expr = expr.replace(/\bDAN\b/gi, "&&").replace(/\bATAU\b/gi, "||").replace(/\bTIDAK\b/gi, "!");
    try {
      const fn = new Function(`return Boolean(${expr});`);
      return fn();
    } catch {
      return null;
    }
  };

  const rank = (node: FlowNode, e: FlowEdge) => {
    if (node.kind === "decision") {
      const decisionRes = evalDecision(node.label);
      if (decisionRes !== null) {
        const isYes = e.label && /^(ya|yes|benar|true)$/i.test(e.label);
        const isNo = e.label && /^(tidak|no|salah|false)$/i.test(e.label);
        if (decisionRes === true) {
          return isYes ? 0 : isNo ? 2 : 1;
        } else {
          return isNo ? 0 : isYes ? 2 : 1;
        }
      }
    }
    return e.label && /^(ya|yes|benar|true)$/i.test(e.label) ? 0 : e.label && /^(tidak|no|salah|false)$/i.test(e.label) ? 2 : 1;
  };

  const nodeMap = new Map(v.nodes.map((n) => [n.id, n]));
  for (const [fromId, list] of outOf.entries()) {
    const node = nodeMap.get(fromId);
    if (node) {
      list.sort((a, b) => rank(node, a) - rank(node, b));
    }
  }
  const taken = new Set<FlowEdge>();
  const start = v.nodes.find((n) => n.kind === "start") ?? v.nodes[0];
  const steps: { node: string; edge: FlowEdge | null }[] = [];
  const MAX_STEPS = 60;
  for (let run = 0; run < 6 && steps.length < MAX_STEPS; run++) {
    let id = start.id;
    let via: FlowEdge | null = null;
    let newEdge = run === 0;
    const walk: { node: string; edge: FlowEdge | null }[] = [];
    const seenInRun = new Set<FlowEdge>();
    for (;;) {
      walk.push({ node: id, edge: via });
      const next = (outOf.get(id) ?? []).filter((e) => !seenInRun.has(e));
      // prefer an edge no earlier run has taken, so a second run shows the other branch; else one that leads to such an
      // edge further down, so a branch nested under an already walked one is reached too
      const reachesUntaken = (from: string) => {
        const seen = new Set<string>();
        const stack = [from];
        while (stack.length) {
          const at = stack.pop()!;
          if (seen.has(at)) continue;
          seen.add(at);
          for (const e of outOf.get(at) ?? []) {
            if (!taken.has(e)) return true;
            stack.push(e.to);
          }
        }
        return false;
      };
      const pick = next.find((e) => !taken.has(e)) ?? next.find((e) => reachesUntaken(e.to)) ?? next[0];
      if (!pick) break;
      if (!taken.has(pick)) newEdge = true;
      taken.add(pick);
      seenInRun.add(pick);
      via = pick;
      id = pick.to;
    }
    if (!newEdge) break;
    steps.push(...walk);
  }
  return steps.slice(0, MAX_STEPS);
}

// ---- timeline ---------------------------------------------------------------------------------------------------------

function timelineElements(v: Extract<Visual, { type: "timeline" }>, id: string): BoardElement[] {
  const W = 210;
  const GAP = 40;
  const total = v.items.length * W + (v.items.length - 1) * GAP;
  const left = -total / 2;
  const cardHeight = Math.max(...v.items.map((i) => heightFor(i.label, W, 60)));
  const tag = (extra: Omit<DiagramTag, "id" | "kind">): DiagramTag => ({ id, kind: "timeline", ...extra });
  // the axis is an arrow: time runs to the right; lines come before shapes so they sit underneath
  const lines: BoardElement[] = [path("arrow", [[left - 28, 0], [left + total + 40, 0]], 4, ARROW_COLOR, tag({ deco: true, node: "axis", step: 0 }))];
  const shapes: BoardElement[] = [];
  v.items.forEach((item, i) => {
    const centre = left + i * (W + GAP) + W / 2;
    const look = PALETTE[i % PALETTE.length];
    const part = tag({ step: i + 1, ...(item.detail ? { hint: item.detail } : {}) });
    lines.push(path("line", [[centre, 17], [centre, 44]], 2, look.stroke, part));
    shapes.push(box("ellipse", centre - 17, -17, 34, 34, String(i + 1), "#ffffff", look.stroke, { ...part, deco: true }, 15));
    shapes.push({ ...box("rectangle", centre - W / 2, 44, W, cardHeight, item.label, look.fill, look.stroke, part), strokeWidth: 2.5 });
    if (item.detail) shapes.push(text(centre - W / 2 + 6, 44 + cardHeight + 12, wrapToWidth(item.detail, 15, W - 12).join("\n"), 15, "#495057", part));
  });
  return [title(v.title, 0, -84, id, "timeline"), ...lines, ...shapes];
}

// ---- comparison & concept analogy -------------------------------------------------------------------------------------

function comparisonElements(v: Extract<Visual, { type: "comparison" | "concept" }>, id: string): BoardElement[] {
  const kind = v.type;
  const W = 270;
  const GAP = 32;
  const total = v.columns.length * W + (v.columns.length - 1) * GAP;
  const left = -total / 2;
  const headText = (c: ConceptCard) => (c.icon ? `${c.icon} ${c.title}` : c.title);
  const headHeight = Math.max(...v.columns.map((c) => heightFor(headText(c), W, 62)));
  const hasSubtitle = v.columns.some((c) => Boolean(c.subtitle));
  const subtitleHeight = hasSubtitle
    ? Math.max(...v.columns.map((c) => (c.subtitle ? heightFor(`💡 ${c.subtitle}`, W, 46, false, 15) : 0)))
    : 0;
  const maxPoints = Math.max(0, ...v.columns.map((c) => c.points.length));
  const rowHeights: number[] = [];
  for (let r = 0; r < maxPoints; r++) {
    rowHeights.push(Math.max(56, ...v.columns.map((c) => (r < c.points.length ? heightFor(c.points[r], W, 56) : 0))));
  }
  const rowY: number[] = [];
  let pointY = headHeight + 12 + (hasSubtitle ? subtitleHeight + 10 : 0);
  for (let r = 0; r < maxPoints; r++) {
    rowY.push(pointY);
    pointY += rowHeights[r] + 12;
  }

  const arrows: BoardElement[] = [];
  const boxes: BoardElement[] = [];
  let step = 1;
  v.columns.forEach((column, i) => {
    const x = left + i * (W + GAP);
    const look = PALETTE[i % PALETTE.length];
    boxes.push({
      ...box("rectangle", x, 0, W, headHeight, headText(column), look.fill, look.stroke, {
        id,
        kind,
        step: step++,
        node: "head",
        ...(column.subtitle ? { hint: column.subtitle } : {}),
      }),
      strokeWidth: 3,
    });
    if (kind === "concept" && i < v.columns.length - 1) {
      arrows.push(
        path(
          "arrow",
          [
            [x + W + 4, headHeight / 2],
            [x + W + GAP - 4, headHeight / 2],
          ],
          2.5,
          ARROW_COLOR,
          { id, kind, step: 0, deco: true },
        ),
      );
    }
    if (column.subtitle) {
      const subText = `💡 ${column.subtitle}`;
      boxes.push({
        ...box("rectangle", x, headHeight + 12, W, subtitleHeight, subText, "#fff9db", look.stroke, { id, kind, step: 0, deco: true }, 15),
        strokeWidth: 1.5,
      });
    }
    column.points.forEach((point, r) => {
      boxes.push(box("rectangle", x, rowY[r], W, rowHeights[r], point, "#ffffff", look.stroke, { id, kind, step: step++ }));
    });
  });
  return [title(v.title, 0, -64, id, kind), ...arrows, ...boxes];
}

// ---- code simulation -------------------------------------------------------------------------------------------------

const CODE_FONT_SIZE = 18;
/** The code font is wider than the one text is measured in. */
const codeWidth = (line: string, font = CODE_FONT_SIZE) => measureText(line, font).w * 1.25;
const VALUE_FONT = 24;
const ROW_H = 68;
const ROW_GAP = 26;
const SAY_FONT = 16;
const TONE = {
  fresh: { fill: "#d3f9d8", stroke: "#2b8a3e" },
  changed: { fill: "#fff3bf", stroke: "#e67700" },
  same: { fill: "#f8f9fa", stroke: "#495057" },
  code: { fill: "#edf2ff", stroke: "#364fc7" },
  screen: { fill: "#e7f5ff", stroke: "#1864ab" },
};

/**
 * Code as it runs, the way a class traces it on paper: the whole program on the left, and on the right one row per
 * line that runs (in order, a loop's lines again), with every variable as a labelled box holding its value after that
 * line. A box that gets a value lights up: green when it is new, yellow when its old value is thrown away for the new.
 */
function traceElements(v: Extract<Visual, { type: "trace" }>, id: string): BoardElement[] {
  const tag = (extra: Omit<DiagramTag, "id" | "kind">): DiagramTag => ({ id, kind: "trace", ...extra });
  const names: string[] = [];
  for (const s of v.steps) for (const x of s.vars) if (!names.includes(x.name)) names.push(x.name);
  const hasScreen = v.steps.some((s) => s.output);

  // every row's state is the one before it with this line's values written in
  let state = new Map<string, string>();
  const rows = v.steps.map((step) => {
    const before = state;
    state = new Map(before);
    for (const x of step.vars) state.set(x.name, x.value);
    return { step, before, after: state };
  });

  const programText = v.code.map((l, i) => `${String(i + 1).padStart(2, " ")}  ${l}`).join("\n");
  const programW = Math.max(240, ...v.code.map((l) => codeWidth(`00  ${l}`, 17))) + 32;
  const programH = v.code.length * lineHeightOf(17) + 64;
  const codeW = Math.min(380, Math.max(200, ...v.steps.map((s) => codeWidth(v.code[s.line - 1]?.trim() ?? "") + 40)));
  const valueW = (name: string) => Math.min(220, Math.max(120, measureText(name, 16).w + 36, ...rows.map((r) => measureText(r.after.get(name) ?? "", VALUE_FONT).w + 40)));
  const varWs = names.map(valueW);
  const screenW = hasScreen ? Math.min(240, Math.max(150, ...v.steps.map((s) => measureText(s.output ?? "", 20).w + 40))) : 0;

  const stripX = programW + 56;
  const codeX = stripX + BADGE + 12;
  const varsX = codeX + codeW + 64;
  const colX = names.map((_, i) => varsX + varWs.slice(0, i).reduce((a, w) => a + w + 20, 0));
  const screenX = (names.length ? colX[names.length - 1] + varWs[names.length - 1] : varsX - 20) + 36;
  const right = hasScreen ? screenX + screenW : names.length ? colX[names.length - 1] + varWs[names.length - 1] : codeX + codeW;
  const sayW = right - codeX;

  const arrows: BoardElement[] = [];
  const out: BoardElement[] = [];
  // the program, always shown, so the class reads the whole code and sees which line each row is
  out.push({ ...box("rectangle", 0, 0, programW, programH, "", "#f8f9fa", "#343a40", tag({ deco: true, node: "program", step: 0 })), strokeWidth: 2 });
  out.push(text(16, 14, "Program", 15, "#495057", tag({ deco: true, node: "varhead", step: 0 })));
  out.push(text(16, 44, programText, 17, "#212529", tag({ deco: true, node: "program", step: 0 })));

  // the column heads: what each box is called, above its column
  const headY = 0;
  out.push(text(codeX, headY + 6, "Baris yang dijalankan", 15, "#495057", tag({ deco: true, node: "varhead", step: 0 })));
  names.forEach((name, i) => {
    out.push({ ...box("rectangle", colX[i], headY, varWs[i], 32, `${v.icon} ${name}`, "#f1f3f5", "#343a40", tag({ deco: true, node: "varhead", step: 0 }), 16), strokeWidth: 2 });
  });
  if (hasScreen) out.push({ ...box("rectangle", screenX, headY, screenW, 32, "🖥️ Layar", "#f1f3f5", "#343a40", tag({ deco: true, node: "varhead", step: 0 }), 16), strokeWidth: 2 });

  let y = headY + 52;
  rows.forEach(({ step, before, after }, i) => {
    const n = i + 1;
    const line = v.code[step.line - 1]?.trim() ?? "";
    const part = (extra: Omit<DiagramTag, "id" | "kind"> = {}) => tag({ step: n, node: `L${step.line}`, ...extra });
    // the line first: it is the part a step is about
    out.push({ ...box("rectangle", codeX, y, codeW, ROW_H, line, TONE.code.fill, TONE.code.stroke, part(step.say ? { hint: step.say } : {}), CODE_FONT_SIZE), strokeWidth: 2.5 });
    out.push({ ...box("ellipse", stripX, y + ROW_H / 2 - BADGE / 2, BADGE, BADGE, String(n), "#ffffff", TONE.code.stroke, part({ deco: true }), 16), strokeWidth: 2.5 });
    if (names.length || hasScreen) arrows.push(path("arrow", [[codeX + codeW + 8, y + ROW_H / 2], [varsX - 12, y + ROW_H / 2]], 3, ARROW_COLOR, part({ deco: true })));
    let notes = 0;
    names.forEach((name, c) => {
      const value = after.get(name);
      if (value === undefined) return; // the box is not made yet
      const written = step.vars.some((x) => x.name === name);
      const old = before.get(name);
      const tone = !written ? TONE.same : old === undefined ? TONE.fresh : TONE.changed;
      out.push({
        ...box("rectangle", colX[c], y, varWs[c], ROW_H, value || "\"\"", tone.fill, tone.stroke, part({ deco: !written, ...(written ? { changed: true } : {}) }), VALUE_FONT),
        strokeWidth: written ? 3 : 1.5,
      });
      if (written && old !== undefined && old !== value) {
        const note = wrapToWidth(`✕ ${old} dibuang`, 14, varWs[c]).join("\n");
        out.push(text(colX[c] + 4, y + ROW_H + 6, note, 14, "#c92a2a", part({ deco: true })));
        notes = Math.max(notes, note.split("\n").length);
      } else if (written && old === undefined) {
        out.push(text(colX[c] + 4, y + ROW_H + 6, `✓ ${v.thing} baru`, 14, "#2b8a3e", part({ deco: true })));
        notes = Math.max(notes, 1);
      }
    });
    if (step.output) out.push({ ...box("rectangle", screenX, y, screenW, ROW_H, step.output, TONE.screen.fill, TONE.screen.stroke, part({ changed: true }), 20), strokeWidth: 3 });
    let bottom = y + ROW_H + (notes ? notes * lineHeightOf(14) + 8 : 0);
    if (step.say) {
      const said = wrapToWidth(step.say, SAY_FONT, sayW).join("\n");
      out.push(text(codeX, bottom + 8, said, SAY_FONT, "#495057", part({ deco: true })));
      bottom += 8 + said.split("\n").length * lineHeightOf(SAY_FONT);
    }
    y = bottom + ROW_GAP;
  });

  // centred on x = 0, like the other kinds; arrows first so they sit under shapes
  const shift = -right / 2;
  const placedArrows = arrows.map((e) => ({ ...e, x: e.x + shift }));
  const placedShapes = out.map((e) => ({ ...e, x: e.x + shift }));
  return [title(v.title, 0, -64, id, "trace"), ...placedArrows, ...placedShapes];
}

// ---- illustration -----------------------------------------------------------------------------------------------------

const ILLUS_IMG_W = 640;
const ILLUS_IMG_H = 360;
const ILLUS_COL_GAP = 48;
const ILLUS_COL_W = 560;
const ILLUS_THING_W = 200;
const ILLUS_MEANS_W = 240;
const ILLUS_ROW_GAP = 20;

function illustrationElements(v: Extract<Visual, { type: "illustration" }>, id: string): BoardElement[] {
  const tag = (extra: Omit<DiagramTag, "id" | "kind">): DiagramTag => ({ id, kind: "illustration", ...extra });
  const imgX = -(ILLUS_IMG_W + ILLUS_COL_GAP + ILLUS_COL_W) / 2;
  const colX = imgX + ILLUS_IMG_W + ILLUS_COL_GAP;
  const meansX = colX + ILLUS_COL_W - ILLUS_MEANS_W;

  const img: ImageElement = {
    ...DEFAULT_STYLE,
    id: newId(),
    type: "image",
    x: imgX,
    y: 0,
    width: ILLUS_IMG_W,
    height: ILLUS_IMG_H,
    src: `/api/visual-images/${v.image.key.slice("visuals/".length)}`,
    ...(v.image.alt ? { alt: v.image.alt } : {}),
    strokeColor: "#adb5bd",
    strokeWidth: 2,
    version: 1,
    diagram: tag({ node: "image", step: 0, deco: true }),
  };

  const rows = v.mapping.map((item) => {
    const boxH = Math.max(heightFor(item.thing, ILLUS_THING_W, 56, false, 18), heightFor(item.means, ILLUS_MEANS_W, 56, false, 18));
    const detailLines = item.detail ? wrapToWidth(item.detail, 15, ILLUS_COL_W) : [];
    const totalH = boxH + (detailLines.length > 0 ? 8 + detailLines.length * lineHeightOf(15) : 0);
    return { item, boxH, detailLines, totalH };
  });

  const colTotalH = rows.reduce((sum, r) => sum + r.totalH, 0) + ILLUS_ROW_GAP * Math.max(0, rows.length - 1);
  let y = colTotalH < ILLUS_IMG_H ? (ILLUS_IMG_H - colTotalH) / 2 : 0;

  const arrows: BoardElement[] = [];
  const shapes: BoardElement[] = [img];
  rows.forEach(({ item, boxH, detailLines, totalH }, i) => {
    const look = PALETTE[i % PALETTE.length];
    const step = i + 1;
    const midY = y + boxH / 2;
    arrows.push(
      path(
        "arrow",
        [
          [colX + ILLUS_THING_W + 8, midY],
          [meansX - 8, midY],
        ],
        3,
        ARROW_COLOR,
        tag({ step, deco: true }),
      ),
    );
    shapes.push({
      ...box("rectangle", colX, y, ILLUS_THING_W, boxH, item.thing, look.fill, look.stroke, tag({ step }), 18),
      strokeWidth: 2.5,
    });
    shapes.push({
      ...box("rectangle", meansX, y, ILLUS_MEANS_W, boxH, item.means, "#ffffff", look.stroke, tag({ step, ...(item.detail ? { hint: item.detail } : {}) }), 18),
      strokeWidth: 2.5,
    });
    if (detailLines.length > 0) {
      shapes.push(text(colX, y + boxH + 8, detailLines.join("\n"), 15, "#495057", tag({ step, deco: true })));
    }
    y += totalH + ILLUS_ROW_GAP;
  });

  const colBottom = rows.length > 0 ? y - ILLUS_ROW_GAP : 0;
  if (v.code) {
    const codeY = Math.max(ILLUS_IMG_H, colBottom) + 32;
    const codeH = v.code.split("\n").length * lineHeightOf(17) + 32;
    shapes.push({
      ...box("rectangle", imgX, codeY, ILLUS_IMG_W, codeH, v.code, "#f8f9fa", "#343a40", tag({ node: "code", step: 0, deco: true }), 17),
      strokeWidth: 2,
    });
  }

  return [title(v.title, 0, -64, id, "illustration"), ...arrows, ...shapes];
}

/**
 * The analogy of a visual as a yellow card between the title and the drawing: the everyday picture a student holds on
 * to ("a variable is a labelled box") before reading the shapes.
 */
function withAnalogy(elements: BoardElement[], analogy: string, id: string, kind: DiagramKind): BoardElement[] {
  const isTitle = (e: BoardElement) => e.diagram?.node === "title";
  const content = boundsOfAll(elements.filter((e) => !isTitle(e)));
  if (!content) return elements;
  const label = `💡 Perumpamaan: ${analogy}`;
  const w = Math.min(820, Math.max(420, measureText(label, 19).w / 0.8 + 32));
  const h = heightFor(label, w, 64, false, 19);
  const x = content.x + content.w / 2 - w / 2;
  const y = content.y - 28 - h;
  const card = { ...box("rectangle", x, y, w, h, label, "#fff9db", "#e67700", { id, kind, node: "analogy", step: 0, deco: true }, 19), strokeWidth: 2 };
  return [card, ...elements.map((e) => (isTitle(e) ? { ...e, y: y - 52 } : e))];
}

/** The shapes of a visualization, centred on x = 0 with the title above y = 0, all tagged as one diagram. */
export function visualElements(v: Visual): BoardElement[] {
  const id = newId();
  const shapes = (() => {
    switch (v.type) {
      case "flow":
        return flowLayout(v, id);
      case "timeline":
        return timelineElements(v, id);
      case "comparison":
      case "concept":
        return comparisonElements(v, id);
      case "trace":
        return traceElements(v, id);
      case "illustration":
        return illustrationElements(v, id);
    }
  })();
  return v.analogy ? withAnalogy(shapes, v.analogy, id, v.type) : shapes;
}
