import { describe, expect, it } from "vitest";
import {
  BLOCK_GROUPS,
  TOOLBOX_GROUPS,
  canonical,
  describeExpr,
  formatValue,
  gradeProgram,
  parseWorkspace,
  programFlow,
  runProgram,
  type ArithOp,
  type BlocklyBlockJson,
  type BlocklyWorkspaceJson,
  type CompareOp,
  type LogicOp,
  type Program,
} from "../../src/lib/block-program/index.js";

/** Programmatic builder that produces Blockly's JSON workspace shape with deterministic ids. */
function makeBuilder() {
  let seq = 0;
  const nextId = (prefix = "b") => `${prefix}_${++seq}`;
  const vars = new Map<string, string>();

  const varRef = (name: string): { id: string } => {
    let id = vars.get(name);
    if (!id) {
      id = `var_${name}`;
      vars.set(name, id);
    }
    return { id };
  };

  const chain = (stmts: BlocklyBlockJson[]): BlocklyBlockJson | undefined => {
    if (stmts.length === 0) return undefined;
    let head = stmts[stmts.length - 1];
    for (let i = stmts.length - 2; i >= 0; i--) {
      head = { ...stmts[i], next: { block: head } };
    }
    return head;
  };

  const fn = (name: string, params: string[], body: BlocklyBlockJson[]): BlocklyBlockJson => {
    const first = chain(body);
    return {
      type: "nc_function",
      id: nextId("fn"),
      extraState: { fn: name, params },
      inputs: first ? { BODY: { block: first } } : {},
    };
  };

  const ret = (value?: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_return",
    id: nextId("ret"),
    inputs: value ? { VALUE: { block: value } } : {},
  });

  const setVar = (name: string, value: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_set",
    id: nextId("set"),
    fields: { VAR: varRef(name) },
    inputs: { VALUE: { block: value } },
  });

  const changeVar = (name: string, delta: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_change",
    id: nextId("chg"),
    fields: { VAR: varRef(name) },
    inputs: { DELTA: { block: delta } },
  });

  const print = (value: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_print",
    id: nextId("prt"),
    inputs: { VALUE: { block: value } },
  });

  const ifBlock = (
    branches: { cond?: BlocklyBlockJson; body: BlocklyBlockJson[] }[],
    elseBody?: BlocklyBlockJson[],
  ): BlocklyBlockJson => {
    const inputs: Record<string, { block?: BlocklyBlockJson }> = {};
    branches.forEach((branch, i) => {
      if (branch.cond) inputs[`IF${i}`] = { block: branch.cond };
      const first = chain(branch.body);
      if (first) inputs[`DO${i}`] = { block: first };
    });
    if (elseBody !== undefined) {
      const first = chain(elseBody);
      if (first) inputs.ELSE = { block: first };
    }
    return {
      type: "nc_if",
      id: nextId("if"),
      extraState: {
        elseIf: Math.max(0, branches.length - 1),
        hasElse: elseBody !== undefined,
      },
      inputs,
    };
  };

  const repeat = (times: BlocklyBlockJson, body: BlocklyBlockJson[]): BlocklyBlockJson => {
    const first = chain(body);
    return {
      type: "nc_repeat",
      id: nextId("rep"),
      inputs: {
        TIMES: { block: times },
        ...(first ? { DO: { block: first } } : {}),
      },
    };
  };

  const whileLoop = (cond: BlocklyBlockJson, body: BlocklyBlockJson[]): BlocklyBlockJson => {
    const first = chain(body);
    return {
      type: "nc_while",
      id: nextId("whl"),
      inputs: {
        COND: { block: cond },
        ...(first ? { DO: { block: first } } : {}),
      },
    };
  };

  const forLoop = (
    variable: string,
    from: BlocklyBlockJson,
    to: BlocklyBlockJson,
    body: BlocklyBlockJson[],
  ): BlocklyBlockJson => {
    const first = chain(body);
    return {
      type: "nc_for",
      id: nextId("for"),
      fields: { VAR: varRef(variable) },
      inputs: {
        FROM: { block: from },
        TO: { block: to },
        ...(first ? { DO: { block: first } } : {}),
      },
    };
  };

  const foreachLoop = (
    variable: string,
    list: BlocklyBlockJson,
    body: BlocklyBlockJson[],
  ): BlocklyBlockJson => {
    const first = chain(body);
    return {
      type: "nc_foreach",
      id: nextId("each"),
      fields: { VAR: varRef(variable) },
      inputs: {
        LIST: { block: list },
        ...(first ? { DO: { block: first } } : {}),
      },
    };
  };

  const get = (name: string): BlocklyBlockJson => ({
    type: "nc_get",
    id: nextId("get"),
    fields: { VAR: varRef(name) },
  });

  const num = (value: number): BlocklyBlockJson => ({
    type: "nc_number",
    id: nextId("num"),
    fields: { NUM: value },
  });

  const txt = (value: string): BlocklyBlockJson => ({
    type: "nc_text",
    id: nextId("txt"),
    fields: { TEXT: value },
  });

  const bool = (value: boolean): BlocklyBlockJson => ({
    type: "nc_bool",
    id: nextId("bool"),
    fields: { BOOL: value ? "TRUE" : "FALSE" },
  });

  const arith = (op: ArithOp, a: BlocklyBlockJson, b: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_arith",
    id: nextId("arith"),
    fields: { OP: op },
    inputs: { A: { block: a }, B: { block: b } },
  });

  const cmp = (op: CompareOp, a: BlocklyBlockJson, b: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_compare",
    id: nextId("cmp"),
    fields: { OP: op },
    inputs: { A: { block: a }, B: { block: b } },
  });

  const logic = (op: LogicOp, a: BlocklyBlockJson, b: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_logic",
    id: nextId("log"),
    fields: { OP: op },
    inputs: { A: { block: a }, B: { block: b } },
  });

  const not = (x: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_not",
    id: nextId("not"),
    inputs: { X: { block: x } },
  });

  const join = (a: BlocklyBlockJson, b: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_join",
    id: nextId("join"),
    inputs: { A: { block: a }, B: { block: b } },
  });

  const length = (x: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_length",
    id: nextId("len"),
    inputs: { X: { block: x } },
  });

  const list = (items: BlocklyBlockJson[]): BlocklyBlockJson => {
    const inputs: Record<string, { block: BlocklyBlockJson }> = {};
    items.forEach((item, i) => {
      inputs[`ITEM${i}`] = { block: item };
    });
    return {
      type: "nc_list",
      id: nextId("list"),
      extraState: { items: items.length },
      inputs,
    };
  };

  const listItem = (index: BlocklyBlockJson, listExpr: BlocklyBlockJson): BlocklyBlockJson => ({
    type: "nc_list_item",
    id: nextId("item"),
    inputs: { INDEX: { block: index }, LIST: { block: listExpr } },
  });

  const workspace = (...topBlocks: BlocklyBlockJson[]): BlocklyWorkspaceJson => ({
    blocks: { languageVersion: 0, blocks: topBlocks },
    variables: [...vars.entries()].map(([name, id]) => ({ name, id })),
  });

  return {
    fn,
    ret,
    setVar,
    changeVar,
    print,
    ifBlock,
    repeat,
    whileLoop,
    forLoop,
    foreachLoop,
    get,
    num,
    txt,
    bool,
    arith,
    cmp,
    logic,
    not,
    join,
    length,
    list,
    listItem,
    workspace,
  };
}

