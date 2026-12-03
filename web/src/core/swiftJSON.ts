/**
 * iOS の JSONEncoder(outputFormatting = .sortedKeys)と同じ文字列を作る。
 * アカウントの同期は、JSON の文字列が変わったかで送り直すかを決めるので、iPhone と 1 文字でも違うと、
 * 端末どうしで同じ予定を送り合い続けてしまう。そのため、書き方を iOS にそろえる:
 * - キーは名前の順(.sortedKeys)
 * - 「/」は「\/」にする(Foundation の JSONEncoder の既定)
 * - 値が無い項目(undefined)は書かない(Swift の nil は書かれない)
 * - 小数点以下が 0 の数は、整数として書く(Swift の Double 8.0 は「8」)
 */
export function swiftJSON(value: unknown): string {
  return write(value);
}

function writeString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "/") out += "\\/";
    else if (c === 0x08) out += "\\b";
    else if (c === 0x0c) out += "\\f";
    else if (c === 0x0a) out += "\\n";
    else if (c === 0x0d) out += "\\r";
    else if (c === 0x09) out += "\\t";
    else if (c < 0x20) out += "\\u" + c.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + '"';
}

function write(v: unknown): string {
  if (v === null) return "null";
  switch (typeof v) {
    case "string": return writeString(v);
    case "number": return Number.isFinite(v) ? String(v) : "null";
    case "boolean": return v ? "true" : "false";
    case "object": {
      if (Array.isArray(v)) return "[" + v.map((x) => (x === undefined ? "null" : write(x))).join(",") + "]";
      const keys = Object.keys(v as object).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort(compareKeys);
      return "{" + keys.map((k) => writeString(k) + ":" + write((v as Record<string, unknown>)[k])).join(",") + "}";
    }
    default: return "null";
  }
}

/** Swift の String の < と同じ並び(キーは ASCII なので、文字コードの順) */
function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
