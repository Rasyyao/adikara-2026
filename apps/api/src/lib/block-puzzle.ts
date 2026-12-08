/**
 * Problem-solving challenges. A problem is a short story and ONE challenge solved by building a function with Blockly
 * blocks (and optionally JavaScript when `allowCode` is enabled). Answers are graded server-side against input → output
 * test cases (`example: true` cases are shown to students with values; `example: false` cases are hidden and only report
 * pass counts).
 *
 * Legacy fields (`ordered`, `blocks`, `solution`) remain readable for old stored rows, unused by grading.
 */

import {
  TOOLBOX_GROUPS,
  gradeProgram,
  parseWorkspace,
  type Program,
  type ToolboxGroup,
  type Value,
} from "./block-program/index.js";

/** event: hat block that starts a script · action: one step · loop/if: C-blocks that hold other blocks · part: a sub-problem · info: a fact from the story. */
export const BLOCK_KINDS = ["event", "action", "loop", "if", "part", "info"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];
export const CONTAINER_KINDS: ReadonlySet<BlockKind> = new Set(["loop", "if"]);

export const DEFAULT_TOOLBOX: ToolboxGroup[] = ["variabel", "matematika", "logika", "jika", "ulangi"];

export const LIMITS = {
  blocks: 40,
  text: 120,
  prompt: 500,
  depth: 4,
  story: 4000,
  title: 120,
  code: 8000,
  tests: 20,
  /** Characters of one test's arguments or expected value, as JSON. */
  testJson: 2000,
  params: 6,
  /** Characters of a Blockly workspace JSON (student submission or teacher blockKey). */
  workspaceJson: 200_000,
} as const;

export interface PuzzleBlock {
  id: string;
  text: string;
  kind: BlockKind;
}

export interface PuzzleNode {
  block: string;
  /** Only loop and if blocks hold children. */
  children?: PuzzleNode[];
}

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface CodeTest {
  /** The arguments the function is called with. */
  args: Json[];
  expected: Json;
  /** Whether students see this test's inputs and expected output (vs hidden pass count only). */
  example: boolean;
}

export interface CodeTask {
  /** Name of the function the student builds/writes, e.g. "hitungLangkah". */
  fn: string;
  params: string[];
  /** What the student's JavaScript editor starts with (when allowCode is true). */
  starter: string;
  /** The teacher's JavaScript solution; it must pass the tests. Never sent to students. */
  reference: string;
  tests: CodeTest[];
}

export interface Challenge {
  /** What the student is asked to do. */
  prompt: string;
  /** Shown on request. */
  hint: string;
  /** Toggleable Blockly toolbox categories offered to students. */
  toolbox: ToolboxGroup[];
  /** Teacher's answer key as Blockly workspace JSON, optional. Never sent to students. */
  blockKey: unknown | null;
  /** Whether the JavaScript tab is offered to students. */
  allowCode: boolean;
  /** Legacy fields kept readable for old rows, unused by grading. */
  ordered: boolean;
  blocks: PuzzleBlock[];
  solution: PuzzleNode[];
  /** Function signature, tests, and optional JS starter/reference. */
  code: CodeTask | null;
}

export type IssueCode =
  | "story_missing"
  | "prompt_missing"
  | "function_missing"
  | "tests_missing"
  | "examples_missing"
  | "key_failing";

export interface Issue {
  code: IssueCode;
}

export interface BlockCheckExample {
  args: Json[];
  expected: Json;
  got: string;
  pass: boolean;
  error: string | null;
}

export interface BlockCheckResult {
  solved: boolean;
  errors: string[];
  examples: BlockCheckExample[];
  hidden: { passed: number; total: number };
}

export const DEFAULT_PROMPT = "Buat fungsi yang menghasilkan keluaran yang benar untuk setiap masukan.";

export function blankChallenge(): Challenge {
  return {
    prompt: DEFAULT_PROMPT,
    hint: "",
    toolbox: [...DEFAULT_TOOLBOX],
    blockKey: null,
    allowCode: false,
    ordered: true,
    blocks: [],
    solution: [],
    code: null,
  };
}

export const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]{0,39}$/;

/** A function with the task's name and parameters and an empty body, for a fresh JavaScript task. */
export function starterFor(fn: string, params: string[]): string {
  return `function ${fn}(${params.join(", ")}) {\n  // tulis kodemu di sini\n  \n}\n`;
}

