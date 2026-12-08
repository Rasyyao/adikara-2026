import * as Blockly from "blockly";
import { beforeAll, describe, expect, it } from "vitest";
import { defineNcBlocks } from "@/components/problems/blockly/define-blocks";
import { asStudentChallenge } from "@/components/problems/student-challenge";
import { solutionFor } from "@/components/problems/solution";
import type { Challenge, Json } from "@/lib/api/types";
import { gradeProgram, parseWorkspace, type Value } from "@/lib/block-program";

beforeAll(() => defineNcBlocks(Blockly));

const challenge = (reference: string, params: string[], tests: [Json[], Json][], blockKey: unknown = null): Challenge => ({
  prompt: "",
  hint: "",
  toolbox: [],
  blockKey,
  allowCode: true,
  code: { fn: "f", params, starter: "", reference, tests: tests.map(([args, expected]) => ({ args, expected })) },
});

/** Types of all blocks in the solution. */
const typesIn = (workspace: unknown) => [...JSON.stringify(workspace).matchAll(/"type":"(nc_\w+)"/g)].map((m) => m[1]);

const CASES: { name: string; code: string; params: string[]; tests: [Json[], Json][]; uses?: string[] }[] = [
  {
    name: "a chain of else-if",
    code: 'function f(nilai) { if (nilai >= 90) { return "A"; } else if (nilai >= 80) { return "B"; } else { return "Tidak Lulus"; } }',
    params: ["nilai"],
    tests: [[[95], "A"], [[85], "B"], [[45], "Tidak Lulus"]],
    uses: ["nc_if"],
  },
  { name: "logic, modulo and a ternary", code: 'const f = (n) => (n % 2 === 0 && !(n < 0) ? "ya" : "tidak");', params: ["n"], tests: [[[4], "ya"], [[3], "tidak"], [[-2], "tidak"]] },
  { name: "a counter nobody reads", code: "function f(a, b) { let s = 0; for (let i = 0; i < a; i++) { s += b; } return s; }", params: ["a", "b"], tests: [[[5, 4], 20], [[0, 9], 0]], uses: ["nc_repeat", "nc_change"] },
  { name: "a counter that is used", code: "function f(n) { let s = 0; for (let i = 1; i <= n; i++) s += i; return s; }", params: ["n"], tests: [[[4], 10]], uses: ["nc_for"] },
  { name: "a counting loop that may not run at all", code: "function f(n) { let s = 0; for (let i = 1; i <= n; i++) s += i; return s; }", params: ["n"], tests: [[[4], 10], [[0], 0]], uses: ["nc_while"] },
  { name: "while", code: "function f(t, h) { let x = 0; let d = 0; while (x < t) { x += h; d++; } return d; }", params: ["t", "h"], tests: [[[10, 3], 4]], uses: ["nc_while"] },
  { name: "lists", code: "function f(xs) { if (xs.length === 2 && xs[0] === 'a') { return [xs[1], -1]; } return []; }", params: ["xs"], tests: [[[["a", "b"]], ["b", -1]], [[["b"]], []]] },
  { name: "for…of and text", code: "function f(xs) { let s = ''; for (const x of xs) { s += `${x}!`; } return 'Hai ' + s; }", params: ["xs"], tests: [[[["a", "b"]], "Hai a!b!"]], uses: ["nc_foreach", "nc_join"] },
  { name: "another parameter name than the problem's", code: "function f(x) { return x * 2; }", params: ["angka"], tests: [[[4], 8]] },
];

describe("a solution built from the JavaScript key", () => {
  for (const c of CASES) {
    it(`covers ${c.name}, and still passes after Blockly has loaded and saved it`, () => {
      const solution = solutionFor(challenge(c.code, c.params, c.tests));
      expect(solution).toMatchObject({ fromCode: true });
      if (c.uses) expect(typesIn(solution.workspace)).toEqual(expect.arrayContaining(c.uses));

      const ws = new Blockly.Workspace();
      Blockly.serialization.workspaces.load(solution.workspace!, ws);
      const { program, errors } = parseWorkspace(JSON.parse(JSON.stringify(Blockly.serialization.workspaces.save(ws))));
      expect(errors).toEqual([]);
      const tests = c.tests.map(([args, expected]) => ({ args: args as Value[], expected }));
      expect(gradeProgram(program!, tests).map((r) => r.pass)).toEqual(tests.map(() => true));
    });
  }

  it("is not offered when a command has no block, when it fails a test, or when there is no key", () => {
    expect(solutionFor(challenge("function f(x) { return Math.floor(x); }", ["x"], [[[1.5], 1]]))).toMatchObject({ workspace: null, reason: expect.stringContaining("Math.floor(x)") });
    expect(solutionFor(challenge("function f(x) { return x + 1; }", ["x"], [[[1], 5]])).workspace).toBeNull();
    expect(solutionFor(challenge("function f(x) { return x +", ["x"], [[[1], 5]])).workspace).toBeNull();
    expect(solutionFor(challenge("", ["x"], [[[1], 5]])).workspace).toBeNull();
    expect(solutionFor({ ...challenge("", [], []), code: null }).workspace).toBeNull();
  });
});

it("the teacher's own block key comes before the JavaScript key", () => {
  const own = solutionFor(challenge("function f(x) { return x; }", ["x"], [[[1], 1]])).workspace;
  expect(solutionFor(challenge("function f(x) { return x * 1; }", ["x"], [[[1], 1]], own))).toEqual({ workspace: own, fromCode: false });
});

it("what students get holds no key", () => {
  const c = challenge("function f(x) { return x * 12345; }", ["x"], [[[1], 12345]], { blocks: "KUNCI" });
  const student = JSON.stringify({ ...asStudentChallenge(c), examples: [] });
  expect(student).not.toContain("KUNCI");
  expect(student).not.toContain("12345");
});
