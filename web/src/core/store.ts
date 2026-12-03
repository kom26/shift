import type { Defaults } from "../platform/defaults";
import { decodeAnniversary, type Anniversary } from "./anniversary";
import { BreakRules } from "./breakRules";
import type { RecalcPlan } from "./breakRecalc";
import { decodeLabel, labelNoneColor, type EventLabel } from "./eventLabel";
import { decodeList, roundHalfAway, strArray, tryDecode, uuid, type Json } from "./json";
import { Observable } from "./observable";
import { PayCalculator, addPay, payZero, type PayBreakdown } from "./payCalculator";
import { PayCycle } from "./payCycle";
import { Rules, effectiveHours as rawEffectiveHours } from "./rules";
import { decodeShiftEvent, defaultColors, encodeShiftEvent, type ShiftEvent } from "./shiftEvent";
import { SyncedPrefs } from "./syncedPrefs";
import type { SyncSnapshot } from "./syncSnapshot";
import { decodeTask, encodeTask, type TaskItem } from "./taskItem";
import { decodeWorkplace, encodeWorkplace, isDaily, newWorkplace, type Workplace } from "./workplace";

export interface ColorTotal {
  color: string;
  title: string;
  hours: number;
  count: number;
  pay: number;
  /** グループキー: 職場ID */
  key: string;
}

export interface PayItem {
  id: string;
  date: string;
  label: string;
  minutes: number;
  amount: number;
}

export interface PaymentRow {
  workplace: Workplace;
  start: string;
  end: string;
  /** 期間内の給与の内訳の合計 */
  breakdown: PayBreakdown;
  /** 日給の職場だけ、期間内の出勤ごとの内訳 */
  items: PayItem[];
  amount: number;
}

const Keys = {
  checked: "shift-checked-workplaces",
  custom: "shift-custom-colors",
  workplaces: "shift-workplaces",
  hiddenSuggestions: "shift-hidden-suggestions",
  labels: "shift-labels",
  checkedLabels: "shift-checked-labels",
  seededLabels: "shift-seeded-labels",
  migratedTitleWorkplaces: "shift-migrated-title-workplaces",
  /** 以前のレイヤー(読むだけ) */
  legacyLayers: "shift-layers",
};

/** 初回に入れる、よく使うラベル */
export const defaultLabelSeeds: { name: string; color: string }[] = [
  { name: "食事", color: "#f28d8d" }, { name: "用事", color: "#8dbff2" }, { name: "サークル", color: "#f2bf8d" },
  { name: "デート", color: "#f28dae" }, { name: "やること", color: "#8df29d" },
];

/** SwiftUI の onMove と同じ並べ替え(source の添字を、destination の前へ) */
export function moveItems<T>(list: T[], source: number[], destination: number): T[] {
  const sorted = [...source].sort((a, b) => a - b);
  const moving = sorted.map((i) => list[i]);
  const before = sorted.filter((i) => i < destination).length;
  const rest = list.filter((_, i) => !sorted.includes(i));
  rest.splice(destination - before, 0, ...moving);
  return rest;
}

function without<T extends object, K extends keyof T>(o: T, ...keys: K[]): T {
  const c = { ...o };
  for (const k of keys) delete c[k];
  return c;
}

/**
 * 予定・職場・ラベルなどの入れ物(iOS の Store)。
 * iOS ではファイルに書いていたもの(予定・よく使う予定・記念日・タスク・アラーム)は、
 * Defaults の「file:<名前>.json」に入れる。
 * iOS の extension Store(記念日・タスク・集計など)は、store*.ts に分けて足す
 */
export class Store extends Observable {
  static readonly defaultColors = defaultColors;
  /** 「指定なし」(職場に結びつかない予定)を表すフィルタ用の番兵ID */
  static readonly noWorkplaceKey = "";
  /** カスタム色の「最近」に残す最大数 */
  static readonly maxRecentColors = 7;
  /** 「指定なし」を表すフィルタ用の番兵ID */
  static readonly noLabelKey = "";
  static readonly favoritePrefix = "fav:";

  events: ShiftEvent[] = [];
  checkedWorkplaces: Set<string>;
  customColors: string[];
  workplaces: Workplace[];
  /** 通常予定のラベル(「指定なし」は含まない) */
  labels: EventLabel[];
  /** 絞り込み中のラベル。「指定なし」は noLabelKey */
  checkedLabels: Set<string>;
  /** よく使う予定(日付なしのテンプレート) */
  favorites: ShiftEvent[] = [];
  anniversaries: Anniversary[] = [];
  /** 開始・締切・タスク */
  tasks: TaskItem[] = [];
  /** iPhone でセットしたアラームの記録。PWA では鳴らさないが、同期で消さないよう持ち回る */
  alarmEntries: Json[] = [];
  /** 自動候補から非表示にした予定のキー */
  hiddenSuggestions: Set<string>;
  /** 自分のカレンダーに重ねて見せる共有カレンダーの予定。見るだけで、保存も同期もしない */
  overlayEvents: ShiftEvent[] = [];

