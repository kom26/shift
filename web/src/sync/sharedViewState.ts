import type { Anniversary } from "../core/anniversary";
import { isAccountBirthday } from "../core/anniversary";
import { uuid } from "../core/json";
import { Observable } from "../core/observable";
import { Overnight, type OvernightDisplay } from "../core/overnightDisplay";
import { Rules } from "../core/rules";
import type { ShiftEvent } from "../core/shiftEvent";
import { Store } from "../core/store";
import "../core/storeExtensions";
import { readJSONData, writeJSONData } from "../core/syncedPrefs";
import { MemoryDefaults, type Defaults } from "../platform/defaults";
import type { CalendarMember, CalendarService, SharedCalendar } from "./calendarService";
import { SharedAnniv, type SharedAnniversariesBacking, type SharedAnniversary } from "./sharedAnniversary";
import { calendarKey, makeShared, Shared, type SharedColorGroup, type SharedEvent, type SharedEventsBacking } from "./sharedEvent";

type ColorMap = Record<string, string>;
type ModeMap = Record<string, boolean>;

/** 共有の予定に付けた画像の、複製と片づけ(段階 3 の AttachmentCloud がつなぐ) */
export interface SharedImageCopier {
  /** calendarId の共有カレンダーの置き場に複製する(null は自分の置き場) */
  duplicate(imageId: string, calendarId: string | null): Promise<string | null>;
  remove(imageId: string): Promise<void>;
}

const overridesKey = "shared-color-overrides";
const overlayKey = "shared-overlay-ids";
const overlayHiddenKey = "shared-overlay-hidden";
const timeModesKey = "shared-bar-time-modes";

function byId<T extends { id: string }>(list: T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const x of list) if (!(x.id in out)) out[x.id] = x;
  return out;
}

/**
 * 共有カレンダーを開いている間の表示(SharedViewState)。参加者の予定を 1 つのカレンダーに重ねる。
 * ほかの人の予定は見るだけで、共有カレンダーの中で作った予定だけ直せる。予定は変わるたびに自動で更新される。
 * 自分のカレンダーに重ねる共有カレンダーも、ここで扱う
 */
export class SharedViewState extends Observable {
  calendar: SharedCalendar | null = null;
  /** 表示用の入れ物。自分のデータとは別なので、ここでどう動かしても自分の予定は変わらない */
  store: Store | null = null;
  loading = false;
  failed = false;
  /** いま表示している予定(ID から引ける) */
  items: Record<string, SharedEvent> = {};
  /** 参加者の名前とアバター(uid から引ける) */
  names: Record<string, string> = {};
  avatars: Record<string, string> = {};
  /** この端末だけで効く、共有カレンダー上の職場・ラベルの色(キーは colorKey) */
  overrides: ColorMap = {};
  /** この端末だけで効く、バーの表示の選び方(true: 時間 / false: 予定名) */
  timeModes: ModeMap = {};
  /** この端末だけで効く、24時をこえる予定の見え方 */
  overnight: OvernightDisplay = {};
  /** 開いている共有カレンダーの誕生日・記念日を入れた人(ID から引ける) */
  anniversaryOwners: Record<string, string> = {};
  /** 開いている共有カレンダーの背景(共有者で共通) */
  background = "";

  /** 自分のカレンダーに重ねている共有カレンダー */
  overlayIds: Set<string>;
  overlayItems: Record<string, SharedEvent> = {};
  /** 重ねている共有カレンダーごとの、重ねない項目(共有予定は calendarKey、参加者の予定は uid) */
  overlayHidden: Record<string, Set<string>>;
  /** 重ねている共有カレンダーごとの、項目ごとの予定の数 */
  overlayCounts: Record<string, Record<string, number>> = {};

  anniversaryBacking: SharedAnniversariesBacking | null = null;
  imageCopier: SharedImageCopier | null = null;
  /** 共有の予定が届いたとき(段階 4 の通知が、予定の写しを新しくするのに使う) */
  onEventsArrived: ((calendarId: string, list: SharedEvent[]) => void) | null = null;

  private unlisten: (() => void) | null = null;
  private unlistenAnniversaries: (() => void) | null = null;
  private unlistenBackground: (() => void) | null = null;
  private latest: SharedEvent[] = [];
  private latestAnniversaries: SharedAnniversary[] = [];
  private mainStore: Store | null = null;
  private overlayListeners = new Map<string, () => void>();
  private overlayLatest: Record<string, SharedEvent[]> = {};
  private overlayCalendarOf: Record<string, string> = {};
  private overlayMembers: Record<string, Record<string, CalendarMember>> = {};

