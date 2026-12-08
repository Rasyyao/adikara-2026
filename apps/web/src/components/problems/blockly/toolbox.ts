"use client";

import type * as BlocklyType from "blockly";
import { GROUP_LABELS, type BlockGroup } from "@/lib/block-program";
import { DEFAULT_CONDITION } from "./value-fields";

export const VARIABEL_CATEGORY_KEY = "NC_VARIABEL";
export const CREATE_VARIABLE_BUTTON_KEY = "NC_CREATE_VARIABLE";

const numberShadow = (num: number) => ({
  shadow: { type: "nc_number", fields: { NUM: num } },
});

const textShadow = (text: string) => ({
  shadow: { type: "nc_text", fields: { TEXT: text } },
});

type ToolboxCategoryDef =
  | {
      kind: "category";
      name: string;
      categorystyle: string;
      contents: BlocklyType.utils.toolbox.ToolboxItemInfo[];
    }
  | {
      kind: "category";
      name: string;
      categorystyle: string;
      custom: string;
    };

function staticCategory(
  group: BlockGroup,
  contents: BlocklyType.utils.toolbox.ToolboxItemInfo[],
): ToolboxCategoryDef {
  return {
    kind: "category",
    name: GROUP_LABELS[group],
    categorystyle: `${group}_category`,
    contents,
  };
}

/**
 * Builds the Blockly category toolbox in Indonesian.
 * Fungsi (nc_return), Nilai, and Tampilkan are always available; optional groups follow `groups`.
 * Slots for a list start with the function's first parameter, whose menu switches to any other variable.
 */
export function buildToolbox(groups: string[], params: string[] = []): BlocklyType.utils.toolbox.ToolboxInfo {
  const allowed = new Set<string>(groups);
  const categories: ToolboxCategoryDef[] = [];
  const condition = (slot: string) => (allowed.has("logika") ? { inputs: { [slot]: { block: DEFAULT_CONDITION } } } : {});
  const list = (slot: string) => (params[0] ? { [slot]: { block: { type: "nc_get", fields: { VAR: { name: params[0] } } } } } : {});

  // Always available: Fungsi (only nc_return; nc_function hat is created on the workspace automatically).
  categories.push(
    staticCategory("fungsi", [
      {
        kind: "block",
        type: "nc_return",
        inputs: { VALUE: numberShadow(0) },
      },
    ]),
  );

  if (allowed.has("variabel")) {
    categories.push({
      kind: "category",
      name: GROUP_LABELS.variabel,
      categorystyle: "variabel_category",
      custom: VARIABEL_CATEGORY_KEY,
    });
  }

  // Always available: Nilai
  categories.push(
    staticCategory("nilai", [
      { kind: "block", type: "nc_number", fields: { NUM: 0 } },
      { kind: "block", type: "nc_text", fields: { TEXT: "" } },
      { kind: "block", type: "nc_bool", fields: { BOOL: "TRUE" } },
    ]),
  );

  if (allowed.has("matematika")) {
    categories.push(
      staticCategory("matematika", [
        {
          kind: "block",
          type: "nc_arith",
          fields: { OP: "ADD" },
          inputs: { A: numberShadow(1), B: numberShadow(1) },
        },
      ]),
    );
  }

  if (allowed.has("logika")) {
    categories.push(
      staticCategory("logika", [
        {
          kind: "block",
          type: "nc_compare",
          fields: { OP: "GTE" },
          inputs: { A: numberShadow(0), B: numberShadow(0) },
        },
        {
          kind: "block",
          type: "nc_logic",
          fields: { OP: "AND" },
          inputs: { A: { block: DEFAULT_CONDITION }, B: { block: DEFAULT_CONDITION } },
        },
        { kind: "block", type: "nc_not", ...condition("X") },
      ]),
    );
  }

  if (allowed.has("jika")) {
    categories.push(
      staticCategory("jika", [
        { kind: "block", type: "nc_if", extraState: { elseIf: 0, hasElse: false }, ...condition("IF0") },
        { kind: "block", type: "nc_if", extraState: { elseIf: 0, hasElse: true }, ...condition("IF0") },
      ]),
    );
  }

  if (allowed.has("ulangi")) {
    categories.push(
      staticCategory("ulangi", [
        { kind: "block", type: "nc_repeat", inputs: { TIMES: numberShadow(3) } },
        { kind: "block", type: "nc_while", ...condition("COND") },
        { kind: "block", type: "nc_for", inputs: { FROM: numberShadow(1), TO: numberShadow(5) } },
        { kind: "block", type: "nc_foreach", inputs: list("LIST") },
      ]),
    );
  }

  if (allowed.has("teks")) {
    categories.push(
      staticCategory("teks", [
        { kind: "block", type: "nc_join", inputs: { A: textShadow("Halo "), B: textShadow("dunia") } },
        { kind: "block", type: "nc_length", inputs: { X: textShadow("teks") } },
      ]),
    );
  }

  if (allowed.has("daftar")) {
    categories.push(
      staticCategory("daftar", [
        {
          kind: "block",
          type: "nc_list",
          extraState: { items: 2 },
          inputs: { ITEM0: numberShadow(1), ITEM1: numberShadow(2) },
        },
        { kind: "block", type: "nc_list_item", inputs: { INDEX: numberShadow(1), ...list("LIST") } },
        { kind: "block", type: "nc_length", inputs: list("X") },
      ]),
    );
  }

  // Always available: Tampilkan
  categories.push(
    staticCategory("tampilkan", [
      {
        kind: "block",
        type: "nc_print",
        inputs: { VALUE: textShadow("") },
      },
    ]),
  );

  return {
    kind: "categoryToolbox",
    contents: categories as unknown as BlocklyType.utils.toolbox.ToolboxItemInfo[],
  };
}

/**
 * Dynamic flyout contents for the "Variabel" category: a "Buat variabel…" button, nc_set, nc_change,
 * and one nc_get block per workspace variable (including function parameters).
 */
export function buildVariableFlyout(
  workspace: BlocklyType.WorkspaceSvg,
): BlocklyType.utils.toolbox.FlyoutItemInfo[] {
  const items: BlocklyType.utils.toolbox.FlyoutItemInfo[] = [
    {
      kind: "button",
      text: "Buat variabel…",
      callbackkey: CREATE_VARIABLE_BUTTON_KEY,
    },
  ];

  const vars = workspace.getVariableMap().getAllVariables();
  const firstVar = vars[0];

  items.push({
    kind: "block",
    type: "nc_set",
    ...(firstVar ? { fields: { VAR: { id: firstVar.getId() } } } : {}),
    inputs: { VALUE: numberShadow(0) },
  });

  items.push({
    kind: "block",
    type: "nc_change",
    ...(firstVar ? { fields: { VAR: { id: firstVar.getId() } } } : {}),
    inputs: { DELTA: numberShadow(1) },
  });

  if (vars.length > 0) {
    for (const v of vars) {
      items.push({
        kind: "block",
        type: "nc_get",
        fields: { VAR: { id: v.getId() } },
      });
    }
  } else {
    items.push({
      kind: "block",
      type: "nc_get",
    });
  }

  return items;
}
