// Lovable Cloud bilen işleýän maglumat gatlagy: sessiýa, maşgala we ähli tablisalar.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Budget, Cat, Debt, Family, Member, ShoppingItem, Tx, TxType } from "@/lib/finance";

// ---------- Sessiýa ----------
export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);
  return session;
}

// ---------- Maşgala ----------
interface FamilyState { family: Family; members: Member[]; me: Member }

export function useFamily(userId: string | undefined) {
  return useQuery({
    queryKey: ["family", userId],
    enabled: !!userId,
    queryFn: async (): Promise<FamilyState | null> => {
      if (!userId) return null;
      const { data: mine, error } = await supabase
        .from("family_members").select("id, family_id, display_name").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      if (!mine) return null;
      const [{ data: fam, error: e2 }, { data: mems, error: e3 }] = await Promise.all([
        supabase.from("families").select("id, name, join_code").eq("id", mine.family_id).single(),
        supabase.from("family_members").select("id, user_id, display_name").eq("family_id", mine.family_id).order("created_at"),
      ]);
      if (e2) throw e2;
      if (e3) throw e3;
      return {
        family: { id: fam.id, name: fam.name, joinCode: fam.join_code },
        members: (mems ?? []).map((m) => ({ id: m.id, userId: m.user_id, name: m.display_name })),
        me: { id: mine.id, userId: userId, name: mine.display_name },
      };
    },
  });
}

export async function createFamily(name: string, displayName: string) {
  const { error } = await supabase.rpc("create_family", { _name: name, _display_name: displayName });
  if (error) throw error;
}

export async function joinFamily(code: string, displayName: string) {
  const { error } = await supabase.rpc("join_family", { _code: code, _display_name: displayName });
  if (error) throw new Error(error.message.includes("bad_code") ? "bad_code" : error.message);
}

