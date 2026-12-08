import type { FlowEdge, FlowNode } from "@/components/session/board/visual";
import { pseudocodeOf } from "@/components/session/board/pseudocode";

const JS_WORDS = new Set(["true", "false", "null", "undefined", "typeof", "length", "Math", "String", "Number", "console", "log"]);

/** Names a condition reads: each bound to the declared variable of the same name in any case, or declared up front. */
function bindNames(expr: string, declaredVars: Set<string>, missing: Set<string>): string {
  // strings stay as they are; only bare identifiers outside quotes are looked at
  return expr.replace(/("[^"]*"|'[^']*'|`[^`]*`)|(\.?)\b([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g, (whole, str: string | undefined, dot: string, name: string) => {
    if (str || dot || JS_WORDS.has(name)) return whole;
    if (declaredVars.has(name)) return whole;
    const same = [...declaredVars].find((v) => v.toLowerCase() === name.toLowerCase());
    if (same) return same;
    missing.add(name);
    return whole;
  });
}

/** Converts Indonesian or multi-language pseudocode condition into JavaScript expression. */
function jsCondition(cond: string, declaredVars: Set<string>, missing: Set<string>): string {
  let c = cond.replace(/[?？]\s*$/, "").trim();
  // Replace Indonesian logic keywords
  c = c.replace(/\bDAN\b/gi, "&&");
  c = c.replace(/\bATAU\b/gi, "||");
  c = c.replace(/\bTIDAK\s*\(/gi, "!(");
  c = c.replace(/\bTIDAK\b/gi, "!");
  c = c.replace(/\bSAMA DENGAN\b/gi, "===");
  c = c.replace(/\bTIDAK SAMA\b/gi, "!==");
  // C# / Python booleans
  c = c.replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false");
  // a lone "=" in a question means comparison ("angka = 1?")
  c = c.replace(/([^=!<>])=([^=])/g, "$1===$2");
  return bindNames(c, declaredVars, missing);
}

/** Converts an action/statement step into clean, executable JavaScript. */
function jsStatement(stmt: string, declaredVars: Set<string>): string {
  const s = stmt.replace(/;\s*$/, "").trim();

  // 1. C# / Java print statements: Console.WriteLine(...), System.out.println(...)
  const csPrint = /^(?:Console\.Write(?:Line)?|System\.out\.println?)\s*\((.*)\)$/i.exec(s);
  if (csPrint) {
    let inner = csPrint[1].trim();
    // C# string interpolation: $"Nama: {nama}" -> `Nama: ${nama}`
    if (inner.startsWith('$"') && inner.endsWith('"')) {
      inner = "`" + inner.slice(2, -1).replace(/\{([^}]+)\}/g, "${$1}") + "`";
    }
    return `console.log(${inner || '""'});`;
  }

  // 2. Generic print/log statements: "tampilkan(...)", "cetak(...)", "print(...)", "menampilkan ..."
  const printMatch = /^(?:tampilkan|cetak|print|tulis|output|menampilkan)\s*[:\(]?\s*(.*?)\)?$/i.exec(s);
  if (printMatch && printMatch[1]) {
    const content = printMatch[1].trim();
    // Check if it's already a string or variable expression
    if (/^["'`]/.test(content)) return `console.log(${content});`;
    if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(content)) {
      const known = [...declaredVars].find((v) => v.toLowerCase() === content.toLowerCase());
      // "Tampilkan Januari" prints the word; "Tampilkan hasil" prints the variable
      return known ? `console.log(${known});` : `console.log(${JSON.stringify(content)});`;
    }
    // If it mentions variable names e.g. "nama dan umur", log them
    if (content.includes(" dan ")) {
      const parts = content.split(" dan ").map((p) => p.trim()).filter((p) => declaredVars.has(p));
      if (parts.length > 0) {
        return `console.log(${JSON.stringify(content + ":")}, ${parts.join(", ")});`;
      }
    }
    return `console.log(${JSON.stringify(content)});`;
  }

  // 3. C# / Java typed declarations: "string nama = Console.ReadLine()", "int umur = 17"
  const typedDecl = /^(?:string|int|float|double|bool|char|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(.*)$/i.exec(s);
  if (typedDecl) {
    const varName = typedDecl[1];
    let rhs = typedDecl[2].trim();
    if (/Console\.ReadLine\(\)|int\.Parse|Convert\./i.test(rhs)) {
      rhs = rhs.includes("int") ? "20" : '"Budi"';
    }
    declaredVars.add(varName);
    return `let ${varName} = ${rhs};`;
  }

  // 4. Input requests: "Program meminta input nama", "Pengguna memasukkan nama", "input nama"
  const inputMatch = /(?:meminta input|masukkan|input)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/i.exec(s);
  if (inputMatch) {
    const varName = inputMatch[1];
    const isNum = /umur|angka|nilai|jumlah|tinggi|berat/i.test(varName);
    const mockVal = isNum ? "17" : '"Budi"';
    if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      return `let ${varName} = ${mockVal}; // ${s}`;
    }
    return `${varName} = ${mockVal}; // ${s}`;
  }

  // 5. Assignment: "x = 5", "let x = 5", "isi x dengan 5"
  const assignMatch = /^(?:isi|set|masukkan)?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?:=|dengan)\s*(.+)$/i.exec(s);
  if (assignMatch && !assignMatch[2].includes(" ")) {
    const varName = assignMatch[1];
    const val = assignMatch[2].trim();
    if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      return `let ${varName} = ${val};`;
    }
    return `${varName} = ${val};`;
  }

  // 6. JS Declaration: "let x = 1" or "const x = 1"
  const declMatch = /^(let|const|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/i.exec(s);
  if (declMatch) {
    declaredVars.add(declMatch[2]);
    return s.endsWith(";") ? s : `${s};`;
  }

  // 7. Single identifier e.g. "nama"
  if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(s)) {
    if (!declaredVars.has(s)) {
      declaredVars.add(s);
      return `let ${s} = "Contoh";`;
    }
    return `console.log(${s});`;
  }

  // 8. If text is a descriptive sentence with spaces that would cause JS syntax error, turn into log
  if (s.includes(" ")) {
    return `console.log(${JSON.stringify(">> " + s)});`;
  }

  return s.endsWith(";") ? s : `${s};`;
}

