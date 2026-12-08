import { describe, expect, it } from "vitest";
import { argsEqual, formatInput, parseInput } from "@/components/problems/run-input";
import type { Json } from "@/lib/api/types";

describe("parseInput", () => {
  it("parses integers, negatives, and decimals as numbers", () => {
    expect(parseInput("75")).toBe(75);
    expect(parseInput(" 0 ")).toBe(0);
    expect(parseInput("-12")).toBe(-12);
    expect(parseInput("3.14")).toBe(3.14);
    expect(parseInput("-0.5")).toBe(-0.5);
  });

  it("parses quoted strings and plain text as strings", () => {
    expect(parseInput('"Tuntas"')).toBe("Tuntas");
    expect(parseInput('"75"')).toBe("75");
    expect(parseInput('"true"')).toBe("true");
    expect(parseInput("Tuntas")).toBe("Tuntas");
    expect(parseInput("  Budi Santoso  ")).toBe("Budi Santoso");
    expect(parseInput("")).toBe("");
    expect(parseInput("   ")).toBe("");
  });

  it("parses booleans and null", () => {
    expect(parseInput("true")).toBe(true);
    expect(parseInput("false")).toBe(false);
    expect(parseInput("benar")).toBe(true);
    expect(parseInput("salah")).toBe(false);
    expect(parseInput("null")).toBe(null);
  });

  it("parses valid JSON arrays and falls back to string on malformed brackets", () => {
    expect(parseInput("[1, 2, 3]")).toEqual([1, 2, 3]);
    expect(parseInput('["a", true, 4]')).toEqual(["a", true, 4]);
    expect(parseInput("[]")).toEqual([]);
    expect(parseInput("[[1, 2], [3]]")).toEqual([[1, 2], [3]]);
    expect(parseInput("[bukan json")).toBe("[bukan json");
  });
});

describe("formatInput", () => {
  it("round-trips values cleanly through parseInput", () => {
    const samples: Json[] = [75, -3.5, "Tuntas", "75", "true", true, false, null, [1, 2, "a"]];
    for (const val of samples) {
      expect(parseInput(formatInput(val))).toEqual(val);
    }
    expect(formatInput("Tuntas")).toBe("Tuntas");
    expect(formatInput("75")).toBe('"75"');
  });
});

describe("argsEqual", () => {
  it("compares argument lists using canonical representation", () => {
    expect(argsEqual([75], [75])).toBe(true);
    expect(argsEqual([75], ["75"])).toBe(false);
    expect(argsEqual([4, 3], [4, 3])).toBe(true);
    expect(argsEqual([4, 3], [3, 4])).toBe(false);
    expect(argsEqual([[1, 2], "ok"], [[1, 2], "ok"])).toBe(true);
    expect(argsEqual([1], [1, 2])).toBe(false);
  });
});
