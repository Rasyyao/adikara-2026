import * as Blockly from "blockly";
import { beforeAll, describe, expect, it } from "vitest";
import { defineNcBlocks } from "@/components/problems/blockly/define-blocks";
import { buildToolbox } from "@/components/problems/blockly/toolbox";
import { fillEmptySlots } from "@/components/problems/blockly/value-fields";
import { parseWorkspace, runProgram, STATEMENT_BLOCK_SET, TOOLBOX_GROUPS, type Value } from "@/lib/block-program";

type State = Blockly.serialization.blocks.State;

beforeAll(() => defineNcBlocks(Blockly));

/** A workspace with the function block and `blocks` in its body, the way a student drops them in. */
function workspaceWith(blocks: State[], params: string[]) {
  const ws = new Blockly.Workspace();
  for (const p of params) ws.getVariableMap().createVariable(p);
  const body = blocks.reduceRight<State | undefined>((next, b) => ({ ...b, ...(next ? { next: { block: next } } : {}) }), undefined);
  Blockly.serialization.blocks.append(
    { type: "nc_function", extraState: { fn: "f", params }, ...(body ? { inputs: { BODY: { block: body } } } : {}) },
    ws,
  );
  return ws;
}

function run(ws: Blockly.Workspace, args: Value[]) {
  const { program, errors } = parseWorkspace(JSON.parse(JSON.stringify(Blockly.serialization.workspaces.save(ws))));
  expect(errors).toEqual([]);
  return runProgram(program!, args);
}

/** The block itself as a statement, or returned by the function when it is a value. */
const asStatement = (state: State): State =>
  STATEMENT_BLOCK_SET.has(state.type) ? state : { type: "nc_return", inputs: { VALUE: { block: state } } };

const toolboxBlocks = (params: string[], groups: string[]): State[] =>
  (buildToolbox(groups, params).contents as unknown as { contents?: (State & { kind: string })[] }[])
    .flatMap((category) => category.contents ?? [])
    .map(({ kind: _kind, ...state }) => state as State);

describe("every block in the toolbox", () => {
  for (const state of toolboxBlocks(["data"], [...TOOLBOX_GROUPS])) {
    it(`${state.type} ${JSON.stringify(state.extraState ?? "")} gives a program that can be read as soon as it is dropped`, () => {
      const ws = workspaceWith([asStatement(state)], ["data"]);
      fillEmptySlots(Blockly, ws);
      const result = run(ws, [[1, 2, 3]]);
      // a fresh "selama 0 ≥ 0" never ends; stopping it is the runner's job
      if (state.type !== "nc_while") expect(result.error ?? null).toBeNull();
    });
  }
});

describe("empty slots", () => {
  it("are filled in every block, also when the problem offers no Logika blocks and the function has no parameters", () => {
    for (const state of toolboxBlocks([], ["variabel", "matematika", "jika", "ulangi", "teks", "daftar"])) {
      const ws = workspaceWith([asStatement(state)], []);
      fillEmptySlots(Blockly, ws);
      for (const block of ws.getAllBlocks(false)) {
        for (const input of block.inputList) {
          if (input.type === Blockly.inputs.inputTypes.VALUE) expect(input.connection?.isConnected(), `${block.type}.${input.name}`).toBe(true);
        }
      }
    }
  });

  it("of an answer saved before they had a default are filled too, and what was there stays", () => {
    const ws = workspaceWith(
      [{ type: "nc_if", extraState: { elseIf: 1, hasElse: false }, inputs: { IF0: { block: { type: "nc_bool", fields: { BOOL: "FALSE" } } }, DO1: { block: { type: "nc_return", inputs: { VALUE: { block: { type: "nc_text", fields: { TEXT: "B" } } } } } } } }],
      [],
    );
    fillEmptySlots(Blockly, ws);
    expect(run(ws, []).result).toBe("B");
  });
});
