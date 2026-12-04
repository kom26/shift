import { useApp, useObserve } from "../state/app";

/** 新しい端末でアカウントのデータを読み込む間、または端末とアカウントのどちらを残すか選ぶ間に、操作を止めて出す画面(RestoringOverlay) */
export function RestoringOverlay() {
  const { sync } = useApp();
  const status = useObserve(sync.status);
  if (!status.restoring && !status.choice) return null;
  const info = status.choice;
  const option = (title: string, detail: string, onClick: () => void) => (
    <button type="button" onClick={onClick}
      style={{ width: "100%", padding: "14px 0", borderRadius: 12, border: "1.5px solid var(--accent)", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
      <span style={{ fontSize: 17, fontWeight: 600, color: "var(--accent)" }}>{title}</span>
      <span style={{ fontSize: 12, color: "var(--secondary-label)" }}>{detail}</span>
    </button>
  );
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2500, background: "var(--system-background)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      {info ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20, width: "100%", maxWidth: 420, textAlign: "center" }}>
          <span style={{ fontSize: 19, fontWeight: 700 }}>どちらのデータを使いますか?</span>
          <span style={{ fontSize: 14, color: "var(--secondary-label)" }}>端末とアカウントの両方に異なるデータがあります。どちらか一方のデータしか保持されません。</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, width: "100%" }}>
            {option("アカウントのデータを使う", `${info.remoteCount} 件(この端末のデータは消えます)`, () => sync.resolve("remote"))}
            {option("この端末のデータを使う", `${info.localCount} 件(アカウントのデータは消えます)`, () => sync.resolve("local"))}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, textAlign: "center" }}>
          <span className="spinner" aria-hidden style={{ width: 36, height: 36, flex: "none", borderRadius: "50%", border: "3px solid var(--system-gray4)", borderTopColor: "var(--secondary-label)", animation: "spin 0.9s linear infinite" }} />
          <span style={{ fontSize: 17, fontWeight: 600 }}>データを引き継いでいます</span>
          <span style={{ fontSize: 13, color: "var(--secondary-label)" }}>予定を読み込んでいます。</span>
        </div>
      )}
    </div>
  );
}
