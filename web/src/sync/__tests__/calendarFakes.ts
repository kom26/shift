import {
  InvalidInviteError, InviteCode, makeCalendar, type CalendarBacking, type CalendarInfo, type CalendarMember, type CalendarNotice,
  type InvitePreview, type MemberStatus, type NewCalendar, type SharedCalendar,
} from "../calendarService";
import type { SharedEvent, SharedEventsBacking } from "../sharedEvent";

/** CalendarServiceTests.swift の FakeCalendars */
export class FakeCalendars implements CalendarBacking {
  calendars: Record<string, SharedCalendar> = {};
  membersByCalendar: Record<string, CalendarMember[]> = {};
  validTokens: Record<string, string> = {};
  fail = false;
  noticeLog: CalendarNotice[] = [];
  statusHandlers: Record<string, (s: MemberStatus | null) => void> = {};
  infoHandlers: Record<string, Map<number, (i: CalendarInfo) => void>> = {};
  private nextKey = 0;

  async create(uid: string, spec: NewCalendar) {
    if (this.fail) throw new Error("offline");
    const cal = makeCalendar({ id: `c${Object.keys(this.calendars).length}`, name: spec.name, ownerUid: uid, kind: spec.kind, requireApproval: spec.requireApproval, status: "active", icon: spec.icon });
    this.calendars[cal.id] = cal;
    this.membersByCalendar[cal.id] = [{ id: uid, displayName: spec.displayName, isOwner: true, status: "active", sharedKeys: spec.sharedKeys, avatar: spec.avatar, shareManual: false }];
    this.validTokens[cal.id] = `tok${Object.keys(this.calendars).length}`;
    return { calendar: cal, invite: new InviteCode(cal.id, this.validTokens[cal.id]) };
  }

  async joined(uid: string) {
    return Object.values(this.calendars)
      .filter((c) => this.membersByCalendar[c.id]?.some((m) => m.id === uid))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  async preview(code: InviteCode): Promise<InvitePreview> {
    const c = this.calendars[code.calendarId];
    if (this.validTokens[code.calendarId] !== code.token || !c) throw new InvalidInviteError();
    return { calendarName: c.name, ownerName: "持ち主", kind: c.kind, requireApproval: c.requireApproval };
  }

  async join(uid: string, code: InviteCode, displayName: string, sharedKeys: string[], avatar: string) {
    const c0 = this.calendars[code.calendarId];
    if (this.validTokens[code.calendarId] !== code.token || !c0) throw new InvalidInviteError();
    const status: MemberStatus = c0.requireApproval ? "pending" : "active";
    (this.membersByCalendar[c0.id] ??= []).push({ id: uid, displayName, isOwner: false, status, sharedKeys: c0.kind === "oneway" ? [] : sharedKeys, avatar, shareManual: false });
    return { ...c0, status };
  }

  async currentInvite(_uid: string, calendar: SharedCalendar) {
    return new InviteCode(calendar.id, this.validTokens[calendar.id] ?? "new");
  }

  async reissueInvite(_uid: string, calendar: SharedCalendar) {
    this.validTokens[calendar.id] = `renewed${Object.keys(this.validTokens).length}`;
    return new InviteCode(calendar.id, this.validTokens[calendar.id]);
  }

  async leave(uid: string, calendarId: string) {
    this.membersByCalendar[calendarId] = (this.membersByCalendar[calendarId] ?? []).filter((m) => m.id !== uid);
  }

  async deleteCalendar(calendarId: string) {
    delete this.calendars[calendarId];
    delete this.membersByCalendar[calendarId];
    delete this.validTokens[calendarId];
  }

  async members(calendarId: string) {
    return this.membersByCalendar[calendarId] ?? [];
  }

  async addNotice(_calendarId: string, kind: string, name: string, byUid: string) {
    this.noticeLog.push({ id: crypto.randomUUID(), kind, name, byUid, at: 0 });
  }

  async notices() {
    return this.noticeLog;
  }

  async setStatus(calendarId: string, uid: string, status: MemberStatus) {
    const m = this.membersByCalendar[calendarId]?.find((x) => x.id === uid);
    if (m) {
      m.status = status;
      this.statusHandlers[calendarId]?.(status);
    }
  }

  async removeMember(calendarId: string, uid: string) {
    this.membersByCalendar[calendarId] = (this.membersByCalendar[calendarId] ?? []).filter((m) => m.id !== uid);
  }

  listenMyStatus(calendarId: string, _uid: string, onChange: (s: MemberStatus | null) => void) {
    this.statusHandlers[calendarId] = onChange;
    return () => {
      delete this.statusHandlers[calendarId];
    };
  }

  async updateCalendar(calendarId: string, _uid: string, name: string, icon: string, requireApproval: boolean) {
    const c = this.calendars[calendarId];
    if (c) this.calendars[calendarId] = { ...c, name, icon, requireApproval };
    for (const h of this.infoHandlers[calendarId]?.values() ?? []) h({ name, icon, requireApproval });
  }

  listenInfo(calendarId: string, onChange: (i: CalendarInfo) => void) {
    const key = this.nextKey++;
    (this.infoHandlers[calendarId] ??= new Map()).set(key, onChange);
    return () => {
      this.infoHandlers[calendarId]?.delete(key);
    };
  }

  async updateMine(calendarId: string, uid: string, displayName: string, sharedKeys: string[], avatar: string, shareManual: boolean) {
    const m = this.membersByCalendar[calendarId]?.find((x) => x.id === uid);
    if (m) Object.assign(m, { displayName, sharedKeys, avatar, shareManual });
  }
}

/** listen すると、すぐ今の予定を届ける */
export class ListeningEvents implements SharedEventsBacking {
  docs: Record<string, SharedEvent[]> = {};
  async fetch(calendarId: string) {
    return this.docs[calendarId] ?? [];
  }
  listen(calendarId: string, onChange: (l: SharedEvent[]) => void) {
    onChange(this.docs[calendarId] ?? []);
    return () => {};
  }
  async set() {}
  async delete() {}
  async mineIds() {
    return new Set<string>();
  }
}

/** 保存・削除を記録する */
export class RecordingEvents implements SharedEventsBacking {
  docs: Record<string, SharedEvent[]> = {};
  saved: SharedEvent[] = [];
  deleted: string[] = [];
  async fetch(calendarId: string) {
    return this.docs[calendarId] ?? [];
  }
  listen() {
    return () => {};
  }
  async set(_c: string, e: SharedEvent) {
    this.saved.push(e);
  }
  async delete(_c: string, id: string) {
    this.deleted.push(id);
  }
  async mineIds() {
    return new Set<string>();
  }
}

/** SharedEventsTests.swift の FakeSharedEvents */
export class FakeSharedEvents implements SharedEventsBacking {
  docs: Record<string, Record<string, SharedEvent>> = {};
  sets = 0;
  deletes = 0;
  async fetch(calendarId: string) {
    return Object.values(this.docs[calendarId] ?? {});
  }
  listen() {
    return () => {};
  }
  async set(calendarId: string, e: SharedEvent) {
    this.sets += 1;
    (this.docs[calendarId] ??= {})[e.id] = e;
  }
  async delete(calendarId: string, id: string) {
    this.deletes += 1;
    delete this.docs[calendarId]?.[id];
  }
  async mineIds(calendarId: string, uid: string) {
    return new Set(Object.values(this.docs[calendarId] ?? {}).filter((e) => e.ownerUid === uid).map((e) => e.id));
  }
}

/** 見張りから届いた知らせ(queueMicrotask)を待つ */
export const flush = () => new Promise((r) => setTimeout(r, 0));