// ---------- Gözgözellik (realtime) ----------
export function useRealtime(familyId: string | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!familyId) return;
    const channel = supabase
      .channel(`family-${familyId}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions", filter: `family_id=eq.${familyId}` },
        () => qc.invalidateQueries({ queryKey: ["tx", familyId] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "budgets", filter: `family_id=eq.${familyId}` },
        () => qc.invalidateQueries({ queryKey: ["budgets", familyId] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "debts", filter: `family_id=eq.${familyId}` },
        () => qc.invalidateQueries({ queryKey: ["debts", familyId] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_items", filter: `family_id=eq.${familyId}` },
        () => qc.invalidateQueries({ queryKey: ["shopping", familyId] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "family_members", filter: `family_id=eq.${familyId}` },
        () => qc.invalidateQueries({ queryKey: ["family"] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "categories", filter: `family_id=eq.${familyId}` },
        () => qc.invalidateQueries({ queryKey: ["categories", familyId] }))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [familyId, qc]);
}

// ---------- Amallar ----------
export function useTx(familyId: string | undefined) {
  return useQuery({
    queryKey: ["tx", familyId],
    enabled: !!familyId,
    queryFn: async (): Promise<Tx[]> => {
      if (!familyId) return [];
      const rows: Tx[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from("transactions").select("*")
          .eq("family_id", familyId).eq("deleted", false)
          .order("date", { ascending: false }).order("id").range(offset, offset + 999);
        if (error) throw error;
        rows.push(...(data ?? []).map((r) => ({
          id: r.id, type: r.type as TxType, amount: r.amount, category: r.category,
          note: r.note, date: r.date, member: r.member_name, updatedAt: r.updated_at, deleted: r.deleted,
        })));
        if (!data || data.length < 1000) return rows;
      }
    },
  });
}

export async function addTx(familyId: string, userId: string, member: string,
  t: { type: TxType; amount: number; category: string; note: string; date: string }) {
  const { error } = await supabase.from("transactions").insert({
    family_id: familyId, user_id: userId, member_name: member,
    type: t.type, amount: t.amount, category: t.category, note: t.note, date: t.date,
  });
  if (error) throw error;
}

export async function updateTx(id: string, t: { type: TxType; amount: number; category: string; note: string; date: string }) {
  const { error } = await supabase.from("transactions")
    .update({ ...t, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function deleteTx(id: string) {
  const { error } = await supabase.from("transactions")
    .update({ deleted: true, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

// ---------- Býujet ----------
export function useBudgets(familyId: string | undefined) {
  return useQuery({
    queryKey: ["budgets", familyId],
    enabled: !!familyId,
    queryFn: async (): Promise<Budget[]> => {
      if (!familyId) return [];
      const { data, error } = await supabase.from("budgets").select("*").eq("family_id", familyId);
      if (error) throw error;
      return (data ?? []).map((r) => ({ id: r.id, category: r.category, monthlyLimit: r.monthly_limit }));
    },
  });
}

export async function setBudget(familyId: string, category: string, monthlyLimit: number) {
  const { error } = await supabase.from("budgets")
    .upsert({ family_id: familyId, category, monthly_limit: monthlyLimit }, { onConflict: "family_id,category" });
  if (error) throw error;
}

export async function removeBudget(id: string) {
  const { error } = await supabase.from("budgets").delete().eq("id", id);
  if (error) throw error;
}

// ---------- Karz-daňys ----------
export function useDebts(familyId: string | undefined) {
  return useQuery({
    queryKey: ["debts", familyId],
    enabled: !!familyId,
    queryFn: async (): Promise<Debt[]> => {
      if (!familyId) return [];
      const { data, error } = await supabase.from("debts").select("*").eq("family_id", familyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.id, direction: r.direction as Debt["direction"], person: r.person, amount: r.amount,
        note: r.note, member: r.member_name, settled: r.settled, createdAt: r.created_at,
      }));
    },
  });
}

export async function addDebt(familyId: string, userId: string, member: string,
  d: { direction: Debt["direction"]; person: string; amount: number; note: string }) {
  const { error } = await supabase.from("debts").insert({
    family_id: familyId, user_id: userId, member_name: member,
    direction: d.direction, person: d.person, amount: d.amount, note: d.note,
  });
  if (error) throw error;
}

export async function settleDebt(id: string, settled: boolean) {
  const { error } = await supabase.from("debts").update({ settled }).eq("id", id);
  if (error) throw error;
}

export async function deleteDebt(id: string) {
  const { error } = await supabase.from("debts").delete().eq("id", id);
  if (error) throw error;
}

// ---------- Söwda sanawy ----------
export function useShopping(familyId: string | undefined) {
  return useQuery({
    queryKey: ["shopping", familyId],
    enabled: !!familyId,
    queryFn: async (): Promise<ShoppingItem[]> => {
      if (!familyId) return [];
      const { data, error } = await supabase.from("shopping_items").select("*").eq("family_id", familyId)
        .order("bought").order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.id, name: r.name, note: r.note, member: r.member_name,
        bought: r.bought, createdAt: r.created_at, boughtAt: r.bought_at,
      }));
    },
  });
}

export async function addItem(familyId: string, userId: string, member: string, name: string, note: string) {
  const { error } = await supabase.from("shopping_items").insert({
    family_id: familyId, user_id: userId, member_name: member, name, note,
  });
  if (error) throw error;
}

export async function toggleItem(id: string, bought: boolean) {
  const { error } = await supabase.from("shopping_items")
    .update({ bought, bought_at: bought ? new Date().toISOString() : null }).eq("id", id);
  if (error) throw error;
}

export async function deleteItem(id: string) {
  const { error } = await supabase.from("shopping_items").delete().eq("id", id);
  if (error) throw error;
}

export async function clearBought(familyId: string) {
  const { error } = await supabase.from("shopping_items").delete().eq("family_id", familyId).eq("bought", true);
  if (error) throw error;
}

// ---------- Kategoriýalar ----------
export function useCategories(familyId: string | undefined) {
  return useQuery({
    queryKey: ["categories", familyId],
    enabled: !!familyId,
    refetchInterval: 15_000,
    queryFn: async (): Promise<Cat[]> => {
      if (!familyId) return [];
      const { data, error } = await supabase.from("categories").select("*").eq("family_id", familyId)
        .order("created_at").order("name");
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.id, kind: r.kind as TxType, name: r.name, deleted: r.deleted, updatedAt: r.updated_at,
      }));
    },
  });
}

/** Täze kategoriýa goşmak (öň pozulan bolsa, ony ýene dikeldýär). */
export async function addCategory(familyId: string, kind: TxType, name: string) {
  const { error } = await supabase.from("categories")
    .upsert({ family_id: familyId, kind, name: name.trim(), deleted: false, updated_at: new Date().toISOString() },
      { onConflict: "family_id,kind,name" });
  if (error) throw error;
}

/** Kategoriýany pozmak: ýazgy pozulmaýar, diňe "pozulan" diýlip bellenilýär. */
export async function removeCategory(id: string) {
  const { error } = await supabase.from("categories")
    .update({ deleted: true, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}
