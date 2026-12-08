/**
 * Block type definitions and metadata shared by the API interpreter and the web Blockly editor.
 * Every block uses the "nc_" prefix so only our safe, known block set can be parsed or run.
 */

export const STATEMENT_BLOCKS = [
  "nc_function",
  "nc_return",
  "nc_set",
  "nc_change",
  "nc_print",
  "nc_if",
  "nc_repeat",
  "nc_while",
  "nc_for",
  "nc_foreach",
] as const;

export const VALUE_BLOCKS = [
  "nc_get",
  "nc_number",
  "nc_text",
  "nc_bool",
  "nc_arith",
  "nc_compare",
  "nc_logic",
  "nc_not",
  "nc_join",
  "nc_length",
  "nc_list",
  "nc_list_item",
] as const;

export const BLOCK_TYPES = [...STATEMENT_BLOCKS, ...VALUE_BLOCKS] as const;

export type StatementBlockType = (typeof STATEMENT_BLOCKS)[number];
export type ValueBlockType = (typeof VALUE_BLOCKS)[number];
export type BlockType = (typeof BLOCK_TYPES)[number];

export const STATEMENT_BLOCK_SET: ReadonlySet<string> = new Set(STATEMENT_BLOCKS);
export const VALUE_BLOCK_SET: ReadonlySet<string> = new Set(VALUE_BLOCKS);

export const ARITH_OPS = ["ADD", "SUB", "MUL", "DIV", "MOD"] as const;
export type ArithOp = (typeof ARITH_OPS)[number];

export const COMPARE_OPS = ["EQ", "NEQ", "LT", "LTE", "GT", "GTE"] as const;
export type CompareOp = (typeof COMPARE_OPS)[number];

export const LOGIC_OPS = ["AND", "OR"] as const;
export type LogicOp = (typeof LOGIC_OPS)[number];

export const BOOL_VALUES = ["TRUE", "FALSE"] as const;
export type BoolFieldValue = (typeof BOOL_VALUES)[number];

export const ARITH_SYMBOLS: Record<ArithOp, string> = {
  ADD: "+",
  SUB: "-",
  MUL: "*",
  DIV: "/",
  MOD: "%",
};

export const COMPARE_SYMBOLS: Record<CompareOp, string> = {
  EQ: "=",
  NEQ: "!=",
  LT: "<",
  LTE: "<=",
  GT: ">",
  GTE: ">=",
};

export const LOGIC_LABELS: Record<LogicOp, string> = {
  AND: "dan",
  OR: "atau",
};

/** Blocks grouped by toolbox category. */
export const BLOCK_GROUPS = {
  fungsi: ["nc_function", "nc_return"],
  variabel: ["nc_set", "nc_change", "nc_get"],
  nilai: ["nc_number", "nc_text", "nc_bool"],
  matematika: ["nc_arith"],
  logika: ["nc_compare", "nc_logic", "nc_not"],
  jika: ["nc_if"],
  ulangi: ["nc_repeat", "nc_while", "nc_for", "nc_foreach"],
  teks: ["nc_join", "nc_length"],
  daftar: ["nc_list", "nc_list_item", "nc_length"],
  tampilkan: ["nc_print"],
} as const satisfies Record<string, readonly BlockType[]>;

export type BlockGroup = keyof typeof BLOCK_GROUPS;

/** Groups that can be toggled per problem in the toolbox; fungsi, nilai, and tampilkan are always available. */
export const TOOLBOX_GROUPS = [
  "variabel",
  "matematika",
  "logika",
  "jika",
  "ulangi",
  "teks",
  "daftar",
] as const satisfies readonly BlockGroup[];

export type ToolboxGroup = (typeof TOOLBOX_GROUPS)[number];

export const ALWAYS_AVAILABLE_GROUPS = [
  "fungsi",
  "nilai",
  "tampilkan",
] as const satisfies readonly BlockGroup[];

export const GROUP_LABELS: Record<BlockGroup, string> = {
  fungsi: "Fungsi",
  variabel: "Variabel",
  nilai: "Nilai",
  matematika: "Matematika",
  logika: "Logika",
  jika: "Jika",
  ulangi: "Ulangi",
  teks: "Teks",
  daftar: "Daftar",
  tampilkan: "Tampilkan",
};

export type BlockRole = "hat" | "statement" | "value";

export interface BlockMeta {
  type: BlockType;
  role: BlockRole;
  group: BlockGroup;
  label: string;
}

/** Display metadata for every supported block type. */
export const BLOCK_META: Record<BlockType, BlockMeta> = {
  nc_function: { type: "nc_function", role: "hat", group: "fungsi", label: "fungsi" },
  nc_return: { type: "nc_return", role: "statement", group: "fungsi", label: "kembalikan" },
  nc_set: { type: "nc_set", role: "statement", group: "variabel", label: "atur" },
  nc_change: { type: "nc_change", role: "statement", group: "variabel", label: "ubah" },
  nc_print: { type: "nc_print", role: "statement", group: "tampilkan", label: "tampilkan" },
  nc_if: { type: "nc_if", role: "statement", group: "jika", label: "jika" },
  nc_repeat: { type: "nc_repeat", role: "statement", group: "ulangi", label: "ulangi" },
  nc_while: { type: "nc_while", role: "statement", group: "ulangi", label: "selama" },
  nc_for: { type: "nc_for", role: "statement", group: "ulangi", label: "untuk" },
  nc_foreach: { type: "nc_foreach", role: "statement", group: "ulangi", label: "untuk setiap" },
  nc_get: { type: "nc_get", role: "value", group: "variabel", label: "variabel" },
  nc_number: { type: "nc_number", role: "value", group: "nilai", label: "angka" },
  nc_text: { type: "nc_text", role: "value", group: "nilai", label: "teks" },
  nc_bool: { type: "nc_bool", role: "value", group: "nilai", label: "logika" },
  nc_arith: { type: "nc_arith", role: "value", group: "matematika", label: "aritmetika" },
  nc_compare: { type: "nc_compare", role: "value", group: "logika", label: "perbandingan" },
  nc_logic: { type: "nc_logic", role: "value", group: "logika", label: "dan/atau" },
  nc_not: { type: "nc_not", role: "value", group: "logika", label: "bukan" },
  nc_join: { type: "nc_join", role: "value", group: "teks", label: "gabung teks" },
  nc_length: { type: "nc_length", role: "value", group: "teks", label: "panjang" },
  nc_list: { type: "nc_list", role: "value", group: "daftar", label: "daftar" },
  nc_list_item: { type: "nc_list_item", role: "value", group: "daftar", label: "ambil dari daftar" },
};
