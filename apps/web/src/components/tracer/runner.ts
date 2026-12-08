"use client";

import { prepare, withInput, type InputLiteral, type Prepared, type TracePoint } from "./instrument";

export interface ExecutionStep {
  index: number;
  pointKey: string;
  point: TracePoint;
  nodeId: string | null;
  code: string;
  line: number;
  endLine: number;
  vars: Record<string, string>;
  prevVars: Record<string, string>;
  changedVars: string[];
  output: string;
  outputDelta: string | null;
  conditionResult?: boolean;
  explanation: string;
}

export interface ExecutionResult {
  steps: ExecutionStep[];
  logs: string[];
  totalOutput: string;
  error: string | null;
  inputs: InputLiteral[];
  prepared: Prepared;
  sourceCode: string;
}

/** Formats any JavaScript value into a clear, student-friendly string representation. */
export function formatValue(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "string") return `"${v}"`;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    return `[${v.map((item) => formatValue(item)).join(", ")}]`;
  }
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return "[Objek]";
    }
  }
  if (typeof v === "function") return `[Fungsi ${v.name || "anonim"}]`;
  return String(v);
}

/** Generates a student-friendly explanation of what the computer is doing at this step. */
function explainStep(
  point: TracePoint,
  vars: Record<string, string>,
  changedVars: string[],
  conditionResult?: boolean,
  outputDelta?: string | null,
): string {
  switch (point.kind) {
    case "start":
      return "Program mulai dijalankan dari baris pertama.";
    case "end":
      return "Program telah selesai dieksekusi seluruhnya.";
    case "init":
      return `Inisialisasi perulangan: ${point.code}. Nilai awal ditetapkan.`;
    case "test":
      if (conditionResult !== undefined) {
        return conditionResult
          ? `Kondisi (${point.code}) terpenuhi (BENAR/TRUE). Alur lanjut ke dalam blok.`
          : `Kondisi (${point.code}) tidak terpenuhi (SALAH/FALSE). Alur melompat keluar dari blok.`;
      }
      return `Memeriksa kondisi: ${point.code}.`;
    case "update":
      return `Mengubah variabel penghitung: ${point.code}.`;
    case "stmt":
      if (outputDelta) {
        return `Mencetak output ke konsol/layar: ${outputDelta}`;
      }
      if (changedVars.length > 0) {
        const changes = changedVars.map((name) => `${name} = ${vars[name] ?? ""}`).join(", ");
        return `Menjalankan: ${point.code}. Nilai baru: ${changes}.`;
      }
      return `Menjalankan perintah: ${point.code}.`;
    case "return":
      return `Mengembalikan nilai (return): ${point.code}.`;
    case "item":
      return `Mengambil elemen berikutnya: ${point.code}.`;
    default:
      return `Menjalankan: ${point.code}`;
  }
}

/** Normalizes multi-language or C#/Python syntax into clean executable JavaScript. */
export function normalizeSourceCode(source: string): string {
  let s = source;
  // Unwrap class / Main wrappers
  s = s.replace(/class\s+\w+\s*\{/g, "// class");
  s = s.replace(/(?:public\s+|private\s+|static\s+)*void\s+Main\s*\([^)]*\)\s*\{/g, "// Main()");

  // C# / Java print statements
  s = s.replace(/Console\.WriteLine\s*\((.*?)\);?/g, "console.log($1);");
  s = s.replace(/Console\.Write\s*\((.*?)\);?/g, "console.log($1);");
  s = s.replace(/System\.out\.println?\s*\((.*?)\);?/g, "console.log($1);");

  // C# string interpolation
  s = s.replace(/\$"([^"]*)"/g, (match, content) => {
    return "`" + content.replace(/\{([^}]+)\}/g, "${$1}") + "`";
  });

  // C# ReadLine
  s = s.replace(/Console\.ReadLine\s*\(\);?/g, '"Budi";');

  // C# types e.g. "string nama = ..." or "int umur = ..."
  s = s.replace(/\b(?:string|int|float|double|bool|char)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g, "let $1");

  // Python booleans & None
  s = s.replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false").replace(/\bNone\b/g, "null");

  // Python print
  s = s.replace(/\bprint\s*\((.*?)\)/g, "console.log($1)");

  return s;
}

