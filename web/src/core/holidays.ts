import type { Defaults } from "../platform/defaults";
import { builtinHolidays } from "./builtinHolidays";
import { Observable } from "./observable";

const key = "shift-holidays";

export class Holidays extends Observable {
  table: Record<string, string>;
  private fetched: Set<string>;

  constructor(private defaults: Defaults) {
    super();
    const t = { ...builtinHolidays };
    const cached = defaults.get(key);
    if (cached && typeof cached === "object") Object.assign(t, cached);
    this.table = t;
    this.fetched = new Set(Object.keys(t).map((k) => k.slice(0, 4)));
  }

  name(ds: string): string | null {
    return this.table[ds] ?? null;
  }

  /** 前年・当年・翌年を未取得なら holidays-jp から取得する。失敗しても内蔵テーブルで動く */
  async load(year: number): Promise<void> {
    for (const y of [year - 1, year, year + 1]) {
      const k = String(y);
      if (this.fetched.has(k)) continue;
      this.fetched.add(k);
      try {
        const res = await fetch(`https://holidays-jp.github.io/api/v1/${k}/date.json`);
        if (res.status !== 200) continue;
        const dict = (await res.json()) as Record<string, string>;
        this.table = { ...this.table, ...dict };
        this.defaults.set(key, this.table);
        this.notify();
      } catch {
        // 通信できなければ、内蔵の表のまま
      }
    }
  }
}
