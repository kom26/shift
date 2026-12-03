/** アカウント登録の前に開いた招待(QR・リンク)。登録が済んだら、上から順に参加の確認を開く(PendingInvites.swift) */
export interface PendingInvite {
  code: string;
  /** 共有カレンダーの名前(まだ分からなければ空) */
  name: string;
}

export const PendingInvites = {
  decode(json: string): PendingInvite[] {
    try {
      const raw: unknown = JSON.parse(json);
      if (!Array.isArray(raw)) return [];
      const out: PendingInvite[] = [];
      for (const x of raw) {
        if (!x || typeof x !== "object") return [];
        const o = x as Record<string, unknown>;
        if (typeof o.code !== "string" || typeof o.name !== "string") return [];
        out.push({ code: o.code, name: o.name });
      }
      return out;
    } catch {
      return [];
    }
  },

  encode(list: PendingInvite[]): string {
    return JSON.stringify(list.map((p) => ({ code: p.code, name: p.name })));
  },
};
