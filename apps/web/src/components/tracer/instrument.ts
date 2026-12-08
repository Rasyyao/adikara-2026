// Reads a short JavaScript program and prepares it for the tracer: an instrumented copy that reports every step it
// takes, a flowchart whose blocks are the program's own lines, and the literal values a class can change before a run.
// Parsing happens here, in the page; the instrumented code itself only ever runs in the sandboxed runner.

import { parse } from "acorn";
import type { FlowEdge, FlowNode } from "@/components/session/board/visual";

/** An AST node, loosely typed: the walker only reads the few fields each statement kind has. */
interface N {
  type: string;
  start: number;
  end: number;
  loc?: { start: { line: number }; end: { line: number } };
  [key: string]: unknown;
}

export type PointKind = "start" | "end" | "stmt" | "test" | "init" | "update" | "item" | "return";

/** A place in the code the program reports reaching: what to light up in the code and in the flowchart. */
export interface TracePoint {
  key: string;
  kind: PointKind;
  /** Source range to mark in the code view. */
  start: number;
  end: number;
  line: number;
  endLine: number;
  /** The code of this point, one line, for the log. */
  code: string;
  /** The flowchart block it stands for; null for code inside a function that is not charted. */
  node: string | null;
  /** The function it runs in, null at the top level. */
  fn: string | null;
}

