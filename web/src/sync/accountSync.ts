import { decodeAnniversary } from "../core/anniversary";
import { decodeLabel } from "../core/eventLabel";
import { obj, str, strArray, tryDecode, type Json } from "../core/json";
import { Observable } from "../core/observable";
import { decodeShiftEvent, encodeShiftEvent } from "../core/shiftEvent";
import type { Store } from "../core/store";
import { swiftJSON } from "../core/swiftJSON";
import type { SyncSnapshot } from "../core/syncSnapshot";
import { decodeTask, encodeTask } from "../core/taskItem";
import { decodeWorkplace, encodeWorkplace } from "../core/workplace";
import type { Defaults } from "../platform/defaults";
import { syncCollections, type Fetched, type RemoteDoc, type RemoteDocs, type SyncCollection } from "./remoteDocs";

/** 初回ログインで、端末とアカウントの両方にデータがあるときの確認用 */
export interface SyncChoiceInfo {
  localCount: number;
  remoteCount: number;
}

export type SyncChoice = "local" | "remote";

/** ログアウトの前の確認の結果 */
export type LogoutCheck = { kind: "ready" } | { kind: "unsent"; lastConfirmed: number | null };

interface ItemMeta {
  hash: string;
  updatedAt: number;
  deleted: boolean;
  order: number;
}

interface MetaFile {
  initialized: boolean;
  items: Record<string, Record<string, ItemMeta>>;
  /** この端末が最後にアカウントと突き合わせた時刻。古い端末の見分けに使う */
  lastActive?: number;
}

interface LocalItem {
  id: string;
  payload: string;
  order: number;
}

/** 画面に出す同期の状態(SyncStatus) */
export class SyncStatus extends Observable {
  /** 新しい端末で、アカウントのデータを読み込み中 */
  restoring = false;
  /** 端末とアカウントのどちらを残すか、ユーザーの選択待ち */
  choice: SyncChoiceInfo | null = null;
  constructor(private defaults: Defaults) {
    super();
  }
  /** 最後に同期した時刻(ミリ秒)。アプリを閉じても覚えておく */
  get lastSync(): number | null {
    return this.defaults.get<number>("last-sync-time") ?? null;
  }
  set lastSync(v: number | null) {
    this.defaults.set("last-sync-time", v ?? undefined);
    this.changed();
  }
  /** 送った変更が、アカウントに届いたと確かめられた、最後の時刻 */
  get lastConfirmed(): number | null {
    return this.defaults.get<number>("last-confirmed-time") ?? null;
  }
  set lastConfirmed(v: number | null) {
    this.defaults.set("last-confirmed-time", v ?? undefined);
    this.changed();
  }
  changed() {
    this.notify();
  }
}

/** 文字列のハッシュ(同じ端末の中で、前と同じかを見分けるだけなので、暗号でなくてよい) */
function hash(payload: string, order: number): string {
  const s = `${payload}|${order}`;
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0") + s.length.toString(16);
}

/** Store の中身を、そのまま書き換えてよい写しにする */
function cloneSnap(s: SyncSnapshot): SyncSnapshot {
  return {
    ...s, events: [...s.events], workplaces: [...s.workplaces], favorites: [...s.favorites],
    anniversaries: s.anniversaries && [...s.anniversaries], labels: s.labels && [...s.labels], tasks: s.tasks && [...s.tasks], alarms: s.alarms && [...s.alarms],
  };
}

function upsert<T extends { id: string }>(list: T[], v: T): T[] {
  const i = list.findIndex((x) => x.id === v.id);
  return i >= 0 ? list.map((x, j) => (j === i ? v : x)) : [...list, v];
}

function parse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

/** アラームの記録(iPhone のもの)。必須の項目がそろっているものだけ受け取る(Swift の decode と同じ) */
function decodeAlarm(raw: unknown): Json | undefined {
  const o = obj(raw);
  return str(o.id) && str(o.kind) && typeof o.minutes === "number" && str(o.date) && typeof o.fireTime === "number" ? o : undefined;
}

/**
 * アカウント(Firestore)との同期(AccountSync.swift)。予定・職場などを 1 件ずつ送り、新しい変更が勝つ。
 * 端末には「最後に同期した内容」を控えておき、差分だけを送る
 */