/** Fallback step generator for code in other languages or pseudocode that cannot be parsed by Acorn AST. */
function createFallbackExecution(
  source: string,
  options?: {
    customInputs?: Record<string, string>;
    maxSteps?: number;
  },
): ExecutionResult {
  const lines = source.split("\n");
  const steps: ExecutionStep[] = [];
  const logs: string[] = [];
  let totalOutput = "";
  let lastOutputLen = 0;
  let previousVars: Record<string, string> = {};
  const currentVars: Record<string, string> = {};
  const inputs: InputLiteral[] = [];

  // Detect simple literals to customize
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = /(?:let|var|const|\bint|\bstring|\bfloat)?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*([0-9]+|"[\s\S]*?"|'[\s\S]*?')/.exec(line);
    if (match && !inputs.some((inp) => inp.name === match[1])) {
      inputs.push({
        name: match[1],
        raw: match[2],
        start: 0,
        end: 0,
        line: i + 1,
      });
    }
  }

  // Apply custom inputs if any
  if (options?.customInputs) {
    for (const [name, val] of Object.entries(options.customInputs)) {
      currentVars[name] = val;
    }
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
      continue;
    }

    const lineNum = idx + 1;
    const changedVars: string[] = [];

    // Check assignment
    const assign = /(?:let|var|const|\bint|\bstring|\bfloat)?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(.*)/.exec(trimmed);
    if (assign) {
      const varName = assign[1];
      let rhs = assign[2].replace(/;\s*$/, "").trim();
      if (options?.customInputs && options.customInputs[varName] !== undefined) {
        rhs = options.customInputs[varName];
      }
      currentVars[varName] = rhs;
      changedVars.push(varName);
    }

    // Check print
    const print = /(?:console\.log|print|Console\.WriteLine|tampilkan|cetak)\s*\(?\s*(.*?)\)?(?:;|$)/i.exec(trimmed);
    if (print && print[1]) {
      let printed = print[1].replace(/^["']|["']$/g, "").trim();
      if (currentVars[printed] !== undefined) {
        printed = currentVars[printed];
      }
      logs.push(printed);
      totalOutput = totalOutput ? `${totalOutput}\n${printed}` : printed;
    }

    let outputDelta: string | null = null;
    if (totalOutput.length > lastOutputLen) {
      outputDelta = totalOutput.slice(lastOutputLen);
      lastOutputLen = totalOutput.length;
    }

    const explanation = assign
      ? `Mengisi variabel ${assign[1]} dengan nilai ${currentVars[assign[1]]}.`
      : print
        ? `Mencetak output ke layar konsol: ${outputDelta ?? ""}`
        : `Menjalankan instruksi: ${trimmed}`;

    const dummyPoint: TracePoint = {
      key: `fallback_${idx}`,
      start: 0,
      end: trimmed.length,
      line: lineNum,
      endLine: lineNum,
      code: trimmed,
      kind: "stmt",
      node: `L${lineNum}`,
      fn: null,
    };

    steps.push({
      index: steps.length,
      pointKey: dummyPoint.key,
      point: dummyPoint,
      nodeId: `L${lineNum}`,
      code: trimmed,
      line: lineNum,
      endLine: lineNum,
      vars: { ...currentVars },
      prevVars: { ...previousVars },
      changedVars,
      output: totalOutput,
      outputDelta,
      explanation,
    });

    previousVars = { ...currentVars };
  }

  return {
    steps,
    logs,
    totalOutput,
    error: null,
    inputs,
    prepared: {
      code: source,
      points: {},
      flows: [],
      inputs,
      usesPrompt: false,
    },
    sourceCode: source,
  };
}

/**
 * Executes the instrumented code in a safe sandbox with step bounds and captures the full execution trace.
 */
