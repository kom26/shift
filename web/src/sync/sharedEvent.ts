import { labelNoneColor } from "../core/eventLabel";
import { Rules } from "../core/rules";
import { barShowsTime, type ShiftEvent } from "../core/shiftEvent";
import type { Store } from "../core/store";
import { uuid } from "../core/json";
import { ShareKey } from "./calendarService";

/** 共有カレンダーに載せる予定。公開できる項目だけ(給料・休憩・メモは入れない。SharedEvents.swift) */
export interface SharedEvent {
  /** "<持ち主の uid>_<予定の ID>"(共有カレンダーの中で作った予定は "cal_<UUID>") */
  id: string;
  ownerUid: string;
  /** 職場・ラベルのキー(ShareKey) */
  sourceKey: string;
  title: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  /** 職場名またはラベル名 */
  name: string;
  color: string;
  /** 共有した人のカレンダーで、この予定のバーに時間を出しているか */
  barTime: boolean;
  /** 日付を決めた予定か。false は「未配置」(共有カレンダーの中で作った予定だけ。startDate・endDate は空) */
  placed: boolean;
  /** 最後に変えた時刻(Unix ミリ秒)と、変えた人の名前 */
  updatedAt: number | null;
  updatedByName: string | null;
  /** メモ・URL・画像。共有カレンダーの中で作った予定だけが持つ */
  memo: string;
  url: string;
  imageId: string | null;
}

/** 共有カレンダーの中で作った予定のキー(参加者全員が直せる) */
export const calendarKey = "calendar";

export function makeShared(p: Partial<SharedEvent> & Pick<SharedEvent, "id" | "ownerUid" | "sourceKey" | "title" | "startDate" | "endDate" | "allDay" | "name" | "color">): SharedEvent {
  return {
    startTime: null, endTime: null, barTime: false, placed: true, updatedAt: null, updatedByName: null,
    memo: "", url: "", imageId: null, ...p,
  };
}

export function sharedEquals(a: SharedEvent, b: SharedEvent): boolean {
  return a.id === b.id && a.ownerUid === b.ownerUid && a.sourceKey === b.sourceKey && a.title === b.title &&
    a.startDate === b.startDate && a.endDate === b.endDate && a.startTime === b.startTime && a.endTime === b.endTime &&
    a.allDay === b.allDay && a.name === b.name && a.color === b.color && a.barTime === b.barTime && a.placed === b.placed &&
    a.updatedAt === b.updatedAt && a.updatedByName === b.updatedByName && a.memo === b.memo && a.url === b.url &&
    a.imageId === b.imageId;
}

export const Shared = {
  isCalendarOwned(e: SharedEvent): boolean {
    return e.sourceKey === calendarKey;
  },

  /** 共有カレンダーの中で新しく作る予定。給料の項目は持たない */
  newInCalendar(uid: string, date: string, color: string = labelNoneColor): SharedEvent {
    return makeShared({ id: "cal_" + uuid(), ownerUid: uid, sourceKey: calendarKey, title: "", startDate: date, endDate: date, allDay: true, name: "", color });
  },

  /** 日付を決めない予定(未配置)の下書き */
  newUnplacedInCalendar(uid: string, color: string = labelNoneColor): SharedEvent {
    return { ...Shared.newInCalendar(uid, "", color), placed: false };
  },

  /** 編集画面の下に出す「最終変更」の文(記録がない予定は null) */
  lastModifiedText(e: SharedEvent): string | null {
    if (e.updatedAt === null) return null;
    const d = new Date(e.updatedAt);
    const when = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
    const who = e.updatedByName ? e.updatedByName : "不明";
    return `- 最終変更${when} ・${who} -`;
  },

  /** その日へ動かした予定(複数日の予定は、日数を保つ。未配置からは、時間があれば夜をまたぐ分を足す) */
  moved(e: SharedEvent, date: string): SharedEvent {
    let end = date;
    if (e.placed) end = Rules.addDays(date, Math.max(0, Rules.daysBetween(e.startDate, e.endDate)));
    else if (!e.allDay && e.startTime && e.endTime) end = Rules.resolveEndDate(date, date, false, e.startTime, e.endTime) ?? date;
    // 記録(最終変更)は、保存するときに付け直す
    return { ...e, startDate: date, endDate: end, placed: true, updatedAt: null, updatedByName: null };
  },

  /** 未配置に戻した予定(日付を空にする。時間は残す) */
  unplaced(e: SharedEvent): SharedEvent {
    return { ...e, startDate: "", endDate: "", placed: false, updatedAt: null, updatedByName: null };
  },

  /** 共有に出せる予定ならコピーを作る(日付のある予定だけ) */
  make(e: ShiftEvent, uid: string, store: Store): SharedEvent | null {
    if (!e.placed || !e.startDate) return null;
    const start = e.startDate;
    const w = store.workplace(e);
    return makeShared({
      id: `${uid}_${e.id}`, ownerUid: uid, sourceKey: ShareKey.of(e, store), title: e.title, startDate: start, endDate: e.endDate ?? start,
      startTime: e.allDay ? null : (e.startTime ?? null), endTime: e.allDay ? null : (e.endTime ?? null), allDay: e.allDay,
      name: w?.name ?? store.label(e.labelId)?.name ?? "", color: e.color, barTime: barShowsTime(e),
    });
  },

  /**
   * 共有カレンダーの画面で、同じカレンダー部品に表示するための予定(見るだけ)。
   * showsTime: この端末で選んだ表示(true: 時間 / false: 予定名)。無ければ共有した人の表示に合わせる
   */
  shiftEvent(e: SharedEvent, shownColor?: string | null, showsTime?: boolean | null): ShiftEvent {
    const out: ShiftEvent = { id: e.id, title: e.title, memo: e.memo, color: shownColor ?? e.color, placed: e.placed, allDay: e.allDay };
    if (e.placed) {
      out.startDate = e.startDate;
      out.endDate = e.endDate;
    }
    if (e.startTime !== null) out.startTime = e.startTime;
    if (e.endTime !== null) out.endTime = e.endTime;
    if (!(showsTime ?? e.barTime)) out.barShowsTitle = true;
    if (e.url) out.url = e.url;
    if (e.imageId !== null) out.imageId = e.imageId;
    return out;
  },
};

/** 色を変える単位 1 つ(ほかの人の職場・ラベル 1 つか、共有カレンダーの中で作った予定) */
export interface SharedColorGroup {
  key: string;
  /** 例に出す予定(元の色も、ここから取る) */
  sample: SharedEvent;
  count: number;
  /** この単位の予定の、元の色(重ならないように) */
  originalColors: string[];
}

/** 共有カレンダーの予定のクラウド側(テストでは差し替える) */
export interface SharedEventsBacking {
  fetch(calendarId: string): Promise<SharedEvent[]>;
  /** 予定が変わるたびに、全部の予定が届く。戻り値で購読をやめる */
  listen(calendarId: string, onChange: (list: SharedEvent[]) => void): () => void;
  set(calendarId: string, event: SharedEvent): Promise<void>;
  delete(calendarId: string, id: string): Promise<void>;
  /** 自分が出した予定の ID */
  mineIds(calendarId: string, uid: string): Promise<Set<string>>;
}

/** 手動共有で、確認を待っている変更 1 件 */
export interface ShareChange {
  kind: "added" | "changed" | "removed";
  /** 追加・変更は、これから共有する内容。共有から消えるものは、いま共有されている内容 */
  event: SharedEvent;
}