  /** 保存するたびに呼ぶ(アカウント同期用)。アカウントから取り込んだ変更では呼ばない */
  onLocalChange: (() => void) | null = null;
  /** 予定を変えた人の名前(ログインしていれば、その名前)。「最終変更」に記録する */
  editorName = "";
  /** 共有カレンダーの表示用の入れ物のとき、その予定をドラッグで動かせるか(段階 2 の SharedViewState が入れる) */
  sharedCanDrag: ((id: string) => boolean) | null = null;
  private applyingRemote = false;

  /** file は iOS の fileURL の名前の部分(既定は "events")。共有カレンダーの表示用は、使い捨ての名前にする */
  constructor(readonly defaults: Defaults, readonly file = "events") {
    super();
    this.checkedWorkplaces = new Set(strArray(defaults.get(Keys.checked)) ?? []);
    this.hiddenSuggestions = new Set(strArray(defaults.get(Keys.hiddenSuggestions)) ?? []);
    this.customColors = (strArray(defaults.get(Keys.custom)) ?? []).slice(0, Store.maxRecentColors);
    this.workplaces = tryDecode(() => decodeList(defaults.get(Keys.workplaces), decodeWorkplace)) ?? [];
    this.labels = tryDecode(() => decodeList(defaults.get(Keys.labels) ?? defaults.get(Keys.legacyLayers), decodeLabel)) ?? [];
    this.checkedLabels = new Set(strArray(defaults.get(Keys.checkedLabels)) ?? []);
    const alarms = this.readFile("alarms");
    if (Array.isArray(alarms)) this.alarmEntries = alarms as Json[];
    this.anniversaries = tryDecode(() => decodeList(this.readFile("anniversaries"), decodeAnniversary)) ?? [];
    this.tasks = tryDecode(() => decodeList(this.readFile("tasks"), decodeTask)) ?? [];
    this.favorites = tryDecode(() => decodeList(this.readFile("favorites"), decodeShiftEvent)) ?? [];
    const raw = this.readFile(null);
    if (raw !== undefined) {
      const list = tryDecode(() => decodeList(raw, decodeShiftEvent));
      if (list) this.events = list;
      else {
        // 読めないデータは退避し、次の persist() で上書きされないようにする
        this.defaults.set(`file:${this.file}.corrupt-${Math.floor(Date.now() / 1000)}.json`, raw);
        this.defaults.remove(this.fileKey(null));
      }
    }
  }

  // MARK: ファイルの代わり

  private fileKey(suffix: string | null): string {
    return `file:${this.file}${suffix ? "-" + suffix : ""}.json`;
  }

  readFile(suffix: string | null): unknown {
    return this.defaults.get(this.fileKey(suffix));
  }

  writeFile(suffix: string | null, value: unknown): void {
    this.defaults.set(this.fileKey(suffix), value);
  }

  // MARK: 参照

  /** 配置済みで、絞り込みを通る予定(絞り込みが空なら全て) */
  get visibleEvents(): ShiftEvent[] {
    return [...this.ownVisibleEvents, ...this.overlayEvents];
  }

  /** 重ねて見せている共有カレンダーの予定を除いた、自分の予定(労働時間や給料の集計はこちらだけ) */
  get ownVisibleEvents(): ShiftEvent[] {
    return this.events.filter((e) => e.placed && e.startDate !== undefined && this.passesFilters(e));
  }

  setOverlay(list: ShiftEvent[]): void {
    this.overlayEvents = list;
    this.notify();
  }

  isOverlay(id: string): boolean {
    return this.overlayEvents.some((e) => e.id === id);
  }

  /** 勤務予定は職場、通常予定はラベルで絞る。2 つのくくりは別々の予定を指すので、どちらかに合えば出す */
  passesFilters(e: ShiftEvent): boolean {
    if (!this.isFiltering) return true;
    const w = this.workplace(e);
    if (w) return this.checkedWorkplaces.has(w.id);
    // 空のキー(以前の「通常予定すべて」)は、通常予定を全部通す
    return this.checkedWorkplaces.has(Store.noWorkplaceKey) || this.checkedLabels.has(e.labelId ?? Store.noLabelKey);
  }

  label(id: string | undefined): EventLabel | undefined {
    if (id === undefined) return undefined;
    return this.labels.find((l) => l.id === id);
  }

  /** 予定が付いていく色(職場、ラベル、なければグレー) */
  groupColor(workplaceId: string | undefined, labelId: string | undefined): string {
    if (workplaceId !== undefined) {
      const w = this.workplaces.find((x) => x.id === workplaceId);
      if (w) return w.color;
    }
    return this.label(labelId)?.color ?? labelNoneColor;
  }

  get isFiltering(): boolean {
    return this.checkedWorkplaces.size > 0 || this.checkedLabels.size > 0;
  }

