"use client";

import type * as BlocklyType from "blockly";

type BlockState = BlocklyType.serialization.blocks.State;

/**
 * The comparison a new condition slot starts with. A real block, not a shadow: Blockly refuses to put a variable
 * inside a shadow block.
 */
export const DEFAULT_CONDITION: BlockState = {
  type: "nc_compare",
  fields: { OP: "GTE" },
  inputs: {
    A: { shadow: { type: "nc_number", fields: { NUM: 0 } } },
    B: { shadow: { type: "nc_number", fields: { NUM: 0 } } },
  },
};

const NUMBER: BlockState = { type: "nc_number", fields: { NUM: 0 } };
const TEXT: BlockState = { type: "nc_text", fields: { TEXT: "" } };
const TRUE: BlockState = { type: "nc_bool", fields: { BOOL: "TRUE" } };

/** Whether this problem's toolbox offers a block group. */
export function offersGroup(workspace: BlocklyType.Workspace, group: string): boolean {
  const items = workspace.options.languageTree?.contents ?? [];
  return items.some((item) => "categorystyle" in item && item.categorystyle === `${group}_category`);
}

/** What an empty slot falls back to, by what the slot is for. */
function slotDefault(blockType: string, input: string): BlockState {
  if (blockType === "nc_if" || blockType === "nc_while" || blockType === "nc_logic" || blockType === "nc_not") return TRUE;
  if (blockType === "nc_join" || blockType === "nc_print" || (blockType === "nc_length" && input === "X")) return TEXT;
  return NUMBER;
}

/**
 * Gives every empty value slot an editable default. An empty slot only accepts a dragged block: clicking it or typing
 * does nothing. Not undoable on purpose, it only follows from what the student did.
 */
export function fillEmptySlots(Blockly: typeof BlocklyType, workspace: BlocklyType.Workspace): void {
  Blockly.Events.disable();
  try {
    for (const block of workspace.getAllBlocks(false)) {
      if (block.isShadow() || block.isInsertionMarker()) continue;
      for (const input of block.inputList) {
        if (input.type !== Blockly.inputs.inputTypes.VALUE || !input.connection || input.connection.isConnected()) continue;
        input.connection.setShadowState(slotDefault(block.type, input.name));
      }
    }
  } finally {
    Blockly.Events.enable();
  }
}

interface Choice {
  label: string;
  state: BlockState;
  /** The field to start typing in right after choosing. */
  edit?: string;
}

/** Everything that can take the place of a value block: the variables first, then other kinds of value. */
function choicesFor(block: BlocklyType.Block): { variables: Choice[]; values: Choice[] } {
  const ws = block.workspace;
  const variables = ws
    .getVariableMap()
    .getAllVariables()
    .map((v) => ({ label: v.getName(), state: { type: "nc_get", fields: { VAR: { id: v.getId() } } } }));
  const values: Choice[] = [];
  if (block.type !== "nc_number") values.push({ label: "angka", state: NUMBER, edit: "NUM" });
  if (block.type !== "nc_text") values.push({ label: "teks", state: TEXT, edit: "TEXT" });
  if (block.type !== "nc_bool") values.push({ label: "benar / salah", state: TRUE });
  if (offersGroup(ws, "logika")) values.push({ label: "perbandingan", state: DEFAULT_CONDITION });
  if (offersGroup(ws, "matematika")) {
    values.push({ label: "hitungan", state: { type: "nc_arith", fields: { OP: "ADD" }, inputs: { A: { shadow: NUMBER }, B: { shadow: NUMBER } } } });
  }
  if (offersGroup(ws, "daftar")) {
    values.push({ label: "daftar", state: { type: "nc_list", extraState: { items: 2 }, inputs: { ITEM0: { shadow: NUMBER }, ITEM1: { shadow: NUMBER } } } });
  }
  return { variables, values };
}

/** Only a value that sits in a slot can be swapped; a loose one on the workspace or one in the toolbox cannot. */
function canSwap(block: BlocklyType.Block | null): block is BlocklyType.Block {
  return Boolean(block && !block.isInFlyout && !block.isDeadOrDying() && block.outputConnection?.targetConnection && !block.workspace.isReadOnly());
}

/** Puts another block in the slot where `block` sits, as one undo step. */
function swapValue(Blockly: typeof BlocklyType, block: BlocklyType.Block, choice: Choice): void {
  const slot = block.outputConnection?.targetConnection;
  if (!slot) return;
  const previousGroup = Blockly.Events.getGroup();
  Blockly.Events.setGroup(true);
  let next: BlocklyType.Block;
  try {
    next = Blockly.serialization.blocks.append(choice.state, block.workspace, { recordUndo: true });
    if (!block.isShadow()) block.dispose(false);
    if (next.outputConnection) slot.connect(next.outputConnection);
  } finally {
    Blockly.Events.setGroup(previousGroup);
  }
  if (choice.edit) {
    const field = next.getField(choice.edit);
    // after the new block is drawn, so the text box opens in the right place
    void Blockly.renderManagement.finishQueuedRenders().then(() => {
      if (!next.isDeadOrDying()) field?.showEditor();
    });
  }
}

