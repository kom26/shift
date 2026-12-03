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

/** Swift の Decodable が失敗したときに当たる(必須の項目が無い・型が違う) */
export class DecodeError extends Error {}

/** 必須の項目(Swift の decode)。無い・型が違うときは DecodeError */
export function req<T>(v: T | undefined, name: string): T {
  if (v === undefined) throw new DecodeError(`missing ${name}`);
  return v;
}

/** 配列を 1 つずつ読む。1 つでも読めなければ全体が読めない(Swift の [T] の decode と同じ) */
export function decodeList<T>(raw: unknown, one: (x: unknown) => T): T[] {
  if (!Array.isArray(raw)) throw new DecodeError("not an array");
  return raw.map(one);
}

/** 読めなければ undefined(Swift の try?) */
export function tryDecode<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch (e) {
    if (e instanceof DecodeError) return undefined;
    throw e;
  }
}

/** Swift の Int 配列 */
export function intArray(v: unknown): number[] | undefined {
  return Array.isArray(v) && v.every((x) => typeof x === "number" && Number.isInteger(x)) ? (v as number[]) : undefined;
}
