import { parse, type AnyNode, type Expression, type Function as FunctionNode, type Pattern, type Statement } from "acorn";
import type { Challenge } from "@/lib/api/types";
import { gradeProgram, parseWorkspace, type Value } from "@/lib/block-program";

export type Solution =
  /** `fromCode`: the teacher wrote no block key, these blocks were built from the JavaScript key. */
  { workspace: Record<string, unknown>; fromCode: boolean } | { workspace: null; reason: string };

interface Block {
  type: string;
  id: string;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: Block; shadow?: Block }>;
  extraState?: Record<string, unknown>;
  next?: { block: Block };
  x?: number;
  y?: number;
}

/** The JavaScript uses something that has no block. */
class NoBlock extends Error {}

const ARITH: Record<string, string> = { "+": "ADD", "-": "SUB", "*": "MUL", "/": "DIV", "%": "MOD" };
const COMPARE: Record<string, string> = { "===": "EQ", "==": "EQ", "!==": "NEQ", "!=": "NEQ", "<": "LT", "<=": "LTE", ">": "GT", ">=": "GTE" };

function findFunction(source: string, fn: string): FunctionNode {
  const { body } = parse(source, { ecmaVersion: "latest" });
  for (const node of body) {
    if (node.type === "FunctionDeclaration" && node.id.name === fn) return node;
    if (node.type !== "VariableDeclaration") continue;
    for (const d of node.declarations) {
      if (d.id.type !== "Identifier" || d.id.name !== fn) continue;
      if (d.init?.type === "ArrowFunctionExpression" || d.init?.type === "FunctionExpression") return d.init;
    }
  }
  throw new NoBlock(`fungsi ${fn} tidak ditemukan`);
}

/**
 * Builds the Blockly workspace for a JavaScript function that only uses what our blocks can say. With `exactLoops` a
 * counting loop becomes a "selama", which behaves exactly like the JavaScript; otherwise it becomes the easier to read
 * "untuk … dari … sampai", which counts down instead of stopping when the end lies before the start.
 */