function mustParse(ws: BlocklyWorkspaceJson): Program {
  const parsed = parseWorkspace(ws);
  expect(parsed.errors).toEqual([]);
  expect(parsed.program).not.toBeNull();
  return parsed.program!;
}

/** Collects every block id inside a Blockly workspace tree. */
function collectBlockIds(ws: BlocklyWorkspaceJson): Set<string> {
  const ids = new Set<string>();
  const walk = (b: BlocklyBlockJson | undefined) => {
    if (!b) return;
    ids.add(b.id);
    if (b.inputs) {
      for (const input of Object.values(b.inputs)) {
        walk(input.block ?? input.shadow);
      }
    }
    walk(b.next?.block);
  };
  for (const top of ws.blocks?.blocks ?? []) {
    walk(top);
  }
  return ids;
}

describe("blocks metadata", () => {
  it("exports block groups and toggleable toolbox groups", () => {
    expect(BLOCK_GROUPS.fungsi).toEqual(["nc_function", "nc_return"]);
    expect(TOOLBOX_GROUPS).toEqual([
      "variabel",
      "matematika",
      "logika",
      "jika",
      "ulangi",
      "teks",
      "daftar",
    ]);
  });
});

describe("parseWorkspace", () => {
  it("reports an error when there is no function block", () => {
    const b = makeBuilder();
    const res = parseWorkspace(b.workspace(b.ret(b.num(1))));
    expect(res.program).toBeNull();
    expect(res.errors).toContain("Belum ada blok fungsi.");
  });

  it("reports an error on an empty if condition", () => {
    const b = makeBuilder();
    const ws = b.workspace(b.fn("cek", ["x"], [b.ifBlock([{ body: [b.ret(b.num(1))] }])]));
    const res = parseWorkspace(ws);
    expect(res.program).toBeNull();
    expect(res.errors).toContain("Blok 'jika' belum punya syarat.");
  });

  it("reports an error naming an unknown block type", () => {
    const b = makeBuilder();
    const rogue: BlocklyBlockJson = { type: "evil_eval_block", id: "rogue_1" };
    const ws = b.workspace(b.fn("f", [], [rogue]));
    const res = parseWorkspace(ws);
    expect(res.program).toBeNull();
    expect(res.errors.some((e) => e.includes("evil_eval_block"))).toBe(true);
  });

  it("reports an error on an empty return value", () => {
    const b = makeBuilder();
    const ws = b.workspace(b.fn("f", [], [b.ret()]));
    const res = parseWorkspace(ws);
    expect(res.program).toBeNull();
    expect(res.errors).toContain("Blok 'kembalikan' belum diisi nilai.");
  });

  it("ignores stray top-level blocks, uses shadow fallback, and enforces limits", () => {
    const b = makeBuilder();
    const fnWithShadow: BlocklyBlockJson = {
      type: "nc_function",
      id: "fn_shadow",
      extraState: { fn: "satu", params: [] },
      inputs: {
        BODY: {
          block: {
            type: "nc_return",
            id: "ret_shadow",
            inputs: { VALUE: { shadow: b.num(42) } },
          },
        },
      },
    };
    const program = mustParse(b.workspace(b.print(b.txt("abaikan")), fnWithShadow));
    expect(runProgram(program, []).result).toBe(42);

    // Exceeding 500 blocks produces an error.
    const bMany = makeBuilder();
    const manyStmts = Array.from({ length: 260 }, () => bMany.print(bMany.num(1)));
    const tooBig = parseWorkspace(bMany.workspace(bMany.fn("besar", [], manyStmts)));
    expect(tooBig.program).toBeNull();
    expect(tooBig.errors.some((e) => e.includes("500"))).toBe(true);

    // Exceeding nesting depth 30 produces an error.
    const bDeep = makeBuilder();
    let expr = bDeep.bool(true);
    for (let i = 0; i < 32; i++) expr = bDeep.not(expr);
    const tooDeep = parseWorkspace(bDeep.workspace(bDeep.fn("dalam", [], [bDeep.ret(expr)])));
    expect(tooDeep.program).toBeNull();
    expect(tooDeep.errors.some((e) => e.includes("30"))).toBe(true);
  });
});

