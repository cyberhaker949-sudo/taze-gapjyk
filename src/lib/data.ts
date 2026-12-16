import { useEffect, useState } from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import {
  EXPENSE_CATS,
  INCOME_CATS,
  type Budget,
  type Cat,
  type Debt,
  type Family,
  type Member,
  type ShoppingItem,
  type Tx,
  type TxType,
} from "@/lib/finance";
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  safeCategoryId,
  setDriveAccessToken,
  testConnection,
} from "@/lib/firebase";

// ---------- Sessiýa ----------
export function useSession(): { authReady: boolean; user: User | null } {
  const [state, setState] = useState<{ authReady: boolean; user: User | null }>({
    authReady: false,
    user: null,
  });

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!user) setDriveAccessToken(null);
      setState({ authReady: true, user });
    });
    return unsub;
  }, []);

  return state;
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
  if (oauthCred?.accessToken) {
    setDriveAccessToken(oauthCred.accessToken);
  }
  return cred.user;
}

export async function signOutCloud(): Promise<void> {
  setDriveAccessToken(null);
  await signOut(auth);
}

function tsToIso(val: unknown): string {
  if (
    val &&
    typeof val === "object" &&
    "toDate" in val &&
    typeof (val as Timestamp).toDate === "function"
  ) {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  if (typeof val === "number") return new Date(val).toISOString();
  return new Date().toISOString();
}

// ---------- Maşgala ----------
export interface FamilyState {
  family: Family;
  members: Member[];
  me: Member;
}

export function useFamily(userId: string | undefined, authReady: boolean) {
  const [data, setData] = useState<FamilyState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!authReady || !userId) {
      setData(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    let unsubMembers: (() => void) | null = null;

    const userPath = `users/${userId}`;
    const unsubUser = onSnapshot(
      doc(db, "users", userId),
      async (userSnap) => {
        if (!userSnap.exists()) {
          unsubMembers?.();
          unsubMembers = null;
          setData(null);
          setIsLoading(false);
          return;
        }
        const userDoc = userSnap.data();
        const familyId = String(userDoc["familyId"] ?? "");
        const displayName = String(userDoc["displayName"] ?? "Agza");
        if (!familyId) {
          setData(null);
          setIsLoading(false);
          return;
        }

        try {
          const famPath = `families/${familyId}`;
          const famSnap = await getDoc(doc(db, "families", familyId));
          if (!famSnap.exists()) {
            setData(null);
            setIsLoading(false);
            return;
          }
          const famData = famSnap.data();
          const family: Family = {
            id: familyId,
            name: String(famData["name"] ?? "Maşgala"),
            joinCode: String(famData["joinCode"] ?? "000000"),
          };

          unsubMembers?.();
          const memPath = `families/${familyId}/members`;
          unsubMembers = onSnapshot(
            query(collection(db, "families", familyId, "members"), limit(50)),
            (memSnap) => {
              const members: Member[] = memSnap.docs.map((d) => {
                const m = d.data();
                return {
                  id: d.id,
                  userId: String(m["userId"] ?? d.id),
                  name: String(m["displayName"] ?? "Agza"),
                };
              });
              const me = members.find((m) => m.userId === userId) ?? {
                id: userId,
                userId,
                name: displayName,
              };
              setData({ family, members, me });
              setIsLoading(false);
            },
            (err) => {
              try {
                handleFirestoreError(err, OperationType.LIST, memPath);
              } catch (e) {
                setError(e instanceof Error ? e : new Error(String(e)));
                setIsLoading(false);
              }
            },
          );
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.GET, `families/${familyId}`);
          } catch (e) {
            setError(e instanceof Error ? e : new Error(String(e)));
            setIsLoading(false);
          }
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, userPath);
        } catch (e) {
          setError(e instanceof Error ? e : new Error(String(e)));
          setIsLoading(false);
        }
      },
    );

    return () => {
      unsubUser();
      unsubMembers?.();
    };
  }, [userId, authReady]);

  return { data, isLoading, error };
}

