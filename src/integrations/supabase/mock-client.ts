import type { createClient, Session } from "@supabase/supabase-js";
import type { Database } from "./types";
import { EXPENSE_CATS, INCOME_CATS } from "@/lib/finance";

type Row = Record<string, unknown>;
type QueryResult = { data: unknown; error: { message: string } | null };

const tables = new Map<string, Row[]>([
  ["families", []],
  ["family_members", []],
  ["transactions", []],
  ["budgets", []],
  ["debts", []],
  ["shopping_items", []],
  ["categories", []],
]);

let currentSession: Session | null = null;
const authListeners = new Set<(event: string, session: Session | null) => void>();
const users = new Map<string, { id: string; email: string; password: string }>();

function getTable(name: string): Row[] {
  let rows = tables.get(name);
  if (!rows) {
    rows = [];
    tables.set(name, rows);
  }
  return rows;
}

function notifyAuth(event: string, session: Session | null) {
  for (const cb of authListeners) cb(event, session);
}

function makeSession(id: string, email: string): Session {
  return {
    access_token: `mock.${id}.token`,
    refresh_token: `mock-refresh-${id}`,
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id,
      email,
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: new Date().toISOString(),
    },
  };
}

class MockQueryBuilder implements PromiseLike<QueryResult> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private filters: Array<[string, unknown]> = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private sliceRange: [number, number] | null = null;
  private payload: Row | Row[] | null = null;
  private conflictCols: string[] = [];
  private singleMode: "none" | "single" | "maybe" = "none";

  constructor(private readonly table: string) {}

  select(_columns?: string) {
    return this;
  }

  insert(data: Row | Row[]) {
    this.op = "insert";
    this.payload = data;
    return this;
  }

  update(data: Row) {
    this.op = "update";
    this.payload = data;
    return this;
  }

  upsert(data: Row | Row[], opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = data;
    this.conflictCols = opts?.onConflict ? opts.onConflict.split(",").map((s) => s.trim()) : [];
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push([col, val]);
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  range(from: number, to: number) {
    this.sliceRange = [from, to];
    return this;
  }

  single() {
    this.singleMode = "single";
    return this;
  }

  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }

  private matches(row: Row): boolean {
    return this.filters.every(([k, v]) => row[k] === v);
  }

  private execute(): QueryResult {
    const rows = getTable(this.table);
    const now = new Date().toISOString();

    if (this.op === "insert" && this.payload) {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item) => ({
        id: crypto.randomUUID(),
        created_at: now,
        updated_at: now,
        deleted: false,
        note: "",
        ...item,
      }));
      rows.push(...inserted);
      return { data: inserted, error: null };
    }

    if (this.op === "upsert" && this.payload) {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const item of items) {
        const existing =
          this.conflictCols.length > 0
            ? rows.find((r) => this.conflictCols.every((c) => r[c] === item[c]))
            : undefined;
        if (existing) {
          Object.assign(existing, item, { updated_at: now });
        } else {
          rows.push({
            id: crypto.randomUUID(),
            created_at: now,
            updated_at: now,
            deleted: false,
            ...item,
          });
        }
      }
      return { data: items, error: null };
    }

    if (this.op === "update" && this.payload && !Array.isArray(this.payload)) {
      const patch = this.payload;
      for (const row of rows) {
        if (this.matches(row)) Object.assign(row, patch);
      }
      return { data: null, error: null };
    }

    if (this.op === "delete") {
      const kept = rows.filter((r) => !this.matches(r));
      tables.set(this.table, kept);
      return { data: null, error: null };
    }

    let result = rows.filter((r) => this.matches(r)).map((r) => ({ ...r }));
    for (const { col, ascending } of [...this.orders].reverse()) {
      result.sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.sliceRange) {
      result = result.slice(this.sliceRange[0], this.sliceRange[1] + 1);
    }

    if (this.singleMode === "single") {
      return result[0]
        ? { data: result[0], error: null }
        : { data: null, error: { message: "Row not found" } };
    }
    if (this.singleMode === "maybe") {
      return { data: result[0] ?? null, error: null };
    }
    return { data: result, error: null };
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export function createMockSupabaseClient(): ReturnType<typeof createClient<Database>> {
  const mock = {
    auth: {
      async getSession() {
        return { data: { session: currentSession }, error: null };
      },
      onAuthStateChange(cb: (event: string, session: Session | null) => void) {
        authListeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners.delete(cb);
              },
            },
          },
        };
      },
      async signUp({ email, password }: { email: string; password: string }) {
        const normalized = email.trim().toLowerCase();
        if (users.has(normalized)) {
          return {
            data: { user: null, session: null },
            error: new Error("User already registered"),
          };
        }
        const id = crypto.randomUUID();
        users.set(normalized, { id, email: normalized, password });
        currentSession = makeSession(id, normalized);
        notifyAuth("SIGNED_IN", currentSession);
        return { data: { user: currentSession.user, session: currentSession }, error: null };
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const normalized = email.trim().toLowerCase();
        const existing = users.get(normalized);
        if (existing && existing.password !== password) {
          return {
            data: { user: null, session: null },
            error: new Error("Invalid login credentials"),
          };
        }
        const id = existing?.id ?? crypto.randomUUID();
        if (!existing) users.set(normalized, { id, email: normalized, password });
        currentSession = makeSession(id, normalized);
        notifyAuth("SIGNED_IN", currentSession);
        return { data: { user: currentSession.user, session: currentSession }, error: null };
      },
      async signOut() {
        currentSession = null;
        notifyAuth("SIGNED_OUT", null);
        return { error: null };
      },
      async getClaims() {
        return {
          data: currentSession ? { claims: { sub: currentSession.user.id } } : null,
          error: currentSession ? null : new Error("No session"),
        };
      },
    },
    from(table: string) {
      return new MockQueryBuilder(table);
    },
    async rpc(fn: string, args?: Record<string, unknown>) {
      const uid = currentSession?.user.id;
      if (!uid) return { data: null, error: { message: "not_authenticated" } };

      if (fn === "create_family") {
        const name = String(args?.["_name"] ?? "Maşgala");
        const displayName = String(args?.["_display_name"] ?? "Agza");
        const familyId = crypto.randomUUID();
        const joinCode = String(Math.floor(100000 + Math.random() * 900000));
        const now = new Date().toISOString();
        getTable("families").push({
          id: familyId,
          name,
          join_code: joinCode,
          created_by: uid,
          created_at: now,
        });
        getTable("family_members").push({
          id: crypto.randomUUID(),
          family_id: familyId,
          user_id: uid,
          display_name: displayName,
          created_at: now,
        });
        const catTable = getTable("categories");
        for (const catName of INCOME_CATS) {
          catTable.push({
            id: crypto.randomUUID(),
            family_id: familyId,
            kind: "income",
            name: catName,
            deleted: false,
            created_at: now,
            updated_at: now,
          });
        }
        for (const catName of EXPENSE_CATS) {
          catTable.push({
            id: crypto.randomUUID(),
            family_id: familyId,
            kind: "expense",
            name: catName,
            deleted: false,
            created_at: now,
            updated_at: now,
          });
        }
        return { data: familyId, error: null };
      }

      if (fn === "join_family") {
        const code = String(args?.["_code"] ?? "").trim();
        const displayName = String(args?.["_display_name"] ?? "Agza");
        const fam = getTable("families").find((f) => f["join_code"] === code);
        if (!fam) return { data: null, error: { message: "bad_code" } };
        getTable("family_members").push({
          id: crypto.randomUUID(),
          family_id: fam["id"],
          user_id: uid,
          display_name: displayName,
          created_at: new Date().toISOString(),
        });
        return { data: fam["id"], error: null };
      }

      return { data: null, error: null };
    },
    channel(_name: string) {
      const ch = {
        on: () => ch,
        subscribe: () => ch,
      };
      return ch;
    },
    async removeChannel() {
      return "ok";
    },
  };

  return mock as unknown as ReturnType<typeof createClient<Database>>;
}