export function codeToWorkspace(source: string, fn: string, params: string[], exactLoops = false): Record<string, unknown> {
  const node = findFunction(source, fn);
  const variables = new Map<string, string>();
  const renamed = new Map<string, string>();
  let ids = 0;

  const block = (type: string, rest: Omit<Block, "type" | "id"> = {}): Block => ({ type, id: `solusi-${++ids}`, ...rest });
  const variable = (name: string) => {
    const shown = renamed.get(name) ?? name;
    if (!variables.has(shown)) variables.set(shown, `var-${variables.size + 1}`);
    return { VAR: { id: variables.get(shown)! } };
  };
  const nameOf = (pattern: Pattern | Expression): string => {
    if (pattern.type !== "Identifier") throw new NoBlock("penugasan ke elemen daftar");
    return pattern.name;
  };
  /** Plain numbers and texts go in as shadows, so they look and edit like the ones from the toolbox. */
  const slot = (value: Block) => (value.type === "nc_number" || value.type === "nc_text" ? { shadow: value } : { block: value });
  const num = (value: number) => block("nc_number", { fields: { NUM: value } });
  const arith = (op: string, a: Block, b: Block) => block("nc_arith", { fields: { OP: op }, inputs: { A: slot(a), B: slot(b) } });
  const plus = (value: Block, delta: number): Block =>
    value.type === "nc_number" ? num(Number(value.fields?.NUM) + delta) : arith(delta < 0 ? "SUB" : "ADD", value, num(Math.abs(delta)));
  const set = (name: string, value: Block) => block("nc_set", { fields: variable(name), inputs: { VALUE: slot(value) } });
  const change = (name: string, value: Block) => block("nc_change", { fields: variable(name), inputs: { DELTA: slot(value) } });
  const get = (name: string) => block("nc_get", { fields: variable(name) });
  const isText = (b: Block) => b.type === "nc_text" || b.type === "nc_join";

  const expr = (e: Expression): Block => {
    switch (e.type) {
      case "ParenthesizedExpression":
        return expr(e.expression);
      case "Literal":
        if (typeof e.value === "number") return num(e.value);
        if (typeof e.value === "string") return block("nc_text", { fields: { TEXT: e.value } });
        if (typeof e.value === "boolean") return block("nc_bool", { fields: { BOOL: e.value ? "TRUE" : "FALSE" } });
        break;
      case "TemplateLiteral": {
        const parts: Block[] = [];
        e.quasis.forEach((q, i) => {
          if (q.value.cooked || i === 0) parts.push(block("nc_text", { fields: { TEXT: q.value.cooked ?? "" } }));
          if (e.expressions[i]) parts.push(expr(e.expressions[i]));
        });
        return parts.reduce((a, b) => block("nc_join", { inputs: { A: slot(a), B: slot(b) } }));
      }
      case "Identifier":
        if (e.name === "undefined") break;
        return get(e.name);
      case "UnaryExpression":
        if (e.operator === "!") return block("nc_not", { inputs: { X: slot(expr(e.argument)) } });
        if (e.operator === "-") {
          const x = expr(e.argument);
          return x.type === "nc_number" ? num(-Number(x.fields?.NUM)) : arith("SUB", num(0), x);
        }
        break;
      case "LogicalExpression":
        if (e.operator === "??") break;
        return block("nc_logic", { fields: { OP: e.operator === "&&" ? "AND" : "OR" }, inputs: { A: slot(expr(e.left)), B: slot(expr(e.right)) } });
      case "BinaryExpression": {
        if (e.left.type === "PrivateIdentifier") break;
        if (!(e.operator in COMPARE) && !(e.operator in ARITH)) break;
        const a = expr(e.left);
        const b = expr(e.right);
        if (e.operator in COMPARE) return block("nc_compare", { fields: { OP: COMPARE[e.operator] }, inputs: { A: slot(a), B: slot(b) } });
        if (e.operator === "+" && (isText(a) || isText(b))) return block("nc_join", { inputs: { A: slot(a), B: slot(b) } });
        return arith(ARITH[e.operator], a, b);
      }
      case "ArrayExpression": {
        const items = e.elements.map((item) => {
          if (!item || item.type === "SpreadElement") throw new NoBlock("penyalinan daftar (...)");
          return slot(expr(item));
        });
        return block("nc_list", { extraState: { items: items.length }, inputs: Object.fromEntries(items.map((s, i) => [`ITEM${i}`, s])) });
      }
      case "MemberExpression": {
        if (e.object.type === "Super" || e.property.type === "PrivateIdentifier") break;
        if (e.computed) {
          return block("nc_list_item", { inputs: { INDEX: slot(plus(expr(e.property), 1)), LIST: slot(expr(e.object)) } });
        }
        if (e.property.type === "Identifier" && e.property.name === "length") return block("nc_length", { inputs: { X: slot(expr(e.object)) } });
        break;
      }
    }
    throw new NoBlock(source.slice(e.start, e.end));
  };

  const chain = (blocks: Block[]): Block | null => {
    for (let i = blocks.length - 2; i >= 0; i--) blocks[i].next = { block: blocks[i + 1] };
    return blocks[0] ?? null;
  };
  const body = (blocks: Block[], name: string) => {
    const first = chain(blocks);
    return first ? { [name]: { block: first } } : {};
  };

  const ifBlock = (branches: { cond: Block; then: Block[] }[], otherwise: Block[] | null): Block =>
    block("nc_if", {
      extraState: { elseIf: branches.length - 1, hasElse: otherwise !== null },
      inputs: Object.assign(
        {},
        ...branches.map((b, i) => ({ [`IF${i}`]: slot(b.cond), ...body(b.then, `DO${i}`) })),
        otherwise ? body(otherwise, "ELSE") : {},
      ),
    });

  /** Uses a value in a statement; `a ? b : c` has no block of its own, so it becomes a "jika" around the statement. */
  const withValue = (e: Expression, make: (value: Block) => Block): Block => {
    const branches: { cond: Block; then: Block[] }[] = [];
    let rest = e;
    for (;;) {
      if (rest.type === "ParenthesizedExpression") rest = rest.expression;
      else if (rest.type === "ConditionalExpression") {
        branches.push({ cond: expr(rest.test), then: [withValue(rest.consequent, make)] });
        rest = rest.alternate;
      } else break;
    }
    const last = make(expr(rest));
    return branches.length > 0 ? ifBlock(branches, [last]) : last;
  };

  /** Variables that started as a number: adding to them is an "ubah … sebesar". */
  const numeric = new Set<string>();

  const effect = (e: Expression): Block[] => {
    if (e.type === "ParenthesizedExpression") return effect(e.expression);
    if (e.type === "SequenceExpression") return e.expressions.flatMap(effect);
    if (e.type === "UpdateExpression") return [change(nameOf(e.argument), num(e.operator === "++" ? 1 : -1))];
    if (e.type === "AssignmentExpression") {
      const name = nameOf(e.left);
      if (e.operator === "=") return [withValue(e.right, (value) => set(name, value))];
      const op = ARITH[e.operator.slice(0, -1)];
      if (op) {
        return [
          withValue(e.right, (value) => {
            if (op === "ADD" && numeric.has(name) && !isText(value)) return change(name, value);
            if (op === "ADD" && isText(value)) return set(name, block("nc_join", { inputs: { A: slot(get(name)), B: slot(value) } }));
            return set(name, arith(op, get(name), value));
          }),
        ];
      }
    }
    if (e.type === "CallExpression" && source.slice(e.callee.start, e.callee.end) === "console.log" && e.arguments.length === 1) {
      const [arg] = e.arguments;
      if (arg.type !== "SpreadElement") return [withValue(arg, (value) => block("nc_print", { inputs: { VALUE: slot(value) } }))];
    }
    throw new NoBlock(source.slice(e.start, e.end));
  };

  const uses = (n: AnyNode, name: string): boolean => new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(source.slice(n.start, n.end));

  const forLoop = (s: Extract<Statement, { type: "ForStatement" }>): Block[] => {
    const { init, test, update } = s;
    const start = init?.type === "VariableDeclaration" && init.declarations.length === 1 ? init.declarations[0] : null;
    if (!exactLoops && start?.init && start.id.type === "Identifier") {
      const name = start.id.name;
      const countsUp =
        test?.type === "BinaryExpression" &&
        (test.operator === "<" || test.operator === "<=") &&
        test.left.type === "Identifier" &&
        test.left.name === name &&
        !uses(test.right, name) &&
        ((update?.type === "UpdateExpression" && update.operator === "++" && update.argument.type === "Identifier" && update.argument.name === name) ||
          (update !== null && update !== undefined && source.slice(update.start, update.end).replace(/\s/g, "") === `${name}+=1`));
      if (countsUp && test?.type === "BinaryExpression") {
        const from = expr(start.init);
        const end = expr(test.right);
        const inner = statement(s.body);
        if (from.type === "nc_number" && !uses(s.body, name)) {
          const times = plus(end, (test.operator === "<=" ? 1 : 0) - Number(from.fields?.NUM));
          const plain = test.operator === "<" && from.fields?.NUM === 0;
          return [block("nc_repeat", { inputs: { TIMES: slot(plain ? end : times), ...body(inner, "DO") } })];
        }
        return [
          block("nc_for", {
            fields: variable(name),
            inputs: { FROM: slot(from), TO: slot(test.operator === "<=" ? end : plus(end, -1)), ...body(inner, "DO") },
          }),
        ];
      }
    }
    const before = !init ? [] : init.type === "VariableDeclaration" ? statement(init) : effect(init);
    const cond = test ? expr(test) : block("nc_bool", { fields: { BOOL: "TRUE" } });
    const inner = [...statement(s.body), ...(update ? effect(update) : [])];
    return [...before, block("nc_while", { inputs: { COND: slot(cond), ...body(inner, "DO") } })];
  };

  const statement = (s: Statement): Block[] => {
    switch (s.type) {
      case "EmptyStatement":
        return [];
      case "BlockStatement":
        return statements(s.body);
      case "ExpressionStatement":
        return s.directive ? [] : effect(s.expression);
      case "ReturnStatement":
        if (!s.argument) break;
        return [withValue(s.argument, (value) => block("nc_return", { inputs: { VALUE: slot(value) } }))];
      case "VariableDeclaration":
        return s.declarations.flatMap((d) => {
          const name = nameOf(d.id);
          if (!d.init) return [];
          if (d.init.type === "Literal" && typeof d.init.value === "number") numeric.add(name);
          return [withValue(d.init, (value) => set(name, value))];
        });
      case "IfStatement": {
        const branches: { cond: Block; then: Block[] }[] = [];
        let rest: Statement | null | undefined = s;
        while (rest?.type === "IfStatement") {
          branches.push({ cond: expr(rest.test), then: statement(rest.consequent) });
          rest = rest.alternate;
        }
        return [ifBlock(branches, rest ? statement(rest) : null)];
      }
      case "WhileStatement":
        return [block("nc_while", { inputs: { COND: slot(expr(s.test)), ...body(statement(s.body), "DO") } })];
      case "ForStatement":
        return forLoop(s);
      case "ForOfStatement": {
        const name = nameOf(s.left.type === "VariableDeclaration" ? s.left.declarations[0].id : s.left);
        return [block("nc_foreach", { fields: variable(name), inputs: { LIST: slot(expr(s.right)), ...body(statement(s.body), "DO") } })];
      }
    }
    throw new NoBlock(source.slice(s.start, s.end).split("\n")[0]);
  };

  const statements = (list: Statement[]): Block[] => {
    const out: Block[] = [];
    for (const s of list) {
      out.push(...statement(s));
      if (s.type === "ReturnStatement") break; // nothing can follow a "kembalikan" block
    }
    return out;
  };

  params.forEach((p) => variable(p));
  node.params.forEach((p, i) => {
    if (params[i]) renamed.set(nameOf(p), params[i]);
  });
  const program =
    node.body.type === "BlockStatement" ? statements(node.body.body) : [withValue(node.body, (value) => block("nc_return", { inputs: { VALUE: slot(value) } }))];
  const hat = block("nc_function", { x: 24, y: 24, extraState: { fn, params: [...params] }, inputs: body(program, "BODY") });
  return {
    blocks: { languageVersion: 0, blocks: [hat] },
    variables: [...variables].map(([name, id]) => ({ name, id })),
  };
}

