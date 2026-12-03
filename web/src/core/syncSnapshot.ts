import { decodeAnniversary, type Anniversary } from "./anniversary";
import { decodeLabel, type EventLabel } from "./eventLabel";
import { decodeList, obj, strArray, type Json, DecodeError } from "./json";
import { decodeShiftEvent, encodeShiftEvent, type ShiftEvent } from "./shiftEvent";
import { decodeTask, encodeTask, type TaskItem } from "./taskItem";
import { decodeWorkplace, encodeWorkplace, type Workplace } from "./workplace";

/** 端末間で同期するデータ一式 */
export interface SyncSnapshot {
  events: ShiftEvent[];
  workplaces: Workplace[];
  favorites: ShiftEvent[];
  customColors: string[];
  hiddenSuggestions: string[];
  /** セット済みのアラームの記録(iPhone のもの)。PWA では鳴らさないが、消さないようにそのまま持ち回る */
  alarms?: Json[];
  anniversaries?: Anniversary[];
  labels?: EventLabel[];
  /** 以前のレイヤー。読むだけで、書き出さない(ラベルに引き継ぐ) */
  layers?: EventLabel[];
  tasks?: TaskItem[];
  /** 端末の設定。古いデータには無いので省略可 */
  prefs?: Record<string, string>;
}

function optList<T>(raw: unknown, one: (x: unknown) => T): T[] | undefined {
  return raw === undefined || raw === null ? undefined : decodeList(raw, one);
}

/** 読めなければ DecodeError(Swift と同じく、1 件でも読めない予定があれば全体が読めない) */
export function decodeSnapshot(raw: unknown): SyncSnapshot {
  const o = obj(raw);
  const need = <T>(v: T | undefined, n: string) => {
    if (v === undefined) throw new DecodeError(n);
    return v;
  };
  const prefsRaw = o.prefs;
  let prefs: Record<string, string> | undefined;
  if (prefsRaw !== undefined && prefsRaw !== null) {
    const p = obj(prefsRaw);
    prefs = {};
    for (const [k, v] of Object.entries(p)) {
      if (typeof v !== "string") throw new DecodeError("prefs");
      prefs[k] = v;
    }
  }
  const alarmsRaw = o.alarms;
  return {
    events: decodeList(o.events, decodeShiftEvent),
    workplaces: decodeList(o.workplaces, decodeWorkplace),
    favorites: decodeList(o.favorites, decodeShiftEvent),
    customColors: need(strArray(o.customColors), "customColors"),
    hiddenSuggestions: need(strArray(o.hiddenSuggestions), "hiddenSuggestions"),
    alarms: alarmsRaw === undefined || alarmsRaw === null ? undefined : decodeList(alarmsRaw, (x) => obj(x)),
    anniversaries: optList(o.anniversaries, decodeAnniversary),
    labels: optList(o.labels, decodeLabel),
    layers: optList(o.layers, decodeLabel),
    tasks: optList(o.tasks, decodeTask),
    prefs,
  };
}

export function encodeSnapshot(s: SyncSnapshot): Json {
  const out: Json = {
    events: s.events.map(encodeShiftEvent),
    workplaces: s.workplaces.map(encodeWorkplace),
    favorites: s.favorites.map(encodeShiftEvent),
    customColors: s.customColors,
    hiddenSuggestions: s.hiddenSuggestions,
  };
  if (s.alarms) out.alarms = s.alarms;
  if (s.anniversaries) out.anniversaries = s.anniversaries;
  if (s.labels) out.labels = s.labels;
  if (s.tasks) out.tasks = s.tasks.map(encodeTask);
  if (s.prefs) out.prefs = s.prefs;
  return out;
}

export function isEmptySnapshot(s: SyncSnapshot): boolean {
  return !s.events.length && !s.workplaces.length && !s.favorites.length;
}