  constructor(private events: SharedEventsBacking, private calendars: CalendarService, private defaults: Defaults) {
    super();
    const ids = defaults.get(overlayKey);
    this.overlayIds = new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []);
    this.overlayHidden = SharedViewState.loadOverlayHidden(defaults);
  }

  private changed(): void {
    this.notify();
  }

  /** 重ねた予定を入れる、自分の予定の入れ物 */
  attach(store: Store): void {
    this.mainStore = store;
    this.rebuildOverlay();
  }

  get isOpen(): boolean {
    return this.calendar !== null;
  }

  get myUid(): string | null {
    return this.calendars.myUid;
  }

  /** このカレンダーの中に予定を作れるか。見せるだけのカレンダーでは、持ち主だけ */
  get canCreate(): boolean {
    return this.canWrite(this.calendar);
  }

  private canWrite(c: SharedCalendar | null | undefined): boolean {
    const uid = this.calendars.myUid;
    if (!c || uid === null) return false;
    return c.status === "active" && (c.kind === "mutual" || c.ownerUid === uid);
  }

  /** その予定がある共有カレンダー(開いているものか、重ねているもの) */
  calendarOf(id: string): SharedCalendar | null {
    if (this.items[id]) return this.calendar;
    const cid = this.overlayCalendarOf[id];
    if (cid === undefined) return null;
    return this.calendars.calendars.find((c) => c.id === cid) ?? null;
  }

  isEditable(id: string): boolean {
    const e = this.event(id);
    return !!e && Shared.isCalendarOwned(e) && this.canWrite(this.calendarOf(id));
  }

  /** ドラッグで動かせるか。共有カレンダーの中で作った予定と、共有に出した自分の予定 */
  canDrag(id: string): boolean {
    return this.isEditable(id) || this.ownEventId(id) !== null;
  }

  // MARK: 共有に出した自分の予定

  /** 共有に出した自分の予定の、自分のカレンダーでの ID。そうでなければ null */
  ownEventId(id: string): string | null {
    const e = this.event(id);
    const uid = this.calendars.myUid;
    if (!e || Shared.isCalendarOwned(e) || uid === null || e.ownerUid !== uid) return null;
    const prefix = uid + "_";
    if (!id.startsWith(prefix)) return null;
    const own = id.slice(prefix.length);
    return this.mainStore?.events.some((x) => x.id === own) ? own : null;
  }

  ownEvent(id: string): ShiftEvent | null {
    const own = this.ownEventId(id);
    if (own === null) return null;
    return this.mainStore?.events.find((x) => x.id === own) ?? null;
  }

  placeOwn(id: string, date: string): void {
    const own = this.ownEventId(id);
    if (own !== null) this.mainStore?.place(own, this.storedDate(id, date));
  }

  copyOwn(id: string, date: string): void {
    const own = this.ownEventId(id);
    if (own !== null) this.mainStore?.copy(own, [this.storedDate(id, date)]);
  }

  /** カレンダーで見えている開始日(見え方で「翌日の予定」にしていれば、本当の開始日の翌日) */
  shownStartDate(id: string): string | null {
    return this.store?.events.find((e) => e.id === id)?.startDate ?? this.event(id)?.startDate ?? null;
  }

  /** 離した日を、本当の開始日に直す */
  private storedDate(id: string, date: string): string {
    const e = this.event(id);
    const shown = this.shownStartDate(id);
    if (!e || !e.placed || !shown || shown === e.startDate) return date;
    return Rules.addDays(date, Rules.daysBetween(shown, e.startDate));
  }

  unplaceOwn(id: string): void {
    const own = this.ownEventId(id);
    if (own !== null) this.mainStore?.unplace(own);
  }

  deleteOwn(id: string): void {
    const own = this.ownEventId(id);
    if (own !== null) this.mainStore?.delete(own);
  }

  /** その日へ動かす(未配置の予定は、その日に置く) */
  async place(id: string, date: string): Promise<boolean> {
    const e = this.event(id);
    if (!this.isEditable(id) || !e) return false;
    return this.save(Shared.moved(e, this.storedDate(id, date)));
  }

  /** 未配置に戻す */
  async unplace(id: string): Promise<boolean> {
    const e = this.event(id);
    if (!this.isEditable(id) || !e) return false;
    return this.save(Shared.unplaced(e));
  }

  /** その日へコピーする(新しい予定として足す。元の予定は、そのまま) */
  async copy(id: string, date: string): Promise<boolean> {
    const e = this.event(id);
    const uid = this.calendars.myUid;
    if (!this.isEditable(id) || !e || uid === null) return false;
    const made = makeShared({
      id: "cal_" + uuid(), ownerUid: uid, sourceKey: calendarKey, title: e.title, startDate: e.startDate, endDate: e.endDate,
      startTime: e.startTime, endTime: e.endTime, allDay: e.allDay, name: e.name, color: e.color, barTime: e.barTime,
      placed: e.placed, memo: e.memo, url: e.url,
    });
    // コピーは、元の予定と同じ共有カレンダーに足す
    const target = this.calendarOf(id) ?? this.calendar;
    // 画像は、別の名前で複製する(複製できなければ、同じ画像を指す)
    if (e.imageId !== null && target) made.imageId = (await this.imageCopier?.duplicate(e.imageId, target.id)) ?? e.imageId;
    const ok = await this.saveIn(Shared.moved(made, this.storedDate(id, date)), target);
    if (!ok && made.imageId !== null && made.imageId !== e.imageId) await this.imageCopier?.remove(made.imageId);
    return ok;
  }

  /** 予定を作れる共有カレンダー(予定の保存先に選べるもの) */
  writableCalendars(): SharedCalendar[] {
    return this.calendars.calendars.filter((c) => this.canWrite(c));
  }

  calendarIdOf(eventId: string): string | null {
    return this.calendarOf(eventId)?.id ?? null;
  }

  /** 保存先を切り替えるときの、共有の予定の下書き */
  newDraft(): SharedEvent | null {
    const uid = this.calendars.myUid;
    return uid === null ? null : Shared.newUnplacedInCalendar(uid);
  }

  newUnplacedEvent(): SharedEvent | null {
    const uid = this.calendars.myUid;
    if (!this.canCreate || uid === null) return null;
    return Shared.newUnplacedInCalendar(uid);
  }

  event(id: string): SharedEvent | null {
    return this.items[id] ?? this.overlayItems[id] ?? null;
  }

  /** 予定をつくった人(日の一覧のアバター用) */
  owner(id: string): { uid: string; name: string; avatar: string } | null {
    const e = this.event(id);
    if (!e) return null;
    if (this.items[id]) return { uid: e.ownerUid, name: this.names[e.ownerUid] ?? "", avatar: this.avatars[e.ownerUid] ?? "" };
    const cid = this.overlayCalendarOf[id];
    const m = cid !== undefined ? this.overlayMembers[cid]?.[e.ownerUid] : undefined;
    return { uid: e.ownerUid, name: m?.displayName ?? "", avatar: m?.avatar ?? "" };
  }

  newEvent(date: string): SharedEvent | null {
    const uid = this.calendars.myUid;
    if (!this.canCreate || uid === null) return null;
    return Shared.newInCalendar(uid, date);
  }

  async open(cal: SharedCalendar): Promise<void> {
    this.close();
    this.calendar = cal;
    this.overrides = SharedViewState.loadOverrides(this.defaults)[cal.id] ?? {};
    this.timeModes = SharedViewState.loadTimeModes(this.defaults)[cal.id] ?? {};
    this.overnight = Overnight.load(cal.id, this.defaults);
    this.store = this.makeViewStore([]);
    this.loading = true;
    this.changed();
    await this.loadNames();
    // 予定が変わるたびに届く(最初の 1 回も、ここから届く)
    this.unlisten = this.events.listen(cal.id, (list) => queueMicrotask(() => this.apply(list, cal.id)));
    this.unlistenAnniversaries = this.anniversaryBacking?.listenAnniversaries(cal.id, (list) => queueMicrotask(() => this.applyAnniversaries(list, cal.id))) ?? null;
    this.unlistenBackground = this.anniversaryBacking?.listenBackground(cal.id, (key) => queueMicrotask(() => {
      if (this.calendar?.id === cal.id) {
        this.background = key;
        this.changed();
      }
    })) ?? null;
    await this.refresh();
  }

  /** 開いている共有カレンダーの名前・アイコン・許可制が変わった。見出しを合わせる */
  calendarInfoChanged(cal: SharedCalendar): void {
    if (!this.calendar || this.calendar.id !== cal.id) return;
    this.calendar = { ...this.calendar, name: cal.name, icon: cal.icon, requireApproval: cal.requireApproval };
    this.changed();
  }

  close(): void {
    this.unlisten?.();
    this.unlisten = null;
    this.unlistenAnniversaries?.();
    this.unlistenAnniversaries = null;
    this.unlistenBackground?.();
    this.unlistenBackground = null;
    this.background = "";
    this.latestAnniversaries = [];
    this.anniversaryOwners = {};
    this.calendar = null;
    this.store = null;
    this.items = {};
    this.latest = [];
    this.failed = false;
    this.loading = false;
    this.changed();
  }

  /** 手動の更新と、アプリに戻ったときの取り直し */
  async refresh(): Promise<void> {
    const cal = this.calendar;
    if (!cal) return;
    this.loading = true;
    this.failed = false;
    this.changed();
    try {
      const list = await this.events.fetch(cal.id);
      this.apply(list, cal.id);
    } catch {
      this.failed = true;
    } finally {
      this.loading = false;
      this.changed();
    }
  }

  /** 共有カレンダーの中の予定を保存する(表示は自動で更新される) */
  async save(e: SharedEvent): Promise<boolean> {
    return this.saveIn(e, this.calendarOf(e.id) ?? this.calendar);
  }

  /** 開いていない共有カレンダーにも、予定を保存する */
  async saveInCalendar(e: SharedEvent, calendarId: string): Promise<boolean> {
    return this.saveIn(e, this.calendars.calendars.find((c) => c.id === calendarId) ?? null);
  }

  private async saveIn(e: SharedEvent, target: SharedCalendar | null): Promise<boolean> {
    if (!target || !this.canWrite(target) || !Shared.isCalendarOwned(e)) return false;
    // 変えた人と時刻を記録する(編集画面の下の「最終変更」)
    const uid = this.calendars.myUid;
    const stamped: SharedEvent = { ...e, updatedAt: Date.now(), updatedByName: uid !== null ? (this.names[uid] ?? null) : null };
    try {
      await this.events.set(target.id, stamped);
      return true;
    } catch {
      return false;
    }
  }

  async delete(id: string): Promise<boolean> {
    const cal = this.calendarOf(id);
    if (!cal || !this.isEditable(id)) return false;
    try {
      await this.events.delete(cal.id, id);
      return true;
    } catch {
      return false;
    }
  }

  // MARK: 色(この端末の、共有カレンダー上だけ)

  /** 色を変える単位。ほかの人の職場・ラベルは、持ち主ごとに別。共有カレンダーの中で作った予定は 1 つにまとまる */
  static colorKey(e: SharedEvent): string {
    return Shared.isCalendarOwned(e) ? calendarKey : `${e.ownerUid}|${e.sourceKey}`;
  }

  /** 人ごとに「この色にまとめる」で選んだ色のキー */
  static ownerColorKey(e: SharedEvent): string {
    return Shared.isCalendarOwned(e) ? calendarKey : `${e.ownerUid}|*`;
  }

  /** その予定に出す色。職場・ラベルごとに変えた色 → 人ごとにまとめた色 → 共有した人の色、の順 */
  static resolvedColor(e: SharedEvent, map: ColorMap): string {
    return map[SharedViewState.colorKey(e)] ?? map[SharedViewState.ownerColorKey(e)] ?? e.color;
  }

  color(e: SharedEvent): string {
    return SharedViewState.resolvedColor(e, this.overrideMap(e));
  }

  private overrideMap(e: SharedEvent): ColorMap {
    if (this.calendar && this.items[e.id]) return this.overrides;
    const cid = this.overlayCalendarOf[e.id];
    if (cid !== undefined) return SharedViewState.loadOverrides(this.defaults)[cid] ?? {};
    return this.overrides;
  }

  /** 色を変える。null で元の色に戻す */
  setColor(color: string | null, e: SharedEvent): void {
    const key = SharedViewState.colorKey(e);
    const inOpen = this.calendar !== null && !!this.items[e.id];
    const cid = inOpen ? this.calendar?.id : this.overlayCalendarOf[e.id];
    if (cid === undefined) return;
    const all = SharedViewState.loadOverrides(this.defaults);
    const map = { ...(all[cid] ?? {}) };
    if (color !== null) map[key] = color;
    // 人ごとにまとめた色があるときは、消すだけだとその色になるので、共有された時の色を入れる
    else if (map[SharedViewState.ownerColorKey(e)] !== undefined) map[key] = e.color;
    else delete map[key];
    all[cid] = map;
    writeJSONData(this.defaults, overridesKey, all);
    if (inOpen) {
      this.overrides = map;
      this.rebuild();
    }
    this.rebuildOverlay();
  }

  /** 開いている共有カレンダーの予定を、色を変える単位ごとにまとめる。ownerUid が null なら、共有カレンダーの中で作った予定 */
  colorGroups(ownerUid: string | null): SharedColorGroup[] {
    const list = Object.values(this.items).filter((e) =>
      ownerUid === null ? Shared.isCalendarOwned(e) : !Shared.isCalendarOwned(e) && e.ownerUid === ownerUid,
    );
    const grouped = new Map<string, SharedEvent[]>();
    for (const e of list) {
      const k = SharedViewState.colorKey(e);
      grouped.set(k, [...(grouped.get(k) ?? []), e]);
    }
    const out: SharedColorGroup[] = [];
    for (const [key, events] of grouped) {
      // 例に出すのは、日付のある予定のうち、いちばん新しいもの
      const placed = events.filter((e) => e.placed);
      const sample = placed.length
        ? placed.reduce((m, e) => (e.startDate > m.startDate || (e.startDate === m.startDate && e.id > m.id) ? e : m))
        : events[0];
      const colors = [...new Set(events.map((e) => e.color))].sort();
      out.push({ key, sample, count: events.length, originalColors: colors });
    }
    return out.sort((a, b) => (a.count !== b.count ? b.count - a.count : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /** いま画面に出ている、その単位のバーの色(2 色以上なら色が混ざっている) */
  shownColors(g: SharedColorGroup): string[] {
    const c = this.overrides[g.key] ?? this.overrides[SharedViewState.ownerColorKey(g.sample)];
    return c !== undefined ? [c] : g.originalColors;
  }

  isRecolored(g: SharedColorGroup): boolean {
    return this.overrides[g.key] !== undefined || this.overrides[SharedViewState.ownerColorKey(g.sample)] !== undefined;
  }

  /** 人ごとにまとめて色を変える(開いている共有カレンダーだけ)。null で全部、共有した人の色に戻す */
  setGroupColor(color: string | null, groups: SharedColorGroup[]): void {
    const cid = this.calendar?.id;
    const first = groups[0];
    if (cid === undefined || !first) return;
    const all = SharedViewState.loadOverrides(this.defaults);
    const map = { ...(all[cid] ?? {}) };
    for (const g of groups) delete map[g.key];
    const ok = SharedViewState.ownerColorKey(first.sample);
    if (color !== null) map[ok] = color;
    else delete map[ok];
    all[cid] = map;
    writeJSONData(this.defaults, overridesKey, all);
    this.overrides = map;
    this.rebuild();
    this.rebuildOverlay();
  }

  // MARK: バーの表示(予定名 / 時間)

  showsTime(e: SharedEvent): boolean | null {
    return this.timeModesMap(e)[SharedViewState.colorKey(e)] ?? null;
  }

  private timeModesMap(e: SharedEvent): ModeMap {
    if (this.calendar && this.items[e.id]) return this.timeModes;
    const cid = this.overlayCalendarOf[e.id];
    if (cid !== undefined) return SharedViewState.loadTimeModes(this.defaults)[cid] ?? {};
    return this.timeModes;
  }

  /** バーに出すものを変える(null で共有した人の表示に戻す) */
  setShowsTime(on: boolean | null, e: SharedEvent): void {
    const key = SharedViewState.colorKey(e);
    const inOpen = this.calendar !== null && !!this.items[e.id];
    const cid = inOpen ? this.calendar?.id : this.overlayCalendarOf[e.id];
    if (cid === undefined) return;
    const all = SharedViewState.loadTimeModes(this.defaults);
    const modes = { ...(all[cid] ?? {}) };
    if (on === null) delete modes[key];
    else modes[key] = on;
    all[cid] = modes;
    writeJSONData(this.defaults, timeModesKey, all);
    if (inOpen) {
      this.timeModes = modes;
      this.rebuild();
    }
    this.rebuildOverlay();
  }

  private static loadTimeModes(d: Defaults): Record<string, ModeMap> {
    return readJSONData<Record<string, ModeMap>>(d, timeModesKey) ?? {};
  }

  private static loadOverrides(d: Defaults): Record<string, ColorMap> {
    return readJSONData<Record<string, ColorMap>>(d, overridesKey) ?? {};
  }

  // MARK: 24時をこえる予定の見え方

  overnightDisplay(cid: string): OvernightDisplay {
    return this.calendar?.id === cid ? this.overnight : Overnight.load(cid, this.defaults);
  }

  setOvernightDisplay(value: OvernightDisplay, cid: string): void {
    Overnight.save(value, cid, this.defaults);
    if (this.calendar?.id === cid) {
      this.overnight = value;
      this.rebuild();
    }
    this.rebuildOverlay();
  }

  // MARK: 自分のカレンダーに重ねる

  isOverlaid(id: string): boolean {
    return this.overlayIds.has(id);
  }

  /** 実際に重なっている共有カレンダーがあるか */
  get isOverlaying(): boolean {
    return this.calendars.calendars.some((c) => c.status === "active" && this.overlayIds.has(c.id));
  }

  /** 共有カレンダーを重ねる・外す。重ねるときも外すときも、項目はすべて重ねる状態に戻す */
  setOverlay(ids: string[], on: boolean): void {
    const next = new Set(this.overlayIds);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    this.overlayIds = next;
    this.defaults.set(overlayKey, [...next].sort());
    const hidden = { ...this.overlayHidden };
    for (const id of ids) delete hidden[id];
    this.overlayHidden = hidden;
    this.saveOverlayHidden();
    this.syncOverlay();
  }

  isOverlayItemShown(key: string, calendarId: string): boolean {
    return !(this.overlayHidden[calendarId]?.has(key) ?? false);
  }

  /** 項目を重ねる・重ねないを切り替える。すべての項目を外したら、そのカレンダーごと重ねるのをやめる */
  setOverlayItem(key: string, calendarId: string, shown: boolean, allKeys: string[]): void {
    const hidden = new Set(this.overlayHidden[calendarId] ?? []);
    if (shown) hidden.delete(key);
    else hidden.add(key);
    if (allKeys.length && allKeys.every((k) => hidden.has(k))) {
      this.setOverlay([calendarId], false);
      return;
    }
    const next = { ...this.overlayHidden };
    if (hidden.size) next[calendarId] = hidden;
    else delete next[calendarId];
    this.overlayHidden = next;
    this.saveOverlayHidden();
    this.rebuildOverlay();
  }

  /** 重ねている共有カレンダーの参加者(自分と、参加していない人は除く)。持ち主が先 */
  overlayMemberList(calendarId: string): CalendarMember[] {
    const me = this.calendars.myUid;
    return Object.values(this.overlayMembers[calendarId] ?? {})
      .filter((m) => m.id !== me && m.status === "active")
      .sort((a, b) => {
        const oa = a.isOwner ? 0 : 1;
        const ob = b.isOwner ? 0 : 1;
        if (oa !== ob) return oa - ob;
        return a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0;
      });
  }

  private static loadOverlayHidden(d: Defaults): Record<string, Set<string>> {
    const map = readJSONData<Record<string, string[]>>(d, overlayHiddenKey);
    const out: Record<string, Set<string>> = {};
    if (map && typeof map === "object") for (const [k, v] of Object.entries(map)) if (Array.isArray(v)) out[k] = new Set(v);
    return out;
  }

  private saveOverlayHidden(): void {
    const entries = Object.entries(this.overlayHidden);
    if (!entries.length) {
      this.defaults.remove(overlayHiddenKey);
      return;
    }
    const map: Record<string, string[]> = {};
    for (const [k, v] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) map[k] = [...v].sort();
    writeJSONData(this.defaults, overlayHiddenKey, map);
  }

  /** 参加している共有カレンダーの一覧が変わったとき、重ねる対象と購読をそろえる */
  syncOverlay(): void {
    const active = this.calendars.calendars.filter((c) => c.status === "active" && this.overlayIds.has(c.id));
    const want = new Set(active.map((c) => c.id));
    for (const [id, stop] of [...this.overlayListeners]) {
      if (want.has(id)) continue;
      stop();
      this.overlayListeners.delete(id);
      delete this.overlayLatest[id];
      delete this.overlayMembers[id];
    }
    for (const cal of active) {
      if (this.overlayListeners.has(cal.id)) continue;
      const cid = cal.id;
      // 見張りの登録を先に入れておく(最初の 1 回が、すぐ届くことがある)
      this.overlayListeners.set(cid, () => {});
      const stop = this.events.listen(cid, (list) => queueMicrotask(() => this.applyOverlay(list, cid)));
      if (this.overlayListeners.has(cid)) this.overlayListeners.set(cid, stop);
      else stop();
      void this.loadOverlayMembers(cid);
    }
    this.rebuildOverlay();
  }

  private async loadOverlayMembers(cid: string): Promise<void> {
    const cal = this.calendars.calendars.find((c) => c.id === cid);
    if (!cal) return;
    const members = (await this.calendars.members(cal)) ?? [];
    if (!this.overlayListeners.has(cid)) return;
    this.overlayMembers = { ...this.overlayMembers, [cid]: byId(members) };
    this.changed();
  }

  private applyOverlay(list: SharedEvent[], cid: string): void {
    if (!this.overlayListeners.has(cid)) return;
    this.overlayLatest[cid] = list;
    this.rebuildOverlay();
    this.onEventsArrived?.(cid, list);
    if (list.some((e) => this.overlayMembers[cid]?.[e.ownerUid] === undefined)) void this.loadOverlayMembers(cid);
  }

  /** 重ねる予定を組み立てて、自分の入れ物に渡す。自分が共有に出した予定(コピー)は除く。同じ予定は 1 つだけ */
  private rebuildOverlay(): void {
    const me = this.calendars.myUid;
    const seen = new Set<string>();
    const items: Record<string, SharedEvent> = {};
    const owners: Record<string, string> = {};
    const shown: ShiftEvent[] = [];
    const counts: Record<string, Record<string, number>> = {};
    const saved = SharedViewState.loadOverrides(this.defaults);
    const savedTime = SharedViewState.loadTimeModes(this.defaults);
    for (const cid of [...this.overlayListeners.keys()].sort()) {
      const map = saved[cid] ?? {};
      const modes = savedTime[cid] ?? {};
      const look = Overnight.load(cid, this.defaults);
      for (const e of this.overlayLatest[cid] ?? []) {
        // 日付のない予定(未配置)は、重ねない
        if (!e.placed) continue;
        if (!Shared.isCalendarOwned(e) && me !== null && e.ownerUid === me) continue;
        const key = Shared.isCalendarOwned(e) ? calendarKey : e.ownerUid;
        const c = (counts[cid] ??= {});
        c[key] = (c[key] ?? 0) + 1;
        if (this.overlayHidden[cid]?.has(key)) continue;
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        items[e.id] = e;
        owners[e.id] = cid;
        shown.push(Overnight.apply(look, Shared.shiftEvent(e, SharedViewState.resolvedColor(e, map), modes[SharedViewState.colorKey(e)])));
      }
    }
    this.overlayItems = items;
    this.overlayCalendarOf = owners;
    this.overlayCounts = counts;
    this.mainStore?.setOverlay(shown);
    this.changed();
  }

  // MARK: 内部

  private async loadNames(): Promise<void> {
    const cal = this.calendar;
    if (!cal) return;
    const members = (await this.calendars.members(cal)) ?? [];
    if (this.calendar?.id !== cal.id) return;
    const names: Record<string, string> = {};
    const avatars: Record<string, string> = {};
    for (const m of members) {
      if (!(m.id in names)) names[m.id] = m.displayName;
      if (!(m.id in avatars)) avatars[m.id] = m.avatar;
    }
    this.names = names;
    this.avatars = avatars;
    this.changed();
  }

  private apply(list: SharedEvent[], id: string): void {
    if (this.calendar?.id !== id) return;
    this.latest = list;
    this.items = byId(list);
    this.loading = false;
    this.rebuild();
    this.onEventsArrived?.(id, list);
    // 名前を知らない参加者の予定が届いたら、参加者を取り直す
    if (list.some((e) => this.names[e.ownerUid] === undefined)) void this.loadNames();
  }

  private rebuild(): void {
    this.store = this.makeViewStore(this.latestAnniversaries.map(SharedAnniv.anniversary));
    this.changed();
  }

  private makeViewStore(anniversaries: Anniversary[]): Store {
    const store = SharedViewState.makeStore(this.latest, this.overrides, this.timeModes, anniversaries, this.overnight);
    store.sharedCanDrag = (id) => this.canDrag(id);
    return store;
  }

  private applyAnniversaries(list: SharedAnniversary[], id: string): void {
    if (this.calendar?.id !== id) return;
    this.latestAnniversaries = list;
    const owners: Record<string, string> = {};
    for (const a of list) if (!(a.id in owners)) owners[a.id] = a.ownerUid;
    this.anniversaryOwners = owners;
    this.rebuild();
  }

  // MARK: 誕生日・記念日

  /** 誕生日・記念日を直せるか。共有カレンダーに書ける人なら、だれが入れたものでも直せる・消せる */
  canEditAnniversary(id: string): boolean {
    return this.anniversaryOwners[id] !== undefined && this.canCreate;
  }

  // MARK: 背景

  async backgroundKey(cid: string): Promise<string> {
    if (this.calendar?.id === cid) return this.background;
    try {
      return (await this.anniversaryBacking?.fetchBackground(cid)) ?? "";
    } catch {
      return "";
    }
  }

  /** 背景を変える(変えられるのは持ち主だけ) */
  async setBackground(key: string, cid: string): Promise<boolean> {
    const b = this.anniversaryBacking;
    if (!b || this.calendars.calendars.find((c) => c.id === cid)?.ownerUid !== this.calendars.myUid) return false;
    try {
      await b.setBackground(cid, key);
      if (this.calendar?.id === cid) {
        this.background = key;
        this.changed();
      }
      return true;
    } catch {
      return false;
    }
  }

  async anniversaries(cid: string): Promise<SharedAnniversary[] | null> {
    const b = this.anniversaryBacking;
    if (!b) return [];
    try {
      return await b.fetchAnniversaries(cid);
    } catch {
      return null;
    }
  }

  /** 誕生日・記念日を共有カレンダーに保存する */
  async saveAnniversary(a: Anniversary, cid: string, ownerUid?: string): Promise<boolean> {
    const uid = this.calendars.myUid;
    const b = this.anniversaryBacking;
    if (uid === null || !b) return false;
    try {
      // 入れた人はそのまま(ほかの人が直しても変わらない)
      await b.setAnniversary(cid, SharedAnniv.from(a, ownerUid ?? uid, isAccountBirthday(a)));
      return true;
    } catch {
      return false;
    }
  }

  async removeAnniversary(id: string, cid: string): Promise<boolean> {
    const b = this.anniversaryBacking;
    if (!b) return false;
    try {
      await b.deleteAnniversary(cid, id);
      return true;
    } catch {
      return false;
    }
  }

  /** アカウントの誕生日を、共有カレンダーに追加する(1 人 1 件) */
  async addMyBirthday(mine: Anniversary, name: string, cid: string): Promise<boolean> {
    const uid = this.calendars.myUid;
    if (uid === null) return false;
    const a: Anniversary = { ...mine, id: SharedAnniv.linkedId(uid), isMine: true };
    const shown = name.trim();
    if (shown) a.name = shown + "の誕生日";
    return this.saveAnniversary(a, cid);
  }

  /** アカウント設定の誕生日が変わったとき、連動して入れてある共有カレンダーの分も合わせる(登録をやめたら、消す) */
  async syncMyBirthday(mine: Anniversary | null): Promise<void> {
    const uid = this.calendars.myUid;
    if (uid === null || !this.anniversaryBacking) return;
    const id = SharedAnniv.linkedId(uid);
    for (const cal of this.calendars.calendars) {
      if (cal.status !== "active") continue;
      const list = await this.anniversaries(cal.id);
      const old = list?.find((x) => x.id === id);
      if (!old) continue;
      if (mine) {
        const a: Anniversary = { ...mine, id, isMine: true };
        const shown = (await this.calendars.members(cal))?.find((m) => m.id === uid)?.displayName;
        if (shown && shown.trim()) a.name = shown + "の誕生日";
        const next = { ...SharedAnniv.from(a, uid, true), icon: old.icon, color: old.color, memo: old.memo };
        if (!SharedAnniv.equals(next, old)) {
          try {
            await this.anniversaryBacking.setAnniversary(cal.id, next);
          } catch {
            // 次に変えたときに、また合わせる
          }
        }
      } else {
        await this.removeAnniversary(id, cal.id);
      }
    }
  }

  /** 退出するとき、アカウントと連動している自分の誕生日だけ消す */
  async removeMyLinkedBirthday(cid: string): Promise<void> {
    const uid = this.calendars.myUid;
    if (uid === null) return;
    await this.removeAnniversary(SharedAnniv.linkedId(uid), cid);
  }

  /** 参加者の予定から、表示用の入れ物を組み立てる。色は、この端末で変えていればそれを使う */
  static makeStore(events: SharedEvent[], overrides: ColorMap, timeModes: ModeMap = {}, anniversaries: Anniversary[] = [], overnight: OvernightDisplay = {}): Store {
    const store = new Store(new MemoryDefaults(), "shared-" + uuid());
    const list = events.map((e) => Overnight.apply(overnight, Shared.shiftEvent(e, SharedViewState.resolvedColor(e, overrides), timeModes[SharedViewState.colorKey(e)])));
    store.applySnapshot({ events: list, workplaces: [], favorites: [], customColors: [], hiddenSuggestions: [] });
    for (const a of anniversaries) store.saveAnniversary(a);
    return store;
  }
}