  /** 実労働時間。保存されていなければ、その職場の休憩ルール(なければ法定)で出す */
  effectiveHours(ev: ShiftEvent): number | null {
    if (ev.workHours !== undefined) return ev.workHours;
    const span = ev.allDay ? null : Rules.spanMinutes(ev.startDate, ev.startTime, ev.endDate, ev.endTime);
    if (span === null) return rawEffectiveHours(ev);
    const w = this.workplace(ev);
    const brk = w && isDaily(w) ? 0 : BreakRules.minutes(span, w?.breakRules ?? []);
    return roundHalfAway(((span - brk) / 60) * 100) / 100;
  }

  /** 開始日が from...to に入る予定を職場ごとに合計する */
  totals(from: string, to: string, isHoliday: (ds: string) => boolean = () => false, orderBy?: string[]): ColorTotal[] {
    const order: string[] = [];
    const map = new Map<string, ColorTotal>();
    // 重ねた共有カレンダーの予定は、ラベルと同じ見せるだけの扱いで、集計に入れない
    for (const ev of this.ownVisibleEvents) {
      const sd = ev.startDate;
      if (!sd || sd < from || sd > to) continue;
      const h = this.effectiveHours(ev);
      const w = this.workplace(ev);
      if (h === null || h <= 0 || !w) continue; // 通常予定(職場なし)は集計しない
      const key = w.id;
      if (!map.has(key)) {
        order.push(key);
        map.set(key, { color: w.color, title: w.name, hours: 0, count: 0, pay: 0, key });
      }
      const t = map.get(key)!;
      t.hours += h;
      t.count += 1;
      const p = PayCalculator.pay(ev, w, isHoliday(sd));
      if (p) t.pay += p.total;
    }
    const base = order.map((k) => map.get(k)!);
    // 時間の降順(同値は初出順を維持)。orderBy があればその並びを優先し、無いものは後ろへ
    const byHours = base.map((t, i) => ({ t, i })).sort((a, b) => (a.t.hours !== b.t.hours ? b.t.hours - a.t.hours : a.i - b.i)).map((x) => x.t);
    if (!orderBy) return byHours;
    const ranked = byHours.map((t, pos) => ({ idx: orderBy.indexOf(t.key), pos, t }));
    const inList = ranked.filter((r) => r.idx >= 0).sort((a, b) => a.idx - b.idx);
    const rest = ranked.filter((r) => r.idx < 0);
    return [...inList, ...rest].map((r) => r.t);
  }

  hasPayday(ds: string): boolean {
    return this.workplaces.some((w) => PayCycle.isPayday(ds, w));
  }

  /** ds が給料日の職場ごとに、締め期間内の給与合計を返す(色フィルタは無視) */
  payments(ds: string, isHoliday: (ds: string) => boolean = () => false): PaymentRow[] {
    const rows: PaymentRow[] = [];
    for (const w of this.workplaces) {
      const period = PayCycle.period(ds, w);
      if (!period) continue;
      let sum = payZero;
      const items: PayItem[] = [];
      for (const ev of this.events) {
        if (!ev.placed) continue;
        const sd = ev.startDate;
        if (!sd || sd < period.start || sd > period.end) continue;
        const ew = this.workplace(ev);
        if (!ew || ew.id !== w.id) continue;
        const p = PayCalculator.pay(ev, w, isHoliday(sd));
        if (!p) continue;
        sum = addPay(sum, p);
        if (isDaily(w)) items.push({ id: ev.id, date: sd, label: Rules.timeLabel(ev), minutes: p.netMinutes, amount: p.total });
      }
      items.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
      rows.push({ workplace: w, start: period.start, end: period.end, breakdown: sum, items, amount: sum.total });
    }
    return rows;
  }

  /** 予定の職場。職場 ID で決める(タイトルが職場名と同じでも、職場を選んでいなければ職場の予定にはならない) */
  workplace(event: ShiftEvent): Workplace | undefined {
    const id = event.workplaceId;
    if (id === undefined) return undefined;
    return this.workplaces.find((w) => w.id === id);
  }

  /** 以前は、タイトルが職場名と同じ予定を、その職場の予定として扱っていた。その予定に、1 回だけ職場を結びつける */
  migrateTitleWorkplacesIfNeeded(): void {
    if (this.defaults.get(Keys.migratedTitleWorkplaces) === true) return;
    this.defaults.set(Keys.migratedTitleWorkplaces, true);
    let touched = false;
    this.events = this.events.map((e) => {
      if (e.workplaceId !== undefined || e.labelId !== undefined) return e;
      const same = this.workplaces.filter((w) => w.name === e.title);
      if (same.length !== 1) return e;
      touched = true;
      return { ...e, workplaceId: same[0].id };
    });
    if (touched) this.persist();
  }

  /** 同じ内容で新IDのコピーを作る。配置済みなら最後の配置済みの直後、未配置なら末尾 */
  duplicate(id: string): void {
    const src = this.events.find((e) => e.id === id);
    if (!src) return;
    const copy = { ...src, id: uuid() };
    const placed = this.events.filter((e) => e.placed);
    const unplaced = this.events.filter((e) => !e.placed);
    if (copy.placed) placed.push(copy);
    else unplaced.push(copy);
    this.events = [...placed, ...unplaced];
    this.persist();
  }

