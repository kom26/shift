import { decodeReminders, encodeReminder, type EventReminder } from "./eventReminder";
import { bool, compact, nonEmpty, obj, str, uuid } from "./json";
import { Rules } from "./rules";
import { defaultColors, type ShiftEvent } from "./shiftEvent";

/**
 * 開始・締切・タスク。予定とは別の入れ物で、開始日(その日から)と締切日(その日まで)のどちらか、両方、どちらも持たないもの(タスク)がある。
 * 時刻は、開始・締切のそれぞれに、あってもなくてもよい
 */
export interface TaskItem {
  id: string;
  title: string;
  color: string;
  startDate?: string;
  /** "HH:mm"。無いのは時刻なし */
  startTime?: string;
  dueDate?: string;
  dueTime?: string;
  done: boolean;
  /** メモ。画像から取り込んだときの、タイトルの補足もここに入る */
  memo: string;
  url?: string;
  imageId?: string;
  /** 開始と締切のあいだを点線でつなぐか(月のカレンダー)。無い・false は、つながない */
  linkDots?: boolean;
  reminders?: EventReminder[];
}

/** 最初に選ばれている色。色の並びの、左から 5 個目の赤 */
export const taskDefaultColor = defaultColors[4];

export function newTask(startDate?: string, dueDate?: string): TaskItem {
  return compact<TaskItem>({ id: uuid(), title: "", color: taskDefaultColor, startDate, dueDate, done: false, memo: "" });
}

/** 締切が開始より前にならないようにする。前のときは、締切を開始の日に合わせる */
export function orderedDates(start?: string, due?: string): { start?: string; due?: string } {
  if (start !== undefined && due !== undefined && due < start) return { start, due: start };
  return { start, due };
}

/** 開始と締切が同じ日で、締切の時刻が開始より前のときは、締切の時刻を開始の時刻に合わせる(時刻が片方でもなければ、そのまま) */
export function orderedDueTime(startDate?: string, startTime?: string, dueDate?: string, dueTime?: string): string | undefined {
  if (!startDate || startDate !== dueDate || !startTime || !dueTime) return dueTime;
  const s = Rules.minutes(startTime), d = Rules.minutes(dueTime);
  if (s === null || d === null || d >= s) return dueTime;
  return startTime;
}

export const hasStart = (t: TaskItem) => t.startDate !== undefined;
export const hasDue = (t: TaskItem) => t.dueDate !== undefined;
/** 開始も締切もない「タスク」 */
export const isPlainTask = (t: TaskItem) => !hasStart(t) && !hasDue(t);

export function decodeTask(raw: unknown): TaskItem {
  const c = obj(raw);
  return compact<TaskItem>({
    id: str(c.id) ?? uuid(),
    title: str(c.title) ?? "",
    color: str(c.color) ?? taskDefaultColor,
    startDate: nonEmpty(c.startDate),
    startTime: nonEmpty(c.startTime),
    dueDate: nonEmpty(c.dueDate),
    dueTime: nonEmpty(c.dueTime),
    done: bool(c.done) ?? false,
    memo: str(c.memo) ?? "",
    url: nonEmpty(c.url),
    imageId: nonEmpty(c.imageId),
    linkDots: bool(c.linkDots),
    reminders: decodeReminders(c.reminders),
  });
}

export function encodeTask(t: TaskItem): Record<string, unknown> {
  return compact({ ...t, reminders: t.reminders?.map(encodeReminder) });
}

/** カレンダーに出す「開始」「締切」の印が、どの項目のどちら側か */
export interface TaskMarker {
  taskId: string;
  isStart: boolean;
  /** 開始から締切までを 1 本につないだ印(月表示。両端がタグで、間は点線) */
  isLink: boolean;
}

export const taskStartSource = "task-start";
export const taskDueSource = "task-due";
export const taskLinkSource = "task-link";

/** 開始・締切の印として作った見かけの予定か */
export function taskMarkerOf(e: ShiftEvent): TaskMarker | null {
  if (e.source !== taskStartSource && e.source !== taskDueSource && e.source !== taskLinkSource) return null;
  const parts = e.id.split(":");
  if (parts.length !== 3 || parts[0] !== "task") return null;
  return { taskId: parts[1], isStart: e.source !== taskDueSource, isLink: e.source === taskLinkSource };
}

/** 予定一覧と、管理画面に出す 1 行(開始と締切の両方を持つ項目は、2 行になる) */
export interface TaskRow {
  task: TaskItem;
  /** null は、開始も締切もない「タスク」 */
  isStart: boolean | null;
}

export const taskRowId = (r: TaskRow) => r.task.id + (r.isStart === null ? "" : r.isStart ? ":start" : ":due");
export const taskRowDate = (r: TaskRow) => (r.isStart === true ? r.task.startDate : r.isStart === false ? r.task.dueDate : undefined);
export const taskRowTime = (r: TaskRow) => (r.isStart === true ? r.task.startTime : r.isStart === false ? r.task.dueTime : undefined);
/** 時刻の場所に出す文字(時刻があれば時刻、なければ「開始」「締切」) */
export const taskRowTimeText = (r: TaskRow) => taskRowTime(r) ?? (r.isStart === true ? "開始" : "締切");

export type TaskKind = "plain" | "start" | "due";
export const taskKinds: TaskKind[] = ["plain", "start", "due"];
export const taskKindTitle: Record<TaskKind, string> = { plain: "タスク", start: "開始", due: "締切" };