/**
 * The full answer in blocks, for the teacher's screens only (the API never sends students the keys). The teacher's own
 * block key comes first. Without one, the blocks are built from the JavaScript key and only offered when they pass
 * every test of the problem.
 */
export function solutionFor(challenge: Challenge): Solution {
  const key = parseWorkspace(challenge.blockKey ?? null);
  if (key.program && key.errors.length === 0 && key.program.body.length > 0) {
    return { workspace: challenge.blockKey as Record<string, unknown>, fromCode: false };
  }
  const code = challenge.code;
  if (!code?.reference?.trim()) return { workspace: null, reason: "Soal ini belum punya kunci jawaban." };
  if (code.tests.length === 0) return { workspace: null, reason: "Soal ini belum punya kasus uji untuk memeriksa solusinya." };
  const tests = code.tests.map((t) => ({ args: t.args as Value[], expected: t.expected }));
  try {
    for (const exactLoops of [false, true]) {
      const workspace = codeToWorkspace(code.reference, code.fn, code.params, exactLoops);
      const { program, errors } = parseWorkspace(workspace);
      if (program && errors.length === 0 && gradeProgram(program, tests).every((r) => r.pass)) return { workspace, fromCode: true };
    }
    return { workspace: null, reason: "Kunci JavaScript soal ini belum lolos semua kasus uji saat disusun menjadi blok." };
  } catch (e) {
    if (e instanceof NoBlock) return { workspace: null, reason: `Kunci JavaScript soal ini memakai perintah yang tidak ada bloknya: ${e.message.slice(0, 60)}` };
    return { workspace: null, reason: "Kunci JavaScript soal ini tidak bisa dibaca." };
  }
}
