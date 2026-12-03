import { createRoot } from "react-dom/client";

/**
 * 画面の真ん中に出す確認(SwiftUI の .alert)。ボタンが 2 つ以下なら横に、3 つ以上なら縦に並べる
 */
export interface DialogButton {
  label: string;
  role?: "cancel" | "destructive";
  /** 太字にする(既定のボタン) */
  bold?: boolean;
}

export function showDialog(opts: { title: string; message?: string; buttons: DialogButton[] }): Promise<number> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (i: number) => {
      root.unmount();
      host.remove();
      resolve(i);
    };
    const vertical = opts.buttons.length > 2;
    root.render(
      <div style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgb(0 0 0 / 0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div role="alertdialog" aria-label={opts.title}
          style={{ width: 270, borderRadius: 14, overflow: "hidden", background: "rgb(from var(--secondary-system-background) r g b / 0.95)", backdropFilter: "blur(20px)", textAlign: "center" }}>
          <div style={{ padding: "19px 16px 15px" }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>{opts.title}</div>
            {opts.message && <div style={{ fontSize: 13, marginTop: 4, lineHeight: 1.35 }}>{opts.message}</div>}
          </div>
          <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", borderTop: "0.5px solid var(--separator)" }}>
            {opts.buttons.map((b, i) => (
              <button key={i} type="button" onClick={() => done(i)}
                style={{
                  flex: 1, height: 44, fontSize: 17, fontWeight: b.role === "cancel" || b.bold ? 600 : 400,
                  color: b.role === "destructive" ? "var(--system-red)" : "var(--accent)",
                  borderLeft: !vertical && i > 0 ? "0.5px solid var(--separator)" : "none",
                  borderTop: vertical && i > 0 ? "0.5px solid var(--separator)" : "none",
                }}>
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </div>,
    );
  });
}

/** 「キャンセル / 確定」の確認。確定なら true */
export async function confirmDialog(opts: { title: string; message?: string; confirm: string; destructive?: boolean; cancel?: string }): Promise<boolean> {
  const i = await showDialog({
    title: opts.title, message: opts.message,
    buttons: [{ label: opts.cancel ?? "キャンセル", role: "cancel" }, { label: opts.confirm, role: opts.destructive ? "destructive" : undefined }],
  });
  return i === 1;
}

/**
 * 下から出る選択肢(SwiftUI の .confirmationDialog)。選んだボタンの番号を返す。キャンセル・外のタップは -1
 */
export function actionSheet(opts: { title?: string; message?: string; buttons: DialogButton[] }): Promise<number> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (i: number) => {
      root.unmount();
      host.remove();
      resolve(i);
    };
    const actions = opts.buttons.map((b, i) => ({ b, i })).filter((x) => x.b.role !== "cancel");
    const cancel = opts.buttons.findIndex((b) => b.role === "cancel");
    const group: React.CSSProperties = { borderRadius: 14, overflow: "hidden", background: "rgb(from var(--secondary-system-background) r g b / 0.95)", backdropFilter: "blur(20px)" };
    root.render(
      <div onClick={() => done(-1)} style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgb(0 0 0 / 0.3)", display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: "0 8px calc(var(--safe-bottom) + 8px)" }}>
        <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={group}>
            {(opts.title || opts.message) && (
              <div style={{ padding: "14px 16px", textAlign: "center", borderBottom: "0.5px solid var(--separator)" }}>
                {opts.title && <div style={{ fontSize: 13, fontWeight: 600, color: "var(--secondary-label)" }}>{opts.title}</div>}
                {opts.message && <div style={{ fontSize: 13, color: "var(--secondary-label)", marginTop: 4, lineHeight: 1.35 }}>{opts.message}</div>}
              </div>
            )}
            {actions.map(({ b, i }, k) => (
              <button key={i} type="button" onClick={() => done(i)}
                style={{ display: "block", width: "100%", height: 57, fontSize: 20, color: b.role === "destructive" ? "var(--system-red)" : "var(--accent)", borderTop: k > 0 ? "0.5px solid var(--separator)" : "none" }}>
                {b.label}
              </button>
            ))}
          </div>
          {cancel >= 0 && (
            <button type="button" onClick={() => done(cancel)} style={{ ...group, height: 57, fontSize: 20, fontWeight: 600, color: "var(--accent)" }}>
              {opts.buttons[cancel].label}
            </button>
          )}
        </div>
      </div>,
    );
  });
}