describe("nilai rapor, ganjil genap, and predikat", () => {
  it("grades nilai rapor across passing and failing scores", () => {
    const b = makeBuilder();
    const ws = b.workspace(
      b.fn("statusRapor", ["nilai"], [
        b.ifBlock(
          [{ cond: b.cmp("GTE", b.get("nilai"), b.num(75)), body: [b.ret(b.txt("Tuntas"))] }],
          [b.ret(b.txt("Remedial"))],
        ),
      ]),
    );
    const program = mustParse(ws);
    const results = gradeProgram(program, [
      { args: [80], expected: "Tuntas" },
      { args: [75], expected: "Tuntas" },
      { args: [74], expected: "Remedial" },
      { args: [0], expected: "Remedial" },
    ]);
    expect(results.every((r) => r.pass)).toBe(true);
    expect(results.map((r) => r.got)).toEqual(['"Tuntas"', '"Tuntas"', '"Remedial"', '"Remedial"']);
  });

  it("grades ganjil genap using modulo", () => {
    const b = makeBuilder();
    const ws = b.workspace(
      b.fn("ganjilGenap", ["nomor"], [
        b.ifBlock(
          [
            {
              cond: b.cmp("EQ", b.arith("MOD", b.get("nomor"), b.num(2)), b.num(0)),
              body: [b.ret(b.txt("Genap"))],
            },
          ],
          [b.ret(b.txt("Ganjil"))],
        ),
      ]),
    );
    const program = mustParse(ws);
    const results = gradeProgram(program, [
      { args: [4], expected: "Genap" },
      { args: [0], expected: "Genap" },
      { args: [7], expected: "Ganjil" },
      { args: [-3], expected: "Ganjil" },
    ]);
    expect(results.every((r) => r.pass)).toBe(true);
  });

  it("runs predikat else-if chain and records branch 0, 1, 2, and else", () => {
    const b = makeBuilder();
    const ws = b.workspace(
      b.fn("predikat", ["nilai"], [
        b.ifBlock(
          [
            { cond: b.cmp("GTE", b.get("nilai"), b.num(90)), body: [b.ret(b.txt("A"))] },
            { cond: b.cmp("GTE", b.get("nilai"), b.num(80)), body: [b.ret(b.txt("B"))] },
            { cond: b.cmp("GTE", b.get("nilai"), b.num(70)), body: [b.ret(b.txt("C"))] },
          ],
          [b.ret(b.txt("D"))],
        ),
      ]),
    );
    const program = mustParse(ws);

    const cases: { input: number; expected: string; branch: number | "else" }[] = [
      { input: 95, expected: "A", branch: 0 },
      { input: 85, expected: "B", branch: 1 },
      { input: 75, expected: "C", branch: 2 },
      { input: 10, expected: "D", branch: "else" },
    ];

    for (const c of cases) {
      const run = runProgram(program, [c.input]);
      expect(run.error).toBeNull();
      expect(run.returned).toBe(true);
      expect(run.result).toBe(c.expected);
      const testSteps = run.steps.filter((s) => s.kind === "test");
      expect(testSteps).toHaveLength(1);
      expect(testSteps[0].branch).toBe(c.branch);
    }
  });
});

