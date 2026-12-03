import { compact, int, obj, str, uuid, type Json } from "./json";

/**
 * 予定・開始締切に付ける通知 1 件。通知(プッシュ通知)か、アラーム(iPhone のアラーム)。
 * 予定前(基準の何分前)か、時刻指定(基準の日の何日前の何時何分)。
 * PWA 版ではアラームを鳴らせないが、iPhone で付けたアラームを消さないよう、そのまま持ち回る
 */
export type ReminderKind = "notice" | "alarm";
export type ReminderTiming = "before" | "clock";
/** 開始・締切のときの基準 */
export type ReminderAnchor = "start" | "due";

export interface EventReminder {
  /** 通知・アラームの id(UUID の文字) */
  id: string;
  kind: ReminderKind;
  timing: ReminderTiming;
  /** before: 何分前。clock: 0 時からの分 */
  minutes: number;
  /** clock: 何日前(0: 当日、1: 前日、2: 2日前) */
  daysBefore: number;
  /** 開始・締切のときの基準。予定では無い */
  anchor?: ReminderAnchor;
  /** アラームだけ。0 はスヌーズなし */
  snoozeMinutes?: number;
  /** アラームだけ。無いときは「設定と同じ」 */
  soundId?: string;
}

/** 予定前のチップ(分)。0 は予定の時刻、1440 は 1 日前 */
export const reminderPresetMinutes = [0, 5, 10, 15, 30, 60, 120, 1440];
/** 時刻指定の日(何日前) */
export const reminderDayChoices = [0, 1, 2];

/** 1 件読む。必須の項目が無い・知らない種類なら null(Swift の Decodable が失敗するのと同じ) */
export function decodeReminder(raw: unknown): EventReminder | null {
  const o = obj(raw);
  const kind = str(o.kind), timing = str(o.timing), minutes = int(o.minutes);
  if (kind !== "notice" && kind !== "alarm") return null;
  if (timing !== "before" && timing !== "clock") return null;
  if (minutes === undefined) return null;
  const anchorRaw = o.anchor;
  let anchor: ReminderAnchor | undefined;
  if (anchorRaw !== undefined && anchorRaw !== null) {
    if (anchorRaw !== "start" && anchorRaw !== "due") return null;
    anchor = anchorRaw;
  }
  // id・daysBefore は Swift では既定値つきだが、合成された Decodable は既定値を使わないので、無いと失敗する
  const id = str(o.id), daysBefore = int(o.daysBefore);
  if (id === undefined || daysBefore === undefined) return null;
  return { id, kind, timing, minutes, daysBefore, anchor, snoozeMinutes: int(o.snoozeMinutes), soundId: str(o.soundId) };
}

/** 通知の一覧を読む。読めないものは外し、空なら undefined */
export function decodeReminders(raw: unknown): EventReminder[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = raw.map(decodeReminder).filter((r): r is EventReminder => r !== null);
  return list.length ? list : undefined;
}

export function encodeReminder(r: EventReminder): Json {
  return compact({ ...r }) as unknown as Json;
}

export function newReminder(p: Omit<EventReminder, "id" | "daysBefore"> & { daysBefore?: number }): EventReminder {
  return { id: uuid(), daysBefore: 0, ...p };
}
