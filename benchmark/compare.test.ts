import { describe, expect, it } from "vitest";
import { hasOrderBy, percentile, resultSetsMatch } from "./compare.js";

describe("resultSetsMatch", () => {
  it("matches unordered rows with different aliases and numeric formatting", () => {
    const goldCols = ["category", "total_revenue"];
    const goldRows = [
      { category: "Books", total_revenue: "1520.00" },
      { category: "Electronics", total_revenue: "6000.00" },
    ];

    const actualCols = ["cat", "rev"];
    const actualRows = [
      { cat: "electronics", rev: 6000 },
      { cat: "Books", rev: 1520 },
    ];

    expect(resultSetsMatch(goldCols, goldRows, actualCols, actualRows, false)).toBe(true);
  });

  it("enforces row order when ordered=true", () => {
    const cols = ["name"];
    const gold = [{ name: "A" }, { name: "B" }];
    const actual = [{ name: "B" }, { name: "A" }];

    expect(resultSetsMatch(cols, gold, cols, actual, false)).toBe(true);
    expect(resultSetsMatch(cols, gold, cols, actual, true)).toBe(false);
  });

  it("detects mismatched row counts or values", () => {
    const cols = ["cnt"];
    expect(resultSetsMatch(cols, [{ cnt: 5 }], cols, [{ cnt: 6 }], false)).toBe(false);
    expect(resultSetsMatch(cols, [{ cnt: 5 }], cols, [], false)).toBe(false);
  });

  it("detects ORDER BY and computes percentiles", () => {
    expect(hasOrderBy("SELECT name FROM artist ORDER BY name DESC")).toBe(true);
    expect(hasOrderBy("SELECT COUNT(*) FROM artist")).toBe(false);
    expect(percentile([10, 20, 30, 40, 100], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 100], 95)).toBe(100);
  });
});