describe("loops and step limits", () => {
  it("sums 1..n with nc_for (and counts down when FROM > TO)", () => {
    const b = makeBuilder();
    const program = mustParse(
      b.workspace(
        b.fn("jumlah", ["n"], [
          b.setVar("total", b.num(0)),
          b.forLoop("i", b.num(1), b.get("n"), [b.changeVar("total", b.get("i"))]),
          b.ret(b.get("total")),
        ]),
      ),
    );
    expect(runProgram(program, [5]).result).toBe(15);
    expect(runProgram(program, [1]).result).toBe(1);

    // Countdown test: 3 down to 1 printed in order.
    const bDown = makeBuilder();
    const countdown = mustParse(
      bDown.workspace(
        bDown.fn("mundur", [], [
          bDown.forLoop("i", bDown.num(3), bDown.num(1), [bDown.print(bDown.get("i"))]),
          bDown.ret(bDown.txt("selesai")),
        ]),
      ),
    );
    const downRun = runProgram(countdown, []);
    expect(downRun.output).toEqual(["3", "2", "1"]);
    expect(downRun.result).toBe("selesai");
  });

  it("runs nc_repeat", () => {
    const b = makeBuilder();
    const program = mustParse(
      b.workspace(
        b.fn("kaliTiga", ["x"], [
          b.setVar("hasil", b.num(0)),
          b.repeat(b.num(3), [b.changeVar("hasil", b.get("x"))]),
          b.ret(b.get("hasil")),
        ]),
      ),
    );
    const run = runProgram(program, [7]);
    expect(run.result).toBe(21);
    const testSteps = run.steps.filter((s) => s.kind === "test");
    expect(testSteps.map((s) => s.branch)).toEqual([0, 0, 0, "none"]);
  });

  it("runs nc_while with a counter", () => {
    const b = makeBuilder();
    const program = mustParse(
      b.workspace(
        b.fn("pangkatDua", ["batas"], [
          b.setVar("v", b.num(1)),
          b.whileLoop(b.cmp("LT", b.get("v"), b.get("batas")), [
            b.setVar("v", b.arith("MUL", b.get("v"), b.num(2))),
          ]),
          b.ret(b.get("v")),
        ]),
      ),
    );
    expect(runProgram(program, [10]).result).toBe(16);
  });

  it("runs nc_foreach over nc_list and sums elements", () => {
    const b = makeBuilder();
    const program = mustParse(
      b.workspace(
        b.fn("jumlahDaftar", [], [
          b.setVar("total", b.num(0)),
          b.foreachLoop("angka", b.list([b.num(10), b.num(20), b.num(30)]), [
            b.changeVar("total", b.get("angka")),
          ]),
          b.ret(b.get("total")),
        ]),
      ),
    );
    expect(runProgram(program, []).result).toBe(60);
  });

  it("stops infinite while(true) with the step-limit error", () => {
    const b = makeBuilder();
    const program = mustParse(
      b.workspace(b.fn("abadi", [], [b.whileLoop(b.bool(true), [b.setVar("x", b.num(1))])])),
    );
    const run = runProgram(program, [], { maxSteps: 100 });
    expect(run.returned).toBe(false);
    expect(run.error).toBe(
      "Program berhenti: terlalu banyak langkah (kemungkinan perulangan tidak berhenti).",
    );
  });
});

