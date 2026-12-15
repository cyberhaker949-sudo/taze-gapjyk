import { describe, expect, it } from "vitest";
import { activeCategories, budgetWarnings, hasCategory, shoppingSections, type Cat, type Tx, type ShoppingItem, type TxType } from "./finance";

const now = new Date(2026, 10, 13, 10);
const expense = (amount: number, date = now): Tx => ({
  id: "tx", type: "expense", amount, category: "Azyk", note: "", member: "Aman",
  date: date.toISOString(), updatedAt: date.toISOString(), deleted: false,
});
const budget = { id: "b", category: "Azyk", monthlyLimit: 50000 };
const item = (id: string, bought: boolean): ShoppingItem => ({
  id, bought, name: id, note: "", member: "Aman", createdAt: now.toISOString(), boughtAt: null,
});

describe("maşgala mümkinçilikleri", () => {
  it("aýlyk çäge ýetende çykdajyny duýduryşa goşýar", () => {
    expect(budgetWarnings([expense(55000)], [budget], now)[0]?.used).toBe(55000);
    expect(budgetWarnings([expense(10000, new Date(2026, 9, 13))], [budget], now)).toHaveLength(0);
  });
  it("öňünden duýduryşy 80 göterimde görkezýär", () => {
    expect(budgetWarnings([expense(39999)], [budget], now)).toHaveLength(0);
    expect(budgetWarnings([expense(40000)], [budget], now)).toHaveLength(1);
  });
  it("alynan zady almaly sanawdan aýyrýar", () => {
    const sections = shoppingSections([item("un", false), item("çaý", true)]);
    expect(sections.toBuy.map((i) => i.id)).toEqual(["un"]);
    expect(sections.bought.map((i) => i.id)).toEqual(["çaý"]);
  });
});

const cat = (name: string, kind: TxType, deleted = false): Cat =>
  ({ id: name, kind, name, deleted, updatedAt: now.toISOString() });

describe("kategoriýalar", () => {
  it("pozulan kategoriýany sanawdan aýyrýar", () => {
    const rows = [cat("Azyk", "expense"), cat("Ulag", "expense", true), cat("Aýlyk", "income")];
    expect(activeCategories(rows, "expense")).toEqual(["Azyk"]);
    expect(activeCategories(rows, "income")).toEqual(["Aýlyk"]);
  });
  it("kategoriýanyň barlygyny köp harpa duýgur däl barlaýar", () => {
    expect(hasCategory(["Azyk"], " azyk ")).toBe(true);
    expect(hasCategory(["Azyk"], "Ulag")).toBe(false);
  });
  it("ähli kategoriýalar pozulanda sanaw boş galýar", () => {
    expect(activeCategories([cat("Geýim", "expense", true), cat("Ulag", "expense", true)], "expense")).toEqual([]);
  });
});