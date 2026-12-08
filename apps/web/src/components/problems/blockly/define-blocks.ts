"use client";

import type * as BlocklyType from "blockly";
import { PROGRAM_LIMITS } from "@/lib/block-program";
import { createBoolField, DEFAULT_CONDITION, offersGroup, registerValueFields } from "./value-fields";

/** Small inline SVG button icons for adding/removing branches and list items directly on blocks. */
const PLUS_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">' +
      '<circle cx="9" cy="9" r="8" fill="rgba(255,255,255,0.28)" stroke="rgba(255,255,255,0.85)" stroke-width="1.2"/>' +
      '<path d="M9 5v8M5 9h8" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>' +
      "</svg>",
  );

const MINUS_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">' +
      '<circle cx="9" cy="9" r="8" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.85)" stroke-width="1.2"/>' +
      '<path d="M5 9h8" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>' +
      "</svg>",
  );

interface NcFunctionBlock extends BlocklyType.BlockSvg {
  fnName_: string;
  paramNames_: string[];
  updateHeader_: () => void;
}

interface NcIfBlock extends BlocklyType.BlockSvg {
  elseIfCount_: number;
  hasElse_: boolean;
  updateShape_: () => void;
  addElseIf_: () => void;
  removeElseIfAt_: (index: number) => void;
  setHasElse_: (enabled: boolean) => void;
}

interface NcListBlock extends BlocklyType.BlockSvg {
  itemCount_: number;
  updateShape_: () => void;
  changeItemCount_: (delta: number) => void;
}

const MAX_IF_BRANCHES = Math.min(20, PROGRAM_LIMITS.maxElseIf);
const MAX_LIST_ITEMS = Math.min(50, PROGRAM_LIMITS.maxListItems);

/** A comparison no block was dragged into: thrown away with its branch instead of left loose on the workspace. */
function isPlainCondition(block: BlocklyType.Block): boolean {
  return block.type === "nc_compare" && block.getChildren(false).every((child) => child.isShadow());
}

/** Runs a block shape mutation inside an undoable Blockly event group and fires a mutation change event. */
function mutateWithEvent(Blockly: typeof BlocklyType, block: BlocklyType.Block, change: () => void): void {
  if (block.isInFlyout || block.workspace.isReadOnly()) return;
  const oldState = JSON.stringify(block.saveExtraState?.() ?? {});
  const hadGroup = Boolean(Blockly.Events.getGroup());
  if (!hadGroup) Blockly.Events.setGroup(true);
  try {
    change();
    const newState = JSON.stringify(block.saveExtraState?.() ?? {});
    if (oldState !== newState) {
      Blockly.Events.fire(new Blockly.Events.BlockChange(block, "mutation", null, oldState, newState));
    }
  } finally {
    if (!hadGroup) Blockly.Events.setGroup(false);
  }
}

/**
 * Registers all custom "nc_" Blockly blocks with Indonesian labels and field/input names matching
 * `src/lib/block-program/program.ts` so serialized workspaces parse cleanly on both client and API.
 */
