import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOOLBOX,
  blankChallenge,
  gradeBlockWorkspace,
  modesOf,
  problemIssues,
  readChallenge,
  type Challenge,
  type CodeTask,
} from "../../src/lib/block-puzzle.js";

/** Builds a minimal Blockly workspace JSON for testing `fn(params)` returning an arithmetic expression. */
function makeWorkspace(fn: string, params: string[], body?: { op: "ADD" | "SUB" | "MUL"; a: string; b: number | string } | "empty-return") {
  const vars = params.map((name) => ({ id: `var_${name}`, name }));
  const expr = (v: number | string, id: string) =>
    typeof v === "number" ? { type: "nc_number", id, fields: { NUM: v } } : { type: "nc_get", id, fields: { VAR: { id: `var_${v}` } } };
  const retBlock =
    body === "empty-return"
      ? { type: "nc_return", id: "ret_1", inputs: {} }
      : body
        ? {
            type: "nc_return",
            id: "ret_1",
            inputs: {
              VALUE: {
                block: {
                  type: "nc_arith",
                  id: "arith_1",
                  fields: { OP: body.op },
                  inputs: { A: { block: expr(body.a, "a_1") }, B: { block: expr(body.b, "b_1") } },
                },
              },
            },
          }
        : undefined;

  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "nc_function",
          id: "fn_1",
          extraState: { fn, params },
          inputs: retBlock ? { BODY: { block: retBlock } } : {},
        },
      ],
    },
    variables: vars,
  };
}

const DOUBLE_TASK: CodeTask = {
  fn: "ganda",
  params: ["n"],
  starter: "function ganda(n) {\n}\n",
  reference: "function ganda(n) { return n * 2; }",
  tests: [
    { args: [2], expected: 4, example: true },
    { args: [5], expected: 10, example: true },
    { args: [7], expected: 14, example: false },
  ],
};

const VALID_CHALLENGE: Challenge = {
  ...blankChallenge(),
  prompt: "Buat fungsi ganda(n).",
  allowCode: true,
  blockKey: makeWorkspace("ganda", ["n"], { op: "MUL", a: "n", b: 2 }),
  code: DOUBLE_TASK,
};

describe("readChallenge and readCodeTask", () => {
  it("defaults examples and toolbox for legacy rows", () => {
    const legacy = {
      prompt: "Hitung luas.",
      hint: "p * l",
      ordered: true,
      blocks: [{ id: "b1", kind: "event", text: "mulai" }],
      solution: [{ block: "b1" }],
      code: {
        fn: "luas",
        params: ["p", "l"],
        starter: "",
        reference: "function luas(p, l) { return p * l; }",
        tests: [
          { args: [2, 3], expected: 6 },
          { args: [4, 5], expected: 20 },
          { args: [1, 9], expected: 9 },
        ],
      },
    };
    const parsed = readChallenge(legacy);
    expect(parsed.toolbox).toEqual(DEFAULT_TOOLBOX);
    expect(parsed.blockKey).toBeNull();
    expect(parsed.allowCode).toBe(true);
    expect(parsed.code?.tests).toEqual([
      { args: [2, 3], expected: 6, example: true },
      { args: [4, 5], expected: 20, example: true },
      { args: [1, 9], expected: 9, example: false },
    ]);
    expect(parsed.solution).toEqual([{ block: "b1" }]);

    // Legacy row with a single test marks that 1 test as example
    const single = readChallenge({ code: { fn: "f", params: [], tests: [{ args: [], expected: 1 }] } });
    expect(single.code?.tests).toEqual([{ args: [], expected: 1, example: true }]);

    // Legacy row with code: null defaults allowCode to false
    expect(readChallenge({ prompt: "x" }).allowCode).toBe(false);
  });

  it("filters and dedupes toolbox groups, keeps object blockKey, and drops malformed JSON", () => {
    const challenge = readChallenge({
      prompt: 5,
      toolbox: ["variabel", "teks", "variabel", "tidak_ada", 42],
      blockKey: ["not-an-object"],
      allowCode: false,
      blocks: [{ id: "x", text: "a", kind: "nope" }, { id: "y", text: "b", kind: "action" }],
      code: { fn: "1bad" },
    });
    expect(challenge.prompt).toBe(blankChallenge().prompt);
    expect(challenge.toolbox).toEqual(["variabel", "teks"]);
    expect(challenge.blockKey).toBeNull();
    expect(challenge.allowCode).toBe(false);
    expect(challenge.blocks).toEqual([{ id: "y", text: "b", kind: "action" }]);
    expect(challenge.code).toBeNull();

    // Explicit empty toolbox stays empty
    expect(readChallenge({ toolbox: [] }).toolbox).toEqual([]);
  });

  it("reads a 4-stage legacy array draft using its last stage", () => {
    const old = [{}, {}, {}, { prompt: "Susun.", hint: "h", code: null }];
    const parsed = readChallenge(old);
    expect(parsed.prompt).toBe("Susun.");
    expect(parsed.hint).toBe("h");
    expect(parsed.toolbox).toEqual(DEFAULT_TOOLBOX);
    expect(parsed.allowCode).toBe(false);
  });
});