export function executeCode(
  source: string,
  options?: {
    customInputs?: Record<string, string>;
    maxSteps?: number;
    promptAnswers?: string[];
  },
): ExecutionResult {
  const maxSteps = options?.maxSteps ?? 500;
  let currentSource = normalizeSourceCode(source);

  // 1. Prepare and parse initial AST
  let prep: Prepared;
  try {
    prep = prepare(currentSource);
  } catch (_err: any) {
    // If Acorn AST parsing fails, fallback gracefully to line-by-line simulation!
    const fallback = createFallbackExecution(source, options);
    if (fallback.steps.length > 0) {
      return fallback;
    }
    return {
      steps: [],
      logs: [],
      totalOutput: "",
      error: "Kode program belum dapat diurai.",
      inputs: [],
      prepared: { code: "", points: {}, flows: [], inputs: [], usesPrompt: false },
      sourceCode: source,
    };
  }

  // 2. Apply any custom input replacements (e.g. changing `let n = 5` to `let n = 3`)
  if (options?.customInputs) {
    for (const input of prep.inputs) {
      if (options.customInputs[input.name] !== undefined) {
        const newVal = options.customInputs[input.name];
        currentSource = withInput(currentSource, input, newVal);
      }
    }
    // Re-prepare with updated input literals
    try {
      prep = prepare(currentSource);
    } catch (err: any) {
      return {
        steps: [],
        logs: [],
        totalOutput: "",
        error: `Input tidak valid: ${err.message}`,
        inputs: prep.inputs,
        prepared: prep,
        sourceCode: currentSource,
      };
    }
  }

  const steps: ExecutionStep[] = [];
  const logs: string[] = [];
  let totalOutput = "";
  let lastOutputLen = 0;
  let previousVars: Record<string, string> = {};
  let executionError: string | null = null;

  // Custom prompt queue
  const promptQueue = [...(options?.promptAnswers ?? [])];

  const fakeConsole = {
    log: (...args: unknown[]) => {
      const line = args.map((a) => (typeof a === "string" ? a : formatValue(a))).join(" ");
      logs.push(line);
      totalOutput = totalOutput ? `${totalOutput}\n${line}` : line;
    },
    info: (...args: unknown[]) => fakeConsole.log(...args),
    warn: (...args: unknown[]) => fakeConsole.log(...args),
    error: (...args: unknown[]) => fakeConsole.log(...args),
  };

  const fakePrompt = (msg?: string): string => {
    if (promptQueue.length > 0) return promptQueue.shift()!;
    return "0";
  };

  // Safe getter for variable snapshots
  const __g = (getter: () => unknown) => {
    try {
      return getter();
    } catch {
      return undefined;
    }
  };

  // State object
  const __s = {
    d: 0,
    count: 0,
  };

  // Step tracer hook
  const recordStep = (key: string, snapFn: () => Record<string, unknown>, condResult?: boolean) => {
    __s.count++;
    if (__s.count > maxSteps) {
      throw new Error(
        `Perulangan melebihi batas (${maxSteps} langkah). Program dihentikan untuk mencegah browser membeku. Periksa kondisi perulangan Anda.`,
      );
    }

    const point = prep.points[key];
    if (!point) return;

    // Snapshot variables
    const rawSnap = snapFn();
    const formattedVars: Record<string, string> = {};
    const changedVars: string[] = [];

    for (const [name, val] of Object.entries(rawSnap)) {
      if (val !== undefined) {
        const strVal = formatValue(val);
        formattedVars[name] = strVal;
        if (previousVars[name] !== undefined && previousVars[name] !== strVal) {
          changedVars.push(name);
        } else if (previousVars[name] === undefined) {
          changedVars.push(name);
        }
      }
    }

    // Check if new console output was printed in this step
    let outputDelta: string | null = null;
    if (totalOutput.length > lastOutputLen) {
      outputDelta = totalOutput.slice(lastOutputLen);
      lastOutputLen = totalOutput.length;
    }

    const stepIndex = steps.length;
    const explanation = explainStep(point, formattedVars, changedVars, condResult, outputDelta);

    steps.push({
      index: stepIndex,
      pointKey: key,
      point,
      nodeId: point.node,
      code: point.code,
      line: point.line,
      endLine: point.endLine,
      vars: { ...formattedVars },
      prevVars: { ...previousVars },
      changedVars,
      output: totalOutput,
      outputDelta,
      conditionResult: condResult,
      explanation,
    });

    previousVars = { ...formattedVars };
  };

  const __t = (key: string, snapFn: () => Record<string, unknown>) => {
    recordStep(key, snapFn);
  };

  const __c = (key: string, condVal: unknown, snapFn: () => Record<string, unknown>) => {
    const boolVal = Boolean(condVal);
    recordStep(key, snapFn, boolVal);
    return condVal;
  };

  // Sandbox execution
  try {
    const fn = new Function(
      "__t",
      "__c",
      "__g",
      "__s",
      "console",
      "prompt",
      `"use strict";\n${prep.code}`,
    );
    fn(__t, __c, __g, __s, fakeConsole, fakePrompt);
  } catch (err: any) {
    executionError = err?.message || String(err);
  }

  return {
    steps,
    logs,
    totalOutput,
    error: executionError,
    inputs: prep.inputs,
    prepared: prep,
    sourceCode: currentSource,
  };
}
