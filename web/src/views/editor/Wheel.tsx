import { useEffect, useLayoutEffect, useRef } from "react";
import { haptic } from "../../platform/haptics";

const itemH = 32;
const visible = 5;

/**
 * ドラムロール(.pickerStyle(.wheel))。loop のときは、端でつながってくり返す(LoopingWheel)。
 * 同じ並びを何周分も並べて、真ん中の周から始める。止まったところが端に近ければ、同じ値の真ん中の周へ戻す
 */
export function Wheel({ values, selection, onChange, format, loop = false, align = "center", label, height = 140 }: {
  values: number[]; selection: number; onChange: (v: number) => void; format: (v: number) => string;
  loop?: boolean; align?: "left" | "right" | "center"; label: string; height?: number;
}) {
  const cycles = loop && values.length > 1 ? 21 : 1;
  const n = values.length;
  const ref = useRef<HTMLDivElement>(null);
  const settling = useRef<number | null>(null);
  const lastIndex = useRef<number>(-1);
  const pad = (height - itemH) / 2;

  const center = (v: number) => Math.floor(cycles / 2) * n + Math.max(0, values.indexOf(v));

  // 選んでいる値が外から変わったら、その位置へ動かす(いまの周のまま)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cur = Math.round(el.scrollTop / itemH);
    if (cur >= 0 && cur < n * cycles && values[cur % n] === selection && lastIndex.current !== -1) return;
    const i = center(selection);
    el.scrollTop = i * itemH;
    lastIndex.current = i;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, n, cycles]);

  useEffect(() => () => { if (settling.current) window.clearTimeout(settling.current); }, []);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const i = Math.min(n * cycles - 1, Math.max(0, Math.round(el.scrollTop / itemH)));
    if (i !== lastIndex.current) {
      lastIndex.current = i;
      haptic("selection");
    }
    if (settling.current) window.clearTimeout(settling.current);
    settling.current = window.setTimeout(() => {
      const v = values[i % n];
      // 端から 3 周以内で止まったら、同じ値の真ん中の周へ(続けて回せるように)
      const cycle = Math.floor(i / n);
      if (cycles > 1 && (cycle < 3 || cycle >= cycles - 3)) {
        const c = center(v);
        el.scrollTop = c * itemH;
        lastIndex.current = c;
      }
      if (v !== selection) onChange(v);
    }, 120);
  };

  return (
    // 触っても、時刻の数字入力(隠れた入力欄)からフォーカスを奪わない(奪うと、編集画面がドラムロールを閉じてしまう)
    <div style={{ position: "relative", height, flex: 1, minWidth: 0 }} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
      {/* 真ん中の選択の帯 */}
      <div style={{ position: "absolute", left: 4, right: 4, top: pad, height: itemH, borderRadius: 8, background: "var(--tertiary-system-fill)", pointerEvents: "none" }} />
      <div
        ref={ref}
        role="listbox"
        aria-label={label}
        onScroll={onScroll}
        style={{
          height, overflowY: "scroll", scrollSnapType: "y mandatory", scrollbarWidth: "none", position: "relative",
          maskImage: "linear-gradient(transparent, #000 30%, #000 70%, transparent)",
          WebkitMaskImage: "linear-gradient(transparent, #000 30%, #000 70%, transparent)",
        }}
      >
        <div style={{ height: pad }} />
        {Array.from({ length: n * cycles }, (_, i) => {
          const v = values[i % n];
          return (
            <div
              key={i}
              role="option"
              aria-selected={v === selection}
              onClick={() => ref.current?.scrollTo({ top: i * itemH, behavior: "smooth" })}
              style={{ height: itemH, scrollSnapAlign: "center", display: "flex", alignItems: "center", justifyContent: align === "right" ? "flex-end" : align === "left" ? "flex-start" : "center", padding: "0 14px", fontSize: 21, fontVariantNumeric: "tabular-nums" }}
            >
              {format(v)}
            </div>
          );
        })}
        <div style={{ height: pad }} />
      </div>
    </div>
  );
}

export const wheelVisible = visible;