/** Which ways of solving a problem offers. */
export function modesOf(challenge: Challenge): { blocks: boolean; code: boolean } {
  return {
    blocks: challenge.code !== null && challenge.code.tests.length > 0,
    code: challenge.allowCode && challenge.code !== null,
  };
}

/** Whether a parsed Blockly program's function name and parameter list match the task exactly. */
export function programMatchesTask(program: Program, task: Pick<CodeTask, "fn" | "params">): boolean {
  return (
    program.fn === task.fn &&
    program.params.length === task.params.length &&
    program.params.every((p, i) => p === task.params[i])
  );
}

/** Parses and grades a Blockly workspace JSON against a problem's test cases. */
export function gradeBlockWorkspace(workspace: unknown, task: CodeTask): BlockCheckResult {
  const hiddenTotal = task.tests.filter((t) => !t.example).length;
  const parsed = parseWorkspace(workspace);
  if (parsed.errors.length > 0 || !parsed.program) {
    return {
      solved: false,
      errors: parsed.errors.length > 0 ? parsed.errors : ["Format workspace tidak valid."],
      examples: [],
      hidden: { passed: 0, total: hiddenTotal },
    };
  }
  if (!programMatchesTask(parsed.program, task)) {
    return {
      solved: false,
      errors: ["Nama fungsi atau parameter tidak sesuai soal."],
      examples: [],
      hidden: { passed: 0, total: hiddenTotal },
    };
  }
  const results = gradeProgram(
    parsed.program,
    task.tests.map((t) => ({ args: t.args as Value[], expected: t.expected })),
  );
  const examples: BlockCheckExample[] = [];
  let hiddenPassed = 0;
  for (let i = 0; i < task.tests.length; i++) {
    const test = task.tests[i];
    const res = results[i];
    if (test.example) {
      examples.push({
        args: test.args,
        expected: test.expected,
        got: res.got,
        pass: res.pass,
        error: res.error,
      });
    } else if (res.pass) {
      hiddenPassed += 1;
    }
  }
  const solved = task.tests.length > 0 && results.every((r) => r.pass);
  return {
    solved,
    errors: [],
    examples,
    hidden: { passed: hiddenPassed, total: hiddenTotal },
  };
}

/** What still keeps a draft from being given to students. */
export function problemIssues(problem: { story: string; challenge: Challenge }): Issue[] {
  const { challenge } = problem;
  const { code } = challenge;
  const issues: Issue[] = [];
  if (!problem.story.trim()) issues.push({ code: "story_missing" });
  if (!challenge.prompt.trim()) issues.push({ code: "prompt_missing" });
  if (!code || !code.fn) {
    issues.push({ code: "function_missing" });
  } else if (code.tests.length < 2) {
    issues.push({ code: "tests_missing" });
  } else {
    const hasExample = code.tests.some((t) => t.example);
    const hasHidden = code.tests.some((t) => !t.example);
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

/**
 * Reads an arrangement against the blocks of a challenge. Kept for legacy stored rows.
 */
export function readArrangement(raw: unknown, blocks: PuzzleBlock[]): { nodes: PuzzleNode[] } | { error: string } {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const seen = new Set<string>();
  let error: string | null = null;
  const walk = (value: unknown, depth: number): PuzzleNode[] => {
    if (!Array.isArray(value)) {
      error ??= "must be a list of { block, children? }";
      return [];
    }
    if (depth > LIMITS.depth) {
      error ??= `nests deeper than ${LIMITS.depth} levels`;
      return [];
    }
    return value.flatMap((item): PuzzleNode[] => {
      const node = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
      const block = typeof node.block === "string" ? byId.get(node.block) : undefined;
      if (!block) {
        error ??= "uses a block that is not in this problem";
        return [];
      }
      if (seen.has(block.id)) {
        error ??= `uses block ${block.id} more than once`;
        return [];
      }
      seen.add(block.id);
      if (node.children === undefined || node.children === null) return [{ block: block.id }];
      if (!CONTAINER_KINDS.has(block.kind)) {
        error ??= `block ${block.id} cannot hold other blocks`;
        return [];
      }
      return [{ block: block.id, children: walk(node.children, depth + 1) }];
    });
  };
  const nodes = walk(raw, 1);
  return error ? { error } : { nodes };
}

const isJson = (value: unknown, depth = 0): value is Json => {
  if (depth > 8) return false;
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v) => isJson(v, depth + 1));
  if (typeof value === "object") return Object.values(value as object).every((v) => isJson(v, depth + 1));
  return false;
};