export class AccountSync {
  static readonly settingsID = "main";
  /** 削除の印を残す期間。これを過ぎたら消す */
  static readonly tombstoneTTL = 90 * 86400;
  /** これより長く開かなかった端末は、削除の印が消えている恐れがあるので、全体を取り直して突き合わせる */
  static readonly staleAfter = 60 * 86400;
  private static readonly purgeDelay = 30;

  /** アカウントのデータを取り込んだあとに呼ぶ */
  onApplied: (() => void) | null = null;

  private uid: string | null = null;
  private meta: MetaFile = { initialized: false, items: {} };
  private pending: Fetched | null = null;
  private cancels: (() => void)[] = [];
  private pushTimer: number | null = null;
  private starting = false;
  /** 長く開かなかった端末で、突き合わせがまだ済んでいない(済むまで送信しない) */
  private needsReconcile = false;
  private confirmGeneration = 0;

  constructor(
    private store: Store,
    private backing: RemoteDocs,
    readonly status: SyncStatus,
    private defaults: Defaults,
    private fetchTimeout = 10,
    private clock: () => number = () => Date.now() / 1000,
  ) {}

  private get metaKey(): string | null {
    return this.uid ? `sync-meta-${this.uid}` : null;
  }

  // MARK: 開始・停止

  async start(uid: string): Promise<void> {
    if (this.starting) return;
    this.stop();
    this.starting = true;
    try {
      this.uid = uid;
      this.loadMeta();
      if (!this.meta.initialized) {
        this.status.restoring = true;
        this.status.changed();
        const fetched = await this.fetchWithTimeout(uid);
        this.status.restoring = false;
        this.status.changed();
        if (this.uid !== uid) return;
        // 取れなかったとき(オフラインなど)は、次の機会にやり直す。端末では今までどおり使える
        if (!fetched) return;
        this.decideInitial(fetched);
        if (this.status.choice) return;
      } else if (this.isStale) {
        // 長く開かなかった。他の端末で消した予定の印が掃除されているかもしれないので、全体を取り直して確かめる
        this.needsReconcile = true;
        const fetched = await this.fetchWithTimeout(uid);
        if (!fetched || this.uid !== uid) return;
        this.reconcile(fetched);
        this.needsReconcile = false;
      }
      this.meta.lastActive = this.clock();
      this.saveMeta();
      this.attach();
      this.pushDiff();
      this.confirmWrites();
      window.setTimeout(() => this.purgeTombstones(), AccountSync.purgeDelay * 1000);
    } finally {
      this.starting = false;
    }
  }

  private get isStale(): boolean {
    return this.meta.lastActive !== undefined && this.clock() - this.meta.lastActive > AccountSync.staleAfter;
  }

  /** アプリを開き直したときなど、最初の取り込みや突き合わせが済んでいなければやり直す */
  retryIfNeeded(): void {
    const uid = this.uid;
    if (!uid || (this.meta.initialized && !this.needsReconcile) || this.status.choice || this.starting) return;
    void this.start(uid);
  }

  /** 期限を過ぎた削除の印を、アカウントから消す */
  purgeTombstones(): void {
    const uid = this.uid;
    if (!uid || !this.meta.initialized || this.needsReconcile) return;
    const limit = this.clock() - AccountSync.tombstoneTTL;
    let removed = false;
    for (const [name, items] of Object.entries(this.meta.items)) {
      if (!syncCollections.includes(name as SyncCollection)) continue;
      for (const [id, m] of Object.entries(items)) {
        if (m.deleted && m.updatedAt < limit) {
          this.backing.delete(uid, name as SyncCollection, id);
          delete this.meta.items[name][id];
          removed = true;
        }
      }
    }
    if (removed) this.saveMeta();
  }

