import { Observable } from "../core/observable";
import type { Store } from "../core/store";
import { canPublish, type SharedCalendar } from "./calendarService";
import { Shared, sharedEquals, type ShareChange, type SharedEvent, type SharedEventsBacking } from "./sharedEvent";

/**
 * 自分の予定のうち、共有に出す職場・ラベルの予定を、参加している共有カレンダーに載せる(SharedPublisher)。
 * 自動のカレンダーには、変わったところだけ送る。手動のカレンダーには送らず、いまの共有との違いを
 * 「確認を待つ変更」として持つ。確認して許可した分だけ送る
 */
export class SharedPublisher extends Observable {
  /** カレンダーごとに、いま載せてある内容(送り直しを避ける) */
  private pushed = new Map<string, Map<string, SharedEvent>>();
  /** 手動のカレンダーごとに、いま共有されている自分の予定 */
  private remote = new Map<string, Map<string, SharedEvent>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** 手動のカレンダーごとの、確認を待つ変更 */
  pending: Record<string, ShareChange[]> = {};

  constructor(
    private backing: SharedEventsBacking,
    private store: Store,
    private calendars: () => SharedCalendar[],
    private uid: () => string | null,
    private debounceMs = 2000,
  ) {
    super();
  }

  pendingCount(calendarId: string): number {
    return this.pending[calendarId]?.length ?? 0;
  }

  private setPending(next: Record<string, ShareChange[]>): void {
    this.pending = next;
    this.notify();
  }

  /** 予定や参加の状態が変わったとき。少し待って、まとめて載せる */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, this.debounceMs);
  }

  async syncNow(): Promise<void> {
    const uid = this.uid();
    if (uid === null) return;
    const mine = this.calendars();
    for (const id of [...this.pushed.keys()]) if (!mine.some((c) => c.id === id)) this.pushed.delete(id);
    const manualIds = new Set(mine.filter((c) => c.myShareManual && canPublish(c, uid)).map((c) => c.id));
    for (const id of [...this.remote.keys()]) if (!manualIds.has(id)) this.remote.delete(id);
    const kept: Record<string, ShareChange[]> = {};
    for (const [k, v] of Object.entries(this.pending)) if (manualIds.has(k)) kept[k] = v;
    this.setPending(kept);
    for (const cal of mine) {
      if (!canPublish(cal, uid)) continue;
      if (cal.myShareManual) {
        this.pushed.delete(cal.id);
        await this.refreshPending(cal, uid);
      } else {
        await this.publish(cal, uid);
      }
    }
  }

  /** 共有に出す予定(共有する勤務予定・ラベルに入っているもの)を、共有の形にしたもの */
  private desiredEvents(cal: SharedCalendar, uid: string): Map<string, SharedEvent> {
    const keys = new Set(cal.mySharedKeys);
    const desired = new Map<string, SharedEvent>();
    for (const e of this.store.events) {
      const shared = Shared.make(e, uid, this.store);
      if (shared && keys.has(shared.sourceKey)) desired.set(shared.id, shared);
    }
    return desired;
  }

  private async publish(cal: SharedCalendar, uid: string): Promise<void> {
    const desired = this.desiredEvents(cal, uid);
    try {
      let current: Map<string, SharedEvent>;
      const known = this.pushed.get(cal.id);
      if (known) {
        current = new Map(known);
      } else {
        // このアプリを開いて最初の 1 回は、クラウドに残っている自分の分を確かめて、不要なものを消す
        const remote = await this.backing.mineIds(cal.id, uid);
        for (const id of remote) {
          if (id.startsWith(uid + "_") && !desired.has(id)) await this.backing.delete(cal.id, id);
        }
        current = new Map();
      }
      for (const [id, e] of desired) {
        const old = current.get(id);
        if (old && sharedEquals(old, e)) continue;
        await this.backing.set(cal.id, e);
        current.set(id, e);
      }
      for (const id of [...current.keys()]) {
        if (desired.has(id)) continue;
        await this.backing.delete(cal.id, id);
        current.delete(id);
      }
      this.pushed.set(cal.id, current);
    } catch {
      // 送れなかったときは、次の変更か起動でやり直す(記録は更新しない)
    }
  }

  // MARK: 手動共有

  /** いま共有されている自分の予定を、クラウドから読んでおく(共有カレンダーの中で作った予定は除く) */
  private async loadRemote(cal: SharedCalendar, uid: string): Promise<Map<string, SharedEvent> | null> {
    const known = this.remote.get(cal.id);
    if (known) return known;
    let all: SharedEvent[];
    try {
      all = await this.backing.fetch(cal.id);
    } catch {
      return null;
    }
    const loaded = new Map<string, SharedEvent>();
    for (const e of all) if (e.ownerUid === uid && !Shared.isCalendarOwned(e) && !loaded.has(e.id)) loaded.set(e.id, e);
    this.remote.set(cal.id, loaded);
    return loaded;
  }

  private async refreshPending(cal: SharedCalendar, uid: string): Promise<void> {
    const current = await this.loadRemote(cal, uid);
    if (!current) return;
    this.setPending({ ...this.pending, [cal.id]: SharedPublisher.changes(this.desiredEvents(cal, uid), current) });
  }

  /** いま共有されている内容と、共有するはずの内容の違い。開始日の順に並べる */
  static changes(desired: Map<string, SharedEvent>, remote: Map<string, SharedEvent>): ShareChange[] {
    const list: ShareChange[] = [];
    for (const [id, e] of desired) {
      const old = remote.get(id);
      if (old) {
        if (!sharedEquals(old, e)) list.push({ kind: "changed", event: e });
      } else {
        list.push({ kind: "added", event: e });
      }
    }
    for (const [id, old] of remote) if (!desired.has(id)) list.push({ kind: "removed", event: old });
    return list.sort((a, b) =>
      a.event.startDate !== b.event.startDate ? (a.event.startDate < b.event.startDate ? -1 : 1) : a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0,
    );
  }

  /** 確認して許可した変更だけを共有に送る。許可しなかった分は、確認を待つ変更に残る */
  async share(changes: ShareChange[], cal: SharedCalendar): Promise<boolean> {
    const uid = this.uid();
    if (uid === null || !canPublish(cal, uid)) return false;
    const loaded = await this.loadRemote(cal, uid);
    if (!loaded) return false;
    const current = new Map(loaded);
    try {
      for (const change of changes) {
        if (change.kind === "removed") {
          await this.backing.delete(cal.id, change.event.id);
          current.delete(change.event.id);
        } else {
          await this.backing.set(cal.id, change.event);
          current.set(change.event.id, change.event);
        }
      }
      this.remote.set(cal.id, current);
      this.setPending({ ...this.pending, [cal.id]: SharedPublisher.changes(this.desiredEvents(cal, uid), current) });
      return true;
    } catch {
      // 途中で止まったときは、いまの状態を読み直す
      this.remote.delete(cal.id);
      await this.refreshPending(cal, uid);
      return false;
    }
  }
}
