import { cell, fittedTime } from "./fixedWidthTime";

/** 時刻を、数字の幅をそろえて出す(FixedWidthTimeText) */
export function FixedWidthTimeText({ text, size, family, weight = 700, maxWidth }: { text: string; size: number; family: string; weight?: number; maxWidth?: number }) {
  const shown = fittedTime(text, size, family, maxWidth, weight);
  return (
    <span aria-label={text} style={{ display: "inline-flex", whiteSpace: "nowrap", fontFamily: family, fontWeight: weight, fontSize: size, lineHeight: 1 }}>
      {[...shown].map((ch, i) => (
        <span key={i} aria-hidden style={{ width: cell(ch, family, weight) * size, textAlign: "center", display: "inline-block" }}>{ch}</span>
      ))}
    </span>
  );
}