  /**
   * アカウントに無いのに、控えでは「同期済み」で、端末でも変わっていない予定は、他の端末で消されたものとして端末からも消す。
   * 端末で変えていたものは残し、あとの送信でアカウントに戻す
   */
  private reconcile(fetched: Fetched): void {
    let snap = cloneSnap(this.store.syncSnapshot());
    let changed = false;
    for (const c of syncCollections) {
      if (c === "settings") continue;
      const docs = fetched[c] ?? [];
      const r = this.applyDocs(docs, c, snap);
      snap = r.snap;
      if (r.changed) changed = true;
      const present = new Set(docs.map((d) => d.id));
      const localHash: Record<string, string> = {};
      for (const it of this.localItems(c, snap)) localHash[it.id] = hash(it.payload, it.order);
      for (const [id, m] of Object.entries(this.meta.items[c] ?? {})) {
        if (present.has(id)) continue;
        if (m.deleted) delete this.meta.items[c][id];
        else if (localHash[id] !== undefined && localHash[id] === m.hash) {
          snap = this.remove(id, c, snap);
          delete this.meta.items[c][id];
          changed = true;
        }
      }
    }
    if (changed) {
      this.store.applySnapshot(snap);
      this.onApplied?.();
    }
    this.markSynced();
  }

  private remove(id: string, c: SyncCollection, snap: SyncSnapshot): SyncSnapshot {
    const out = { ...snap };
    switch (c) {
      case "events": out.events = snap.events.filter((x) => x.id !== id); break;
      case "workplaces": out.workplaces = snap.workplaces.filter((x) => x.id !== id); break;
      case "favorites": out.favorites = snap.favorites.filter((x) => x.id !== id); break;
      case "anniversaries": out.anniversaries = snap.anniversaries?.filter((x) => x.id !== id); break;
      case "labels": out.labels = snap.labels?.filter((x) => x.id !== id); break;
      case "tasks": out.tasks = snap.tasks?.filter((x) => x.id !== id); break;
      case "alarms": out.alarms = snap.alarms?.filter((x) => x.id !== id); break;
      case "settings": break;
    }
    return out;
  }

  stop(): void {
    this.cancels.forEach((f) => f());
    this.cancels = [];
    if (this.pushTimer) window.clearTimeout(this.pushTimer);
    this.pushTimer = null;
    this.pending = null;
    this.needsReconcile = false;
    this.status.choice = null;
    this.status.restoring = false;
    this.status.changed();
    this.uid = null;
    this.meta = { initialized: false, items: {} };
  }

  /** ユーザーの選択を受けて、初回の同期を進める */
  resolve(choice: SyncChoice): void {
    const fetched = this.pending;
    if (!fetched || !this.uid) return;
    this.pending = null;
    if (choice === "remote") {
      this.backupLocal();
      this.applyAll(fetched);
    } else this.seed(fetched);
    this.meta.initialized = true;
    this.saveMeta();
    this.status.choice = null;
    this.status.changed();
    this.attach();
    this.pushDiff();
    this.confirmWrites();
  }

  /** アカウントを削除する前に、クラウドのデータを消す。端末のデータは残る */
  async eraseRemote(): Promise<void> {
    const uid = this.uid;
    if (!uid) return;
    this.stop();
    try {
      await this.backing.deleteAll(uid);
    } catch {
      // 消せなくても、端末は使える
    }
    this.defaults.remove(`sync-meta-${uid}`);
  }

  // MARK: 最初の取り込み

  private fetchWithTimeout(uid: string): Promise<Fetched | null> {
    return new Promise((resolve) => {
      let done = false;
      this.backing.fetchAll(uid).then(
        (r) => { if (!done) { done = true; resolve(r); } },
        () => { if (!done) { done = true; resolve(null); } },
      );
      window.setTimeout(() => { if (!done) { done = true; resolve(null); } }, this.fetchTimeout * 1000);
    });
  }

  private liveCount(docs: Fetched): number {
    let n = 0;
    for (const c of syncCollections) {
      if (c === "settings" || c === "alarms") continue;
      n += (docs[c] ?? []).filter((d) => !d.deleted).length;
    }
    return n;
  }

