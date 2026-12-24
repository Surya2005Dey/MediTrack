import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/csv";

describe("csvCell", () => {
  it("does not let text run as a formula, whatever the separator", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("x;=1+1;")).toBe("x;'=1+1;");
    expect(csvCell("x;\t@SUM(A1)")).toBe("x;\t'@SUM(A1)");
    expect(csvCell("Ravi; Kumar")).toBe("Ravi; Kumar");
    expect(csvCell(-5)).toBe("-5");
  });
});