function pickerRow(title: string, choices: Choice[], onPick: (choice: Choice) => void): HTMLElement {
  const row = document.createElement("div");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", title);
  const heading = document.createElement("p");
  heading.className = "px-1 pb-1 text-caption font-semibold text-muted";
  heading.textContent = title;
  const list = document.createElement("div");
  list.className = "flex flex-wrap gap-1.5";
  for (const choice of choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "min-h-11 min-w-11 cursor-pointer rounded-md border border-border bg-surface px-3 text-small font-semibold text-ink hover:border-primary hover:bg-primary-tint hover:text-primary";
    button.textContent = choice.label;
    button.addEventListener("click", () => onPick(choice));
    list.appendChild(button);
  }
  row.append(heading, list);
  return row;
}

/** The choices under the text box of a number or text. Typing keeps working while it is open. */
function showPicker(Blockly: typeof BlocklyType, field: BlocklyType.Field): void {
  const block = field.getSourceBlock();
  if (!canSwap(block)) return;
  const { variables, values } = choicesFor(block);
  const pick = (choice: Choice) => {
    Blockly.WidgetDiv.hideIfOwner(field);
    Blockly.DropDownDiv.hideIfOwner(field, true);
    if (canSwap(block)) swapValue(Blockly, block, choice);
  };
  const panel = document.createElement("div");
  panel.className = "flex w-64 flex-col gap-3 p-2 font-sans";
  if (variables.length > 0) panel.appendChild(pickerRow("Pakai variabel", variables, pick));
  panel.appendChild(pickerRow("Ganti dengan", values, pick));
  Blockly.DropDownDiv.hideWithoutAnimation();
  Blockly.DropDownDiv.clearContent();
  Blockly.DropDownDiv.getContentDiv().appendChild(panel);
  Blockly.DropDownDiv.setColour("var(--surface)", "var(--border)");
  // the text box keeps the focus
  Blockly.DropDownDiv.showPositionedByField(field, undefined, undefined, false);
}

const SWAP = "swap:";

/** The benar/salah menu, which also lists what can take its place. */
export function createBoolField(Blockly: typeof BlocklyType): BlocklyType.FieldDropdown {
  const swaps = (block: BlocklyType.Block | null): Choice[] => {
    if (!canSwap(block)) return [];
    const { variables, values } = choicesFor(block);
    return [...variables, ...values];
  };
  return new Blockly.FieldDropdown(
    function (this: BlocklyType.FieldDropdown): BlocklyType.MenuOption[] {
      const options: BlocklyType.MenuOption[] = [
        ["benar", "TRUE"],
        ["salah", "FALSE"],
      ];
      swaps(this.getSourceBlock()).forEach((choice, i) => options.push([choice.label, `${SWAP}${i}`]));
      return options;
    },
    function (this: BlocklyType.FieldDropdown, value: string) {
      if (!value.startsWith(SWAP)) return value;
      const block = this.getSourceBlock();
      const choice = swaps(block)[Number(value.slice(SWAP.length))];
      if (block && choice) swapValue(Blockly, block, choice);
      return null;
    },
  );
}

/** Registers the number and text fields that offer variables and other values when they are clicked. */
export function registerValueFields(Blockly: typeof BlocklyType): void {
  class NumberField extends Blockly.FieldNumber {
    private cancelled = false;

    static override fromJson(options: BlocklyType.FieldNumberFromJsonConfig) {
      return new this(options.value, undefined, undefined, undefined, undefined, options);
    }

    protected override showEditor_(e?: Event, quietInput?: boolean) {
      this.cancelled = false;
      super.showEditor_(e, quietInput);
      showPicker(Blockly, this);
    }

    protected override onHtmlInputKeyDown_(e: KeyboardEvent) {
      if (e.key === "Escape") this.cancelled = true;
      super.onHtmlInputKeyDown_(e);
    }

    /** A variable's name typed instead of a number becomes that variable. */
    protected override widgetDispose_() {
      const typed = this.htmlInput_?.value.trim().toLowerCase();
      super.widgetDispose_();
      Blockly.DropDownDiv.hideIfOwner(this, true);
      const block = this.getSourceBlock();
      if (!typed || this.cancelled || !canSwap(block)) return;
      const variable = choicesFor(block).variables.find((v) => v.label.toLowerCase() === typed);
      if (variable) swapValue(Blockly, block, variable);
    }
  }

  class TextField extends Blockly.FieldTextInput {
    static override fromJson(options: BlocklyType.FieldTextInputFromJsonConfig) {
      return new this(options.text, undefined, options);
    }

    protected override showEditor_(e?: Event, quietInput?: boolean) {
      super.showEditor_(e, quietInput);
      showPicker(Blockly, this);
    }

    protected override widgetDispose_() {
      super.widgetDispose_();
      Blockly.DropDownDiv.hideIfOwner(this, true);
    }
  }

  Blockly.fieldRegistry.register("nc_field_number", NumberField);
  Blockly.fieldRegistry.register("nc_field_text", TextField);
}
