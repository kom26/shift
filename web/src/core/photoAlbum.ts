import type { SharedEvent } from "../sync/sharedEvent";
import { Shared } from "../sync/sharedEvent";
import { Rules } from "./rules";
import { Store } from "./store";

/** 写真の一覧の 1 枚(予定か開始・締切に付けた画像) */
export interface AlbumPhoto {
  /** 一覧の中で一意の名前("e:" 予定 / "t:" 開始・締切 / "s:" 共有カレンダーの予定 + その ID) */
  id: string;
  imageId: string;
  /** その予定の日付(複数日の予定は、始まりの日)。null は日付未定 */
  date: string | null;
  title: string;
  source: "event" | "task";
  /** 勤務予定の職場 */
  workplaceId?: string;
  /** 通常予定のラベル(指定なしは Store.noLabelKey)。勤務予定・開始締切・共有の予定は無し */
  labelKey?: string;
}

/** 写真の一覧の絞り込み(自分のカレンダーだけ) */
export type AlbumFilter = { kind: "all" } | { kind: "workplace"; id: string } | { kind: "label"; key: string } | { kind: "tasks" };

/** 写真の一覧の、月ごとのまとまり。id は "2026-11"、日付未定は "" */
export interface AlbumSection {
  id: string;
  title: string;
  photos: AlbumPhoto[];
}

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

/** 写真の一覧(PhotoAlbum) */
export const PhotoAlbum = {
  /** 自分のカレンダーの写真。予定と、開始・締切に付けた画像。重ねている共有カレンダーの予定は含めない */
  own(store: Store): AlbumPhoto[] {
    const out: AlbumPhoto[] = [];
    for (const e of store.events) {
      if (!e.imageId) continue;
      const workplace = store.workplace(e)?.id;
      const p: AlbumPhoto = { id: "e:" + e.id, imageId: e.imageId, date: e.placed ? e.startDate ?? null : null, title: e.title, source: "event" };
      if (workplace) p.workplaceId = workplace;
      else p.labelKey = e.labelId ?? Store.noLabelKey;
      out.push(p);
    }
    for (const t of store.tasks) {
      if (!t.imageId) continue;
      out.push({ id: "t:" + t.id, imageId: t.imageId, date: t.startDate ?? t.dueDate ?? null, title: t.title, source: "task" });
    }
    return PhotoAlbum.sorted(out);
  },

  /** 共有カレンダーの写真。その共有カレンダーの中で作った予定だけ(参加者が自分の予定を共有に出したものは、画像を共有しないので含めない) */
  shared(events: SharedEvent[]): AlbumPhoto[] {
    const out: AlbumPhoto[] = [];
    for (const e of events) {
      if (!Shared.isCalendarOwned(e) || !e.imageId) continue;
      out.push({ id: "s:" + e.id, imageId: e.imageId, date: e.placed && e.startDate ? e.startDate : null, title: e.title, source: "event" });
    }
    return PhotoAlbum.sorted(out);
  },

  /** 新しい日付が先。日付未定は最後。同じ日は、予定名の順 */
  sorted(photos: AlbumPhoto[]): AlbumPhoto[] {
    return [...photos].sort((a, b) => {
      if (a.date !== null && b.date !== null && a.date !== b.date) return a.date > b.date ? -1 : 1;
      if (a.date === null && b.date !== null) return 1;
      if (a.date !== null && b.date === null) return -1;
      if (a.title !== b.title) return a.title < b.title ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  },

  filtered(photos: AlbumPhoto[], filter: AlbumFilter): AlbumPhoto[] {
    switch (filter.kind) {
      case "all": return photos;
      case "workplace": return photos.filter((p) => p.workplaceId === filter.id);
      case "label": return photos.filter((p) => p.labelKey === filter.key);
      case "tasks": return photos.filter((p) => p.source === "task");
    }
  },

  /** 月ごとに分ける(並びは、渡した順のまま) */
  sections(photos: AlbumPhoto[]): AlbumSection[] {
    const out: AlbumSection[] = [];
    for (const p of photos) {
      const key = p.date ? p.date.slice(0, 7) : "";
      const last = out[out.length - 1];
      if (last && last.id === key) last.photos.push(p);
      else out.push({ id: key, title: sectionTitle(key), photos: [p] });
    }
    return out;
  },

  /** マスに重ねる日付。"11/22(日)" */
  shortDate(date: string): string {
    const d = Rules.ymd(date);
    return `${d.month}/${d.day}(${weekdays[Rules.weekday(date)]})`;
  },

  /** 大きく見るときの日付。"2026年11月22日(日)" */
  longDate(date: string): string {
    const d = Rules.ymd(date);
    return `${d.year}年${d.month}月${d.day}日(${weekdays[Rules.weekday(date)]})`;
  },
};

function sectionTitle(key: string): string {
  if (!key) return "日付未定";
  const p = key.split("-").map(Number);
  return p.length === 2 && p.every((n) => !Number.isNaN(n)) ? `${p[0]}年${p[1]}月` : key;
}
