/**
 * Swift の Codable と同じ読み書きをするための小さな道具。
 * Swift の decodeIfPresent と同じく、型の違う値・null は「無い」(undefined)にする
 */

export type Json = Record<string, unknown>;

export function obj(v: unknown): Json {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
}

export function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** 空文字も「無い」にする(Swift の .nonEmpty) */
export function nonEmpty(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

export function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Swift の Int として読む(小数は読めない = 無い) */
export function int(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) ? v : undefined;
}

export function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

export function strArray(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined;
}

/** undefined の項目を落とす(Swift の JSONEncoder は nil を書き出さない) */
export function compact<T extends object>(o: T): T {
  const out: Json = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as T;
}

/** Swift の UUID().uuidString と同じ形(大文字) */
export function uuid(): string {
  return crypto.randomUUID().toUpperCase();
}

/** Swift の Double.rounded()(0.5 は 0 から遠い方へ) */
export function roundHalfAway(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/** String(format: "%02d", n) */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
