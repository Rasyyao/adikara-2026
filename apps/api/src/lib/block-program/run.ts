/**
 * Safe, pure interpreter for parsed Blockly block programs (no eval, no I/O, no external deps).
 * Follows JavaScript expression semantics so block programs agree with the existing JS test suite.
 */

import { describeExpr } from "./flow.js";
import type { Expr, Program, Stmt } from "./program.js";

export type Value = number | string | boolean | Value[] | null;

export type StepKind = "stmt" | "test" | "return" | "output";
export type StepBranch = number | "else" | "none";

export interface Step {
  blockId: string;
  kind: StepKind;
  branch?: StepBranch;
  /** Short Indonesian description, e.g. "nilai >= 75 → benar" or 'atur hasil ke "Tuntas"'. */
  detail: string;
  vars: Record<string, Value>;
  output: string[];
}

export interface RunOptions {
  maxSteps?: number;
  recordSteps?: boolean;
}

export interface RunResult {
  result: Value | undefined;
  returned: boolean;
  error: string | null;
  steps: Step[];
  output: string[];
}

export interface GradeTest {
  args: Value[];
  expected: unknown;
}

export interface GradeOptions {
  maxSteps?: number;
}

export interface GradeTestResult {
  index: number;
  pass: boolean;
  /** Canonical representation of the returned value, or the runtime error message. */
  got: string;
  error: string | null;
}

const DEFAULT_MAX_STEPS = 20000;
const MAX_RECORDED_STEPS = 2000;
const MAX_REPEAT_TIMES = 10000;
/**
 * Longest text a program may build. Doubling a text in a loop (`atur s ke gabung(s, s)`) would otherwise reach gigabytes
 * long before the step limit, and the API runs these programs while grading.
 */
const MAX_TEXT_LENGTH = 10000;

function capText(text: string): string {
  if (text.length > MAX_TEXT_LENGTH) {
    throw new RuntimeError(`Teks terlalu panjang (lebih dari ${MAX_TEXT_LENGTH} karakter).`);
  }
  return text;
}

class RuntimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuntimeError";
  }
}

function showCanonicalAtom(v: unknown): string {
  if (v === undefined) return "undefined";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" && !Number.isFinite(v)) return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Deterministic canonical string representation of any value.
 * Matches apps/web/public/code-runner.html so block grading and JS grading agree identically.
 */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) {
    return "[" + v.map(canonical).join(",") + "]";
  }
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    return (
      "{" +
      Object.keys(obj)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(obj[k]))
        .join(",") +
      "}"
    );
  }
  return showCanonicalAtom(v);
}

/** Formats a Value for Indonesian UI display (strings are quoted). */
export function formatValue(v: Value | undefined): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "boolean") return v ? "benar" : "salah";
  if (typeof v === "number") return String(v);
  return "[" + v.map((item) => formatValue(item)).join(", ") + "]";
}

function formatPrintValue(v: Value): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return canonical(v);
  return String(v);
}

function cloneValue(v: Value): Value {
  if (Array.isArray(v)) {
    return v.map(cloneValue);
  }
  return v;
}

function toRelationalPrimitive(v: Value): string | number | boolean | null {
  return Array.isArray(v) ? String(v) : v;
}

interface ExecOutcome {
  returned: boolean;
  value: Value | undefined;
}

const CONTINUE: ExecOutcome = { returned: false, value: undefined };

