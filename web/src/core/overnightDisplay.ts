import type { Defaults } from "../platform/defaults";
import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";
import { readJSONData, writeJSONData } from "./syncedPrefs";

/** 終了が24時をこえる予定の見せ方(ShiftLineImport.swift の LateEndChoice) */
export type LateEndChoice = "fit" | "cross";
/** 開始が24時以降の予定の見せ方(AfterMidnightChoice) */
export type AfterMidnightChoice = "keep" | "cross" | "next";

/**
 * 共有カレンダーで、24時をこえる予定をどう見せるか(この端末の、その共有カレンダーだけ。OvernightDisplay.swift)。
 * 無い項目は「予定作成者の表示のまま」。予定の中身は変えず、表示用の予定だけを書きかえる
 */
export interface OvernightDisplay {
  lateEnd?: LateEndChoice;
  afterMidnight?: AfterMidnightChoice;
}

function text(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export const Overnight = {
  defaultsKey: "shared-overnight-display",

  isDefault(d: OvernightDisplay): boolean {
    return d.lateEnd === undefined && d.afterMidnight === undefined;
  },

  /** 表示する形にした予定。当てはまらない予定(終日・未配置・24時をこえない・3日以上の予定など)は、そのまま */
  apply(d: OvernightDisplay, ev: ShiftEvent): ShiftEvent {
    const sd = ev.startDate;
    const s = Rules.minutes(ev.startTime);
    const e = Rules.minutes(ev.endTime);
    if (Overnight.isDefault(d) || !ev.placed || ev.allDay || !sd || s === null || e === null) return ev;
    const days = Rules.daysBetween(sd, ev.endDate ?? sd);
    if (days !== 0 && days !== 1) return ev;
    let end = days * 1440 + e;
    if (end <= s) return ev;
    const out: ShiftEvent = { ...ev };
    if (s >= 1440) {
      const choice = d.afterMidnight;
      if (!choice) return ev;
      if (choice === "keep") {
        if (end > 2880) return ev;
        out.endDate = sd;
        out.endTime = text(end);
      } else if (choice === "cross") {
        if (end <= 1440) return ev;
        out.endDate = Rules.addDays(sd, 1);
        out.endTime = text(end - 1440);
      } else {
        const next = Rules.addDays(sd, 1);
        end -= 1440;
        out.startDate = next;
        out.startTime = text(s - 1440);
        if (end <= 1440) {
          out.endDate = next;
          out.endTime = text(end);
        } else {
          out.endDate = Rules.addDays(next, 1);
          out.endTime = text(end - 1440);
        }
      }
    } else {
      const choice = d.lateEnd;
      if (end <= 1440 || !choice) return ev;
      if (choice === "fit") {
        if (end > 2160) return ev;
        out.endDate = sd;
        out.endTime = text(end);
      } else {
        out.endDate = Rules.addDays(sd, 1);
        out.endTime = text(end - 1440);
      }
    }
    return out;
  },

  loadAll(defaults: Defaults): Record<string, OvernightDisplay> {
    const raw = readJSONData<Record<string, OvernightDisplay>>(defaults, Overnight.defaultsKey);
    return raw && typeof raw === "object" ? raw : {};
  },

  load(calendarId: string, defaults: Defaults): OvernightDisplay {
    return Overnight.loadAll(defaults)[calendarId] ?? {};
  },

  save(value: OvernightDisplay, calendarId: string, defaults: Defaults): void {
    const all = Overnight.loadAll(defaults);
    if (Overnight.isDefault(value)) delete all[calendarId];
    else all[calendarId] = value;
    writeJSONData(defaults, Overnight.defaultsKey, all);
  },
};