describe("resource limits", () => {
  it("stops a text that doubles in a loop before it can exhaust memory", () => {
    const b = makeBuilder();
    // atur s ke "a"; ulangi 100 kali: atur s ke gabung(s, s)  -> 2^100 characters without a cap
    const program = mustParse(
      b.workspace(
        b.fn("gandakan", [], [
          b.setVar("s", b.txt("a")),
          b.repeat(b.num(100), [b.setVar("s", b.join(b.get("s"), b.get("s")))]),
          b.ret(b.get("s")),
        ]),
      ),
    );
    const run = runProgram(program, []);
    expect(run.returned).toBe(false);
    expect(run.error).toMatch(/Teks terlalu panjang/);
  });
});

describe("JavaScript semantics, lists, and canonical()", () => {
  it("matches JS + string concat, modulo, division by zero, list equality, and short-circuit logic", () => {
    const b1 = makeBuilder();
    const addStr = mustParse(b1.workspace(b1.fn("f", [], [b1.ret(b1.arith("ADD", b1.num(1), b1.txt("2")))])));
    expect(runProgram(addStr, []).result).toBe("12");

    const b2 = makeBuilder();
    const mod = mustParse(b2.workspace(b2.fn("f", [], [b2.ret(b2.arith("MOD", b2.num(7), b2.num(3)))])));
    expect(runProgram(mod, []).result).toBe(1);

    const b3 = makeBuilder();
    const divZero = mustParse(b3.workspace(b3.fn("f", [], [b3.ret(b3.arith("DIV", b3.num(5), b3.num(0)))])));
    expect(runProgram(divZero, []).error).toBe("Pembagian dengan nol.");

    const b4 = makeBuilder();
    const listEq = mustParse(
      b4.workspace(
        b4.fn("f", [], [
          b4.ret(
            b4.cmp("EQ", b4.list([b4.num(1), b4.txt("a")]), b4.list([b4.num(1), b4.txt("a")])),
          ),
        ]),
      ),
    );
    expect(runProgram(listEq, []).result).toBe(true);

    // Short-circuit AND avoids division by zero on the right-hand side.
    const b5 = makeBuilder();
    const shortCircuit = mustParse(
      b5.workspace(
        b5.fn("f", [], [
          b5.ret(b5.logic("AND", b5.bool(false), b5.cmp("GT", b5.arith("DIV", b5.num(1), b5.num(0)), b5.num(0)))),
        ]),
      ),
    );
    expect(runProgram(shortCircuit, [])).toMatchObject({ returned: true, result: false, error: null });

    // 1-based list indexing and out-of-range error.
    const b6 = makeBuilder();
    const idxProg = mustParse(
      b6.workspace(
        b6.fn("ambil", ["i"], [b6.ret(b6.listItem(b6.get("i"), b6.list([b6.txt("a"), b6.txt("b")])))]),
      ),
    );
    expect(runProgram(idxProg, [2]).result).toBe("b");
    expect(runProgram(idxProg, [3]).error).toBe("Indeks di luar daftar.");
    expect(runProgram(idxProg, []).error).toBe("Masukan kurang");
  });

  it("canonical() matches arrays, nested structures, objects with sorted keys, and primitives", () => {
    expect(canonical([1, "a", true])).toBe('[1,"a",true]');
    expect(canonical([[1, 2], { b: 2, a: [true, null] }])).toBe('[[1,2],{"a":[true,null],"b":2}]');
    expect(canonical(undefined)).toBe("undefined");
    expect(canonical(Infinity)).toBe("Infinity");
    expect(formatValue("Tuntas")).toBe('"Tuntas"');
  });
});