export function defineNcBlocks(Blockly: typeof BlocklyType): void {
  if (Blockly.Blocks["nc_function"]) return;
  registerValueFields(Blockly);

  const jsonBlocks: BlocklyType.JsonBlockDefinition[] = [
    {
      type: "nc_return",
      message0: "kembalikan %1",
      args0: [{ type: "input_value", name: "VALUE" }],
      previousStatement: null,
      inputsInline: true,
      style: "fungsi_blocks",
      tooltip: "Mengembalikan hasil dari fungsi.",
    },
    {
      type: "nc_set",
      message0: "atur %1 ke %2",
      args0: [
        { type: "field_variable", name: "VAR", variable: "hasil" },
        { type: "input_value", name: "VALUE" },
      ],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "variabel_blocks",
      tooltip: "Menyimpan nilai ke dalam variabel.",
    },
    {
      type: "nc_change",
      message0: "ubah %1 sebesar %2",
      args0: [
        { type: "field_variable", name: "VAR", variable: "hasil" },
        { type: "input_value", name: "DELTA" },
      ],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "variabel_blocks",
      tooltip: "Menambah atau mengurangi nilai variabel angka.",
    },
    {
      type: "nc_print",
      message0: "tampilkan %1",
      args0: [{ type: "input_value", name: "VALUE" }],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "tampilkan_blocks",
      tooltip: "Menampilkan nilai di panel keluaran saat dicoba.",
    },
    {
      type: "nc_repeat",
      message0: "ulangi %1 kali",
      args0: [{ type: "input_value", name: "TIMES" }],
      message1: "%1",
      args1: [{ type: "input_statement", name: "DO" }],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "ulangi_blocks",
      tooltip: "Mengulang langkah di dalamnya beberapa kali.",
    },
    {
      type: "nc_while",
      message0: "selama %1",
      args0: [{ type: "input_value", name: "COND" }],
      message1: "%1",
      args1: [{ type: "input_statement", name: "DO" }],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "ulangi_blocks",
      tooltip: "Mengulang selama syaratnya bernilai benar.",
    },
    {
      type: "nc_for",
      message0: "untuk %1 dari %2 sampai %3",
      args0: [
        { type: "field_variable", name: "VAR", variable: "i" },
        { type: "input_value", name: "FROM" },
        { type: "input_value", name: "TO" },
      ],
      message1: "%1",
      args1: [{ type: "input_statement", name: "DO" }],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "ulangi_blocks",
      tooltip: "Mengulang dengan variabel penghitung dari awal sampai akhir.",
    },
    {
      type: "nc_foreach",
      message0: "untuk setiap %1 dalam %2",
      args0: [
        { type: "field_variable", name: "VAR", variable: "item" },
        { type: "input_value", name: "LIST" },
      ],
      message1: "%1",
      args1: [{ type: "input_statement", name: "DO" }],
      previousStatement: null,
      nextStatement: null,
      inputsInline: true,
      style: "ulangi_blocks",
      tooltip: "Mengulang untuk setiap elemen di dalam daftar.",
    },
    {
      type: "nc_get",
      message0: "%1",
      args0: [{ type: "field_variable", name: "VAR", variable: "hasil" }],
      output: null,
      style: "variabel_blocks",
      tooltip: "Mengambil nilai variabel.",
    },
    {
      type: "nc_number",
      message0: "%1",
      args0: [{ type: "nc_field_number", name: "NUM", value: 0 }],
      output: null,
      style: "nilai_blocks",
      tooltip: "Nilai angka.",
    },
    {
      type: "nc_text",
      message0: "“%1”",
      args0: [{ type: "nc_field_text", name: "TEXT", text: "" }],
      output: null,
      style: "nilai_blocks",
      tooltip: "Nilai teks.",
    },
    {
      type: "nc_arith",
      message0: "%1 %2 %3",
      args0: [
        { type: "input_value", name: "A" },
        {
          type: "field_dropdown",
          name: "OP",
          options: [
            ["+", "ADD"],
            ["−", "SUB"],
            ["×", "MUL"],
            ["÷", "DIV"],
            ["sisa bagi", "MOD"],
          ],
        },
        { type: "input_value", name: "B" },
      ],
      output: null,
      inputsInline: true,
      style: "matematika_blocks",
      tooltip: "Menghitung operasi matematika.",
    },
    {
      type: "nc_compare",
      message0: "%1 %2 %3",
      args0: [
        { type: "input_value", name: "A" },
        {
          type: "field_dropdown",
          name: "OP",
          options: [
            ["=", "EQ"],
            ["≠", "NEQ"],
            ["<", "LT"],
            ["≤", "LTE"],
            [">", "GT"],
            ["≥", "GTE"],
          ],
        },
        { type: "input_value", name: "B" },
      ],
      output: "Boolean",
      inputsInline: true,
      style: "logika_blocks",
      tooltip: "Membandingkan dua nilai.",
    },
    {
      type: "nc_logic",
      message0: "%1 %2 %3",
      args0: [
        { type: "input_value", name: "A" },
        {
          type: "field_dropdown",
          name: "OP",
          options: [
            ["dan", "AND"],
            ["atau", "OR"],
          ],
        },
        { type: "input_value", name: "B" },
      ],
      output: "Boolean",
      inputsInline: true,
      style: "logika_blocks",
      tooltip: "Menggabungkan dua syarat logika.",
    },
    {
      type: "nc_not",
      message0: "tidak %1",
      args0: [{ type: "input_value", name: "X" }],
      output: "Boolean",
      inputsInline: true,
      style: "logika_blocks",
      tooltip: "Membalik nilai benar dan salah.",
    },
    {
      type: "nc_join",
      message0: "gabung %1 %2",
      args0: [
        { type: "input_value", name: "A" },
        { type: "input_value", name: "B" },
      ],
      output: null,
      inputsInline: true,
      style: "teks_blocks",
      tooltip: "Menggabungkan dua teks.",
    },
    {
      type: "nc_length",
      message0: "panjang %1",
      args0: [{ type: "input_value", name: "X" }],
      output: null,
      inputsInline: true,
      style: "teks_blocks",
      tooltip: "Menghitung panjang teks atau jumlah item daftar.",
    },
    {
      type: "nc_list_item",
      message0: "item ke-%1 dari %2",
      args0: [
        { type: "input_value", name: "INDEX" },
        { type: "input_value", name: "LIST" },
      ],
      output: null,
      inputsInline: true,
      style: "daftar_blocks",
      tooltip: "Mengambil elemen ke-n (mulai dari 1) dari daftar.",
    },
  ];

  Blockly.common.defineBlocksWithJsonArray(jsonBlocks);

  // ---- nc_bool: its menu also offers variables, so it is built in code ----
  Blockly.Blocks["nc_bool"] = {
    init(this: BlocklyType.BlockSvg) {
      this.appendDummyInput().appendField(createBoolField(Blockly), "BOOL");
      this.setOutput(true, "Boolean");
      this.setStyle("nilai_blocks");
      this.setTooltip("Nilai benar atau salah.");
    },
  };

  // ---- nc_function: hat block with extraState { fn, params } and statement input BODY ----
  Blockly.Blocks["nc_function"] = {
    init(this: NcFunctionBlock) {
      this.fnName_ = "selesaikan";
      this.paramNames_ = [];
      this.setStyle("fungsi_hat_blocks");
      this.appendDummyInput("HEAD").appendField("fungsi").appendField("selesaikan()", "SIGNATURE");
      this.appendStatementInput("BODY");
      this.setDeletable(false);
      this.setMovable(false);
      this.setTooltip("Blok fungsi utama. Susun langkah programmu di dalam sini.");
    },
    updateHeader_(this: NcFunctionBlock) {
      const signature = `${this.fnName_}(${this.paramNames_.join(", ")})`;
      const field = this.getField("SIGNATURE");
      if (field) field.setValue(signature);
    },
    saveExtraState(this: NcFunctionBlock) {
      return {
        fn: this.fnName_,
        params: [...this.paramNames_],
      };
    },
    loadExtraState(this: NcFunctionBlock, state: unknown) {
      const raw = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
      if (typeof raw.fn === "string" && raw.fn.trim().length > 0) {
        this.fnName_ = raw.fn.trim();
      }
      if (Array.isArray(raw.params)) {
        this.paramNames_ = raw.params.filter((p): p is string => typeof p === "string" && p.trim().length > 0);
      }
      this.updateHeader_();
      // Ensure parameter names exist as workspace variables so students can immediately use them in nc_get/nc_set.
      if (this.workspace && !this.isInFlyout) {
        const varMap = this.workspace.getVariableMap();
        for (const p of this.paramNames_) {
          if (!varMap.getVariable(p)) varMap.createVariable(p);
        }
      }
    },
  };

  // ---- nc_if: dynamic else-if / else rows controlled directly by + / − icons on the block ----
  Blockly.Blocks["nc_if"] = {
    init(this: NcIfBlock) {
      this.elseIfCount_ = 0;
      this.hasElse_ = false;
      this.setStyle("jika_blocks");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setInputsInline(true);
      this.appendValueInput("IF0").appendField("jika");
      this.appendDummyInput("THEN0").appendField("maka");
      this.appendStatementInput("DO0");
      this.setTooltip("Menjalankan perintah sesuai syarat yang benar.");
      this.updateShape_();
    },
    saveExtraState(this: NcIfBlock) {
      return {
        elseIf: this.elseIfCount_,
        hasElse: this.hasElse_,
      };
    },
    loadExtraState(this: NcIfBlock, state: unknown) {
      const raw = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
      const nextElseIf =
        typeof raw.elseIf === "number" && Number.isInteger(raw.elseIf) && raw.elseIf >= 0
          ? Math.min(raw.elseIf, MAX_IF_BRANCHES)
          : 0;
      const nextHasElse = raw.hasElse === true;
      this.elseIfCount_ = nextElseIf;
      this.hasElse_ = nextHasElse;
      this.updateShape_();
    },
    addElseIf_(this: NcIfBlock) {
      if (this.elseIfCount_ >= MAX_IF_BRANCHES || this.isInFlyout || this.workspace.isReadOnly()) return;
      // One event group, so a single undo removes the branch together with its condition.
      const hadGroup = Boolean(Blockly.Events.getGroup());
      if (!hadGroup) Blockly.Events.setGroup(true);
      try {
        mutateWithEvent(
          Blockly,
          this,
          () => {
            this.elseIfCount_ += 1;
            this.updateShape_();
          },
        );
        const slot = this.getInput(`IF${this.elseIfCount_}`)?.connection;
        if (slot && offersGroup(this.workspace, "logika")) {
          const condition = Blockly.serialization.blocks.append(DEFAULT_CONDITION, this.workspace, { recordUndo: true });
          if (condition.outputConnection) slot.connect(condition.outputConnection);
        }
      } finally {
        if (!hadGroup) Blockly.Events.setGroup(false);
      }
    },
    removeElseIfAt_(this: NcIfBlock, index: number) {
      if (index < 1 || index > this.elseIfCount_) return;
      mutateWithEvent(
        Blockly,
        this,
        () => {
          const oldCount = this.elseIfCount_;
          const shifted: Array<{ ifTarget: BlocklyType.Connection | null; doTarget: BlocklyType.Connection | null }> = [];
          for (let j = index + 1; j <= oldCount; j++) {
            const ifTarget = this.getInput(`IF${j}`)?.connection?.targetConnection ?? null;
            const doTarget = this.getInput(`DO${j}`)?.connection?.targetConnection ?? null;
            if (ifTarget) ifTarget.disconnect();
            if (doTarget) doTarget.disconnect();
            shifted.push({ ifTarget, doTarget });
          }
          // Unplug the removed branch's blocks onto the workspace rather than deleting them silently.
          const removedCondition = this.getInputTargetBlock(`IF${index}`);
          if (removedCondition && isPlainCondition(removedCondition)) removedCondition.dispose(false);
          else removedCondition?.outputConnection?.disconnect();
          this.getInput(`DO${index}`)?.connection?.targetConnection?.disconnect();

          for (let j = oldCount; j >= index; j--) {
            if (this.getInput(`DO${j}`)) this.removeInput(`DO${j}`, true);
            if (this.getInput(`THEN${j}`)) this.removeInput(`THEN${j}`, true);
            if (this.getInput(`IF${j}`)) this.removeInput(`IF${j}`, true);
          }

          this.elseIfCount_ = oldCount - 1;
          this.updateShape_();

          // Reconnect shifted branches into their new slot indices.
          shifted.forEach((pair, offset) => {
            const targetIdx = index + offset;
            if (pair.ifTarget) this.getInput(`IF${targetIdx}`)?.connection?.connect(pair.ifTarget);
            if (pair.doTarget) this.getInput(`DO${targetIdx}`)?.connection?.connect(pair.doTarget);
          });
        },
      );
    },
    setHasElse_(this: NcIfBlock, enabled: boolean) {
      if (this.hasElse_ === enabled) return;
      mutateWithEvent(
        Blockly,
        this,
        () => {
          if (!enabled) {
            this.getInput("ELSE")?.connection?.targetConnection?.disconnect();
          }
          this.hasElse_ = enabled;
          this.updateShape_();
        },
      );
    },
    updateShape_(this: NcIfBlock) {
      if (this.getInput("CONTROLS")) {
        this.removeInput("CONTROLS", true);
      }

      // Remove any extra else-if inputs above the target count.
      let existing = 1;
      while (this.getInput(`IF${existing}`)) existing += 1;
      for (let i = existing - 1; i > this.elseIfCount_; i--) {
        if (this.getInput(`DO${i}`)) this.removeInput(`DO${i}`, true);
        if (this.getInput(`THEN${i}`)) this.removeInput(`THEN${i}`, true);
        if (this.getInput(`IF${i}`)) this.removeInput(`IF${i}`, true);
      }

      // Remove else branch if disabled.
      if (!this.hasElse_) {
        if (this.getInput("ELSE")) this.removeInput("ELSE", true);
        if (this.getInput("ELSE_HEAD")) this.removeInput("ELSE_HEAD", true);
      }

      // Add missing else-if rows (always placed before ELSE_HEAD if present).
      const hasElseHead = Boolean(this.getInput("ELSE_HEAD"));
      for (let i = 1; i <= this.elseIfCount_; i++) {
        if (!this.getInput(`IF${i}`)) {
          this.appendValueInput(`IF${i}`).appendField("lain jika");
          const removeBtn = new Blockly.FieldImage(
            MINUS_ICON,
            16,
            16,
            "Hapus cabang lain jika",
            () => {
              this.removeElseIfAt_(i);
            },
          );
          this.appendDummyInput(`THEN${i}`).appendField("maka").appendField(removeBtn);
          this.appendStatementInput(`DO${i}`);
          if (hasElseHead) {
            this.moveInputBefore(`IF${i}`, "ELSE_HEAD");
            this.moveInputBefore(`THEN${i}`, "ELSE_HEAD");
            this.moveInputBefore(`DO${i}`, "ELSE_HEAD");
          }
        }
      }

      // Add else row when enabled.
      if (this.hasElse_ && !this.getInput("ELSE")) {
        const removeElseBtn = new Blockly.FieldImage(MINUS_ICON, 16, 16, "Hapus cabang lainnya", () => {
          this.setHasElse_(false);
        });
        this.appendDummyInput("ELSE_HEAD").appendField("lainnya").appendField(removeElseBtn);
        this.appendStatementInput("ELSE");
      }

      // Bottom control row with inline + buttons (no mutator bubble).
      const controls = this.appendDummyInput("CONTROLS");
      if (this.elseIfCount_ < MAX_IF_BRANCHES) {
        const addElseIfBtn = new Blockly.FieldImage(PLUS_ICON, 16, 16, "Tambah lain jika", () => {
          this.addElseIf_();
        });
        controls.appendField(addElseIfBtn).appendField("lain jika");
      }
      if (!this.hasElse_) {
        const addElseBtn = new Blockly.FieldImage(PLUS_ICON, 16, 16, "Tambah lainnya", () => {
          this.setHasElse_(true);
        });
        controls.appendField(addElseBtn).appendField("lainnya");
      }
    },
  };

  // ---- nc_list: dynamic list items controlled by + / − icons on the block ----
  Blockly.Blocks["nc_list"] = {
    init(this: NcListBlock) {
      this.itemCount_ = 2;
      this.setStyle("daftar_blocks");
      this.setOutput(true, null);
      this.setInputsInline(true);
      this.appendDummyInput("HEADER").appendField("daftar");
      this.setTooltip("Membuat daftar nilai.");
      this.updateShape_();
    },
    saveExtraState(this: NcListBlock) {
      return { items: this.itemCount_ };
    },
    loadExtraState(this: NcListBlock, state: unknown) {
      const raw = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
      const next =
        typeof raw.items === "number" && Number.isInteger(raw.items) && raw.items >= 0
          ? Math.min(raw.items, MAX_LIST_ITEMS)
          : 0;
      this.itemCount_ = next;
      this.updateShape_();
    },
    changeItemCount_(this: NcListBlock, delta: number) {
      const target = Math.max(0, Math.min(MAX_LIST_ITEMS, this.itemCount_ + delta));
      if (target === this.itemCount_) return;
      mutateWithEvent(
        Blockly,
        this,
        () => {
          if (target < this.itemCount_) {
            for (let i = target; i < this.itemCount_; i++) {
              this.getInput(`ITEM${i}`)?.connection?.targetConnection?.disconnect();
            }
          }
          this.itemCount_ = target;
          this.updateShape_();
        },
      );
    },
    updateShape_(this: NcListBlock) {
      if (this.getInput("LIST_CONTROLS")) {
        this.removeInput("LIST_CONTROLS", true);
      }

      let existing = 0;
      while (this.getInput(`ITEM${existing}`)) existing += 1;

      for (let i = existing - 1; i >= this.itemCount_; i--) {
        this.removeInput(`ITEM${i}`, true);
      }
      for (let i = existing; i < this.itemCount_; i++) {
        this.appendValueInput(`ITEM${i}`);
      }

      const controls = this.appendDummyInput("LIST_CONTROLS");
      if (this.itemCount_ < MAX_LIST_ITEMS) {
        controls.appendField(
          new Blockly.FieldImage(PLUS_ICON, 16, 16, "Tambah item daftar", () => {
            this.changeItemCount_(1);
          }),
        );
      }
      if (this.itemCount_ > 0) {
        controls.appendField(
          new Blockly.FieldImage(MINUS_ICON, 16, 16, "Kurangi item daftar", () => {
            this.changeItemCount_(-1);
          }),
        );
      }
    },
  };
}