  /** 予定を、指定した複数の日付へコピーする(日数・時刻はそのまま、新しいIDで配置済みとして追加) */
  copy(id: string, dates: string[]): void {
    const src = this.events.find((e) => e.id === id);
    if (!src || !dates.length) return;
    const placed = this.events.filter((e) => e.placed);
    const unplaced = this.events.filter((e) => !e.placed);
    for (const d of dates) placed.push({ ...this.stamped(this.moved(src, d)), id: uuid() });
    this.events = [...placed, ...unplaced];
    this.persist();
  }

  // MARK: 変更

  /** フィルタ中に、フィルタで隠れる予定が配置されたら、見えるようにフィルタを外す */
  private revealIfFiltered(event: ShiftEvent): void {
    if (!event.placed || event.startDate === undefined) return;
    if (!this.passesFilters(event)) this.clearFilters();
  }

  /** 変えた人と時刻を記録した予定(編集画面の下の「最終変更」に出る) */
  stamped(event: ShiftEvent, now: Date = new Date()): ShiftEvent {
    const e: ShiftEvent = { ...event, updatedAt: now.getTime() / 1000 };
    if (this.editorName) e.updatedBy = this.editorName;
    else delete e.updatedBy;
    return e;
  }

  save(event: ShiftEvent): void {
    const e = this.stamped(event);
    const i = this.events.findIndex((x) => x.id === e.id);
    this.events = i >= 0 ? this.events.map((x, j) => (j === i ? e : x)) : [...this.events, e];
    this.revealIfFiltered(e);
    this.persist();
  }

  delete(id: string): void {
    this.events = this.events.filter((e) => e.id !== id);
    this.persist();
  }

  get unplacedEvents(): ShiftEvent[] {
    return this.events.filter((e) => !e.placed);
  }

  /** 日付へ配置した後の姿。配置済みなら元の日数(終了日−開始日)を保つ */
  moved(event: ShiftEvent, date: string): ShiftEvent {
    const duration = event.startDate && event.endDate ? Rules.daysBetween(event.startDate, event.endDate) : 0;
    const baseEnd = duration > 0 ? Rules.addDays(date, duration) : date;
    const e: ShiftEvent = { ...event, startDate: date, placed: true };
    const end = Rules.resolveEndDate(date, baseEnd, e.allDay, e.startTime, e.endTime);
    if (end === undefined) delete e.endDate;
    else e.endDate = end;
    return e;
  }

  /** ドラッグ中の予定を date に置いたときの姿(ハイライト用)。見つからなければ null */
  dropPreview(id: string, date: string): ShiftEvent | null {
    if (id.startsWith(Store.favoritePrefix)) {
      const f = this.favorite(id.slice(Store.favoritePrefix.length));
      return f ? this.moved(f, date) : null;
    }
    const e = this.events.find((x) => x.id === id);
    return e ? this.moved(e, date) : null;
  }

  /** 日付へ配置する */
  place(id: string, date: string): void {
    const i = this.events.findIndex((e) => e.id === id);
    if (i < 0) return;
    const e = this.stamped(this.moved(this.events[i], date));
    this.events = this.events.map((x, j) => (j === i ? e : x));
    this.revealIfFiltered(e);
    this.persist();
  }

  /** 未配置に戻し、未配置グループの末尾へ移す */
  unplace(id: string): void {
    const i = this.events.findIndex((e) => e.id === id);
    if (i < 0) return;
    const e = { ...without(this.stamped(this.events[i]), "startDate", "endDate"), placed: false };
    const rest = this.events.filter((_, j) => j !== i);
    this.events = [...rest.filter((x) => x.placed), ...rest.filter((x) => !x.placed), e];
    this.persist();
  }

  sortUnplaced(): void {
    this.events = [...this.events.filter((e) => e.placed), ...Rules.sortUnplaced(this.events.filter((e) => !e.placed))];
    this.persist();
  }

  /** date を含む月に開始日がある配置済み予定を全て未配置に戻し、未配置を並び替える。戻した件数を返す */
  recallMonth(date: string): number {
    const b = Rules.monthBounds(date);
    const recalled: ShiftEvent[] = [];
    const rest: ShiftEvent[] = [];
    for (const ev of this.events) {
      const sd = ev.startDate;
      if (ev.placed && sd && sd >= b.first && sd <= b.last) recalled.push({ ...without(ev, "startDate", "endDate"), placed: false });
      else rest.push(ev);
    }
    if (!recalled.length) return 0;
    this.events = [...rest.filter((e) => e.placed), ...Rules.sortUnplaced([...rest.filter((e) => !e.placed), ...recalled])];
    this.persist();
    return recalled.length;
  }

  private setChecked(next: Set<string>): void {
    this.checkedWorkplaces = next;
    this.defaults.set(Keys.checked, [...next]);
    this.notify();
  }

  private setCheckedLabels(next: Set<string>): void {
    this.checkedLabels = next;
    this.defaults.set(Keys.checkedLabels, [...next]);
    this.notify();
  }

  toggleWorkplaceFilter(id: string): void {
    const s = new Set(this.checkedWorkplaces);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    this.setChecked(s);
  }

