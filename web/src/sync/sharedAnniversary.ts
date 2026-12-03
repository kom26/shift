import { anniversaryIcons, type Anniversary, type AnniversaryIcon } from "../core/anniversary";

/**
 * 共有カレンダーの中の、誕生日・記念日 1 件(SharedAnniversary.swift)。
 * linked が true のものは、入れた人のアカウントの誕生日と連動する
 */
export interface SharedAnniversary {
  id: string;
  ownerUid: string;
  name: string;
  kind: string;
  year: number | null;
  month: number;
  day: number;
  monthly: boolean;
  icon: string;
  color: string;
  memo: string;
  linked: boolean;
}

export const SharedAnniv = {
  /** アカウントの誕生日を共有カレンダーに入れたものの ID(1 人 1 件) */
  linkedId(uid: string): string {
    return "birthday_" + uid;
  },

  from(a: Anniversary, ownerUid: string, linked: boolean): SharedAnniversary {
    return {
      id: a.id, ownerUid, name: a.name, kind: a.kind, year: a.year ?? null, month: a.month, day: a.day,
      monthly: a.monthly, icon: a.icon, color: a.color, memo: a.memo, linked,
    };
  },

  /** 表示用の入れ物に入れる形。連動しているものは「自分の誕生日」と同じ扱い */
  anniversary(s: SharedAnniversary): Anniversary {
    const a: Anniversary = {
      id: s.id, name: s.name, kind: s.kind === "anniversary" ? "anniversary" : "birthday", month: s.month, day: s.day,
      monthly: s.monthly, icon: anniversaryIcons.includes(s.icon as AnniversaryIcon) ? (s.icon as AnniversaryIcon) : "cake",
      color: s.color, memo: s.memo,
    };
    if (s.year !== null) a.year = s.year;
    if (s.linked) a.isMine = true;
    return a;
  },

  equals(a: SharedAnniversary, b: SharedAnniversary): boolean {
    return a.id === b.id && a.ownerUid === b.ownerUid && a.name === b.name && a.kind === b.kind && a.year === b.year &&
      a.month === b.month && a.day === b.day && a.monthly === b.monthly && a.icon === b.icon && a.color === b.color &&
      a.memo === b.memo && a.linked === b.linked;
  },
};

export interface SharedAnniversariesBacking {
  fetchAnniversaries(calendarId: string): Promise<SharedAnniversary[]>;
  /** 変わるたびに、全部が届く。戻り値で購読をやめる */
  listenAnniversaries(calendarId: string, onChange: (list: SharedAnniversary[]) => void): () => void;
  setAnniversary(calendarId: string, a: SharedAnniversary): Promise<void>;
  deleteAnniversary(calendarId: string, id: string): Promise<void>;
  /** 共有カレンダーの背景(共有者で共通。空は標準) */
  listenBackground(calendarId: string, onChange: (key: string) => void): () => void;
  fetchBackground(calendarId: string): Promise<string>;
  setBackground(calendarId: string, key: string): Promise<void>;
}
