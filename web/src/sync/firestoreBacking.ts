import { collection, deleteDoc, doc, getDocs, onSnapshot, setDoc, waitForPendingWrites, type Firestore, type QueryDocumentSnapshot } from "firebase/firestore";
import { syncCollections, type Fetched, type RemoteDoc, type RemoteDocs, type SyncCollection } from "./remoteDocs";

/** Firestore の users/{uid}/{collection}/{id} に 1 件ずつ保存する(FirestoreBacking.swift) */
export class FirestoreBacking implements RemoteDocs {
  constructor(private db: Firestore) {}

  private col(uid: string, c: SyncCollection) {
    return collection(this.db, "users", uid, c);
  }

  private static doc(s: QueryDocumentSnapshot): RemoteDoc {
    const d = s.data();
    return {
      id: s.id,
      payload: typeof d.payload === "string" ? d.payload : "",
      updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : 0,
      deleted: d.deleted === true,
      order: typeof d.order === "number" ? Math.trunc(d.order) : 0,
    };
  }

  async fetchAll(uid: string): Promise<Fetched> {
    const out: Fetched = {};
    for (const c of syncCollections) out[c] = (await getDocs(this.col(uid, c))).docs.map(FirestoreBacking.doc);
    return out;
  }

  set(uid: string, c: SyncCollection, d: RemoteDoc): void {
    void setDoc(doc(this.col(uid, c), d.id), { payload: d.payload, updatedAt: d.updatedAt, deleted: d.deleted, order: d.order });
  }

  listen(uid: string, c: SyncCollection, onDocs: (docs: RemoteDoc[]) => void): () => void {
    return onSnapshot(this.col(uid, c), (snap) => {
      const docs = snap.docChanges().filter((x) => x.type !== "removed").map((x) => FirestoreBacking.doc(x.doc));
      if (docs.length) onDocs(docs);
    });
  }

  delete(uid: string, c: SyncCollection, id: string): void {
    void deleteDoc(doc(this.col(uid, c), id));
  }

  async waitForPendingWrites(): Promise<boolean> {
    try {
      await waitForPendingWrites(this.db);
      return true;
    } catch {
      return false;
    }
  }

  async deleteAll(uid: string): Promise<void> {
    for (const c of syncCollections) {
      for (const d of (await getDocs(this.col(uid, c))).docs) await deleteDoc(d.ref);
    }
  }
}