  clearWorkplaceFilter(): void {
    this.setChecked(new Set());
  }

  toggleLabelFilter(key: string): void {
    const s = new Set(this.checkedLabels);
    if (s.has(key)) s.delete(key);
    else s.add(key);
    this.setCheckedLabels(s);
  }

  clearLabelFilter(): void {
    this.setCheckedLabels(new Set());
  }

  /** 勤務予定のくくりをまとめて選ぶ・外す(全部の職場) */
  setWorkplaceGroup(on: boolean): void {
    this.setChecked(new Set(on ? this.workplaces.map((w) => w.id) : []));
  }

  /** 通常予定のくくりをまとめて選ぶ・外す(全部のラベルと「指定なし」) */
  setLabelGroup(on: boolean): void {
    this.setCheckedLabels(new Set(on ? [...this.labels.map((l) => l.id), Store.noLabelKey] : []));
  }

  clearFilters(): void {
    this.clearWorkplaceFilter();
    this.clearLabelFilter();
  }

  // MARK: ラベル

  addLabel(name: string, color: string): EventLabel | null {
    const n = name.trim();
    if (!n) return null;
    const label = { id: uuid(), name: n, color };
    this.labels = [...this.labels, label];
    this.persistLabels();
    return label;
  }

  /** 名前と色を直す。個別カラーにしていない予定は、新しい色に付いていく */
  updateLabel(id: string, name: string, color: string): void {
    const n = name.trim();
    const i = this.labels.findIndex((l) => l.id === id);
    if (!n || i < 0) return;
    const old = this.labels[i].color;
    this.labels = this.labels.map((l, j) => (j === i ? { ...l, name: n, color } : l));
    this.persistLabels();
    if (old !== color) this.recolorEvents((e) => e.labelId === id && !this.workplace(e), old, color);
  }

  /** ラベルを消す。付いていた予定は消さず「指定なし」に戻る(個別カラーでない予定はグレーになる) */
  deleteLabel(id: string): void {
    const removed = this.labels.find((l) => l.id === id);
    if (!removed) return;
    this.labels = this.labels.filter((l) => l.id !== id);
    let touched = false;
    this.events = this.events.map((e) => {
      if (e.labelId !== id) return e;
      touched = true;
      const c = without(e, "labelId");
      if (c.ownColor !== true && c.color === removed.color) c.color = labelNoneColor;
      return c;
    });
    if (this.favorites.some((f) => f.labelId === id)) {
      this.favorites = this.favorites.map((f) => (f.labelId === id ? without(f, "labelId") : f));
      this.persistFavorites();
    }
    if (this.checkedLabels.has(id)) this.toggleLabelFilter(id);
    this.persistLabels();
    if (touched) this.persist();
  }

  /** 並べ替え(SwiftUI の onMove と同じ引数) */
  moveLabels(source: number[], destination: number): void {
    this.labels = moveItems(this.labels, source, destination);
    this.persistLabels();
  }

  labelEventCount(id: string | undefined): number {
    return this.events.filter((e) => !this.workplace(e) && e.labelId === id).length;
  }

  /** そのラベル(undefined は「指定なし」)の通常予定。日付の古い順(日付のない予定は最後) */
  labelEvents(id: string | undefined, oldestFirst = true): ShiftEvent[] {
    const key = (e: ShiftEvent) => (e.startDate ?? "9999-99-99") + (e.startTime ?? "");
    return this.events
      .filter((e) => !this.workplace(e) && e.labelId === id)
      .sort((a, b) => {
        const ka = key(a), kb = key(b);
        if (ka === kb) return 0;
        return (oldestFirst ? ka < kb : ka > kb) ? -1 : 1;
      });
  }

  /** 個別カラーでない予定の色を、職場やラベルの色の変更に合わせる */
  private recolorEvents(match: (e: ShiftEvent) => boolean, old: string, next: string, includeLegacy = true): void {
    let touched = false;
    this.events = this.events.map((e) => {
      if (!match(e)) return e;
      const follows = e.ownColor === false || (includeLegacy && e.ownColor === undefined && e.color === old);
      if (!follows || e.color === next) return e;
      touched = true;
      return { ...e, color: next };
    });
    if (touched) this.persist();
  }

  /** 初回だけ、よく使うラベルを入れる(消したあとに、また戻ってこないよう、入れたことを覚えておく) */
  seedDefaultLabelsIfNeeded(): void {
    if (this.defaults.get(Keys.seededLabels) === true) return;
    this.defaults.set(Keys.seededLabels, true);
    if (this.labels.length) return;
    this.labels = defaultLabelSeeds.map((s) => ({ id: uuid(), name: s.name, color: s.color }));
    this.persistLabels();
  }

  /** まだ何も入れていない端末(初回に入るラベルだけは、あってもよい) */
  get isPristine(): boolean {
    if (this.events.length || this.workplaces.length || this.favorites.length || this.anniversaries.length || this.tasks.length || this.alarmEntries.length) return false;
    const seeds = new Set(defaultLabelSeeds.map((s) => `${s.name}|${s.color}`));
    return this.labels.every((l) => seeds.has(`${l.name}|${l.color}`));
  }