export async function createFamily(
  name: string,
  displayName: string,
  preferredCode?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("not_authenticated");

  const familyId = crypto.randomUUID();
  let code = "";
  const candidates = [
    ...(preferredCode && /^\d{6}$/.test(preferredCode.trim()) ? [preferredCode.trim()] : []),
    ...Array.from({ length: 6 }, () => String(Math.floor(100000 + Math.random() * 900000))),
  ];
  for (const candidate of candidates) {
    try {
      const existing = await getDoc(doc(db, "joinCodes", candidate));
      if (!existing.exists()) {
        code = candidate;
        break;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `joinCodes/${candidate}`);
    }
  }
  if (!code) code = String(Math.floor(100000 + Math.random() * 900000));

  const cleanFamily = name.trim().slice(0, 80);
  const cleanMember = displayName.trim().slice(0, 60);
  const nowMs = Date.now();

  const coreBatch = writeBatch(db);
  coreBatch.set(doc(db, "families", familyId), {
    id: familyId,
    name: cleanFamily,
    joinCode: code,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
  });
  coreBatch.set(doc(db, "families", familyId, "members", user.uid), {
    id: user.uid,
    userId: user.uid,
    displayName: cleanMember,
    joinCode: code,
    createdAt: serverTimestamp(),
  });
  coreBatch.set(doc(db, "joinCodes", code), {
    code,
    familyId,
    familyName: cleanFamily,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
  });
  coreBatch.set(doc(db, "users", user.uid), {
    userId: user.uid,
    familyId,
    displayName: cleanMember,
    updatedAt: serverTimestamp(),
  });

  try {
    await coreBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}`);
  }

  const catBatch = writeBatch(db);
  for (const catName of INCOME_CATS) {
    const cid = safeCategoryId("income", catName);
    catBatch.set(doc(db, "families", familyId, "categories", cid), {
      id: cid,
      kind: "income",
      name: catName,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAtMs: nowMs,
      serverUpdatedAt: serverTimestamp(),
    });
  }
  for (const catName of EXPENSE_CATS) {
    const cid = safeCategoryId("expense", catName);
    catBatch.set(doc(db, "families", familyId, "categories", cid), {
      id: cid,
      kind: "expense",
      name: catName,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAtMs: nowMs,
      serverUpdatedAt: serverTimestamp(),
    });
  }
  try {
    await catBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/categories`);
  }

  return familyId;
}

