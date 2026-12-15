import { describe, expect, it } from "vitest";
import { parseAmount, totals, type Tx } from "./finance";

const tx = (type: Tx["type"], amount: number, deleted = false) =>
  ({ type, amount, deleted }) as Tx;

describe("pul düzgünleri", () => {
  it("möçberi teňňede takyk saklaýar", () => {
    expect(parseAmount("12,50")).toBe(1250);
    expect(parseAmount("0.1")).toBe(10);
  });
  it("nol ýa-da otrisatel möçberi kabul etmeýär", () => {
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
  });
  it("balans ýazgylardan hasaplanýar, pozulanlar hasaba alynmaýar", () => {
    expect(totals([tx("income", 10000), tx("expense", 2550), tx("expense", 999, true)]).balance).toBe(7450);
  });
});