  /** ログアウトで、この端末のデータと設定を、まっさらにする(初回に入るラベルだけ入れ直す)。クラウドには何も送らない */
  wipeLocalData(): void {
    this.applyingRemote = true;
    try {
      this.events = [];
      this.workplaces = [];
      this.favorites = [];
      this.anniversaries = [];
      this.tasks = [];
      this.alarmEntries = [];
      this.labels = [];
      this.customColors = [];
      this.hiddenSuggestions = new Set();
      this.checkedWorkplaces = new Set();
      this.checkedLabels = new Set();
      this.persist();
      this.persistWorkplaces();
      this.persistFavorites();
      this.persistAnniversaries();
      this.persistTasks();
      this.persistAlarms();
      this.persistLabels();
      for (const k of [Keys.custom, Keys.hiddenSuggestions, Keys.checked, Keys.checkedLabels, Keys.seededLabels]) this.defaults.remove(k);
      SyncedPrefs.reset(this.defaults);
      this.seedDefaultLabelsIfNeeded();
    } finally {
      this.applyingRemote = false;
    }
  }

  private persistLabels(): void {
    this.defaults.set(Keys.labels, this.labels);
    this.notifyChanged();
  }

  rememberColor(color: string): void {
    if (Store.defaultColors.includes(color)) return;
    this.customColors = [color, ...this.customColors.filter((c) => c !== color)].slice(0, Store.maxRecentColors);
    this.defaults.set(Keys.custom, this.customColors);
    this.notifyChanged();
  }

  removeCustomColor(color: string): void {
    this.customColors = this.customColors.filter((c) => c !== color);
    this.defaults.set(Keys.custom, this.customColors);
    this.notifyChanged();
  }

  // MARK: 職場

  addWorkplaceNamed(name: string, color: string): void {
    const n = name.trim();
    if (!n) return;
    this.workplaces = [...this.workplaces, newWorkplace({ id: uuid(), name: n, color })];
    this.persistWorkplaces();
  }

  /** 詳細つきの職場を末尾へ追加する */
  addWorkplace(w: Workplace): void {
    const n = w.name.trim();
    if (!n) return;
    this.workplaces = [...this.workplaces, { ...w, name: n }];
    this.persistWorkplaces();
  }

  updateWorkplace(id: string, name: string, color: string, applyToEvents: boolean): void {
    const n = name.trim();
    const i = this.workplaces.findIndex((w) => w.id === id);
    if (!n || i < 0) return;
    const oldName = this.workplaces[i].name;
    const oldColor = this.workplaces[i].color;
    this.workplaces = this.workplaces.map((w, j) => (j === i ? { ...w, name: n, color } : w));
    this.persistWorkplaces();
    if (oldColor !== color) this.recolorEvents((e) => e.workplaceId === id, oldColor, color, applyToEvents);
    if (applyToEvents) {
      this.events = this.events.map((e) => (e.workplaceId === id && e.title === oldName ? { ...e, title: n, color } : e));
      this.persist();
    }
  }

  /** 職場の詳細(時給・加給・休憩ルールなど)を同じIDの職場へ丸ごと反映する */
  updateWorkplaceDetails(w: Workplace): void {
    const i = this.workplaces.findIndex((x) => x.id === w.id);
    if (i < 0) return;
    this.workplaces = this.workplaces.map((x, j) => (j === i ? w : x));
    this.persistWorkplaces();
  }

  /** 休憩ルールを変えたときの計算し直し(BreakRecalc.plan)を、予定に書き込む */
  applyBreakRecalc(plan: RecalcPlan): void {
    if (!Object.keys(plan.updates).length) return;
    this.events = this.events.map((e) => {
      const h = plan.updates[e.id];
      return h === undefined ? e : this.stamped({ ...e, workHours: h });
    });
    this.persist();
  }

  /** 職場を消す。付いていた予定は消さず、職場のない「指定なし」の通常予定になる */
  deleteWorkplace(id: string): void {
    const removed = this.workplaces.find((w) => w.id === id);
    if (!removed) return;
    this.workplaces = this.workplaces.filter((w) => w.id !== id);
    let touched = false;
    this.events = this.events.map((e) => {
      if (e.workplaceId !== id) return e;
      touched = true;
      const c = without(e, "workplaceId");
      if (c.ownColor !== true && c.color === removed.color) c.color = labelNoneColor;
      return c;
    });
    if (this.favorites.some((f) => f.workplaceId === id)) {
      this.favorites = this.favorites.map((f) => (f.workplaceId === id ? without(f, "workplaceId") : f));
      this.persistFavorites();
    }
    if (this.checkedWorkplaces.has(id)) this.toggleWorkplaceFilter(id);
    this.persistWorkplaces();
    if (touched) this.persist();
  }

  moveWorkplaces(source: number[], destination: number): void {
    this.workplaces = moveItems(this.workplaces, source, destination);
    this.persistWorkplaces();
  }

