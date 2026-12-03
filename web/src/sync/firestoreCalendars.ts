import {
  addDoc, collection, deleteDoc, doc, FirestoreError, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where, writeBatch,
  type DocumentData, type Firestore, type QueryDocumentSnapshot,
} from "firebase/firestore";
import {
  CalendarIcon, CalendarKinds, InvalidInviteError, InviteCode, makeCalendar, parseStatus, sortMembers,
  type CalendarBacking, type CalendarInfo, type CalendarMember, type CalendarNotice, type GoneCalendar, type InvitePreview,
  type MemberStatus, type NewCalendar, type SharedCalendar,
} from "./calendarService";
import type { SharedAnniversary, SharedAnniversariesBacking } from "./sharedAnniversary";
import { makeShared, type SharedEvent, type SharedEventsBacking } from "./sharedEvent";

const inviteDays = 30;
const nowMillis = () => Math.round(Date.now());

const s = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const b = (v: unknown, d = false): boolean => (typeof v === "boolean" ? v : d);
const n = (v: unknown): number | null => (typeof v === "number" ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function isDenied(e: unknown): boolean {
  return e instanceof FirestoreError && e.code === "permission-denied";
}

/** 削除のどこで失敗したかが分かるように、段階の名前をつけて投げ直す */
async function step(label: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (e) {
    throw new Error(`(${label}) ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Firestore の calendars/{id}(名前・持ち主・members・invites)と、自分の参加一覧 users/{uid}/calendars/{id}(FirestoreCalendarBacking.swift) */
export class FirestoreCalendars implements CalendarBacking {
  constructor(private db: Firestore) {}

  private calendar(id: string) {
    return doc(this.db, "calendars", id);
  }
  private member(cid: string, uid: string) {
    return doc(this.db, "calendars", cid, "members", uid);
  }
  private index(uid: string) {
    return collection(this.db, "users", uid, "calendars");
  }
  private invites(cid: string) {
    return collection(this.db, "calendars", cid, "invites");
  }

  private static calendarFrom(id: string, data: DocumentData, status: MemberStatus, sharedKeys: string[] = [], shareManual = false): SharedCalendar {
    return makeCalendar({
      id, name: s(data.name), ownerUid: s(data.ownerUid), kind: CalendarKinds.parse(data.kind), requireApproval: b(data.requireApproval),
      status, mySharedKeys: sharedKeys, icon: CalendarIcon.resolved(s(data.icon)), myShareManual: shareManual,
    });
  }

  private static indexData(cal: SharedCalendar) {
    return { name: cal.name, ownerUid: cal.ownerUid, kind: cal.kind, requireApproval: cal.requireApproval, icon: cal.icon };
  }

  private static inviteData(uid: string, cal: SharedCalendar, now: number, ownerName: string) {
    return {
      createdBy: uid, revoked: false, expiresAt: now + inviteDays * 86_400_000, calendarName: cal.name, ownerName,
      kind: cal.kind, requireApproval: cal.requireApproval, icon: cal.icon,
    };
  }

  async create(uid: string, spec: NewCalendar) {
    const now = nowMillis();
    const cal = makeCalendar({
      id: InviteCode.random(12), name: spec.name, ownerUid: uid, kind: spec.kind, requireApproval: spec.requireApproval,
      status: "active", icon: CalendarIcon.resolved(spec.icon), joinedAt: now,
    });
    const token = InviteCode.random(16);
    const batch = writeBatch(this.db);
    batch.set(this.calendar(cal.id), { name: spec.name, ownerUid: uid, kind: spec.kind, requireApproval: spec.requireApproval, icon: cal.icon, createdAt: now });
    batch.set(this.member(cal.id, uid), { role: "owner", status: "active", displayName: spec.displayName, sharedKeys: spec.sharedKeys, avatar: spec.avatar, joinedAt: now });
    batch.set(doc(this.invites(cal.id), token), FirestoreCalendars.inviteData(uid, cal, now, spec.displayName));
    batch.set(doc(this.index(uid), cal.id), FirestoreCalendars.indexData(cal));
    await batch.commit();
    return { calendar: cal, invite: new InviteCode(cal.id, token) };
  }

  async joined(uid: string): Promise<SharedCalendar[]> {
    const snap = await getDocs(this.index(uid));
    const out: SharedCalendar[] = [];
    for (const d of snap.docs) {
      // 自分の参加の状態は、members の自分の分を見る。消されていたら一覧から外す
      let data: DocumentData | undefined;
      try {
        data = (await getDoc(this.member(d.id, uid))).data();
      } catch {
        data = undefined;
      }
      if (!data) continue;
      const status = parseStatus(data.status) ?? "active";
      // 名前・アイコン・許可制は、持ち主が変えるので、本体の最新を読む(読めなければ自分の記録のまま)
      let latest: DocumentData = d.data();
      try {
        latest = (await getDoc(this.calendar(d.id))).data() ?? latest;
      } catch {
        // 自分の記録のまま
      }
      const cal = FirestoreCalendars.calendarFrom(d.id, latest, status, strings(data.sharedKeys), data.shareMode === "manual");
      cal.joinedAt = n(data.joinedAt) ?? 0;
      out.push(cal);
    }
    return out;
  }

  private async invite(code: InviteCode): Promise<DocumentData> {
    let data: DocumentData | undefined;
    try {
      data = (await getDoc(doc(this.invites(code.calendarId), code.token))).data();
    } catch (e) {
      if (isDenied(e)) throw new InvalidInviteError();
      throw e;
    }
    if (!data || data.revoked !== false || (n(data.expiresAt) ?? 0) <= nowMillis()) throw new InvalidInviteError();
    return data;
  }

  async preview(code: InviteCode): Promise<InvitePreview> {
    const data = await this.invite(code);
    return { calendarName: s(data.calendarName), ownerName: s(data.ownerName), kind: CalendarKinds.parse(data.kind), requireApproval: b(data.requireApproval) };
  }

  async join(uid: string, code: InviteCode, displayName: string, sharedKeys: string[], avatar: string): Promise<SharedCalendar> {
    const data = await this.invite(code);
    const requireApproval = b(data.requireApproval);
    const kind = CalendarKinds.parse(data.kind);
    const status: MemberStatus = requireApproval ? "pending" : "active";
    try {
      await setDoc(this.member(code.calendarId, uid), {
        role: "member", status, displayName,
        // 見せるだけのカレンダーでは、参加者は何も共有しない
        sharedKeys: kind === "oneway" ? [] : sharedKeys,
        avatar, joinedAt: nowMillis(), token: code.token,
      });
    } catch (e) {
      if (isDenied(e)) throw new InvalidInviteError();
      throw e;
    }
    const cal = makeCalendar({
      id: code.calendarId, name: s(data.calendarName), ownerUid: s(data.createdBy), kind, requireApproval, status,
      icon: CalendarIcon.resolved(s(data.icon)), joinedAt: nowMillis(),
    });
    await setDoc(doc(this.index(uid), cal.id), FirestoreCalendars.indexData(cal));
    return cal;
  }

  async currentInvite(uid: string, cal: SharedCalendar): Promise<InviteCode> {
    const now = nowMillis();
    const snap = await getDocs(query(this.invites(cal.id), where("revoked", "==", false)));
    const valid = snap.docs.find((d) => (n(d.data().expiresAt) ?? 0) > now);
    if (valid) return new InviteCode(cal.id, valid.id);
    const token = InviteCode.random(16);
    await setDoc(doc(this.invites(cal.id), token), FirestoreCalendars.inviteData(uid, cal, now, ""));
    return new InviteCode(cal.id, token);
  }

  async reissueInvite(uid: string, cal: SharedCalendar): Promise<InviteCode> {
    const now = nowMillis();
    const token = InviteCode.random(16);
    const batch = writeBatch(this.db);
    // いまの招待をすべて無効にして、新しい招待を 1 つ作る
    const active = (await getDocs(query(this.invites(cal.id), where("revoked", "==", false)))).docs;
    for (const d of active) batch.update(d.ref, { revoked: true });
    batch.set(doc(this.invites(cal.id), token), FirestoreCalendars.inviteData(uid, cal, now, ""));
    await batch.commit();
    return new InviteCode(cal.id, token);
  }

  async leave(uid: string, calendarId: string): Promise<void> {
    await deleteDoc(this.member(calendarId, uid));
    await deleteDoc(doc(this.index(uid), calendarId));
  }

  async deleteCalendar(calendarId: string, uid: string): Promise<void> {
    const cal = this.calendar(calendarId);
    let existing: Awaited<ReturnType<typeof getDoc>> | null = null;
    try {
      existing = await getDoc(cal);
    } catch {
      existing = null;
    }
    // 本体がすでに無い(前の削除が途中で終わって、一覧にだけ残っている)ときは、一覧の記録だけ消す
    if (existing && !existing.exists()) {
      await step("一覧", () => deleteDoc(doc(this.index(uid), calendarId)));
      return;
    }
    // 参加していた人に「削除されました」と知らせるための印を、先に残す
    const calName = s((existing?.data() as DocumentData | undefined)?.name);
    try {
      await setDoc(doc(this.db, "deletedCalendars", calendarId), { name: calName, at: nowMillis() });
    } catch {
      // 印を残せなくても、削除は続ける
    }
    // 予定 → 誕生日・記念日 → お知らせ → 招待 → 参加者 → カレンダー本体の順
    const subs: [string, string][] = [["events", "予定"], ["anniversaries", "誕生日・記念日"], ["notices", "お知らせ"], ["invites", "招待"], ["members", "参加者"]];
    for (const [sub, label] of subs) {
      await step(label, async () => {
        // 自分の参加者情報は、本体と同時に消す(先に消すと、本体を消す権限がなくなる)
        const docs = (await getDocs(collection(this.db, "calendars", calendarId, sub))).docs.filter((d) => !(sub === "members" && d.id === uid));
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(this.db);
          for (const d of docs.slice(i, i + 400)) batch.delete(d.ref);
          await batch.commit();
        }
      });
    }
    await step("カレンダー本体", async () => {
      const batch = writeBatch(this.db);
      batch.delete(this.member(calendarId, uid));
      batch.delete(cal);
      await batch.commit();
    });
    await step("一覧", () => deleteDoc(doc(this.index(uid), calendarId)));
  }

  async members(calendarId: string): Promise<CalendarMember[]> {
    const snap = await getDocs(collection(this.db, "calendars", calendarId, "members"));
    return sortMembers(snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id, displayName: s(x.displayName), isOwner: x.role === "owner", status: parseStatus(x.status) ?? "active",
        sharedKeys: strings(x.sharedKeys), avatar: s(x.avatar), shareManual: x.shareMode === "manual",
      };
    }));
  }

  async goneCalendars(uid: string): Promise<GoneCalendar[]> {
    let snap;
    try {
      snap = await getDocs(this.index(uid));
    } catch {
      return [];
    }
    const out: GoneCalendar[] = [];
    for (const d of snap.docs) {
      // 自分の参加の記録が無くなっていたら、削除されたか、外された。印があれば削除
      try {
        const m = await getDoc(this.member(d.id, uid));
        if (m.exists()) continue;
      } catch {
        continue;
      }
      let deleted = false;
      try {
        deleted = (await getDoc(doc(this.db, "deletedCalendars", d.id))).exists();
      } catch {
        deleted = false;
      }
      out.push({ name: s(d.data().name), deleted });
      try {
        await deleteDoc(d.ref);
      } catch {
        // 次に開いたときに、また片づける
      }
    }
    return out;
  }

  async addNotice(calendarId: string, kind: string, name: string, byUid: string): Promise<void> {
    await addDoc(collection(this.db, "calendars", calendarId, "notices"), { kind, name, byUid, at: nowMillis() });
  }

  async notices(calendarId: string): Promise<CalendarNotice[]> {
    const snap = await getDocs(collection(this.db, "calendars", calendarId, "notices"));
    return snap.docs.map((d) => {
      const x = d.data();
      return { id: d.id, kind: s(x.kind), name: s(x.name), byUid: s(x.byUid), at: n(x.at) ?? 0 };
    });
  }

  async setStatus(calendarId: string, uid: string, status: MemberStatus): Promise<void> {
    await updateDoc(this.member(calendarId, uid), { status });
  }

  async removeMember(calendarId: string, uid: string): Promise<void> {
    await deleteDoc(this.member(calendarId, uid));
  }

  listenMyStatus(calendarId: string, uid: string, onChange: (s: MemberStatus | null) => void): () => void {
    return onSnapshot(this.member(calendarId, uid), (snap) => {
      // 文書が無くなったら、参加者から外された
      const raw = snap.exists() ? snap.data().status : undefined;
      if (typeof raw !== "string") return onChange(null);
      onChange(parseStatus(raw));
    }, () => {
      // 読めなかったとき(通信など)は何も伝えない
    });
  }

  listenInfo(calendarId: string, onChange: (info: CalendarInfo) => void): () => void {
    return onSnapshot(this.calendar(calendarId), (snap) => {
      // 消されたカレンダーは何も伝えない(一覧からの片づけは、別の仕組みで行う)
      const data = snap.exists() ? snap.data() : undefined;
      if (!data) return;
      onChange({ name: s(data.name), icon: CalendarIcon.resolved(s(data.icon)), requireApproval: b(data.requireApproval) });
    }, () => {});
  }

  async updateCalendar(calendarId: string, uid: string, name: string, icon: string, requireApproval: boolean): Promise<void> {
    // 招待には、名前と許可制を写してあるので、同じ内容にそろえる
    const invites = (await getDocs(this.invites(calendarId))).docs;
    const batch = writeBatch(this.db);
    batch.update(this.calendar(calendarId), { name, icon, requireApproval });
    for (const inv of invites) batch.update(inv.ref, { calendarName: name, icon, requireApproval });
    batch.set(doc(this.index(uid), calendarId), { name, icon, requireApproval }, { merge: true });
    await batch.commit();
  }

  async updateMine(calendarId: string, uid: string, displayName: string, sharedKeys: string[], avatar: string, shareManual: boolean): Promise<void> {
    await updateDoc(this.member(calendarId, uid), { displayName, sharedKeys, avatar, shareMode: shareManual ? "manual" : "auto" });
  }
}

/** Firestore の calendars/{id}/events/{eventId}。公開できる項目だけを置く(FirestoreSharedEvents.swift) */
export class FirestoreSharedEvents implements SharedEventsBacking {
  constructor(private db: Firestore) {}

  private col(id: string) {
    return collection(this.db, "calendars", id, "events");
  }

  private static event(d: QueryDocumentSnapshot): SharedEvent | null {
    const x = d.data();
    if (typeof x.ownerUid !== "string" || typeof x.startDate !== "string") return null;
    const start = x.startDate;
    return makeShared({
      id: d.id, ownerUid: x.ownerUid, sourceKey: s(x.sourceKey), title: s(x.title), startDate: start, endDate: s(x.endDate, start),
      startTime: typeof x.startTime === "string" ? x.startTime : null, endTime: typeof x.endTime === "string" ? x.endTime : null,
      allDay: b(x.allDay, true), name: s(x.name), color: s(x.color, "#bec1cc"), barTime: b(x.barTime), placed: b(x.placed, true),
      updatedAt: n(x.updatedAt), updatedByName: typeof x.updatedByName === "string" ? x.updatedByName : null,
      memo: s(x.memo), url: s(x.url), imageId: typeof x.imageId === "string" ? x.imageId : null,
    });
  }

  private static list(docs: QueryDocumentSnapshot[]): SharedEvent[] {
    return docs.map(FirestoreSharedEvents.event).filter((e): e is SharedEvent => e !== null);
  }

  async fetch(calendarId: string): Promise<SharedEvent[]> {
    return FirestoreSharedEvents.list((await getDocs(this.col(calendarId))).docs);
  }

  listen(calendarId: string, onChange: (list: SharedEvent[]) => void): () => void {
    return onSnapshot(this.col(calendarId), (snap) => onChange(FirestoreSharedEvents.list(snap.docs)), () => {});
  }

  async set(calendarId: string, e: SharedEvent): Promise<void> {
    const data: DocumentData = {
      ownerUid: e.ownerUid, sourceKey: e.sourceKey, title: e.title, startDate: e.startDate, endDate: e.endDate, allDay: e.allDay,
      name: e.name, color: e.color, barTime: e.barTime, placed: e.placed,
    };
    if (e.updatedAt !== null) data.updatedAt = e.updatedAt;
    if (e.updatedByName !== null) data.updatedByName = e.updatedByName;
    if (e.memo) data.memo = e.memo;
    if (e.url) data.url = e.url;
    if (e.imageId !== null) data.imageId = e.imageId;
    if (e.startTime !== null) data.startTime = e.startTime;
    if (e.endTime !== null) data.endTime = e.endTime;
    await setDoc(doc(this.col(calendarId), e.id), data);
  }

  async delete(calendarId: string, id: string): Promise<void> {
    await deleteDoc(doc(this.col(calendarId), id));
  }

  async mineIds(calendarId: string, uid: string): Promise<Set<string>> {
    const snap = await getDocs(query(this.col(calendarId), where("ownerUid", "==", uid)));
    return new Set(snap.docs.map((d) => d.id));
  }
}

/** Firestore の calendars/{id}/anniversaries/{aid} と、背景(FirestoreSharedAnniversaries) */
export class FirestoreSharedAnniversaries implements SharedAnniversariesBacking {
  constructor(private db: Firestore) {}

  private col(id: string) {
    return collection(this.db, "calendars", id, "anniversaries");
  }

  private static item(d: QueryDocumentSnapshot): SharedAnniversary | null {
    const x = d.data();
    const month = n(x.month);
    const day = n(x.day);
    if (typeof x.ownerUid !== "string" || month === null || day === null) return null;
    const year = n(x.year);
    return {
      id: d.id, ownerUid: x.ownerUid, name: s(x.name), kind: s(x.kind, "birthday"), year: year === null ? null : Math.trunc(year),
      month: Math.trunc(month), day: Math.trunc(day), monthly: b(x.monthly), icon: s(x.icon, "cake"), color: s(x.color, "#f08a4b"),
      memo: s(x.memo), linked: b(x.linked),
    };
  }

  private static list(docs: QueryDocumentSnapshot[]): SharedAnniversary[] {
    return docs.map(FirestoreSharedAnniversaries.item).filter((a): a is SharedAnniversary => a !== null);
  }

  async fetchAnniversaries(calendarId: string): Promise<SharedAnniversary[]> {
    return FirestoreSharedAnniversaries.list((await getDocs(this.col(calendarId))).docs);
  }

  listenAnniversaries(calendarId: string, onChange: (list: SharedAnniversary[]) => void): () => void {
    return onSnapshot(this.col(calendarId), (snap) => onChange(FirestoreSharedAnniversaries.list(snap.docs)), () => {});
  }

  async setAnniversary(calendarId: string, a: SharedAnniversary): Promise<void> {
    const data: DocumentData = {
      ownerUid: a.ownerUid, name: a.name, kind: a.kind, month: a.month, day: a.day, monthly: a.monthly, icon: a.icon,
      color: a.color, memo: a.memo, linked: a.linked,
    };
    if (a.year !== null) data.year = a.year;
    await setDoc(doc(this.col(calendarId), a.id), data);
  }

  async deleteAnniversary(calendarId: string, id: string): Promise<void> {
    await deleteDoc(doc(this.col(calendarId), id));
  }

  listenBackground(calendarId: string, onChange: (key: string) => void): () => void {
    return onSnapshot(doc(this.db, "calendars", calendarId), (snap) => {
      if (!snap.exists()) return;
      onChange(s(snap.data().background));
    }, () => {});
  }

  async fetchBackground(calendarId: string): Promise<string> {
    return s((await getDoc(doc(this.db, "calendars", calendarId))).data()?.background);
  }

  async setBackground(calendarId: string, key: string): Promise<void> {
    await updateDoc(doc(this.db, "calendars", calendarId), { background: key });
  }
}