  private decideInitial(fetched: Fetched): void {
    const snap = this.store.syncSnapshot();
    // 初回に入るラベルだけの端末(新しい端末、ログアウトで消した端末)は、まだ何も入れていないのと同じ
    const localCount = this.store.isPristine ? 0 : snap.events.length + snap.workplaces.length + snap.favorites.length
      + (snap.anniversaries?.length ?? 0) + (snap.labels?.length ?? 0) + (snap.tasks?.length ?? 0);
    const remoteCount = this.liveCount(fetched);
    if (localCount === 0 && remoteCount === 0 && !(fetched.settings ?? []).length && !(fetched.alarms ?? []).length) this.seed(fetched);
    else if (localCount === 0) this.applyAll(fetched);
    else if (remoteCount === 0) this.seed(fetched);
    else {
      this.pending = fetched;
      this.status.choice = { localCount, remoteCount };
      this.status.changed();
      return;
    }
    this.meta.initialized = true;
    this.saveMeta();
  }

  /** 端末のデータを正とする。クラウドにだけあるものは、差分の送信で削除済みになる */
  private seed(fetched: Fetched): void {
    this.meta.items = {};
    for (const c of syncCollections) {
      for (const d of fetched[c] ?? []) {
        (this.meta.items[c] ??= {})[d.id] = { hash: "", updatedAt: d.updatedAt, deleted: d.deleted, order: d.order };
      }
    }
  }

  /** アカウントのデータで端末を置き換える */
  private applyAll(fetched: Fetched): void {
    let snap: SyncSnapshot = { ...cloneSnap(this.store.syncSnapshot()), events: [], workplaces: [], favorites: [], anniversaries: [], tasks: [], alarms: [] };
    // 初回に入るラベルだけの端末で、アカウントにラベルが無いときは、そのラベルを残す
    if (!(this.store.isPristine && (fetched.labels ?? []).every((d) => d.deleted))) snap.labels = [];
    this.meta.items = {};
    for (const c of syncCollections) snap = this.applyDocs(fetched[c] ?? [], c, snap).snap;
    this.store.applySnapshot(snap);
    this.markSynced();
    this.onApplied?.();
  }

  private backupLocal(): void {
    this.defaults.set("file:sync-backup.json", JSON.parse(JSON.stringify(this.store.syncSnapshot())));
  }

  // MARK: 受信

  private attach(): void {
    const uid = this.uid;
    if (!uid) return;
    this.cancels.forEach((f) => f());
    this.cancels = syncCollections.map((c) => this.backing.listen(uid, c, (docs) => this.received(docs, c)));
  }

  private received(docs: RemoteDoc[], c: SyncCollection): void {
    if (!this.meta.initialized) return;
    const r = this.applyDocs(docs, c, cloneSnap(this.store.syncSnapshot()));
    if (!r.changed) return;
    this.store.applySnapshot(r.snap);
    this.saveMeta();
    this.markSynced();
    this.onApplied?.();
  }

