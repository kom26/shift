/**
 * 開発中だけ使う、共有カレンダーの見本(?mock を付けて開いたとき)。Firebase なしで、ログインと共有カレンダーの画面を確かめる。
 * 本番のビルドには入らない(main.tsx で import.meta.env.DEV のときだけ読み込む)
 */
import { Rules } from "../core/rules";
import type { AuthService } from "../sync/authService";
import { makeCalendar, type CalendarMember } from "../sync/calendarService";
import type { SharedAnniversariesBacking, SharedAnniversary } from "../sync/sharedAnniversary";
import { makeShared, Shared, type SharedEvent, type SharedEventsBacking } from "../sync/sharedEvent";
import { FakeCalendars } from "../sync/__tests__/calendarFakes";

const me = "me-uid";

class LiveEvents implements SharedEventsBacking {
  docs: Record<string, Record<string, SharedEvent>> = {};
  private listeners: Record<string, Set<(l: SharedEvent[]) => void>> = {};
  private emit(cid: string) {
    const list = Object.values(this.docs[cid] ?? {});
    for (const fn of this.listeners[cid] ?? []) fn(list);
  }
  async fetch(cid: string) {
    return Object.values(this.docs[cid] ?? {});
  }
  listen(cid: string, onChange: (l: SharedEvent[]) => void) {
    (this.listeners[cid] ??= new Set()).add(onChange);
    onChange(Object.values(this.docs[cid] ?? {}));
    return () => void this.listeners[cid]?.delete(onChange);
  }
  async set(cid: string, e: SharedEvent) {
    (this.docs[cid] ??= {})[e.id] = e;
    this.emit(cid);
  }
  async delete(cid: string, id: string) {
    delete this.docs[cid]?.[id];
    this.emit(cid);
  }
  async mineIds(cid: string, uid: string) {
    return new Set(Object.values(this.docs[cid] ?? {}).filter((e) => e.ownerUid === uid).map((e) => e.id));
  }
}

class LiveAnniversaries implements SharedAnniversariesBacking {
  docs: Record<string, Record<string, SharedAnniversary>> = {};
  bg: Record<string, string> = {};
  async fetchAnniversaries(cid: string) {
    return Object.values(this.docs[cid] ?? {});
  }
  listenAnniversaries(cid: string, onChange: (l: SharedAnniversary[]) => void) {
    onChange(Object.values(this.docs[cid] ?? {}));
    return () => {};
  }
  async setAnniversary(cid: string, a: SharedAnniversary) {
    (this.docs[cid] ??= {})[a.id] = a;
  }
  async deleteAnniversary(cid: string, id: string) {
    delete this.docs[cid]?.[id];
  }
  listenBackground(cid: string, onChange: (k: string) => void) {
    onChange(this.bg[cid] ?? "");
    return () => {};
  }
  async fetchBackground(cid: string) {
    return this.bg[cid] ?? "";
  }
  async setBackground(cid: string, key: string) {
    this.bg[cid] = key;
  }
}

export function makeMock() {
  const calendars = new FakeCalendars();
  const events = new LiveEvents();
  const anniversaries = new LiveAnniversaries();
  const today = Rules.today();
  const day = (n: number) => Rules.addDays(today, n);
  // 見本: 相互に共有する「家族」と、見せるだけの「バイト先」
  const family = makeCalendar({ id: "fam", name: "家族", ownerUid: me, kind: "mutual", icon: "house.fill|#e0707a", joinedAt: 1, mySharedKeys: ["l:"] });
  const work = makeCalendar({ id: "work", name: "バイト先", ownerUid: "boss", kind: "oneway", icon: "briefcase.fill", joinedAt: 2 });
  calendars.calendars = { fam: family, work };
  const member = (id: string, displayName: string, isOwner: boolean, avatar = ""): CalendarMember => ({ id, displayName, isOwner, status: "active", sharedKeys: ["l:"], avatar, shareManual: false });
  calendars.membersByCalendar = {
    fam: [member(me, "わたし", true), member("mom", "母", false, "bg:#4fae8a"), member("bro", "弟", false)],
    work: [member("boss", "店長", true), member(me, "わたし", false)],
  };
  calendars.validTokens = { fam: "tok1", work: "tok2" };
  const ev = (id: string, owner: string, title: string, start: string, color: string, times?: [string, string]) =>
    makeShared({ id, ownerUid: owner, sourceKey: "l:", title, startDate: start, endDate: start, allDay: !times, startTime: times?.[0] ?? null, endTime: times?.[1] ?? null, name: "", color, barTime: !!times });
  events.docs.fam = {
    mom_1: ev("mom_1", "mom", "パート", day(1), "#8dbff2", ["09:00", "15:00"]),
    bro_1: ev("bro_1", "bro", "部活", day(2), "#c8f28d"),
    bro_2: ev("bro_2", "bro", "塾", day(4), "#f2bf8d", ["18:00", "21:00"]),
  };
  const outing = { ...Shared.newInCalendar("mom", day(3), "#f28dae"), title: "みんなで外食", updatedAt: Date.now(), updatedByName: "母" };
  const unplaced = { ...Shared.newUnplacedInCalendar("bro", "#bf8df2"), title: "旅行の相談" };
  events.docs.fam[outing.id] = outing;
  events.docs.fam[unplaced.id] = unplaced;
  events.docs.work = { boss_1: ev("boss_1", "boss", "棚卸し", day(5), "#f28d8d", ["22:00", "30:00"]) };
  return {
    calendars, events, anniversaries,
    signIn(auth: AuthService) {
      auth.account = { uid: me, name: "わたし", email: "me@example.com", provider: "Google" };
      (auth as unknown as { notify(): void }).notify();
    },
  };
}
