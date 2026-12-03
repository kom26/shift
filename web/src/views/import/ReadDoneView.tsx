import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Rules } from "../../core/rules";
import type { ReadSummary } from "../../core/shiftLineImport";

/** "11月8日(日)" */
function dayText(date: string): string {
  const p = Rules.ymd(date);
  return `${p.month}月${p.day}日(${Rules.weekdayLabels(false)[Rules.weekday(date)]})`;
}

/**
 * 読み取りが終わったことを、チェックマークのアニメーションで知らせる(ReadDoneView)。ボタンを押すと、確認・変更の画面へ進む。
 * 読み取った期間と、勤務・休み・読み取れなかった日の日数を出す(勤務の日数だけだと、少なく見えて不安になるため)
 */
export function ReadDoneView({ summary, onNext }: { summary: ReadSummary; onNext: () => void }) {
  const [ring, setRing] = useState(false);
  const [popped, setPopped] = useState(false);
  useEffect(() => {
    const a = requestAnimationFrame(() => requestAnimationFrame(() => setRing(true)));
    const t = window.setTimeout(() => setPopped(true), 450);
    return () => {
      cancelAnimationFrame(a);
      window.clearTimeout(t);
    };
  }, []);
  const r = 45, c = 2 * Math.PI * r;
  const stat = (title: string, value: number, unit: string, color: string, red = false) => (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 0 }}>
      <span style={{ fontSize: 12, color: red ? "var(--system-red)" : "var(--secondary-label)", whiteSpace: "nowrap" }}>{title}</span>
      <span style={{ color }}>
        <span style={{ fontSize: 22, fontWeight: 700 }}>{value}</span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{unit}</span>
      </span>
    </div>
  );
  const divider = <span style={{ width: 0.5, alignSelf: "stretch", background: "var(--separator)" }} />;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 18, padding: "10px 16px calc(10px + var(--safe-bottom))" }}>
      <span style={{ flex: 1 }} />
      <div style={{ position: "relative", width: 96, height: 96 }}>
        <svg width={96} height={96} viewBox="0 0 96 96" style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}>
          <circle cx={48} cy={48} r={r} fill="none" stroke="rgb(from var(--accent) r g b / 0.15)" strokeWidth={6} />
          <circle cx={48} cy={48} r={r} fill="none" stroke="var(--accent)" strokeWidth={6} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={ring ? 0 : c} style={{ transition: "stroke-dashoffset 550ms ease-out" }} />
        </svg>
        <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)",
          transform: `scale(${popped ? 1 : 0.2})`, opacity: popped ? 1 : 0, transition: "transform 400ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 200ms" }}>
          <Check size={44} strokeWidth={3.5} />
        </span>
      </div>
      <div style={{ fontSize: 18, fontWeight: 700 }}>読み取りが完了しました</div>
      <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "14px 16px", borderRadius: 14, background: "var(--secondary-system-grouped-background)" }}>
        {summary.first && summary.last && (
          <>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, maxWidth: "100%" }}>
              <span style={{ fontSize: 12, color: "var(--secondary-label)" }}>読み取った期間</span>
              <span style={{ fontSize: 20, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>
                {summary.first === summary.last ? dayText(summary.first) : `${dayText(summary.first)}〜${dayText(summary.last)}`}
              </span>
              <span style={{ fontSize: 13, color: "var(--secondary-label)" }}>{summary.days}日間</span>
            </div>
            <span style={{ height: 0.5, alignSelf: "stretch", background: "var(--separator)" }} />
          </>
        )}
        <div style={{ display: "flex", width: "100%" }}>
          {summary.tasks !== null ? stat("開始・締切", summary.tasks, "件", "var(--accent)") : (
            <>
              {stat("勤務", summary.work, "日", "var(--accent)")}
              {divider}
              {stat("休み", summary.off, "日", "var(--label)")}
              {/* 読み取れなかった日は、あるときだけ出す */}
              {summary.missing > 0 && (
                <>
                  {divider}
                  {stat("読み取れなかった日", summary.missing, "日", "var(--system-red)", true)}
                </>
              )}
            </>
          )}
        </div>
        {summary.tasks === null && summary.missing > 0 && (
          <span style={{ fontSize: 12, color: "var(--system-red)", textAlign: "center" }}>読み取れなかった日は、次の画面で時間を入力できます</span>
        )}
      </div>
      <span style={{ flex: 1 }} />
      <button type="button" onClick={onNext}
        style={{ width: "100%", minHeight: 52, borderRadius: 14, background: "var(--accent)", color: "var(--on-accent)", fontSize: 16, fontWeight: 700 }}>
        確認・変更する
      </button>
    </div>
  );
}