/** A code task as stored or sent; null when it is not a valid one. */
export function readCodeTask(raw: unknown): CodeTask | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.fn !== "string" || !IDENTIFIER.test(c.fn)) return null;
  const params = (Array.isArray(c.params) ? c.params : []).filter((p): p is string => typeof p === "string" && IDENTIFIER.test(p)).slice(0, LIMITS.params);
  let hasExampleField = false;
  const rawTests = (Array.isArray(c.tests) ? c.tests : []).flatMap((t): CodeTest[] => {
    const r = typeof t === "object" && t !== null ? (t as Record<string, unknown>) : {};
    if (!Array.isArray(r.args) || !isJson(r.args) || !("expected" in r) || !isJson(r.expected)) return [];
    if (typeof r.example === "boolean") hasExampleField = true;
    return [{ args: r.args as Json[], expected: r.expected as Json, example: r.example === true }];
  });
  const tests = rawTests.slice(0, LIMITS.tests);
  // Old rows predate `example`; mark the first min(2, tests.length) as examples so they stay valid.
  if (!hasExampleField && tests.length > 0) {
    const limit = Math.min(2, tests.length);
    for (let i = 0; i < limit; i++) {
      tests[i] = { ...tests[i], example: true };
    }
  }
  return {
    fn: c.fn,
    params,
    starter: typeof c.starter === "string" ? c.starter : starterFor(c.fn, params),
    reference: typeof c.reference === "string" ? c.reference : "",
    tests,
  };
}

function readBlocks(raw: unknown): PuzzleBlock[] {
  const ids = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((b): PuzzleBlock[] => {
    const r = typeof b === "object" && b !== null ? (b as Record<string, unknown>) : {};
    if (typeof r.id !== "string" || ids.has(r.id) || typeof r.text !== "string" || !BLOCK_KINDS.includes(r.kind as BlockKind)) return [];
    ids.add(r.id);
    return [{ id: r.id, text: r.text, kind: r.kind as BlockKind }];
  });
}

const TOOLBOX_SET: ReadonlySet<string> = new Set(TOOLBOX_GROUPS);

function readToolbox(raw: unknown): ToolboxGroup[] {
  if (!Array.isArray(raw)) return [...DEFAULT_TOOLBOX];
  const seen = new Set<ToolboxGroup>();
  const result: ToolboxGroup[] = [];
  for (const item of raw) {
    if (typeof item === "string" && TOOLBOX_SET.has(item) && !seen.has(item as ToolboxGroup)) {
      seen.add(item as ToolboxGroup);
      result.push(item as ToolboxGroup);
    }
  }
  return result;
}

/**
 * The challenge as stored. Anything malformed in the JSON is dropped rather than trusted, so a bad row cannot break a
 * page. Problems drafted before the single challenge held four pillar stages: their last one (algoritma, the whole
 * program) becomes the challenge.
 */
export function readChallenge(raw: unknown): Challenge {
  const blank = blankChallenge();
  let source: unknown = raw;
  if (Array.isArray(raw)) source = raw[3] ?? raw[raw.length - 1];
  if (typeof source !== "object" || source === null || Array.isArray(source)) return blank;
  const s = source as Record<string, unknown>;
  const blocks = readBlocks(s.blocks);
  const solution = readArrangement(s.solution ?? [], blocks);
  const code = readCodeTask(s.code);
  const blockKey = typeof s.blockKey === "object" && s.blockKey !== null && !Array.isArray(s.blockKey) ? s.blockKey : null;
  const allowCode = typeof s.allowCode === "boolean" ? s.allowCode : code !== null;
  return {
    prompt: typeof s.prompt === "string" ? s.prompt : blank.prompt,
    hint: typeof s.hint === "string" ? s.hint : "",
    toolbox: readToolbox(s.toolbox),
    blockKey,
    allowCode,
    ordered: typeof s.ordered === "boolean" ? s.ordered : blank.ordered,
    blocks,
    solution: "nodes" in solution ? solution.nodes : [],
    code,
  };
}
