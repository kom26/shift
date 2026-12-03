import { CircleX, Image as ImageIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AttachmentSession, imageBlob, saveImage } from "../../platform/attachments";
import { Cloud } from "../../sync/attachmentCloud";
import { Spinner } from "../common/Spinner";
import { linkDestination } from "../sidebar/TaskRowView";
import { Row, Section } from "../common/Form";
import { confirmDialog } from "../common/Dialog";

type Kind = "memo" | "image" | "url";
const order: Kind[] = ["memo", "image", "url"];
const kindLabel: Record<Kind, string> = { memo: "メモ", image: "画像", url: "URL" };

/**
 * 編集画面の「+ メモ  + 画像  + URL」のチップと、押すと開く欄(AttachmentFields)。
 * 空のまま別のチップを押す、または欄の外をタップすると、空の欄は閉じる。中身がある欄は開いたまま
 */
export function AttachmentFields({ memo, setMemo, url, setUrl, imageId, setImageId, outsideTap, session, calendarId, reminderChip }: {
  memo: string; setMemo: (v: string) => void;
  url: string; setUrl: (v: string) => void;
  imageId: string | undefined; setImageId: (v: string | undefined) => void;
  /** 親の Form が、タップのたびに増やす数。増えたら「欄の外をタップした」として、空の欄を閉じる */
  outsideTap: number;
  session: AttachmentSession;
  calendarId?: string;
  /** 「+ 通知」のチップを押したとき(null ならチップを出さない) */
  reminderChip: (() => void) | null;
}) {
  const [openKinds, setOpenKinds] = useState<Set<Kind>>(() => {
    const s = new Set<Kind>();
    if (memo) s.add("memo");
    if (imageId) s.add("image");
    if (url) s.add("url");
    return s;
  });
  const [urlEditing, setUrlEditing] = useState(false);
  const [viewer, setViewer] = useState(false);
  const lastTouch = useRef<{ kind: Kind; at: number } | null>(null);
  const memoRef = useRef<HTMLTextAreaElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const has = (k: Kind) => (k === "memo" ? !!memo : k === "image" ? !!imageId : !!url);
  const touch = (k: Kind) => (lastTouch.current = { kind: k, at: Date.now() });

  const closeEmpty = (keeping: Kind | null) => {
    setOpenKinds((s) => new Set([...s].filter((k) => k === keeping || has(k))));
  };

  // 欄の外をタップしたとき。押した直後の欄(画像の選択ボタンなど)は閉じない
  useEffect(() => {
    if (outsideTap === 0) return;
    const t = window.setTimeout(() => {
      const lt = lastTouch.current;
      closeEmpty(lt && Date.now() - lt.at < 500 ? lt.kind : null);
    }, 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outsideTap]);

  const open = (k: Kind) => {
    // チップを押したタップは、フォームの「欄の外をタップした」にも数えられるので、いま開く欄を、押した欄として覚えておく
    touch(k);
    closeEmpty(k);
    setOpenKinds((s) => new Set([...s, k]));
    if (k === "url") setUrlEditing(true);
    window.setTimeout(() => {
      if (k === "memo") memoRef.current?.focus();
      if (k === "url") urlRef.current?.focus();
    }, 50);
  };

  const remove = async (k: Kind) => {
    touch(k);
    if (!(await confirmDialog({ title: `${kindLabel[k]}を削除しますか?`, confirm: "削除", destructive: true }))) return;
    if (k === "image") {
      if (imageId) session.didRemove(imageId);
      setImageId(undefined);
    } else if (k === "url") {
      setUrl("");
      setUrlEditing(true);
    } else setMemo("");
    setOpenKinds((s) => new Set([...s].filter((x) => x !== k)));
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    const id = await saveImage(file, calendarId);
    if (!id) return;
    if (imageId) session.didRemove(imageId);
    session.didAdd(id);
    setImageId(id);
    void Cloud.upload(id);
  };

  const chip = (text: string, onClick: () => void) => (
    <button key={text} type="button" onClick={onClick}
      style={{ fontSize: 14, fontWeight: 600, color: "var(--accent)", padding: "7px 14px", borderRadius: 999, background: "rgb(from var(--accent) r g b / 0.12)" }}>
      {text}
    </button>
  );
  const closed = order.filter((k) => !openKinds.has(k));
  const removeButton = (k: Kind) => (
    <button type="button" aria-label={`${kindLabel[k]}を削除`} onClick={() => void remove(k)} style={{ color: "rgb(from var(--secondary-label) r g b / 0.7)", display: "flex" }}>
      <CircleX size={20} fill="currentColor" color="var(--system-grouped-background)" />
    </button>
  );
  const header = (k: Kind, showRemove: boolean) => (
    <span style={{ display: "flex", alignItems: "center" }}>
      <span style={{ flex: 1 }}>{kindLabel[k]}</span>
      {showRemove && removeButton(k)}
    </span>
  );

  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: closed.length || reminderChip ? "20px 2px 0" : 0 }}>
        {closed.map((k) => chip("+ " + kindLabel[k], () => open(k)))}
        {reminderChip && chip("+ 通知", reminderChip)}
      </div>
      {openKinds.has("memo") && (
        <Section header="メモ">
          <Row last>
            <textarea
              ref={memoRef}
              value={memo}
              placeholder="メモ(任意)"
              rows={2}
              onChange={(e) => setMemo(e.target.value)}
              onBlur={() => { if (!memo && !(lastTouch.current?.kind === "memo" && Date.now() - lastTouch.current.at < 1000)) closeEmpty(null); }}
              onPointerDown={() => touch("memo")}
              style={{ width: "100%", border: "none", outline: "none", background: "transparent", resize: "none", fieldSizing: "content", maxHeight: "6.5em", minHeight: "2.6em", fontSize: 17 } as React.CSSProperties}
            />
          </Row>
        </Section>
      )}
      {openKinds.has("image") && (
        <Section header={header("image", !!imageId)}>
          <Row last>
            {imageId ? (
              <button type="button" aria-label="画像を開く" onClick={() => { touch("image"); setViewer(true); }} style={{ width: 120, height: 120, borderRadius: 10, overflow: "hidden" }}>
                <AttachmentImage imageId={imageId} fill />
              </button>
            ) : (
              <button type="button" onClick={() => { touch("image"); fileRef.current?.click(); }}
                style={{ width: "100%", minHeight: 64, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, color: "var(--accent)", fontSize: 15, fontWeight: 600 }}>
                <ImageIcon size={18} />画像を選ぶ
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          </Row>
        </Section>
      )}
      {openKinds.has("url") && (
        <Section header={header("url", has("url") && !urlEditing)}>
          <Row last>
            {has("url") && !urlEditing ? (
              linkDestination(url) ? (
                <a href={linkDestination(url)!} target="_blank" rel="noopener" style={{ flex: 1, minWidth: 0, color: "var(--accent)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: "none" }}>{url}</a>
              ) : (
                <span style={{ flex: 1, minWidth: 0, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{url}</span>
              )
            ) : (
              <>
                <input
                  ref={urlRef}
                  type="url"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  placeholder="https://"
                  value={url}
                  enterKeyHint="done"
                  onChange={(e) => setUrl(e.target.value)}
                  onFocus={() => setUrlEditing(true)}
                  onBlur={() => {
                    // キーボードを閉じたとき、中身があれば、タップで開けるリンクにする
                    if (url) setUrlEditing(false);
                    else if (!(lastTouch.current?.kind === "url" && Date.now() - lastTouch.current.at < 1000)) closeEmpty(null);
                  }}
                  onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                  onPointerDown={() => touch("url")}
                  style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: 17 }}
                />
                {/* 入れた URL を、まとめて消す */}
                {url && (
                  <button type="button" aria-label="URLを消す" onPointerDown={(e) => e.preventDefault()} onClick={() => { touch("url"); setUrl(""); urlRef.current?.focus(); }}
                    style={{ width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", color: "rgb(from var(--secondary-label) r g b / 0.7)" }}>
                    <CircleX size={18} fill="currentColor" color="var(--secondary-system-grouped-background)" />
                  </button>
                )}
              </>
            )}
          </Row>
        </Section>
      )}
      {viewer && imageId && <AttachmentImageViewer imageId={imageId} onClose={() => setViewer(false)} />}
    </>
  );
}

/** 画像 1 枚の表示(AttachmentImageView)。端末になければ、クラウドから取ってくる */
export function AttachmentImage({ imageId, fill }: { imageId: string; fill?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let url: string | null = null;
    let alive = true;
    const sleep = (s: number) => new Promise((r) => window.setTimeout(r, s * 1000));
    const show = (b: Blob) => {
      url = URL.createObjectURL(b);
      setSrc(url);
    };
    setSrc(null);
    setLoading(true);
    void (async () => {
      const b = await imageBlob(imageId);
      if (!alive) return;
      if (b) return show(b);
      // 付けた人の送信が、まだ終わっていないことがある(予定のほうが先に届く)。少し待って、何度か取り直す
      for (const wait of [0, 2, 5, 10]) {
        if (wait > 0) await sleep(wait);
        if (!alive) return;
        if (await Cloud.download(imageId)) {
          const got = await imageBlob(imageId);
          if (alive && got) show(got);
          break;
        }
      }
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [imageId]);
  if (!src) {
    return (
      <div style={{ width: "100%", height: "100%", background: "var(--secondary-system-fill)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, color: "var(--secondary-label)", textAlign: "center" }}>
        {loading ? <Spinner /> : "画像を読み込めません"}
      </div>
    );
  }
  return <img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: fill ? "cover" : "contain", display: "block" }} />;
}

/** 付けた画像を大きく見る画面。タップか「閉じる」で戻る */
export function AttachmentImageViewer({ imageId, onClose }: { imageId: string; onClose: () => void }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 2000, background: "#000" }}>
      <AttachmentImage imageId={imageId} />
      <button type="button" aria-label="閉じる" onClick={onClose}
        style={{ position: "absolute", top: "calc(var(--safe-top) + 12px)", right: 16, width: 36, height: 36, borderRadius: "50%", background: "rgb(255 255 255 / 0.2)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <X size={18} strokeWidth={3} />
      </button>
    </div>
  );
}

