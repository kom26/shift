import type { Defaults } from "../platform/defaults";

/**
 * アカウントに預ける、端末の設定。iOS の UserDefaults の中の決まったキーだけを、文字にして持ち運ぶ。
 * 型は、文字の頭の印で分ける(s: 文字、b: 真偽、i: 整数、f: 小数、d: データ、a: 文字の配列)。
 * iPhone と同じ形で読み書きするので、PWA で使わない設定(ウィジェットなど)も、そのまま残す
 */

/** iOS の Data に当たる値(Defaults には、このまま入れる) */
export class DataValue {
  constructor(readonly bytes: Uint8Array) {}
  static fromJSON(v: unknown): DataValue {
    return new DataValue(new TextEncoder().encode(JSON.stringify(v)));
  }
  json<T = unknown>(): T | undefined {
    try {
      return JSON.parse(new TextDecoder().decode(this.bytes)) as T;
    } catch {
      return undefined;
    }
  }
}

/** バイト列か(別の実行環境で作られた Uint8Array も含める。IndexedDB から読んだ値など) */
function isBytes(v: unknown): v is Uint8Array {
  return ArrayBuffer.isView(v) && Object.prototype.toString.call(v) === "[object Uint8Array]";
}

/** Defaults に入っている値を、JSON のデータとして読む(iOS で Data に JSON を入れているキー) */
export function readJSONData<T>(d: Defaults, key: string): T | undefined {
  const v = d.get(key);
  if (v instanceof DataValue) return v.json<T>();
  if (isBytes(v)) return new DataValue(v).json<T>();
  return undefined;
}

export function writeJSONData(d: Defaults, key: string, value: unknown): void {
  d.set(key, DataValue.fromJSON(value).bytes);
}

export const syncedPrefKeys = [
  "startMonday", "appearance", "calendarBackground", "summaryOn", "payBasis",
  "conflictWarningOn", "conflictGapMinutes", "alarmSnoozeMinutes", "alarmSound", "eventSecondTapEdits",
  "monthBarFontDelta", "weekBarFontDelta", "monthBarTitleDelta", "weekBarTitleDelta", "barFont",
  "monthBarThickness", "monthBarOverflowScroll",
  "widget-prefs-small", "widget-prefs-medium",
  "profile-name", "profile-avatar",
  "shared-color-overrides", "shared-overlay-ids", "shared-overlay-hidden", "shared-bar-time-modes",
  "tutorialDone",
];

/** iOS で Double として持っているキー(数は「f:」で書く。ほかの数は「i:」) */
const floatKeys = new Set(["monthBarFontDelta", "weekBarFontDelta", "monthBarTitleDelta", "weekBarTitleDelta", "monthBarThickness"]);

/** 一度オンになったら、アカウントに無くても、この端末では戻さない */
const stickyKeys = new Set(["tutorialDone"]);

function base64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unbase64(s: string): Uint8Array | null {
  try {
    const bin = atob(s);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Swift の String(Double) と同じ書き方(整数も「1.0」にする) */
function swiftDouble(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e16) return n.toFixed(1);
  return String(n);
}

function encode(key: string, v: unknown): string | null {
  if (typeof v === "string") return "s:" + v;
  if (typeof v === "boolean") return "b:" + (v ? "1" : "0");
  if (typeof v === "number") return floatKeys.has(key) ? "f:" + swiftDouble(v) : "i:" + Math.trunc(v);
  if (isBytes(v)) return "d:" + base64(v);
  if (v instanceof DataValue) return "d:" + base64(v.bytes);
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return "a:" + JSON.stringify(v);
  return null;
}

function decode(raw: string): unknown {
  if (raw.length < 2 || raw[1] !== ":") return undefined;
  const body = raw.slice(2);
  switch (raw[0]) {
    case "s": return body;
    case "b": return body === "1";
    case "i": return /^[+-]?\d+$/.test(body) ? Number(body) : undefined;
    case "f": {
      const n = Number(body);
      return body.trim() !== "" && Number.isFinite(n) ? n : undefined;
    }
    case "d": return unbase64(body) ?? undefined;
    case "a": {
      try {
        const a = JSON.parse(body);
        return Array.isArray(a) && a.every((x) => typeof x === "string") ? a : undefined;
      } catch {
        return undefined;
      }
    }
    default: return undefined;
  }
}

export const SyncedPrefs = {
  keys: syncedPrefKeys,

  /** いまの端末の設定(値のあるキーだけ) */
  read(d: Defaults): Record<string, string> {
    const out: Record<string, string> = {};
    for (const k of syncedPrefKeys) {
      const v = d.get(k);
      if (v === undefined) continue;
      const s = encode(k, v);
      if (s !== null) out[k] = s;
    }
    return out;
  },

  /** アカウントの設定を、この端末へ入れる。アカウントに無いキーは、この端末からも外す(初期値に戻る) */
  write(prefs: Record<string, string>, d: Defaults): void {
    const current = SyncedPrefs.read(d);
    for (const k of syncedPrefKeys) {
      if (current[k] === prefs[k]) continue;
      if (prefs[k] === undefined && stickyKeys.has(k)) continue;
      const raw = prefs[k];
      const v = raw === undefined ? undefined : decode(raw);
      if (v !== undefined) d.set(k, v);
      else d.remove(k);
    }
  },

  /** 端末の設定を、すべて初期値に戻す(ログアウトで、まっさらにするとき) */
  reset(d: Defaults): void {
    for (const k of syncedPrefKeys) d.remove(k);
  },
};
