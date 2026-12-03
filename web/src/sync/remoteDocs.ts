/** アカウントに保存するデータの種類。1 件ずつ別のドキュメントとして置く(RemoteDocs.swift) */
export type SyncCollection = "events" | "workplaces" | "favorites" | "anniversaries" | "labels" | "tasks" | "alarms" | "settings";
export const syncCollections: SyncCollection[] = ["events", "workplaces", "favorites", "anniversaries", "labels", "tasks", "alarms", "settings"];

/** クラウド上の 1 件。中身(payload)は JSON 文字列のまま持つ */
export interface RemoteDoc {
  id: string;
  payload: string;
  /** 最後に変更した時刻(秒)。新しいほうが勝つ */
  updatedAt: number;
  /** 削除済みの印。消さずに残すことで、別の端末で消した予定が復活しない */
  deleted: boolean;
  /** 職場・よく使う予定の並び順 */
  order: number;
}

export type Fetched = Partial<Record<SyncCollection, RemoteDoc[]>>;

/** クラウドの入れ物(テストでは差し替える) */
export interface RemoteDocs {
  fetchAll(uid: string): Promise<Fetched>;
  set(uid: string, collection: SyncCollection, doc: RemoteDoc): void;
  /** 変わったドキュメントが届くたびに onDocs を呼ぶ。戻り値で購読をやめる */
  listen(uid: string, collection: SyncCollection, onDocs: (docs: RemoteDoc[]) => void): () => void;
  deleteAll(uid: string): Promise<void>;
  /** 古くなった削除の印を、ドキュメントごと消す */
  delete(uid: string, collection: SyncCollection, id: string): void;
  /** 送った変更が、すべてアカウントに届くのを待つ。届いたら true(通信できないときは、届くまで返らない) */
  waitForPendingWrites(): Promise<boolean>;
}