/** Runs a parsed Program against the given positional arguments. */
export function runProgram(program: Program, args: Value[], options?: RunOptions): RunResult {
  const maxSteps = options?.maxSteps ?? DEFAULT_MAX_STEPS;
  const recordSteps = options?.recordSteps ?? true;

  const vars: Record<string, Value> = {};
  const output: string[] = [];
  const steps: Step[] = [];

  // Bind parameters in order; missing arguments are reported as an error.
  for (let i = 0; i < program.params.length; i++) {
    if (i >= args.length || args[i] === undefined) {
      return {
        result: undefined,
        returned: false,
        error: "Masukan kurang",
        steps,
        output,
      };
    }
    vars[program.params[i]] = cloneValue(args[i]);
  }

  let stepCount = 0;

  const tick = (): void => {
    stepCount += 1;
    if (stepCount > maxSteps) {
      throw new RuntimeError(
        "Program berhenti: terlalu banyak langkah (kemungkinan perulangan tidak berhenti).",
      );
    }
  };

  const record = (entry: {
    blockId: string;
    kind: StepKind;
    branch?: StepBranch;
    detail: string;
  }): void => {
    if (!recordSteps || steps.length >= MAX_RECORDED_STEPS) return;
    const step: Step = {
      blockId: entry.blockId,
      kind: entry.kind,
      detail: entry.detail,
      vars: { ...vars },
      output: [...output],
    };
    if (entry.branch !== undefined) {
      step.branch = entry.branch;
    }
    steps.push(step);
  };

  const evalExpr = (expr: Expr): Value => {
    switch (expr.kind) {
      case "get": {
        if (!Object.prototype.hasOwnProperty.call(vars, expr.variable)) {
          throw new RuntimeError(`Variabel "${expr.variable}" belum memiliki nilai.`);
        }
        return vars[expr.variable];
      }

      case "number":
        return expr.value;

      case "text":
        return expr.value;

      case "bool":
        return expr.value;

      case "arith": {
        const a = evalExpr(expr.a);
        const b = evalExpr(expr.b);
        switch (expr.op) {
          case "ADD": {
            // Matches JS `+`: concatenates as string when either operand is a string or array.
            if (
              typeof a === "string" ||
              typeof b === "string" ||
              Array.isArray(a) ||
              Array.isArray(b)
            ) {
              return capText(String(a) + String(b));
            }
            return Number(a) + Number(b);
          }
          case "SUB":
            return Number(a) - Number(b);
          case "MUL":
            return Number(a) * Number(b);
          case "DIV": {
            const divisor = Number(b);
            if (divisor === 0) {
              throw new RuntimeError("Pembagian dengan nol.");
            }
            return Number(a) / divisor;
          }
          case "MOD": {
            const divisor = Number(b);
            if (divisor === 0) {
              throw new RuntimeError("Pembagian dengan nol.");
            }
            return Number(a) % divisor;
          }
        }
      }

      case "compare": {
        const a = evalExpr(expr.a);
        const b = evalExpr(expr.b);
        switch (expr.op) {
          case "EQ":
            if (Array.isArray(a) && Array.isArray(b)) {
              return canonical(a) === canonical(b);
            }
            return a === b;
          case "NEQ":
            if (Array.isArray(a) && Array.isArray(b)) {
              return canonical(a) !== canonical(b);
            }
            return a !== b;
          case "LT":
          case "LTE":
          case "GT":
          case "GTE": {
            const pa = toRelationalPrimitive(a);
            const pb = toRelationalPrimitive(b);
            if (typeof pa === "string" && typeof pb === "string") {
              if (expr.op === "LT") return pa < pb;
              if (expr.op === "LTE") return pa <= pb;
              if (expr.op === "GT") return pa > pb;
              return pa >= pb;
            }
            const na = Number(pa);
            const nb = Number(pb);
            if (expr.op === "LT") return na < nb;
            if (expr.op === "LTE") return na <= nb;
            if (expr.op === "GT") return na > nb;
            return na >= nb;
          }
        }
      }

      case "logic": {
        const left = Boolean(evalExpr(expr.a));
        if (expr.op === "AND") {
          return left ? Boolean(evalExpr(expr.b)) : false;
        }
        return left ? true : Boolean(evalExpr(expr.b));
      }

      case "not":
        return !Boolean(evalExpr(expr.x));

      case "join": {
        const a = evalExpr(expr.a);
        const b = evalExpr(expr.b);
        return capText(String(a) + String(b));
      }

      case "length": {
        const x = evalExpr(expr.x);
        if (typeof x === "string" || Array.isArray(x)) {
          return x.length;
        }
        throw new RuntimeError("Blok 'panjang' hanya berlaku untuk teks atau daftar.");
      }

      case "list":
        return expr.items.map((item) => evalExpr(item));

      case "list_item": {
        const idx = evalExpr(expr.index);
        const list = evalExpr(expr.list);
        if (!Array.isArray(list)) {
          throw new RuntimeError("Blok 'ambil dari daftar' memerlukan daftar.");
        }
        if (typeof idx !== "number" || !Number.isInteger(idx)) {
          throw new RuntimeError("Indeks daftar harus berupa bilangan bulat.");
        }
        if (idx < 1 || idx > list.length) {
          throw new RuntimeError("Indeks di luar daftar.");
        }
        return list[idx - 1];
      }
    }
  };

  const execBlock = (stmts: Stmt[]): ExecOutcome => {
    for (const stmt of stmts) {
      const outcome = execStmt(stmt);
      if (outcome.returned) return outcome;
    }
    return CONTINUE;
  };

  const execStmt = (stmt: Stmt): ExecOutcome => {
    switch (stmt.kind) {
      case "return": {
        tick();
        const val = evalExpr(stmt.value);
        record({
          blockId: stmt.id,
          kind: "return",
          detail: `kembalikan ${formatValue(val)}`,
        });
        return { returned: true, value: val };
      }

      case "set": {
        tick();
        const val = evalExpr(stmt.value);
        vars[stmt.variable] = val;
        record({
          blockId: stmt.id,
          kind: "stmt",
          detail: `atur ${stmt.variable} ke ${formatValue(val)}`,
        });
        return CONTINUE;
      }

      case "change": {
        tick();
        if (!Object.prototype.hasOwnProperty.call(vars, stmt.variable)) {
          throw new RuntimeError(`Variabel "${stmt.variable}" belum memiliki nilai.`);
        }
        const current = vars[stmt.variable];
        const delta = evalExpr(stmt.delta);
        if (
          typeof current !== "number" ||
          Number.isNaN(current) ||
          typeof delta !== "number" ||
          Number.isNaN(delta)
        ) {
          throw new RuntimeError("Blok 'ubah' memerlukan nilai angka.");
        }
        const updated = current + delta;
        vars[stmt.variable] = updated;
        record({
          blockId: stmt.id,
          kind: "stmt",
          detail: `ubah ${stmt.variable} sebesar ${formatValue(delta)} → ${formatValue(updated)}`,
        });
        return CONTINUE;
      }

      case "print": {
        tick();
        const val = evalExpr(stmt.value);
        output.push(formatPrintValue(val));
        record({
          blockId: stmt.id,
          kind: "output",
          detail: `tampilkan ${formatValue(val)}`,
        });
        return CONTINUE;
      }

      case "if": {
        for (let i = 0; i < stmt.branches.length; i++) {
          tick();
          const branch = stmt.branches[i];
          if (Boolean(evalExpr(branch.cond))) {
            record({
              blockId: stmt.id,
              kind: "test",
              branch: i,
              detail: `${describeExpr(branch.cond)} → benar`,
            });
            return execBlock(branch.body);
          }
        }
        const lastBranch = stmt.branches[stmt.branches.length - 1];
        const lastDesc = lastBranch ? describeExpr(lastBranch.cond) : "syarat";
        if (stmt.elseBody !== null) {
          record({
            blockId: stmt.id,
            kind: "test",
            branch: "else",
            detail: `${lastDesc} → salah (lainnya)`,
          });
          return execBlock(stmt.elseBody);
        }
        record({
          blockId: stmt.id,
          kind: "test",
          branch: "none",
          detail: `${lastDesc} → salah`,
        });
        return CONTINUE;
      }

      case "repeat": {
        const timesVal = evalExpr(stmt.times);
        if (typeof timesVal !== "number" || !Number.isInteger(timesVal) || timesVal < 0) {
          throw new RuntimeError(
            "Jumlah perulangan 'ulangi' harus berupa bilangan bulat non-negatif.",
          );
        }
        if (timesVal > MAX_REPEAT_TIMES) {
          throw new RuntimeError(
            `Jumlah perulangan 'ulangi' terlalu besar (maksimal ${MAX_REPEAT_TIMES}).`,
          );
        }
        for (let i = 0; i < timesVal; i++) {
          tick();
          record({
            blockId: stmt.id,
            kind: "test",
            branch: 0,
            detail: `ulangi ke-${i + 1} dari ${timesVal}`,
          });
          const outcome = execBlock(stmt.body);
          if (outcome.returned) return outcome;
        }
        tick();
        record({
          blockId: stmt.id,
          kind: "test",
          branch: "none",
          detail: `ulangi selesai (${timesVal} kali)`,
        });
        return CONTINUE;
      }

      case "while": {
        while (true) {
          tick();
          const condVal = Boolean(evalExpr(stmt.cond));
          if (!condVal) {
            record({
              blockId: stmt.id,
              kind: "test",
              branch: "none",
              detail: `${describeExpr(stmt.cond)} → salah`,
            });
            return CONTINUE;
          }
          record({
            blockId: stmt.id,
            kind: "test",
            branch: 0,
            detail: `${describeExpr(stmt.cond)} → benar`,
          });
          const outcome = execBlock(stmt.body);
          if (outcome.returned) return outcome;
        }
      }

      case "for": {
        const fromVal = evalExpr(stmt.from);
        const toVal = evalExpr(stmt.to);
        if (
          typeof fromVal !== "number" ||
          !Number.isFinite(fromVal) ||
          typeof toVal !== "number" ||
          !Number.isFinite(toVal)
        ) {
          throw new RuntimeError("Batas perulangan 'untuk' harus berupa angka.");
        }
        const delta = fromVal <= toVal ? 1 : -1;
        for (let cur = fromVal; delta > 0 ? cur <= toVal : cur >= toVal; cur += delta) {
          tick();
          vars[stmt.variable] = cur;
          record({
            blockId: stmt.id,
            kind: "test",
            branch: 0,
            detail: `${stmt.variable} = ${cur} (${fromVal}..${toVal})`,
          });
          const outcome = execBlock(stmt.body);
          if (outcome.returned) return outcome;
        }
        tick();
        record({
          blockId: stmt.id,
          kind: "test",
          branch: "none",
          detail: `perulangan ${stmt.variable} selesai`,
        });
        return CONTINUE;
      }

      case "foreach": {
        const listVal = evalExpr(stmt.list);
        if (!Array.isArray(listVal)) {
          throw new RuntimeError("Blok 'untuk setiap' memerlukan daftar.");
        }
        for (let i = 0; i < listVal.length; i++) {
          tick();
          vars[stmt.variable] = listVal[i];
          record({
            blockId: stmt.id,
            kind: "test",
            branch: 0,
            detail: `${stmt.variable} = ${formatValue(listVal[i])}`,
          });
          const outcome = execBlock(stmt.body);
          if (outcome.returned) return outcome;
        }
        tick();
        record({
          blockId: stmt.id,
          kind: "test",
          branch: "none",
          detail: `perulangan ${stmt.variable} selesai`,
        });
        return CONTINUE;
      }
    }
  };

  try {
    const outcome = execBlock(program.body);
    return {
      result: outcome.returned ? outcome.value : undefined,
      returned: outcome.returned,
      error: null,
      steps,
      output,
    };
  } catch (err) {
    const message = err instanceof RuntimeError ? err.message : "Terjadi kesalahan saat menjalankan program.";
    return {
      result: undefined,
      returned: false,
      error: message,
      steps,
      output,
    };
  }
}

/** Runs a Program against all grading test cases without recording animation steps. */
export function gradeProgram(
  program: Program,
  tests: GradeTest[],
  options?: GradeOptions,
): GradeTestResult[] {
  return tests.map((test, index) => {
    const run = runProgram(program, test.args, {
      maxSteps: options?.maxSteps,
      recordSteps: false,
    });
    if (run.error !== null) {
      return { index, pass: false, got: run.error, error: run.error };
    }
    const got = canonical(run.result);
    const pass = run.returned && got === canonical(test.expected);
    return { index, pass, got, error: null };
  });
}