export interface TraceFlow {
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** A top-level `let n = 5`: a value the class may change before running, rewritten straight into the code. */
export interface InputLiteral {
  name: string;
  raw: string;
  start: number;
  end: number;
  line: number;
}

export interface Prepared {
  /** The instrumented program, to run in the sandbox. */
  code: string;
  points: Record<string, TracePoint>;
  flows: TraceFlow[];
  inputs: InputLiteral[];
  usesPrompt: boolean;
}

export class TraceSyntaxError extends Error {
  constructor(
    message: string,
    public line: number | null,
  ) {
    super(message);
  }
}

const isNode = (v: unknown): v is N => typeof v === "object" && v !== null && typeof (v as N).type === "string";
const child = (n: N, key: string): N | null => (isNode(n[key]) ? (n[key] as N) : null);
const children = (n: N, key: string): N[] => (Array.isArray(n[key]) ? (n[key] as unknown[]).filter(isNode) : []);

const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const LOOP_TYPES = new Set(["WhileStatement", "DoWhileStatement", "ForStatement", "ForOfStatement", "ForInStatement"]);

/** Names a binding pattern declares: `a`, `[a, b]`, `{ a, b: c }`, `...rest`. */
function patternNames(p: N | null): string[] {
  if (!p) return [];
  switch (p.type) {
    case "Identifier":
      return [p.name as string];
    case "ArrayPattern":
      return children(p, "elements").flatMap(patternNames);
    case "ObjectPattern":
      return children(p, "properties").flatMap((prop) => patternNames(prop.type === "RestElement" ? child(prop, "argument") : child(prop, "value")));
    case "RestElement":
      return patternNames(child(p, "argument"));
    case "AssignmentPattern":
      return patternNames(child(p, "left"));
    default:
      return [];
  }
}

/** `var` names anywhere in a function body (not in nested functions): they belong to the whole function. */
function varNames(stmts: N[]): string[] {
  const out: string[] = [];
  const walk = (n: N) => {
    if (FUNCTION_TYPES.has(n.type)) return;
    if (n.type === "VariableDeclaration" && n.kind === "var") for (const d of children(n, "declarations")) out.push(...patternNames(child(d, "id")));
    for (const key of Object.keys(n)) {
      const v = n[key];
      if (Array.isArray(v)) v.filter(isNode).forEach(walk);
      else if (isNode(v) && key !== "loc") walk(v);
    }
  };
  stmts.forEach(walk);
  return out;
}

/** `let` / `const` / `class` names declared directly in a block. Functions are left out: they are not values to watch. */
function blockNames(stmts: N[]): string[] {
  return stmts.flatMap((s) =>
    s.type === "VariableDeclaration" && s.kind !== "var"
      ? children(s, "declarations").flatMap((d) => patternNames(child(d, "id")))
      : s.type === "ClassDeclaration"
        ? patternNames(child(s, "id"))
        : [],
  );
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").replace(/;\s*$/, "").trim();
const shorten = (text: string, max = 44) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Prepares `source` for a traced run; throws a `TraceSyntaxError` when it is not valid JavaScript. */
export function prepare(source: string): Prepared {
  let program: N;
  try {
    program = parse(source, { ecmaVersion: "latest", sourceType: "script", locations: true }) as unknown as N;
  } catch (error) {
    const e = error as { message?: string; loc?: { line: number } };
    throw new TraceSyntaxError((e.message ?? "Kode tidak bisa dibaca").replace(/\s*\(\d+:\d+\)$/, ""), e.loc?.line ?? null);
  }

  const src = (n: N | null) => (n ? source.slice(n.start, n.end) : "");
  const lineOf = (pos: number) => source.slice(0, pos).split("\n").length;
  const points: Record<string, TracePoint> = {};
  const inserts: { pos: number; text: string; prio: number }[] = [];
  const insert = (pos: number, text: string, prio: number) => inserts.push({ pos, text, prio });

  const point = (key: string, kind: PointKind, start: number, end: number, fn: string | null, node: string | null = key, code?: string) => {
    points[key] = { key, kind, start, end, line: lineOf(start), endLine: lineOf(end), code: shorten(oneLine(code ?? source.slice(start, end)), 80), node, fn };
  };

  // ---- instrumentation ---------------------------------------------------------------------------------------------

  /** A snapshot of the variables in scope, as an arrow the runner calls; a name not yet set reads as missing. */
  const snap = (names: string[]) => {
    const unique = [...new Set(names)].filter((n) => !n.startsWith("__"));
    return `()=>({${unique.map((n) => `${JSON.stringify(n)}:__g(()=>${n})`).join(",")}})`;
  };
  const report = (key: string, names: string[]) => `__t(${JSON.stringify(key)},${snap(names)});`;

  /** Statements that report themselves on their own (by their test) or are not steps at all. */
  const silent = new Set(["IfStatement", "WhileStatement", "DoWhileStatement", "ForOfStatement", "ForInStatement", "BlockStatement", "FunctionDeclaration", "EmptyStatement", "BreakStatement", "ContinueStatement", "LabeledStatement", "TryStatement", "SwitchStatement"]);

  function walkList(stmts: N[], scope: string[], fn: string | null) {
    const inner = [...scope, ...blockNames(stmts)];
    for (const s of stmts) walkStatement(s, inner, fn, false);
  }

  /** A body that is a single statement gets braces, so a report can stand in front of it. */
  function walkBody(s: N | null, scope: string[], fn: string | null) {
    if (!s) return;
    if (s.type === "BlockStatement") return walkList(children(s, "body"), scope, fn);
    insert(s.start, "{", 0);
    insert(s.end, "}", 9);
    walkStatement(s, scope, fn, false);
  }

  function walkStatement(s: N, scope: string[], fn: string | null, _nested: boolean) {
    const key = `k${s.start}`;
    if (s.type === "ForStatement") {
      const init = child(s, "init");
      const forScope = init?.type === "VariableDeclaration" && init.kind !== "var" ? [...scope, ...children(init, "declarations").flatMap((d) => patternNames(child(d, "id")))] : scope;
      if (init) {
        point(`k${init.start}`, "init", init.start, init.end, fn);
        insert(s.start, report(`k${init.start}`, scope), 1);
      }
      const test = child(s, "test");
      if (test) {
        point(key, "test", test.start, test.end, fn);
        insert(test.start, `__c(${JSON.stringify(key)},(`, 2);
        insert(test.end, `),${snap(forScope)})`, 8);
      }
      const update = child(s, "update");
      if (update) {
        point(`k${update.start}`, "update", update.start, update.end, fn);
        insert(update.start, `(__t(${JSON.stringify(`k${update.start}`)},${snap(forScope)}),`, 2);
        insert(update.end, ")", 8);
      }
      walkExpressions(s, forScope, fn);
      return walkBody(child(s, "body"), forScope, fn);
    }
    if (s.type === "IfStatement" || s.type === "WhileStatement" || s.type === "DoWhileStatement") {
      const test = child(s, "test")!;
      point(key, "test", test.start, test.end, fn);
      insert(test.start, `__c(${JSON.stringify(key)},(`, 2);
      insert(test.end, `),${snap(scope)})`, 8);
      walkExpressions(test, scope, fn);
      if (s.type === "IfStatement") {
        walkBody(child(s, "consequent"), scope, fn);
        const alt = child(s, "alternate");
        if (alt) walkBody(alt, scope, fn);
        return;
      }
      return walkBody(child(s, "body"), scope, fn);
    }
    if (s.type === "ForOfStatement" || s.type === "ForInStatement") {
      const left = child(s, "left");
      const loopScope = left?.type === "VariableDeclaration" ? [...scope, ...children(left, "declarations").flatMap((d) => patternNames(child(d, "id")))] : scope;
      const body = child(s, "body")!;
      point(key, "item", s.start, body.start, fn, key, source.slice(s.start, body.start));
      walkExpressions(child(s, "right")!, scope, fn);
      if (body.type === "BlockStatement") {
        insert(body.start + 1, report(key, loopScope), 1);
        return walkList(children(body, "body"), loopScope, fn);
      }
      insert(body.start, `{${report(key, loopScope)}`, 0);
      insert(body.end, "}", 9);
      return walkStatement(body, loopScope, fn, true);
    }
    if (s.type === "BlockStatement") return walkList(children(s, "body"), scope, fn);
    if (s.type === "LabeledStatement") return walkStatement(child(s, "body")!, scope, fn, true);
    if (s.type === "TryStatement") {
      walkList(children(child(s, "block")!, "body"), scope, fn);
      const handler = child(s, "handler");
      if (handler) walkList(children(child(handler, "body")!, "body"), [...scope, ...patternNames(child(handler, "param"))], fn);
      const finalizer = child(s, "finalizer");
      if (finalizer) walkList(children(finalizer, "body"), scope, fn);
      return;
    }
    if (s.type === "SwitchStatement") {
      point(key, "test", s.start, child(s, "discriminant")!.end + 1, fn, key, `switch (${src(child(s, "discriminant"))})`);
      insert(s.start, report(key, scope), 1);
      const cases = children(s, "cases");
      const caseScope = [...scope, ...blockNames(cases.flatMap((c) => children(c, "consequent")))];
      for (const c of cases) for (const st of children(c, "consequent")) walkStatement(st, caseScope, fn, false);
      return;
    }
    if (s.type === "FunctionDeclaration") return walkFunction(s, scope);
    if (!silent.has(s.type)) {
      point(key, s.type === "ReturnStatement" ? "return" : "stmt", s.start, s.end, fn);
      insert(s.start, report(key, scope), 1);
    }
    walkExpressions(s, scope, fn);
  }

  /** Functions written inside an expression (callbacks, `const f = () => { … }`) are traced too. */
  function walkExpressions(n: N, scope: string[], fn: string | null) {
    for (const key of Object.keys(n)) {
      if (key === "loc" || key === "body" || key === "consequent" || key === "alternate") continue;
      const v = n[key];
      const list = Array.isArray(v) ? v.filter(isNode) : isNode(v) ? [v] : [];
      for (const c of list) {
        if (c.type === "FunctionExpression" || c.type === "ArrowFunctionExpression") walkFunction(c, scope, fn);
        else if (!/Statement$|Declaration$/.test(c.type) || c.type === "VariableDeclaration") walkExpressions(c, scope, fn);
      }
    }
  }

  const nameOf = (f: N, fallback: string | null) => (child(f, "id")?.name as string | undefined) ?? fallback ?? "fungsi";

  function walkFunction(f: N, scope: string[], outer: string | null = null) {
    const body = child(f, "body")!;
    if (body.type !== "BlockStatement") return;
    const stmts = children(body, "body");
    const name = nameOf(f, outer ? `${outer}›` : null);
    const fnScope = [...scope, ...children(f, "params").flatMap(patternNames), ...varNames(stmts)];
    // the depth goes up while the function runs, so a recursive call reads as one level deeper
    insert(body.start + 1, "__s.d++;try{", 0);
    insert(body.end - 1, "}finally{__s.d--;}", 9);
    walkList(stmts, fnScope, name);
  }

  // the program itself, between a start and an end report
  const top = children(program, "body");
  const topScope = [...varNames(top), ...blockNames(top)];
  walkList(top, [], null);
  point("__start", "start", 0, 0, null, "S0", "Program mulai");
  point("__end", "end", source.length, source.length, null, "E0", "Program selesai");

  // ---- flowcharts --------------------------------------------------------------------------------------------------

  const flows: TraceFlow[] = [];
  const charted = new Set<string>();

  function chart(title: string, stmts: N[], startLabel: string, startId: string, endId: string, endLabel: string): TraceFlow | null {
    const nodes: FlowNode[] = [];
    const edges: FlowEdge[] = [];
    type Exit = { from: string; label: string | null };
    const loops: { breaks: Exit[]; cont: string | null }[] = [];
    const returns: Exit[] = [];
    const add = (id: string, kind: FlowNode["kind"], label: string, hint: string) => {
      nodes.push({ id, kind, label: shorten(oneLine(label)), hint });
      charted.add(id);
      return id;
    };
    const connect = (from: Exit[], to: string) => {
      for (const e of from) if (e.from !== to) edges.push({ from: e.from, to, label: e.label });
    };
    type R = { first: string | null; exits: Exit[] };

    const seq = (list: N[], entries: Exit[]): R => {
      let first: string | null = null;
      let cur = entries;
      for (const s of list) {
        const r = stmt(s, cur);
        first ??= r.first;
        cur = r.exits;
      }
      return { first, exits: cur };
    };
    const body = (s: N | null, entries: Exit[]): R => (!s ? { first: null, exits: entries } : s.type === "BlockStatement" ? seq(children(s, "body"), entries) : stmt(s, entries));

    function stmt(s: N, entries: Exit[]): R {
      const key = `k${s.start}`;
      switch (s.type) {
        case "FunctionDeclaration":
        case "EmptyStatement":
        case "ClassDeclaration":
          return { first: null, exits: entries };
        case "BlockStatement":
          return seq(children(s, "body"), entries);
        case "LabeledStatement":
          return stmt(child(s, "body")!, entries);
        case "TryStatement": {
          const r = seq(children(child(s, "block")!, "body"), entries);
          const fin = child(s, "finalizer");
          return fin ? seq(children(fin, "body"), r.exits) : r;
        }
        case "BreakStatement": {
          const loop = loops[loops.length - 1];
          loop?.breaks.push(...entries);
          return { first: null, exits: [] };
        }
        case "ContinueStatement": {
          const loop = [...loops].reverse().find((l) => l.cont);
          if (loop?.cont) connect(entries, loop.cont);
          return { first: null, exits: [] };
        }
        case "ReturnStatement": {
          const id = add(key, "step", src(s), "Fungsi berhenti di sini dan mengembalikan nilai ke pemanggilnya.");
          connect(entries, id);
          returns.push({ from: id, label: null });
          return { first: id, exits: [] };
        }
        case "IfStatement": {
          const test = child(s, "test")!;
          const d = add(key, "decision", src(test), `Komputer memeriksa apakah ${oneLine(src(test))} benar. Jika benar ikuti "Ya", jika tidak ikuti "Tidak".`);
          connect(entries, d);
          const yes = body(child(s, "consequent"), [{ from: d, label: "Ya" }]);
          const alt = child(s, "alternate");
          const no = alt ? body(alt, [{ from: d, label: "Tidak" }]) : { first: null, exits: [{ from: d, label: "Tidak" }] };
          return { first: d, exits: [...yes.exits, ...no.exits] };
        }
        case "WhileStatement": {
          const test = child(s, "test")!;
          const d = add(key, "decision", src(test), `Selama ${oneLine(src(test))} masih benar, isi perulangan dijalankan lagi.`);
          connect(entries, d);
          loops.push({ breaks: [], cont: d });
          const b = body(child(s, "body"), [{ from: d, label: "Ya" }]);
          connect(b.exits, d);
          const { breaks } = loops.pop()!;
          return { first: d, exits: [{ from: d, label: "Tidak" }, ...breaks] };
        }
        case "DoWhileStatement": {
          const test = child(s, "test")!;
          loops.push({ breaks: [], cont: key });
          const b = body(child(s, "body"), entries);
          const d = add(key, "decision", src(test), `Setelah isi perulangan dijalankan, komputer memeriksa ${oneLine(src(test))}.`);
          connect(b.exits, d);
          if (b.first) edges.push({ from: d, to: b.first, label: "Ya" });
          const { breaks } = loops.pop()!;
          return { first: b.first ?? d, exits: [{ from: d, label: "Tidak" }, ...breaks] };
        }
        case "ForStatement": {
          const init = child(s, "init");
          const test = child(s, "test");
          const update = child(s, "update");
          let cur = entries;
          let first: string | null = null;
          if (init) {
            first = add(`k${init.start}`, "step", src(init), "Penghitung perulangan diberi nilai awal. Baris ini hanya dijalankan sekali.");
            connect(cur, first);
            cur = [{ from: first, label: null }];
          }
          const d = add(key, "decision", test ? src(test) : "true", test ? `Sebelum setiap putaran, komputer memeriksa ${oneLine(src(test))}. Ya = masuk putaran, Tidak = keluar dari perulangan.` : "Perulangan tanpa syarat.");
          connect(cur, d);
          first ??= d;
          const u = update ? add(`k${update.start}`, "step", src(update), "Setelah satu putaran selesai, penghitung diubah lalu syarat diperiksa lagi.") : null;
          loops.push({ breaks: [], cont: u ?? d });
          const b = body(child(s, "body"), [{ from: d, label: "Ya" }]);
          if (u) {
            connect(b.exits, u);
            edges.push({ from: u, to: d, label: null });
          } else connect(b.exits, d);
          const { breaks } = loops.pop()!;
          return { first, exits: [{ from: d, label: "Tidak" }, ...breaks] };
        }
        case "ForOfStatement":
        case "ForInStatement": {
          const left = oneLine(src(child(s, "left"))).replace(/^(const|let|var)\s+/, "");
          const right = oneLine(src(child(s, "right")));
          const d = add(key, "decision", `ada ${left} berikutnya di ${right}`, `Komputer mengambil isi ${right} satu per satu ke dalam ${left}. Selama masih ada, isi perulangan dijalankan.`);
          connect(entries, d);
          loops.push({ breaks: [], cont: d });
          const b = body(child(s, "body"), [{ from: d, label: "Ya" }]);
          connect(b.exits, d);
          const { breaks } = loops.pop()!;
          return { first: d, exits: [{ from: d, label: "Tidak" }, ...breaks] };
        }
        case "SwitchStatement": {
          const disc = oneLine(src(child(s, "discriminant")));
          const d = add(key, "decision", `nilai ${disc} cocok dengan case mana`, `Komputer membandingkan ${disc} dengan setiap case dari atas.`);
          connect(entries, d);
          loops.push({ breaks: [], cont: null });
          let fall: Exit[] = [];
          let hasDefault = false;
          for (const c of children(s, "cases")) {
            const test = child(c, "test");
            if (!test) hasDefault = true;
            const r = seq(children(c, "consequent"), [{ from: d, label: test ? `case ${oneLine(src(test))}` : "default" }, ...fall]);
            fall = r.exits;
          }
          const { breaks } = loops.pop()!;
          return { first: d, exits: [...fall, ...breaks, ...(hasDefault ? [] : [{ from: d, label: "lainnya" }])] };
        }
        default: {
          const id = add(key, "step", src(s), s.type === "ThrowStatement" ? "Program menghentikan dirinya dengan sebuah kesalahan." : /console\.log/.test(src(s)) ? "Komputer menampilkan hasil ke layar (konsol)." : "Komputer menjalankan baris ini, lalu lanjut ke panah berikutnya.");
          connect(entries, id);
          return { first: id, exits: s.type === "ThrowStatement" ? [] : [{ from: id, label: null }] };
        }
      }
    }

    add(startId, "start", startLabel, "Program mulai berjalan dari sini.");
    const r = seq(stmts, [{ from: startId, label: null }]);
    const steps = nodes.length;
    add(endId, "end", endLabel, "Program selesai di sini.");
    connect([...r.exits, ...returns], endId);
    return steps > 1 ? { title, nodes, edges } : null;
  }

  const main = chart("Program utama", top, "Mulai", "S0", "E0", "Selesai");
  if (main) flows.push(main);
  // each top-level function, `function f() {}` or `const f = () => { … }`, gets its own chart beside the program
  for (const s of top) {
    const fns: { name: string; f: N }[] =
      s.type === "FunctionDeclaration"
        ? [{ name: nameOf(s, null), f: s }]
        : s.type === "VariableDeclaration"
          ? children(s, "declarations").flatMap((d) => {
              const init = child(d, "init");
              return init && (init.type === "FunctionExpression" || init.type === "ArrowFunctionExpression") && child(init, "body")?.type === "BlockStatement" ? [{ name: patternNames(child(d, "id"))[0] ?? "fungsi", f: init }] : [];
            })
          : [];
    for (const { name, f } of fns) {
      const params = children(f, "params").map((p) => src(p)).join(", ");
      const flow = chart(`Fungsi ${name}()`, children(child(f, "body")!, "body"), `${name}(${params})`, `S${f.start}`, `E${f.start}`, "Kembali ke pemanggil");
      if (flow) flows.push(flow);
    }
  }
  for (const p of Object.values(points)) if (p.node && !charted.has(p.node)) p.node = null;

  // ---- inputs: top-level literals the class can change ---------------------------------------------------------------

  const inputs: InputLiteral[] = [];
  const isLiteral = (n: N | null): boolean =>
    !!n && (n.type === "Literal" || (n.type === "UnaryExpression" && n.operator === "-" && child(n, "argument")?.type === "Literal") || (n.type === "ArrayExpression" && children(n, "elements").every(isLiteral)) || (n.type === "TemplateLiteral" && children(n, "expressions").length === 0));
  for (const s of top) {
    if (s.type !== "VariableDeclaration") continue;
    for (const d of children(s, "declarations")) {
      const id = child(d, "id");
      const init = child(d, "init");
      if (id?.type === "Identifier" && init && isLiteral(init)) inputs.push({ name: id.name as string, raw: src(init), start: init.start, end: init.end, line: lineOf(init.start) });
    }
  }

  // ---- the instrumented program ------------------------------------------------------------------------------------

  inserts.sort((a, b) => b.pos - a.pos || b.prio - a.prio);
  let code = source;
  for (const i of inserts) code = code.slice(0, i.pos) + i.text + code.slice(i.pos);
  code = `__t("__start",()=>({}));\n${code}\n;__t("__end",${snap(topScope)});`;

  return { code, points, flows, inputs, usesPrompt: /\bprompt\s*\(/.test(source) };
}

/** The code with the literal of one input replaced. */
export function withInput(source: string, input: InputLiteral, raw: string): string {
  return source.slice(0, input.start) + raw + source.slice(input.end);
}

/** Whether the code reads as JavaScript the tracer can run. */
export function isTraceable(source: string): boolean {
  try {
    prepare(source);
    return true;
  } catch {
    return false;
  }
}