  /** 自分より新しいドキュメントだけを反映する */
  private applyDocs(docs: RemoteDoc[], c: SyncCollection, input: SyncSnapshot): { snap: SyncSnapshot; changed: boolean } {
    const snap = { ...input };
    let changed = false;
    for (const d of [...docs].sort((a, b) => a.updatedAt - b.updatedAt)) {
      const m = this.meta.items[c]?.[d.id];
      if (m && d.updatedAt <= m.updatedAt) continue;
      const v = d.deleted ? undefined : parse(d.payload);
      switch (c) {
        case "events":
          if (d.deleted) snap.events = snap.events.filter((x) => x.id !== d.id);
          else if (v !== undefined) snap.events = upsert(snap.events, decodeShiftEvent(v));
          break;
        case "workplaces": {
          const w = v === undefined ? undefined : tryDecode(() => decodeWorkplace(v));
          if (d.deleted) snap.workplaces = snap.workplaces.filter((x) => x.id !== d.id);
          else if (w) snap.workplaces = upsert(snap.workplaces, w);
          break;
        }
        case "favorites":
          if (d.deleted) snap.favorites = snap.favorites.filter((x) => x.id !== d.id);
          else if (v !== undefined) snap.favorites = upsert(snap.favorites, decodeShiftEvent(v));
          break;
        case "anniversaries": {
          const a = v === undefined ? undefined : tryDecode(() => decodeAnniversary(v));
          let list = snap.anniversaries ?? [];
          if (d.deleted) list = list.filter((x) => x.id !== d.id);
          else if (a) list = upsert(list, a);
          snap.anniversaries = list;
          break;
        }
        case "labels": {
          const l = v === undefined ? undefined : tryDecode(() => decodeLabel(v));
          let list = snap.labels ?? [];
          if (d.deleted) list = list.filter((x) => x.id !== d.id);
          else if (l) list = upsert(list, l);
          snap.labels = list;
          break;
        }
        case "tasks": {
          let list = snap.tasks ?? [];
          if (d.deleted) list = list.filter((x) => x.id !== d.id);
          else if (v !== undefined) list = upsert(list, decodeTask(v));
          snap.tasks = list;
          break;
        }
        case "alarms": {
          const a = decodeAlarm(v);
          let list = snap.alarms ?? [];
          if (d.deleted) list = list.filter((x) => x.id !== d.id);
          else if (a) list = upsert(list as (Json & { id: string })[], a as Json & { id: string });
          snap.alarms = list;
          break;
        }
        case "settings": {
          const o = obj(v);
          const cc = strArray(o.customColors), hs = strArray(o.hiddenSuggestions);
          if (cc && hs) {
            snap.customColors = cc;
            snap.hiddenSuggestions = hs;
            if (o.prefs && typeof o.prefs === "object") snap.prefs = o.prefs as Record<string, string>;
          }
          break;
        }
      }
      (this.meta.items[c] ??= {})[d.id] = { hash: d.deleted ? "" : hash(d.payload, d.order), updatedAt: d.updatedAt, deleted: d.deleted, order: d.order };
      changed = true;
    }
    if (changed) {
      if (c === "workplaces") snap.workplaces = this.sortByOrder(snap.workplaces, c);
      if (c === "favorites") snap.favorites = this.sortByOrder(snap.favorites, c);
      if (c === "labels") snap.labels = this.sortByOrder(snap.labels ?? [], c);
    }
    return { snap, changed };
  }

  private sortByOrder<T extends { id: string }>(list: T[], c: SyncCollection): T[] {
    const orders = this.meta.items[c] ?? {};
    const key = (t: T) => orders[t.id]?.order ?? Number.MAX_SAFE_INTEGER;
    return list.map((t, i) => ({ t, i })).sort((a, b) => key(a.t) - key(b.t) || a.i - b.i).map((x) => x.t);
  }

  // MARK: 送信

  /** 端末で変更があった。少し待ってからまとめて送る */
  localChanged(): void {
    if (!this.meta.initialized || this.needsReconcile || this.status.choice || !this.uid) return;
    if (this.pushTimer) window.clearTimeout(this.pushTimer);
    this.pushTimer = window.setTimeout(() => this.pushDiff(), 1000);
  }

  /** 控えと比べて、変わった 1 件ずつ・消えた 1 件ずつを送る */
  pushDiff(): void {
    const uid = this.uid;
    if (!uid || !this.meta.initialized || this.needsReconcile || this.status.choice) return;
    const snap = this.store.syncSnapshot();
    let sent = false;
    for (const c of syncCollections) {
      const seen = new Set<string>();
      for (const it of this.localItems(c, snap)) {
        seen.add(it.id);
        const h = hash(it.payload, it.order);
        const m = this.meta.items[c]?.[it.id];
        if (m && m.hash === h && !m.deleted) continue;
        const now = this.nextTime(m?.updatedAt);
        this.backing.set(uid, c, { id: it.id, payload: it.payload, updatedAt: now, deleted: false, order: it.order });
        (this.meta.items[c] ??= {})[it.id] = { hash: h, updatedAt: now, deleted: false, order: it.order };
        sent = true;
      }
      if (c === "settings") continue;
      for (const [id, m] of Object.entries(this.meta.items[c] ?? {})) {
        if (m.deleted || seen.has(id)) continue;
        const now = this.nextTime(m.updatedAt);
        this.backing.set(uid, c, { id, payload: "", updatedAt: now, deleted: true, order: m.order });
        this.meta.items[c][id] = { hash: "", updatedAt: now, deleted: true, order: m.order };
        sent = true;
      }
    }
    if (sent) {
      this.saveMeta();
      this.markSynced();
      this.confirmWrites();
    }
  }

