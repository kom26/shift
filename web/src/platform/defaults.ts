import { createStore, del, entries, set } from "idb-keyval";

/**
 * iOS の UserDefaults に当たるもの。読み書きは同期的にでき(メモリ上の表)、
 * 書いた値は IndexedDB にも残す(localStorage より多く入り、消されにくい)。
 * アプリの起動時に一度だけ loadDefaults() で読み込んでから使う
 */
export interface Defaults {
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  remove(key: string): void;
  keys(): string[];
  /** 値が変わったら呼ぶ(@AppStorage の画面の更新に使う)。戻り値で止める */
  subscribe(fn: (key: string) => void): () => void;
}

/** テストや、使い捨ての入れ物に使う(どこにも残さない) */
export class MemoryDefaults implements Defaults {
  protected map = new Map<string, unknown>();
  private listeners = new Set<(key: string) => void>();
  get<T>(key: string): T | undefined {
    return this.map.get(key) as T | undefined;
  }
  set(key: string, value: unknown): void {
    if (value === undefined) return this.remove(key);
    this.map.set(key, value);
    this.changed(key);
  }
  remove(key: string): void {
    if (!this.map.has(key)) return;
    this.map.delete(key);
    this.changed(key);
  }
  subscribe(fn: (key: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  protected changed(key: string): void {
    for (const fn of [...this.listeners]) fn(key);
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
  getString(key: string): string | undefined {
    const v = this.get(key);
    return typeof v === "string" ? v : undefined;
  }
}

class PersistentDefaults extends MemoryDefaults {
  private store = createStore("shift-palette", "defaults");
  async load(): Promise<void> {
    for (const [k, v] of await entries(this.store)) this.map.set(String(k), v);
  }
  override set(key: string, value: unknown): void {
    super.set(key, value);
    if (value !== undefined) void set(key, value, this.store);
  }
  override remove(key: string): void {
    super.remove(key);
    void del(key, this.store);
  }
}

let standard: MemoryDefaults = new MemoryDefaults();

/** アプリ全体の保存先(UserDefaults.standard) */
export function standardDefaults(): MemoryDefaults {
  return standard;
}

/** 起動時に呼ぶ。端末に残っている値を読み込み、ブラウザに「消さないで」と頼む */
export async function loadDefaults(): Promise<void> {
  const d = new PersistentDefaults();
  await d.load();
  standard = d;
  try {
    await navigator.storage?.persist?.();
  } catch {
    // 頼めなくても動く
  }
}
