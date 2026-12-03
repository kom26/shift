import { decodeReminders, encodeReminder, type EventReminder } from "./eventReminder";
import { bool, compact, int, nonEmpty, num, obj, str, strArray, uuid, type Json } from "./json";
import { Rules } from "./rules";

/** 予定の色の候補(Store.defaultColors) */
export const defaultColors = ["#bec1cc", "#bf8df2", "#f28de1", "#f28dae", "#f28d8d", "#f2bf8d", "#f2e18d", "#c8f28d", "#8df29d", "#8df2d9", "#8de1f2", "#8dbff2", "#8d8df2", "#cc9e76"];

export interface ShiftEvent {
  id: string;
  title: string;
  memo: string;
  color: string;
  startDate?: string;
  endDate?: string;
  placed: boolean;
  allDay: boolean;
  startTime?: string;
  endTime?: string;
  workHours?: number;
  workplaceId?: string;
  breakInNight?: boolean;
  /** バーに予定名を出すか。無い/false は時間(終日と時間未設定の予定は、いつも予定名) */
  barShowsTitle?: boolean;
  /** 一律加給・調整給(円)。手入力で、無いときは 0 円 */
  adjustment?: number;
  /** 日給の職場での、その予定の日給(円・手入力) */
  dailyWage?: number;
  /** 通常予定のラベル(1 つだけ)。無いときは「指定なし」。勤務予定には付けない */
  labelId?: string;
  /** 個別カラー。true はこの予定の色、無い・false は職場やラベルの色に付いていく */
  ownColor?: boolean;
  /** 最後に変えた時刻(Unix 秒)と、変えた人の名前。編集画面の下に出す(古い予定は無い) */
  updatedAt?: number;
  updatedBy?: string;
  /** 作り方の印。"screenshot" は、画像取り込みで作った予定 */
  source?: string;
  /** メモの下に付ける URL */
  url?: string;
  /** 付けた画像の名前 */
  imageId?: string;
  /** 付けた通知 */
  reminders?: EventReminder[];
}

export const screenshotSource = "screenshot";

export function newEvent(date: string): ShiftEvent {
  return { id: uuid(), title: "", memo: "", color: defaultColors[0], startDate: date, endDate: date, placed: true, allDay: false };
}

export function newUnplacedEvent(): ShiftEvent {
  return { id: uuid(), title: "", memo: "", color: defaultColors[0], placed: false, allDay: false };
}

/** Web版のJSONは項目が欠けていることがあるため、欠落は既定値で補う(Swift の init(from:) と同じ) */
export function decodeShiftEvent(raw: unknown): ShiftEvent {
  const c = obj(raw);
  const startDate = nonEmpty(c.startDate);
  const workplaceId = str(c.workplaceId);
  let labelId = str(c.labelId);
  if (labelId === undefined && workplaceId === undefined) {
    // レイヤーは、通常予定だけ最初の 1 つをラベルに引き継ぐ("mine" は「指定なし」)
    labelId = strArray(c.layerIds)?.find((x) => x !== "mine");
  }
  return compact<ShiftEvent>({
    id: str(c.id) ?? uuid(),
    title: str(c.title) ?? "",
    memo: str(c.memo) ?? "",
    color: str(c.color) ?? "#6366f1",
    startDate,
    endDate: nonEmpty(c.endDate),
    placed: bool(c.placed) ?? startDate !== undefined,
    allDay: bool(c.allDay) ?? true,
    startTime: nonEmpty(c.startTime),
    endTime: nonEmpty(c.endTime),
    workHours: num(c.workHours),
    workplaceId,
    breakInNight: bool(c.breakInNight),
    barShowsTitle: bool(c.barShowsTitle),
    adjustment: int(c.adjustment),
    dailyWage: int(c.dailyWage),
    labelId,
    ownColor: bool(c.ownColor),
    updatedAt: num(c.updatedAt),
    updatedBy: str(c.updatedBy),
    source: str(c.source),
    url: nonEmpty(c.url),
    imageId: nonEmpty(c.imageId),
    reminders: decodeReminders(c.reminders),
  });
}

/** 書き出し。無い項目は出さない(Swift の JSONEncoder と同じ) */
export function encodeShiftEvent(e: ShiftEvent): Json {
  return compact({ ...e, reminders: e.reminders?.map(encodeReminder) }) as unknown as Json;
}

/** 編集画面の下に出す「最終変更」の文(変更した記録がない予定は null)。画像取り込みで作った予定には、その印を添える */
export function lastModifiedText(e: ShiftEvent): string | null {
  if (e.updatedAt === undefined) return null;
  const d = new Date(e.updatedAt * 1000);
  const when = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const who = e.updatedBy ? e.updatedBy : "自分";
  return `- 最終変更${when} ・${who}` + (e.source === screenshotSource ? "(画像取り込み)" : "") + " -";
}

/** 時間つき(終日でなく開始時刻がある)か。週ビューのドロップ表示の出し分けに使う */
export function isTimedDrop(e: ShiftEvent): boolean {
  return !e.allDay && e.startTime !== undefined;
}

/** バーに時間を出すか(終日と時間未設定は予定名) */
export function barShowsTime(e: ShiftEvent): boolean {
  return !(e.allDay || e.startTime === undefined || e.barShowsTitle === true);
}

/** カレンダーのバーに出す文字 */
export function barLabel(e: ShiftEvent): string {
  return barShowsTime(e) ? Rules.timeLabel(e) : e.title;
}

export { effectiveHours } from "./rules";