  /** 送った変更が、アカウントに届くのを待って、届いた時刻を控える(通信できないあいだは、待ち続ける) */
  private confirmWrites(): void {
    const generation = ++this.confirmGeneration;
    void this.backing.waitForPendingWrites().then((ok) => {
      if (ok && this.confirmGeneration === generation) this.status.lastConfirmed = this.clock() * 1000;
    });
  }

  // MARK: ログアウト

  /** ログアウトの前に、端末の変更がすべてアカウントに届いているか確かめる */
  async prepareLogout(): Promise<LogoutCheck> {
    if (!this.uid) return { kind: "ready" };
    if (!this.meta.initialized || this.needsReconcile || this.status.choice) {
      // まだ一度も突き合わせていない。端末に何も入れていなければ、失うものはない
      return this.store.isPristine ? { kind: "ready" } : { kind: "unsent", lastConfirmed: this.status.lastConfirmed };
    }
    this.pushDiff();
    if (await this.waitForWrites(this.fetchTimeout)) {
      this.status.lastConfirmed = this.clock() * 1000;
      return { kind: "ready" };
    }
    return { kind: "unsent", lastConfirmed: this.status.lastConfirmed };
  }

  private waitForWrites(seconds: number): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false;
      void this.backing.waitForPendingWrites().then((ok) => { if (!done) { done = true; resolve(ok); } });
      window.setTimeout(() => { if (!done) { done = true; resolve(false); } }, seconds * 1000);
    });
  }

  /** ログアウトで端末を消すときの、同期の控えを消す。残すと、次のログインで「端末で全部消した」と受け取られ、アカウントのデータが消えてしまう */
  eraseLocalMemo(): void {
    this.stop();
    for (const k of this.defaults.keys()) {
      if (k.startsWith("sync-meta-") || k === "file:sync-backup.json") this.defaults.remove(k);
    }
    this.status.lastSync = null;
    this.status.lastConfirmed = null;
  }

  private nextTime(previous: number | undefined): number {
    return Math.max(this.clock(), (previous ?? 0) + 0.001);
  }

  private localItems(c: SyncCollection, snap: SyncSnapshot): LocalItem[] {
    switch (c) {
      case "events": return snap.events.map((e) => ({ id: e.id, payload: swiftJSON(encodeShiftEvent(e)), order: 0 }));
      case "workplaces": return snap.workplaces.map((w, i) => ({ id: w.id, payload: swiftJSON(encodeWorkplace(w)), order: i }));
      case "favorites": return snap.favorites.map((e, i) => ({ id: e.id, payload: swiftJSON(encodeShiftEvent(e)), order: i }));
      case "anniversaries": return (snap.anniversaries ?? []).map((a) => ({ id: a.id, payload: swiftJSON(a), order: 0 }));
      case "labels": return (snap.labels ?? []).map((l, i) => ({ id: l.id, payload: swiftJSON(l), order: i }));
      case "tasks": return (snap.tasks ?? []).map((t) => ({ id: t.id, payload: swiftJSON(encodeTask(t)), order: 0 }));
      case "alarms": return (snap.alarms ?? []).map((a) => ({ id: String(a.id), payload: swiftJSON(a), order: 0 }));
      case "settings":
        return [{ id: AccountSync.settingsID, order: 0, payload: swiftJSON({ customColors: snap.customColors, hiddenSuggestions: [...snap.hiddenSuggestions].sort(), prefs: snap.prefs }) }];
    }
  }

  // MARK: 部品

  private markSynced(): void {
    this.status.lastSync = Date.now();
  }

  private loadMeta(): void {
    this.meta = { initialized: false, items: {} };
    const key = this.metaKey;
    const m = key ? this.defaults.get<MetaFile>(key) : undefined;
    if (m && typeof m === "object") this.meta = JSON.parse(JSON.stringify(m)) as MetaFile;
  }

  private saveMeta(): void {
    const key = this.metaKey;
    if (key) this.defaults.set(key, JSON.parse(JSON.stringify(this.meta)));
  }
}
