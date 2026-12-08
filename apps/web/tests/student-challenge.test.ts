import { describe, expect, it } from "vitest";
import { asStudentChallenge, DEFAULT_TOOLBOX } from "@/components/problems/student-challenge";
import type { Challenge } from "@/lib/api/types";

function makeChallenge(overrides: Partial<Challenge> = {}): Challenge {
  return {
    prompt: "Tentukan apakah nilai siswa tuntas (>= 75) atau remedial.",
    hint: "Gunakan blok jika dengan perbandingan nilai >= 75.",
    toolbox: [...DEFAULT_TOOLBOX],
    blockKey: null,
    allowCode: overrides.code === null ? false : true,
    ordered: true,
    blocks: [],
    solution: [],
    code: {
      fn: "cekKelulusan",
      params: ["nilai"],
      starter: "function cekKelulusan(nilai) {\n  \n}\n",
      reference: 'function cekKelulusan(nilai) {\n  return nilai >= 75 ? "Tuntas" : "Remedial";\n}\n',
      tests: [
        { args: [80], expected: "Tuntas" },
        { args: [60], expected: "Remedial" },
        { args: [75], expected: "Tuntas" },
        { args: [74], expected: "Remedial" },
      ],
    },
    ...overrides,
  };
}

describe("asStudentChallenge", () => {
  it("falls back to the first 2 tests as examples and counts the rest as hidden when none are flagged", () => {
    const student = asStudentChallenge(makeChallenge());
    expect(student.fn).toBe("cekKelulusan");
    expect(student.params).toEqual(["nilai"]);
    expect(student.examples).toEqual([
      { args: [80], expected: "Tuntas" },
      { args: [60], expected: "Remedial" },
    ]);
    expect(student.hidden_tests).toBe(2);
    expect(student.allow_code).toBe(true);
    expect(student.starter).toContain("function cekKelulusan(nilai)");
  });

  it("uses tests flagged with example=true and counts unflagged tests as hidden", () => {
    const challenge = makeChallenge({
      code: {
        fn: "cekKelulusan",
        params: ["nilai"],
        starter: "function cekKelulusan(nilai) {}",
        reference: "",
        tests: [
          { args: [80], expected: "Tuntas", example: false },
          { args: [60], expected: "Remedial", example: true },
          { args: [75], expected: "Tuntas", example: true },
          { args: [74], expected: "Remedial", example: true },
          { args: [0], expected: "Remedial" },
        ],
      },
    });
    const student = asStudentChallenge(challenge);
    expect(student.examples).toEqual([
      { args: [60], expected: "Remedial" },
      { args: [75], expected: "Tuntas" },
      { args: [74], expected: "Remedial" },
    ]);
    expect(student.hidden_tests).toBe(2);
  });

  it("uses the default toolbox when challenge.toolbox is missing or empty, and keeps custom groups otherwise", () => {
    expect(asStudentChallenge(makeChallenge()).toolbox).toEqual([...DEFAULT_TOOLBOX]);
    expect(asStudentChallenge(makeChallenge({ toolbox: [] })).toolbox).toEqual([
      "variabel",
      "matematika",
      "logika",
      "jika",
      "ulangi",
    ]);
    expect(asStudentChallenge(makeChallenge({ toolbox: ["variabel", "teks", "daftar"] })).toolbox).toEqual([
      "variabel",
      "teks",
      "daftar",
    ]);
  });

  it("respects explicit allowCode and handles challenges without a code task", () => {
    expect(asStudentChallenge(makeChallenge({ allowCode: false })).allow_code).toBe(false);

    const blocksOnly = asStudentChallenge(makeChallenge({ code: null }));
    expect(blocksOnly.fn).toBe("selesaikan");
    expect(blocksOnly.params).toEqual([]);
    expect(blocksOnly.examples).toEqual([]);
    expect(blocksOnly.hidden_tests).toBe(0);
    expect(blocksOnly.allow_code).toBe(false);
    expect(blocksOnly.starter).toContain("function selesaikan()");
  });
});