describe("programFlow and describeExpr", () => {
  it("formats expressions with minimal parentheses", () => {
    const b = makeBuilder();
    const program = mustParse(
      b.workspace(
        b.fn("hitung", ["a", "b"], [
          b.ret(b.arith("MUL", b.arith("ADD", b.get("a"), b.get("b")), b.num(2))),
        ]),
      ),
    );
    const retStmt = program.body[0];
    expect(retStmt.kind).toBe("return");
    if (retStmt.kind === "return") {
      expect(describeExpr(retStmt.value)).toBe("(a + b) * 2");
    }
  });

  it("builds flowchart for predikat with ordered decisions, Ya/Tidak edges, block ids, and all branches reaching end", () => {
    const b = makeBuilder();
    const ws = b.workspace(
      b.fn("predikat", ["nilai"], [
        b.ifBlock(
          [
            { cond: b.cmp("GTE", b.get("nilai"), b.num(90)), body: [b.ret(b.txt("A"))] },
            { cond: b.cmp("GTE", b.get("nilai"), b.num(80)), body: [b.ret(b.txt("B"))] },
            { cond: b.cmp("GTE", b.get("nilai"), b.num(70)), body: [b.ret(b.txt("C"))] },
          ],
          [b.ret(b.txt("D"))],
        ),
      ]),
    );
    const blockIds = collectBlockIds(ws);
    const program = mustParse(ws);
    const flow = programFlow(program);

    const endId = `${program.id}:end`;
    expect(flow.nodes[0]).toEqual({
      id: program.id,
      kind: "start",
      label: "Mulai: predikat(nilai)",
    });
    expect(flow.nodes[flow.nodes.length - 1]).toEqual({
      id: endId,
      kind: "end",
      label: "Selesai",
    });

    // Every non-end node id equals a real block id from the workspace.
    for (const node of flow.nodes) {
      if (node.id !== endId) {
        expect(blockIds.has(node.id)).toBe(true);
      }
      expect(node.label.length).toBeLessThanOrEqual(48);
    }

    // Decisions appear in order: >= 90, >= 80, >= 70.
    const decisions = flow.nodes.filter((n) => n.kind === "decision");
    expect(decisions.map((d) => d.label)).toEqual(["nilai >= 90?", "nilai >= 80?", "nilai >= 70?"]);

    // Each decision has both a "Ya" edge and a "Tidak" edge, chained in order.
    const out = (id: string) => flow.edges.filter((e) => e.from === id);
    expect(out(decisions[0].id).find((e) => e.label === "Tidak")?.to).toBe(decisions[1].id);
    expect(out(decisions[1].id).find((e) => e.label === "Tidak")?.to).toBe(decisions[2].id);
    for (const d of decisions) {
      expect(out(d.id).some((e) => e.label === "Ya")).toBe(true);
      expect(out(d.id).some((e) => e.label === "Tidak")).toBe(true);
    }

    // Every return step connects directly to end, and all 4 branches reach end.
    const steps = flow.nodes.filter((n) => n.kind === "step");
    expect(steps).toHaveLength(4);
    for (const s of steps) {
      expect(flow.edges).toContainEqual({ from: s.id, to: endId, label: null });
    }
  });
});