describe("modesOf and problemIssues", () => {
  it("computes available modes from code tests and allowCode", () => {
    expect(modesOf(blankChallenge())).toEqual({ blocks: false, code: false });
    expect(modesOf({ ...VALID_CHALLENGE, allowCode: false })).toEqual({ blocks: true, code: false });
    expect(modesOf(VALID_CHALLENGE)).toEqual({ blocks: true, code: true });
    expect(modesOf({ ...VALID_CHALLENGE, code: { ...DOUBLE_TASK, tests: [] } })).toEqual({ blocks: false, code: true });
  });

  it("reports story, prompt, function, tests, examples, and key_failing issues", () => {
    expect(problemIssues({ story: " ", challenge: blankChallenge() })).toEqual([
      { code: "story_missing" },
      { code: "function_missing" },
    ]);

    expect(problemIssues({ story: "x", challenge: { ...blankChallenge(), prompt: "  " } })).toEqual([
      { code: "prompt_missing" },
      { code: "function_missing" },
    ]);

    expect(
      problemIssues({
        story: "x",
        challenge: { ...VALID_CHALLENGE, blockKey: null, code: { ...DOUBLE_TASK, tests: [{ args: [2], expected: 4, example: true }] } },
      }),
    ).toEqual([{ code: "tests_missing" }]);

    // Need >= 1 example and >= 1 hidden
    expect(
      problemIssues({
        story: "x",
        challenge: {
          ...VALID_CHALLENGE,
          blockKey: null,
          code: { ...DOUBLE_TASK, tests: DOUBLE_TASK.tests.map((t) => ({ ...t, example: true })) },
        },
      }),
    ).toEqual([{ code: "examples_missing" }]);

    expect(
      problemIssues({
        story: "x",
        challenge: {
          ...VALID_CHALLENGE,
          blockKey: null,
          code: { ...DOUBLE_TASK, tests: DOUBLE_TASK.tests.map((t) => ({ ...t, example: false })) },
        },
      }),
    ).toEqual([{ code: "examples_missing" }]);

    // Wrong blockKey triggers key_failing
    const wrongKey = makeWorkspace("ganda", ["n"], { op: "ADD", a: "n", b: 2 });
    expect(problemIssues({ story: "x", challenge: { ...VALID_CHALLENGE, blockKey: wrongKey } })).toEqual([{ code: "key_failing" }]);

    // Unparseable blockKey triggers key_failing
    expect(problemIssues({ story: "x", challenge: { ...VALID_CHALLENGE, blockKey: { blocks: { blocks: [] } } } })).toEqual([
      { code: "key_failing" },
    ]);

    // Valid challenge with passing blockKey (or null blockKey) has no issues
    expect(problemIssues({ story: "x", challenge: VALID_CHALLENGE })).toEqual([]);
    expect(problemIssues({ story: "x", challenge: { ...VALID_CHALLENGE, blockKey: null } })).toEqual([]);
  });
});

describe("gradeBlockWorkspace", () => {
  it("grades a passing workspace across example and hidden tests", () => {
    const ws = makeWorkspace("ganda", ["n"], { op: "MUL", a: "n", b: 2 });
    expect(gradeBlockWorkspace(ws, DOUBLE_TASK)).toEqual({
      solved: true,
      errors: [],
      examples: [
        { args: [2], expected: 4, got: "4", pass: true, error: null },
        { args: [5], expected: 10, got: "10", pass: true, error: null },
      ],
      hidden: { passed: 1, total: 1 },
    });
  });

  it("returns example results and hidden counts on wrong output", () => {
    const ws = makeWorkspace("ganda", ["n"], { op: "ADD", a: "n", b: 2 });
    expect(gradeBlockWorkspace(ws, DOUBLE_TASK)).toEqual({
      solved: false,
      errors: [],
      examples: [
        { args: [2], expected: 4, got: "4", pass: true, error: null },
        { args: [5], expected: 10, got: "7", pass: false, error: null },
      ],
      hidden: { passed: 0, total: 1 },
    });
  });

  it("returns parse errors and function/parameter mismatch errors", () => {
    const broken = makeWorkspace("ganda", ["n"], "empty-return");
    const parseRes = gradeBlockWorkspace(broken, DOUBLE_TASK);
    expect(parseRes.solved).toBe(false);
    expect(parseRes.errors.length).toBeGreaterThan(0);
    expect(parseRes.examples).toEqual([]);
    expect(parseRes.hidden).toEqual({ passed: 0, total: 1 });

    const wrongFn = makeWorkspace("lain", ["n"], { op: "MUL", a: "n", b: 2 });
    expect(gradeBlockWorkspace(wrongFn, DOUBLE_TASK)).toEqual({
      solved: false,
      errors: ["Nama fungsi atau parameter tidak sesuai soal."],
      examples: [],
      hidden: { passed: 0, total: 1 },
    });

    const wrongParams = makeWorkspace("ganda", ["x"], { op: "MUL", a: "x", b: 2 });
    expect(gradeBlockWorkspace(wrongParams, DOUBLE_TASK).errors).toEqual(["Nama fungsi atau parameter tidak sesuai soal."]);
  });
});