export async function joinFamily(code: string, displayName: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("not_authenticated");

  const cleanCode = code.trim();
  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, "joinCodes", cleanCode));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `joinCodes/${cleanCode}`);
  }
  if (!codeSnap.exists()) throw new Error("bad_code");

  const familyId = String(codeSnap.data()["familyId"] ?? "");
  if (!familyId) throw new Error("bad_code");

  const cleanMember = displayName.trim().slice(0, 60);
  const batch = writeBatch(db);
  batch.set(doc(db, "families", familyId, "members", user.uid), {
    id: user.uid,
    userId: user.uid,
    displayName: cleanMember,
    joinCode: cleanCode,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, "users", user.uid), {
    userId: user.uid,
    familyId,
    displayName: cleanMember,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return familyId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/members/${user.uid}`);
  }
}

// ---------- Amallar ----------
export function useTx(familyId: string | undefined) {
  const [data, setData] = useState<Tx[]>([]);
  useEffect(() => {
    if (!familyId) {
      setData([]);
      return;
    }
    const path = `families/${familyId}/transactions`;
    const q = query(
      collection(db, "families", familyId, "transactions"),
      orderBy("date", "desc"),
      limit(1000),
    );
    return onSnapshot(
      q,
      (snap) => {
        const rows: Tx[] = [];
        for (const d of snap.docs) {
          const r = d.data();
          if (r["deleted"] === true) continue;
          rows.push({
            id: d.id,
            type: r["type"] as TxType,
            amount: Number(r["amount"] ?? 0),
            category: String(r["category"] ?? ""),
            note: String(r["note"] ?? ""),
            date: String(r["date"] ?? new Date().toISOString()),
            member: String(r["memberName"] ?? "Agza"),
            updatedAt: new Date(Number(r["updatedAtMs"] ?? Date.now())).toISOString(),
            deleted: Boolean(r["deleted"]),
          });
        }
        setData(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
  }, [familyId]);
  return { data };
}

export async function addTx(
  familyId: string,
  userId: string,
  member: string,
  t: {
    id?: string;
    type: TxType;
    amount: number;
    category: string;
    note: string;
    date: string;
    updatedAtMs?: number;
    deleted?: boolean;
  },
): Promise<void> {
  const id = t.id ?? crypto.randomUUID();
  const path = `families/${familyId}/transactions/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "families", familyId, "transactions", id), {
      id,
      userId,
      memberName: member.trim().slice(0, 60) || "Agza",
      type: t.type,
      amount: Math.round(t.amount),
      category: t.category.trim().slice(0, 80),
      note: t.note.trim().slice(0, 300),
      date: t.date.slice(0, 40),
      updatedAtMs: t.updatedAtMs ?? Date.now(),
      serverUpdatedAt: serverTimestamp(),
      deleted: t.deleted ?? false,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTx(
  familyId: string,
  id: string,
  t: { type: TxType; amount: number; category: string; note: string; date: string },
): Promise<void> {
  const path = `families/${familyId}/transactions/${id}`;
  try {
    await updateDoc(doc(db, "families", familyId, "transactions", id), {
      type: t.type,
      amount: Math.round(t.amount),
      category: t.category.trim().slice(0, 80),
      note: t.note.trim().slice(0, 300),
      date: t.date.slice(0, 40),
      updatedAtMs: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTx(familyId: string, id: string): Promise<void> {
  const path = `families/${familyId}/transactions/${id}`;
  try {
    await updateDoc(doc(db, "families", familyId, "transactions", id), {
      deleted: true,
      updatedAtMs: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ---------- Býujet ----------
export function useBudgets(familyId: string | undefined) {
  const [data, setData] = useState<Budget[]>([]);
  useEffect(() => {
    if (!familyId) {
      setData([]);
      return;
    }
    const path = `families/${familyId}/budgets`;
    const q = query(collection(db, "families", familyId, "budgets"), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        setData(
          snap.docs.map((d) => {
            const r = d.data();
            return {
              id: d.id,
              category: String(r["category"] ?? ""),
              monthlyLimit: Number(r["monthlyLimit"] ?? 0),
            };
          }),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
  }, [familyId]);
  return { data };
}

export async function setBudget(
  familyId: string,
  category: string,
  monthlyLimit: number,
): Promise<void> {
  const id = safeCategoryId("expense", category);
  const path = `families/${familyId}/budgets/${id}`;
  try {
    const ref = doc(db, "families", familyId, "budgets", id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        monthlyLimit: Math.round(monthlyLimit),
        updatedAt: serverTimestamp(),
      });
    } else {
      const batch = writeBatch(db);
      batch.set(ref, {
        id,
        category: category.trim().slice(0, 80),
        monthlyLimit: Math.round(monthlyLimit),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeBudget(familyId: string, id: string): Promise<void> {
  const path = `families/${familyId}/budgets/${id}`;
  try {
    await deleteDoc(doc(db, "families", familyId, "budgets", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Karz-daňys ----------
export function useDebts(familyId: string | undefined) {
  const [data, setData] = useState<Debt[]>([]);
  useEffect(() => {
    if (!familyId) {
      setData([]);
      return;
    }
    const path = `families/${familyId}/debts`;
    const q = query(
      collection(db, "families", familyId, "debts"),
      orderBy("createdAt", "desc"),
      limit(500),
    );
    return onSnapshot(
      q,
      (snap) => {
        setData(
          snap.docs.map((d) => {
            const r = d.data();
            return {
              id: d.id,
              direction: r["direction"] as Debt["direction"],
              person: String(r["person"] ?? ""),
              amount: Number(r["amount"] ?? 0),
              note: String(r["note"] ?? ""),
              member: String(r["memberName"] ?? "Agza"),
              settled: Boolean(r["settled"]),
              createdAt: tsToIso(r["createdAt"]),
            };
          }),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
  }, [familyId]);
  return { data };
}

export async function addDebt(
  familyId: string,
  userId: string,
  member: string,
  d: { direction: Debt["direction"]; person: string; amount: number; note: string },
): Promise<void> {
  const id = crypto.randomUUID();
  const path = `families/${familyId}/debts/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "families", familyId, "debts", id), {
      id,
      userId,
      memberName: member.trim().slice(0, 60) || "Agza",
      direction: d.direction,
      person: d.person.trim().slice(0, 80),
      amount: Math.round(d.amount),
      note: d.note.trim().slice(0, 300),
      settled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function settleDebt(familyId: string, id: string, settled: boolean): Promise<void> {
  const path = `families/${familyId}/debts/${id}`;
  try {
    await updateDoc(doc(db, "families", familyId, "debts", id), {
      settled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteDebt(familyId: string, id: string): Promise<void> {
  const path = `families/${familyId}/debts/${id}`;
  try {
    await deleteDoc(doc(db, "families", familyId, "debts", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Söwda sanawy ----------
export function useShopping(familyId: string | undefined) {
  const [data, setData] = useState<ShoppingItem[]>([]);
  useEffect(() => {
    if (!familyId) {
      setData([]);
      return;
    }
    const path = `families/${familyId}/shopping_items`;
    const q = query(
      collection(db, "families", familyId, "shopping_items"),
      orderBy("createdAt", "desc"),
      limit(500),
    );
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => {
          const r = d.data();
          return {
            id: d.id,
            name: String(r["name"] ?? ""),
            note: String(r["note"] ?? ""),
            member: String(r["memberName"] ?? "Agza"),
            bought: Boolean(r["bought"]),
            createdAt: tsToIso(r["createdAt"]),
            boughtAt: typeof r["boughtAt"] === "string" ? r["boughtAt"] : null,
          };
        });
        items.sort((a, b) => Number(a.bought) - Number(b.bought));
        setData(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
  }, [familyId]);
  return { data };
}

export async function addItem(
  familyId: string,
  userId: string,
  member: string,
  name: string,
  note: string,
): Promise<void> {
  const id = crypto.randomUUID();
  const path = `families/${familyId}/shopping_items/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "families", familyId, "shopping_items", id), {
      id,
      userId,
      memberName: member.trim().slice(0, 60) || "Agza",
      name: name.trim().slice(0, 120),
      note: note.trim().slice(0, 300),
      bought: false,
      createdAt: serverTimestamp(),
      boughtAt: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleItem(familyId: string, id: string, bought: boolean): Promise<void> {
  const path = `families/${familyId}/shopping_items/${id}`;
  try {
    await updateDoc(doc(db, "families", familyId, "shopping_items", id), {
      bought,
      boughtAt: bought ? new Date().toISOString() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteItem(familyId: string, id: string): Promise<void> {
  const path = `families/${familyId}/shopping_items/${id}`;
  try {
    await deleteDoc(doc(db, "families", familyId, "shopping_items", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearBought(familyId: string): Promise<void> {
  const path = `families/${familyId}/shopping_items`;
  try {
    const snap = await getDocs(
      query(collection(db, "families", familyId, "shopping_items"), limit(500)),
    );
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      if (d.data()["bought"] === true) batch.delete(d.ref);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Kategoriýalar ----------
export function useCategories(familyId: string | undefined) {
  const [data, setData] = useState<Cat[]>([]);
  useEffect(() => {
    if (!familyId) {
      setData([]);
      return;
    }
    const path = `families/${familyId}/categories`;
    const q = query(collection(db, "families", familyId, "categories"), limit(200));
    return onSnapshot(
      q,
      (snap) => {
        const rows: Cat[] = snap.docs.map((d) => {
          const r = d.data();
          return {
            id: d.id,
            kind: r["kind"] as TxType,
            name: String(r["name"] ?? ""),
            deleted: Boolean(r["deleted"]),
            updatedAt: new Date(Number(r["updatedAtMs"] ?? 0)).toISOString(),
          };
        });
        rows.sort((a, b) => a.name.localeCompare(b.name));
        setData(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
  }, [familyId]);
  return { data };
}

/** Täze kategoriýa goşmak (öň pozulan bolsa, ony ýene dikeldýär). */
export async function addCategory(
  familyId: string,
  kind: TxType,
  name: string,
  updatedAtMs = Date.now(),
  deleted = false,
): Promise<void> {
  const cleanName = name.trim().slice(0, 80);
  if (!cleanName) return;
  const id = safeCategoryId(kind, cleanName);
  const path = `families/${familyId}/categories/${id}`;
  try {
    const ref = doc(db, "families", familyId, "categories", id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        deleted,
        updatedAtMs,
        serverUpdatedAt: serverTimestamp(),
      });
    } else {
      const batch = writeBatch(db);
      batch.set(ref, {
        id,
        kind,
        name: cleanName,
        deleted,
        createdAt: serverTimestamp(),
        updatedAtMs,
        serverUpdatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/** Kategoriýany pozmak: ýazgy pozulmaýar, diňe "pozulan" diýlip bellenilýär. */
export async function removeCategory(familyId: string, id: string): Promise<void> {
  const path = `families/${familyId}/categories/${id}`;
  try {
    await updateDoc(doc(db, "families", familyId, "categories", id), {
      deleted: true,
      updatedAtMs: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ---------- Ýerli / Faýl maglumatlaryny Bulut bilen birleşdirmek ----------
export async function mergeSnapshotToCloud(
  familyId: string,
  userId: string,
  memberName: string,
  incomingTxs: Tx[],
  incomingCats: Cat[],
): Promise<{ sentTx: number; sentCats: number; cloudTxs: Tx[]; cloudCats: Cat[] }> {
  const txSnap = await getDocs(
    query(collection(db, "families", familyId, "transactions"), limit(1000)),
  );
  const existingTxMs = new Map<string, number>();
  const cloudTxs: Tx[] = [];

  for (const d of txSnap.docs) {
    const r = d.data();
    const updatedMs = Number(r["updatedAtMs"] ?? 0);
    existingTxMs.set(d.id, updatedMs);
    cloudTxs.push({
      id: d.id,
      type: r["type"] as TxType,
      amount: Number(r["amount"] ?? 0),
      category: String(r["category"] ?? ""),
      note: String(r["note"] ?? ""),
      date: String(r["date"] ?? new Date().toISOString()),
      member: String(r["memberName"] ?? "Agza"),
      updatedAt: new Date(updatedMs || Date.now()).toISOString(),
      deleted: Boolean(r["deleted"]),
    });
  }

  let sentTx = 0;
  for (const t of incomingTxs) {
    const safeId = /^[a-zA-Z0-9_-]{1,128}$/.test(t.id) ? t.id : crypto.randomUUID();
    const incMs = Date.parse(t.updatedAt) || Date.now();
    const curMs = existingTxMs.get(safeId);
    if (curMs !== undefined && curMs >= incMs) continue;

    if (curMs === undefined) {
      await addTx(familyId, userId, t.member || memberName, {
        id: safeId,
        type: t.type,
        amount: t.amount,
        category: t.category,
        note: t.note,
        date: t.date,
        updatedAtMs: incMs,
        deleted: t.deleted,
      });
    } else {
      await updateDoc(doc(db, "families", familyId, "transactions", safeId), {
        type: t.type,
        amount: Math.round(t.amount),
        category: t.category.trim().slice(0, 80),
        note: t.note.trim().slice(0, 300),
        date: t.date.slice(0, 40),
        memberName: (t.member || memberName).trim().slice(0, 60),
        updatedAtMs: incMs,
        serverUpdatedAt: serverTimestamp(),
        deleted: t.deleted,
      });
    }
    sentTx++;
  }

  const catSnap = await getDocs(
    query(collection(db, "families", familyId, "categories"), limit(200)),
  );
  const existingCatMs = new Map<string, number>();
  const cloudCats: Cat[] = [];

  for (const d of catSnap.docs) {
    const r = d.data();
    const updatedMs = Number(r["updatedAtMs"] ?? 0);
    existingCatMs.set(d.id, updatedMs);
    cloudCats.push({
      id: d.id,
      kind: r["kind"] as TxType,
      name: String(r["name"] ?? ""),
      deleted: Boolean(r["deleted"]),
      updatedAt: new Date(updatedMs || Date.now()).toISOString(),
    });
  }

  let sentCats = 0;
  for (const c of incomingCats) {
    const cid = safeCategoryId(c.kind, c.name);
    const incMs = Date.parse(c.updatedAt) || 0;
    const curMs = existingCatMs.get(cid);
    if (curMs !== undefined && curMs >= incMs) continue;
    await addCategory(familyId, c.kind, c.name, incMs || Date.now(), c.deleted);
    sentCats++;
  }

  return { sentTx, sentCats, cloudTxs, cloudCats };
}

export async function syncOfflineSnapshotWithCloud(
  incomingTxs: Tx[],
  incomingCats: Cat[],
  fallbackMember: string,
): Promise<
  | {
      ok: true;
      familyName: string;
      sentTx: number;
      sentCats: number;
      cloudTxs: Tx[];
      cloudCats: Cat[];
    }
  | { ok: false; reason: "not_signed_in" | "no_family" | "error"; message: string }
> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      reason: "not_signed_in",
      message: "Bulut bilen sinhronlaşmak üçin ilki Google hasabyňyza giriň.",
    };
  }
  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) {
      return {
        ok: false,
        reason: "no_family",
        message:
          "Bulut hasabynda heniz maşgala döredilmedik. Sazlamalar → Sinhron bölüminden maşgala dörediň ýa-da goşulyň.",
      };
    }
    const familyId = String(userSnap.data()["familyId"] ?? "");
    const memberName = String(userSnap.data()["displayName"] ?? fallbackMember) || "Agza";
    if (!familyId) {
      return {
        ok: false,
        reason: "no_family",
        message: "Bulut hasabynda heniz maşgala saýlanmadyk.",
      };
    }
    const famSnap = await getDoc(doc(db, "families", familyId));
    const familyName = famSnap.exists() ? String(famSnap.data()["name"] ?? "Maşgala") : "Maşgala";
    const merged = await mergeSnapshotToCloud(
      familyId,
      user.uid,
      memberName,
      incomingTxs,
      incomingCats,
    );
    return {
      ok: true,
      familyName,
      sentTx: merged.sentTx,
      sentCats: merged.sentCats,
      cloudTxs: merged.cloudTxs,
      cloudCats: merged.cloudCats,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "error",
      message:
        err instanceof Error
          ? `Bulut sinhrony ýalňyşlygy: ${err.message}`
          : "Bulut sinhrony başartmady.",
    };
  }
}