  /** その職場を付けている予定の数(職場を消すときの確認に出す) */
  workplaceEventCount(id: string): number {
    return this.events.filter((e) => e.workplaceId === id).length;
  }

  /** その職場の予定のうち、タイトルが職場名と同じもの(職場名を変えたとき、一緒に変える対象) */
  eventCountForWorkplace(id: string): number {
    const name = this.workplaces.find((w) => w.id === id)?.name;
    if (name === undefined) return 0;
    return this.events.filter((e) => e.workplaceId === id && e.title === name).length;
  }

  /** 職場の予定のうち、開始日が from...through(undefined は端なし)に入る数 */
  eventCountInRange(id: string, from: string | undefined, through: string | undefined): number {
    return this.events.filter((ev) => {
      const sd = ev.startDate;
      if (!ev.placed || ev.workplaceId !== id || !sd) return false;
      if (from !== undefined && sd < from) return false;
      if (through !== undefined && sd > through) return false;
      return true;
    }).length;
  }

  private persistWorkplaces(): void {
    this.defaults.set(Keys.workplaces, this.workplaces.map(encodeWorkplace));
    this.notifyChanged();
  }

  /** 末尾に1件足す(スタンプ配置など) */
  appendEvent(event: ShiftEvent): void {
    this.events = [...this.events, this.stamped(event)];
    this.persist();
  }

  persist(): void {
    this.writeFile(null, this.events.map(encodeShiftEvent));
    this.notifyChanged();
  }

  persistFavorites(): void {
    this.writeFile("favorites", this.favorites.map(encodeShiftEvent));
    this.notifyChanged();
  }

  persistAnniversaries(): void {
    this.writeFile("anniversaries", this.anniversaries);
    this.notifyChanged();
  }

  persistTasks(): void {
    this.writeFile("tasks", this.tasks.map(encodeTask));
    this.notifyChanged();
  }

  persistAlarms(): void {
    this.writeFile("alarms", this.alarmEntries);
    this.notifyChanged();
  }

  // MARK: アカウント同期

  notifyChanged(): void {
    this.notify();
    if (!this.applyingRemote) this.onLocalChange?.();
  }

  /** 画面だけに、変わったことを知らせる(同期には送らない) */
  touch(): void {
    this.notify();
  }

  syncSnapshot(): SyncSnapshot {
    return {
      events: this.events, workplaces: this.workplaces, favorites: this.favorites,
      customColors: this.customColors, hiddenSuggestions: [...this.hiddenSuggestions].sort(),
      alarms: this.alarmEntries, anniversaries: this.anniversaries, labels: this.labels, tasks: this.tasks,
      prefs: SyncedPrefs.read(this.defaults),
    };
  }

  /** アカウントから届いたデータで置き換える(同期の送り返しは起こさない) */
  applySnapshot(snap: SyncSnapshot): void {
    this.applyingRemote = true;
    try {
      this.events = snap.events;
      this.workplaces = snap.workplaces;
      this.favorites = snap.favorites;
      this.customColors = snap.customColors.slice(0, Store.maxRecentColors);
      this.hiddenSuggestions = new Set(snap.hiddenSuggestions);
      this.persist();
      this.persistWorkplaces();
      this.persistFavorites();
      if (snap.anniversaries) {
        this.anniversaries = snap.anniversaries;
        this.persistAnniversaries();
      }
      if (snap.tasks) {
        this.tasks = snap.tasks;
        this.persistTasks();
      }
      if (snap.alarms) {
        this.alarmEntries = snap.alarms;
        this.persistAlarms();
      }
      const list = snap.labels ?? snap.layers;
      if (list) {
        this.labels = list;
        this.persistLabels();
        const known = new Set([...this.labels.map((l) => l.id), Store.noLabelKey]);
        if ([...this.checkedLabels].some((k) => !known.has(k))) {
          this.checkedLabels = new Set([...this.checkedLabels].filter((k) => known.has(k)));
          this.defaults.set(Keys.checkedLabels, [...this.checkedLabels]);
        }
      }
      this.defaults.set(Keys.custom, this.customColors);
      this.defaults.set(Keys.hiddenSuggestions, [...this.hiddenSuggestions]);
      if (snap.prefs) SyncedPrefs.write(snap.prefs, this.defaults);
    } finally {
      this.applyingRemote = false;
    }
    this.notify();
  }

  // MARK: ラベルの予定の一覧からの、まとめての付け替え・削除

  /** 選んだ予定のラベルをまとめて変える(undefined は「指定なし」)。個別カラーでない予定は、新しいラベルの色に付いていく */
  setLabel(eventIds: Set<string>, labelId: string | undefined): void {
    const newColor = this.label(labelId)?.color ?? labelNoneColor;
    let touched = false;
    this.events = this.events.map((ev) => {
      if (!eventIds.has(ev.id) || this.workplace(ev)) return ev;
      const oldColor = this.label(ev.labelId)?.color ?? labelNoneColor;
      const e = labelId === undefined ? without(ev, "labelId") : { ...ev, labelId };
      if (e.ownColor !== true && e.color === oldColor) e.color = newColor;
      touched = true;
      return this.stamped(e);
    });
    if (touched) this.persist();
  }

