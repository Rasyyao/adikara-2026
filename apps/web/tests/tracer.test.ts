import { describe, expect, it } from "vitest";
import { flowToTraceable } from "@/components/tracer/code-converter";
import { executeCode } from "../src/components/tracer/runner";

describe("Code Tracer", () => {
  it("traces simple variable assignments and loop", () => {
    const code = `
let n = 3;
let sum = 0;
for (let i = 1; i <= n; i++) {
  sum += i;
  console.log("val", sum);
}
`;
    const res = executeCode(code);
    expect(res.error).toBeNull();
    expect(res.steps.length).toBeGreaterThan(5);
    expect(res.logs.length).toBe(3);
    expect(res.inputs.length).toBe(2);
    expect(res.inputs[0].name).toBe("n");
  });

  it("supports custom inputs like changing loop count", () => {
    const code = `
let n = 10;
let total = 0;
for (let i = 0; i < n; i++) {
  total += 1;
}
`;
    const res = executeCode(code, { customInputs: { n: "2" } });
    expect(res.error).toBeNull();
    // With n=2, total should be 2
    const finalStep = res.steps[res.steps.length - 1];
    expect(finalStep.vars.total).toBe("2");
  });

  it("handles branch conditions and highlights node", () => {
    const code = `
let score = 85;
let grade = "C";
if (score >= 80) {
  grade = "A";
} else {
  grade = "B";
}
`;
    const res = executeCode(code);
    expect(res.error).toBeNull();
    const finalStep = res.steps[res.steps.length - 1];
    expect(finalStep.vars.grade).toBe('"A"');
  });

  it("gracefully runs C# style syntax without unexpected token error", () => {
    const csCode = `
string nama = "Budi";
int umur = 17;
Console.WriteLine($"Nama: {nama}");
`;
    const res = executeCode(csCode);
    expect(res.error).toBeNull();
    expect(res.steps.length).toBeGreaterThan(0);
    expect(res.totalOutput).toContain("Nama: Budi");
  });

  it("handles arbitrary pseudocode statements with fallback simulation", () => {
    const pseudo = `
Program meminta input nama
Pengguna memasukkan nama = "Budi"
Program menampilkan nama
`;
    const res = executeCode(pseudo);
    expect(res.error).toBeNull();
    expect(res.steps.length).toBe(3);
  });
});

describe("flowToTraceable", () => {
  // the switch-case flow from the board: a decision chain printing month names
  const flow = {
    nodes: [
      { id: "s", kind: "start", label: "Mulai" },
      { id: "in", kind: "step", label: "Input angka" },
      { id: "d1", kind: "decision", label: "Angka == 1?" },
      { id: "p1", kind: "step", label: "Tampilkan Januari" },
      { id: "d2", kind: "decision", label: "Angka == 2?" },
      { id: "p2", kind: "step", label: "Tampilkan Februari" },
      { id: "e", kind: "end", label: "Selesai" },
    ],
    edges: [
      { from: "s", to: "in", label: null },
      { from: "in", to: "d1", label: null },
      { from: "d1", to: "p1", label: "Ya" },
      { from: "d1", to: "d2", label: "Tidak" },
      { from: "d2", to: "p2", label: "Ya" },
      { from: "d2", to: "e", label: "Tidak" },
      { from: "p1", to: "e", label: null },
      { from: "p2", to: "e", label: null },
    ],
  } as Parameters<typeof flowToTraceable>[0];

  it("prints words as text, binds names in any case, and runs the branch the input picks", () => {
    const { code, lineNodes } = flowToTraceable(flow);
    expect(code).not.toMatch(/Mulai/);
    expect(code).toContain('console.log("Januari")');
    const result = executeCode(code, { customInputs: { angka: "2" }, maxSteps: 600 });
    expect(result.error).toBeFalsy();
    expect(result.inputs.map((i) => i.name)).toContain("angka");
    expect(result.totalOutput.trim()).toBe("Februari");
    expect(lineNodes[code.split("\n").findIndex((l) => l.includes("Februari"))]).toBe("p2");
  });

  it("declares a name a condition reads that nothing set, as an input", () => {
    const { code } = flowToTraceable({
      nodes: [
        { id: "d", kind: "decision", label: "nilai >= 75?" },
        { id: "a", kind: "step", label: "Tampilkan Lulus" },
        { id: "e", kind: "end", label: "Selesai" },
      ],
      edges: [
        { from: "d", to: "a", label: "Ya" },
        { from: "d", to: "e", label: "Tidak" },
        { from: "a", to: "e", label: null },
      ],
    } as Parameters<typeof flowToTraceable>[0]);
    const result = executeCode(code, { maxSteps: 100 });
    expect(result.error).toBeFalsy();
    expect(result.inputs.map((i) => i.name)).toEqual(["nilai"]);
  });
});
