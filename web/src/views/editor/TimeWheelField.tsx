import { useRef, useState } from "react";
import { pad2 } from "../../core/json";
import { haptic } from "../../platform/haptics";
import { Wheel } from "./Wheel";

const digitsOf = (t: string) => t.replace(/\D/g, "");

/**
 * 時刻(または「何時間何分前」)のチップ(TimeWheelField)。チップをタップすると、予定の編集と同じく、ドラムロールが開いて数字キーボードでも打てる
 * (4 桁そろうと決まり、4 桁のあとの打鍵は次の打ち始め)。もう一度タップするか、キーボードを閉じると、ドラムロールも閉じる。
 * 分は 1 分ずつ。時と分のドラムロールは、端でつながってくり返す(23 の次が 0、59 の次が 0)
 */
export function TimeWheelField({ label, minutes, onChange, isDuration = false, maxHour = 23 }: {
  label: string; minutes: number; onChange: (m: number) => void;
  /** true なら「◯時間◯◯分 前」、false なら「HH:MM」 */
  isDuration?: boolean; maxHour?: number;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const h = Math.floor(minutes / 60), m = minutes % 60;

  const setTime = (hh: number, mm: number) => {
    const v = Math.min(Math.max(hh, 0), maxHour) * 60 + Math.min(Math.max(mm, 0), 59);
    onChange(v);
    if (open) setTyped(pad2(Math.floor(v / 60)) + pad2(v % 60));
  };

  const close = () => {
    setOpen(false);
    setTyped("");
    input.current?.blur();
  };

  const toggle = () => {
    if (open) return close();
    setTyped(pad2(h) + pad2(m));
    setOpen(true);
    window.setTimeout(() => input.current?.focus(), 30);
  };

  const onTyped = (raw: string) => {
    let digits = digitsOf(raw);
    if (digits.length > 4) digits = digits.slice(4, 8);
    if (!digits) {
      setTime(0, 0);
      setTyped("");
    } else if (digits.length === 4) {
      const v = Number(digits), hh = Math.floor(v / 100), mm = v % 100;
      if (hh <= maxHour && mm <= 59) {
        setTime(hh, mm);
        setTyped(digits);
      } else {
        haptic("error");
        setTyped(pad2(h) + pad2(m));
      }
    } else setTyped(digits);
  };

  // チップの表示。数字キーボードで打っている途中なら、打った数字を時刻の形で見せる
  const partial = open && typed.length > 0 && typed.length < 4;
  const chipText = !isDuration
    ? partial ? (typed.length <= 2 ? typed : typed.slice(0, 2) + ":" + typed.slice(2)) : `${pad2(h)}:${pad2(m)}`
    : partial ? (typed.length <= 2 ? typed + "時間" : typed.slice(0, 2) + "時間" + typed.slice(2) + "分") : `${h}時間${pad2(m)}分`;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 44, padding: "6px 16px", fontSize: 17 }}>
        <span>{label}</span>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={toggle} aria-label={`${label} ${chipText}。タップで数字を入力`}
          style={{ fontSize: 17, fontVariantNumeric: "tabular-nums", padding: "6px 12px", borderRadius: 8,
            color: open ? "var(--accent)" : "var(--label)", background: open ? "rgb(from var(--accent) r g b / 0.14)" : "var(--tertiary-system-fill)" }}>
          {chipText}
        </button>
        {isDuration && <span style={{ color: "var(--secondary-label)" }}>前</span>}
        <input ref={input} inputMode="numeric" value={typed} onChange={(e) => onTyped(e.target.value)}
          onBlur={() => { if (open) window.setTimeout(() => { if (document.activeElement !== input.current) close(); }, 0); }}
          aria-hidden tabIndex={-1} style={{ position: "fixed", left: -100, bottom: 0, width: 1, height: 1, opacity: 0.02 }} />
      </div>
      {open && (
        <div style={{ display: "flex", alignItems: "center", height: 150, padding: "0 16px" }}
          // ドラムロールを回しても、キーボードの入力が切れないように(フォーカスを奪わない)
          onPointerDown={(e) => e.preventDefault()}>
          <Wheel label="時" values={Array.from({ length: maxHour + 1 }, (_, i) => i)} selection={h} loop height={150}
            format={(v) => (isDuration ? String(v) : pad2(v))} onChange={(v) => setTime(v, m)} />
          {isDuration
            ? <span style={{ fontSize: 14, color: "var(--secondary-label)" }}>時間</span>
            : <span style={{ fontSize: 22, fontWeight: 700 }}>:</span>}
          <Wheel label="分" values={Array.from({ length: 60 }, (_, i) => i)} selection={m} loop height={150}
            format={pad2} onChange={(v) => setTime(h, v)} />
          {isDuration && <span style={{ fontSize: 14, color: "var(--secondary-label)" }}>分前</span>}
        </div>
      )}
    </>
  );
}