  /** 選んだ予定をまとめて消す */
  deleteEvents(ids: Set<string>): void {
    if (!this.events.some((e) => ids.has(e.id))) return;
    this.events = this.events.filter((e) => !ids.has(e.id));
    this.persist();
  }

  // MARK: よく使う予定(Favorites.swift)

  /** 同じ予定かを見分けるキー(タイトル・終日・時刻) */
  static favoriteKey(e: ShiftEvent): string {
    return `${e.title}|${e.allDay}|${e.startTime ?? ""}|${e.endTime ?? ""}`;
  }

  isFavorite(event: ShiftEvent): boolean {
    const key = Store.favoriteKey(event);
    return this.favorites.some((f) => Store.favoriteKey(f) === key);
  }

  /** 日付・配置情報を外したテンプレートにする */
  private template(event: ShiftEvent): ShiftEvent {
    return { ...without(event, "startDate", "endDate"), placed: false };
  }

  /** よく使う予定を保存する(同じIDなら更新、なければ末尾に追加) */
  saveFavorite(event: ShiftEvent): void {
    const t = this.template(event);
    const i = this.favorites.findIndex((f) => f.id === t.id);
    this.favorites = i >= 0 ? this.favorites.map((f, j) => (j === i ? t : f)) : [...this.favorites, t];
    this.persistFavorites();
  }

  /** 既存の予定から登録する。同じ内容がすでにあれば何もしない */
  addFavorite(event: ShiftEvent): boolean {
    if (this.isFavorite(event)) return false;
    this.favorites = [...this.favorites, { ...this.template(event), id: uuid() }];
    this.persistFavorites();
    return true;
  }

  removeFavorite(id: string): void {
    this.favorites = this.favorites.filter((f) => f.id !== id);
    this.persistFavorites();
  }

  moveFavoriteToFront(id: string): void {
    const i = this.favorites.findIndex((f) => f.id === id);
    if (i <= 0) return;
    this.favorites = [this.favorites[i], ...this.favorites.filter((_, j) => j !== i)];
    this.persistFavorites();
  }

  favorite(id: string): ShiftEvent | undefined {
    return this.favorites.find((f) => f.id === id);
  }

  /** 職場フィルタ(null=すべて、noWorkplaceKey=指定なし)で絞ったよく使う予定 */
  favoritesFiltered(workplaceFilter: string | null): ShiftEvent[] {
    if (workplaceFilter === null) return this.favorites;
    return this.favorites.filter((f) => (this.workplace(f)?.id ?? Store.noWorkplaceKey) === workplaceFilter);
  }

  /** 日付に置いた新しい予定(テンプレートと同じ内容、新しいID) */
  stampedEvent(template: ShiftEvent, date: string): ShiftEvent {
    return { ...this.moved(template, date), id: uuid() };
  }

  /** その日に同じ内容の配置済み予定があるか */
  stampedEventMatching(template: ShiftEvent, date: string): ShiftEvent | undefined {
    const key = Store.favoriteKey(template);
    return this.events.find((e) => e.placed && e.startDate === date && Store.favoriteKey(e) === key);
  }

  /** スタンプモードのタップ。同じ日に同じ予定があれば削除、なければ配置する */
  stampToggle(favoriteId: string, date: string): "placed" | "removed" | null {
    const t = this.favorite(favoriteId);
    if (!t) return null;
    const existing = this.stampedEventMatching(t, date);
    if (existing) {
      this.delete(existing.id);
      return "removed";
    }
    this.appendEvent(this.stampedEvent(t, date));
    return "placed";
  }

  /** ドラッグでのコピー配置。常に新しい予定を足す */
  stampCopy(favoriteId: string, date: string): void {
    const t = this.favorite(favoriteId);
    if (t) this.appendEvent(this.stampedEvent(t, date));
  }

  /** 同じタイトル・時間で3回以上入れた予定の自動候補(登録済み・非表示済みは除く) */
  favoriteSuggestions(limit = 3): ShiftEvent[] {
    const counts = new Map<string, { count: number; event: ShiftEvent }>();
    for (const e of this.events) {
      if (!e.placed || !e.title) continue;
      const key = Store.favoriteKey(e);
      counts.set(key, { count: (counts.get(key)?.count ?? 0) + 1, event: e });
    }
    const existing = new Set(this.favorites.map((f) => Store.favoriteKey(f)));
    return [...counts.entries()]
      .filter(([k, v]) => v.count >= 3 && !existing.has(k) && !this.hiddenSuggestions.has(k))
      .sort((a, b) => (a[1].count !== b[1].count ? b[1].count - a[1].count : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, limit)
      .map(([, v]) => v.event);
  }

  hideSuggestion(event: ShiftEvent): void {
    this.hiddenSuggestions = new Set([...this.hiddenSuggestions, Store.favoriteKey(event)]);
    this.defaults.set(Keys.hiddenSuggestions, [...this.hiddenSuggestions]);
    this.notifyChanged();
  }
}
