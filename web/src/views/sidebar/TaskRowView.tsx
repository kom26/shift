import { Check, Flag, Link, Camera, Play } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { AttachmentImageViewer } from "../editor/AttachmentFields";
import { Rules } from "../../core/rules";
import { taskRowTime, type TaskRow } from "../../core/taskItem";
import { eventFill } from "../theme";

/** 入力された URL を開ける形にする。http(s) の頭が無ければ付ける。空や、URL にならない文字は null(AttachmentLink) */
export function linkDestination(text: string): string | null {
  const t = text.trim();
  if (!t || t.includes(" ")) return null;
  const full = /^https?:\/\//i.test(t) ? t : "https://" + t;
  try {
    const url = new URL(full);
    return url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

/** 行の右に出す、画像とリンクの印(AttachmentIcons)。カメラを押すと、画像を大きく見る */
export function AttachmentIcons({ imageId, url, onOpenImage }: { imageId?: string; url?: string; onOpenImage?: (id: string) => void }) {
  const dest = url ? linkDestination(url) : null;
  const [viewing, setViewing] = useState(false);
  const icon = (node: React.ReactNode, label: string, onClick: () => void) => (
    // 行のタップ(指を離したときに編集を開く)や長押し・スワイプに、アイコンのタップを渡さない
    <button type="button" aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }}
      onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
      style={{ width: 36, height: 40, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--secondary-label)", flex: "none" }}>
      {node}
    </button>
  );
  return (
    <span style={{ display: "inline-flex" }}>
      {imageId && icon(<Camera size={19} />, "画像を開く", () => (onOpenImage ? onOpenImage(imageId) : setViewing(true)))}
      {dest && icon(<Link size={18} />, "リンクを開く", () => window.open(dest, "_blank", "noopener"))}
      {viewing && imageId && createPortal(
        <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <AttachmentImageViewer imageId={imageId} onClose={() => setViewing(false)} />
        </div>, document.body)}
    </span>
  );
}

/** 開始・締切の種類を表す小さな記号(開始は再生、締切は旗) */
export function TaskKindMark({ isStart, size }: { isStart: boolean; size: number }) {
  const I = isStart ? Play : Flag;
  return <I size={size} fill="currentColor" strokeWidth={isStart ? 0 : 1.5} />;
}

const short = (ds: string) => {
  const p = Rules.ymd(ds);
  return `${p.month}/${p.day}`;
};

/** 予定一覧と管理画面に出す、開始・締切・タスクの 1 行。チェックは右端の角丸の四角で、付けると取消線になる(TaskRowView) */
export function TaskRowView({ row, onToggle }: { row: TaskRow; onToggle: () => void }) {
  const t = row.task;
  const time = taskRowTime(row);
  const label = row.isStart === true ? "開始" : "締切";
  // 色は、項目の色とは関係なく、週表示の線・印と同じ(開始は青系、締切は赤系)
  const kindColor = row.isStart === true ? "var(--task-start)" : "var(--task-due)";
  const kindLabel = (size: number, icon: number) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: kindColor, fontSize: size, fontWeight: 600 }}>
      <TaskKindMark isStart={row.isStart === true} size={icon} />
      {label}
    </span>
  );
  // 名前の下の小さな文字: 期限切れ、または、もう片方の日付
  let sub: { text: string; late: boolean } | null = null;
  if (row.isStart === false && !t.done && t.dueDate && t.dueDate < Rules.today()) sub = { text: "期限切れ", late: true };
  else if (row.isStart === true && t.dueDate) sub = { text: "締切 " + short(t.dueDate) + (t.dueTime ? " " + t.dueTime : ""), late: false };
  else if (row.isStart === false && t.startDate) sub = { text: "開始 " + short(t.startDate) + (t.startTime ? " " + t.startTime : ""), late: false };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", minHeight: 44 }}>
      {row.isStart !== null && (
        <>
          <div style={{ width: 64, flex: "none", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, opacity: t.done ? 0.5 : 1 }}>
            {time ? (
              <>
                <span style={{ fontSize: 16, fontVariantNumeric: "tabular-nums", color: t.done ? "var(--secondary-label)" : "var(--label)" }}>{time}</span>
                {kindLabel(11, 9)}
              </>
            ) : kindLabel(14, 10)}
          </div>
          <span style={{ width: 4, alignSelf: "stretch", borderRadius: 2, background: eventFill(t.color), opacity: t.done ? 0.4 : 1, flex: "none" }} />
        </>
      )}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: 17, textDecoration: t.done ? "line-through" : "none", color: t.done ? "var(--secondary-label)" : "var(--label)" }}>{t.title || "(タイトルなし)"}</span>
        {sub && <span style={{ fontSize: 12, color: sub.late ? "var(--sunday)" : "var(--secondary-label)" }}>{sub.text}</span>}
        {/* メモ(AIで読み取ったタイトルの補足もここに出る)。1 行で */}
        {t.memo && <span style={{ fontSize: 12, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.memo}</span>}
      </div>
      <AttachmentIcons imageId={t.imageId} url={t.url} />
      <button
        type="button" aria-label={t.done ? "完了を外す" : "完了にする"}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
        style={{ padding: 6, flex: "none" }}
      >
        <span style={{ width: 24, height: 24, flex: "none", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", background: t.done ? "var(--accent)" : "transparent", border: `1.6px solid ${t.done ? "var(--accent)" : "rgb(from var(--secondary-label) r g b / 0.6)"}` }}>
          {t.done && <Check size={14} strokeWidth={3.5} color="var(--on-accent)" />}
        </span>
      </button>
    </div>
  );
}