/** JavaScript for a flow, and the flow node each line of it stands for (null for a closing brace or a declaration). */
export interface TraceableCode {
  code: string;
  /** `lineNodes[i]` is the node of line i + 1. */
  lineNodes: (string | null)[];
}

/**
 * Converts a flowchart into clean, executable JavaScript that the tracer can run, remembering which flow node each
 * line comes from so the tracer can light the diagram up as it steps. Names a condition reads that nothing set
 * become inputs at the top, so the class can change them and watch the other branch run.
 */
export function flowToTraceable(flow: { nodes: FlowNode[]; edges: FlowEdge[] }): TraceableCode {
  const lines = pseudocodeOf(flow);
  const declaredVars = new Set<string>();
  const missing = new Set<string>();
  const body: { text: string; node: string | null }[] = [];
  const push = (text: string, node: string | null) => body.push({ text, node });

  for (const line of lines) {
    const text = line.text.trim();
    const indentStr = "  ".repeat(line.indent);
    if (line.kind === "start" || line.kind === "end") continue;
    if (line.kind === "while") {
      const match = /^SELAMA\s+(.*?)\s+LAKUKAN$/i.exec(text);
      push(`${indentStr}while (${match ? jsCondition(match[1], declaredVars, missing) : "false"}) {`, line.node);
    } else if (line.kind === "endwhile" || line.kind === "endif") {
      push(`${indentStr}}`, null);
    } else if (line.kind === "if") {
      const match = /^JIKA\s+(.*?)\s+MAKA$/i.exec(text);
      push(`${indentStr}if (${match ? jsCondition(match[1], declaredVars, missing) : "true"}) {`, line.node);
    } else if (line.kind === "else") {
      push(`${indentStr}} else {`, null);
    } else if (line.kind === "step") {
      push(`${indentStr}${jsStatement(text, declaredVars)}`, line.node);
    } else if (line.kind === "goto") {
      push(`${indentStr}// ${text}`, line.node);
    }
  }

  // If no output statements were found, add a final console.log for primary variables
  if (!body.some((l) => l.text.includes("console.log")) && declaredVars.size > 0) {
    push(`console.log("Hasil akhir:", ${Array.from(declaredVars).join(", ")});`, null);
  }
  const head = [...missing].filter((n) => !declaredVars.has(n)).map((n) => ({ text: `let ${n} = 1; // ubah nilainya untuk mencoba cabang lain`, node: null }));
  const all = [...head, ...body];
  if (all.length === 0) return { code: "// Program alur kosong", lineNodes: [null] };
  return { code: all.map((l) => l.text).join("\n"), lineNodes: all.map((l) => l.node) };
}

/** Converts a flowchart or pseudocode lines into clean, executable JavaScript that the tracer can run. */
export function flowToJavaScript(flow: { nodes: FlowNode[]; edges: FlowEdge[] }): string {
  return flowToTraceable(flow).code;
}
