import { CircleArrowDown } from "lucide-react";
import { useObserve } from "../state/app";
import type { UpdateChecker } from "../sync/updateChecker";

/** 更新のお知らせ(UpdateNoticeOverlay)。ゆるいときは閉じられるカード、強制のときは閉じられない全画面 */
export function UpdateNoticeOverlay({ checker }: { checker: UpdateChecker }) {
  useObserve(checker);
  const icon = (size: number) => <CircleArrowDown size={size} color="var(--on-accent)" fill="var(--accent)" strokeWidth={1.6} />;
  if (checker.showsForce) {
    return (
      <div role="alertdialog" data-update-notice aria-modal style={{ position: "fixed", inset: 0, zIndex: 5000, background: "var(--system-background)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: "0 36px", textAlign: "center" }}>
        <div style={{ paddingBottom: 14 }}>{icon(52)}</div>
        <div style={{ fontSize: 20, fontWeight: 700 }}>アップデートが必要です</div>
        <div style={{ fontSize: 14, color: "var(--secondary-label)" }}>このバージョンはもう使えません。「更新する」を押して、最新のバージョンに更新してください。</div>
        <button type="button" onClick={() => checker.update()}
          style={{ marginTop: 16, width: 220, height: 50, borderRadius: 14, background: "var(--accent)", color: "var(--on-accent)", fontSize: 17, fontWeight: 700 }}>
          更新する
        </button>
      </div>
    );
  }
  if (!checker.showsSoft) return null;
  return (
    <div role="alertdialog" data-update-notice aria-modal style={{ position: "fixed", inset: 0, zIndex: 5000, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 30px", background: "rgb(0 0 0 / 0.35)" }}>
      <div style={{ width: "100%", maxWidth: 320, padding: 20, borderRadius: 18, background: "var(--system-background)", boxShadow: "0 6px 16px rgb(0 0 0 / 0.25)", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
        <div style={{ paddingBottom: 4 }}>{icon(34)}</div>
        <div style={{ fontSize: 17, fontWeight: 700 }}>新しいバージョンがあります</div>
        <div style={{ fontSize: 13, color: "var(--secondary-label)" }}>更新すると、新しい機能や修正が使えます。「更新する」を押すと、読み込み直して新しいバージョンになります。</div>
        <button type="button" onClick={() => checker.update()}
          style={{ marginTop: 10, width: "100%", minHeight: 46, borderRadius: 12, background: "var(--accent)", color: "var(--on-accent)", fontSize: 16, fontWeight: 700 }}>
          更新する
        </button>
        <button type="button" onClick={() => checker.dismiss()} style={{ minHeight: 40, fontSize: 15, color: "var(--accent)" }}>あとで</button>
      </div>
    </div>
  );
}
