import { describe, expect, it } from "vitest";
import { formatLiteral, parseLiteral } from "@/components/problems/test-literal";
import type { Json } from "@/lib/api/types";

describe("parseLiteral", () => {
  it("mengurai bilangan bulat, negatif, dan desimal sebagai angka", () => {
    expect(parseLiteral("80")).toBe(80);
    expect(parseLiteral(" 0 ")).toBe(0);
    expect(parseLiteral("-12")).toBe(-12);
    expect(parseLiteral("3.14")).toBe(3.14);
    expect(parseLiteral("-0.5")).toBe(-0.5);
  });

  it("mengurai teks bertanda kutip maupun teks biasa sebagai string", () => {
    expect(parseLiteral('"tuntas"')).toBe("tuntas");
    expect(parseLiteral('"75"')).toBe("75");
    expect(parseLiteral('"true"')).toBe("true");
    expect(parseLiteral('"halo \\"dunia\\""')).toBe('halo "dunia"');
    expect(parseLiteral("tuntas")).toBe("tuntas");
    expect(parseLiteral("  Nilai bagus  ")).toBe("Nilai bagus");
    expect(parseLiteral("")).toBe("");
    expect(parseLiteral("   ")).toBe("");
  });

  it("mengurai nilai boolean dan null", () => {
    expect(parseLiteral("true")).toBe(true);
    expect(parseLiteral("false")).toBe(false);
    expect(parseLiteral("null")).toBe(null);
  });

  it("mengurai daftar JSON yang valid dan mengembalikan teks jika format rusak", () => {
    expect(parseLiteral("[1, 2]")).toEqual([1, 2]);
    expect(parseLiteral('["a", true, 3]')).toEqual(["a", true, 3]);
    expect(parseLiteral("[]")).toEqual([]);
    expect(parseLiteral("[[1, 2], [3]]")).toEqual([[1, 2], [3]]);
    expect(parseLiteral("[tidak valid")).toBe("[tidak valid");
  });
});

describe("formatLiteral", () => {
  it("menjaga bolak-balik nilai dengan parseLiteral secara konsisten", () => {
    const samples: Json[] = [
      80,
      -3.5,
      0,
      "tuntas",
      "75",
      "true",
      "false",
      "null",
      "[1,2]",
      "  spasi  ",
      "",
      true,
      false,
      null,
      [1, 2, "a"],
    ];
    for (const sample of samples) {
      expect(parseLiteral(formatLiteral(sample))).toEqual(sample);
    }
    expect(formatLiteral("tuntas")).toBe("tuntas");
    expect(formatLiteral("75")).toBe('"75"');
    expect(formatLiteral("true")).toBe('"true"');
    expect(formatLiteral([1, 2])).toBe("[1,2]");
  });
});
