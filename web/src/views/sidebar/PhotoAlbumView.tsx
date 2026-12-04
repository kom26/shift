import { Check, ImageOff, ListFilter } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PhotoAlbum, type AlbumFilter, type AlbumPhoto } from "../../core/photoAlbum";
import { Store } from "../../core/store";
import { useApp, useObserve, useOwnStore } from "../../state/app";
import { Popover } from "../common/Popover";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { AttachmentImage } from "../editor/AttachmentFields";

/**
 * 写真の一覧(PhotoAlbumView)。縦長 3:4 のマスを 3 列に、新しい順・月ごとに並べ、マスに日付と予定名を重ねる。
 * 自分のカレンダーでは、右上で職場・ラベル・開始締切ごとに絞り込める。共有カレンダーでは、その中で作った予定の写真だけ
 */
export function PhotoAlbumSheet({ open, shared, onClose, onShowDay }: { open: boolean; shared: boolean; onClose: () => void; onShowDay: (date: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]} background="var(--system-background)">
      <PhotoAlbumBody shared={shared} onShowDay={onShowDay} />
    </Sheet>
  );
}

const sameFilter = (a: AlbumFilter, b: AlbumFilter) => JSON.stringify(a) === JSON.stringify(b);

function PhotoAlbumBody({ shared, onShowDay }: { shared: boolean; onShowDay: (date: string) => void }) {
  const store = useOwnStore();
  const { sharedView } = useApp();
  useObserve(store);
  useObserve(sharedView);
  const { close } = useSheet();
  const [filter, setFilter] = useState<AlbumFilter>({ kind: "all" });
  const [viewing, setViewing] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const all = shared ? PhotoAlbum.shared(Object.values(sharedView.items)) : PhotoAlbum.own(store);
  const photos = PhotoAlbum.filtered(all, shared ? { kind: "all" } : filter);
  const name = shared ? sharedView.calendar?.name ?? "" : "自分のカレンダー";

  // 写真のある職場・ラベルと、開始・締切だけを選べるようにする
  const workplaceIds = new Set(all.map((p) => p.workplaceId).filter((x): x is string => !!x));
  const labelKeys = new Set(all.map((p) => p.labelKey).filter((x): x is string => x !== undefined));
  const workplaces = store.workplaces.filter((w) => workplaceIds.has(w.id));
  const labels = store.labels.filter((l) => labelKeys.has(l.id));
  const hasNoLabel = labelKeys.has(Store.noLabelKey);
  const hasTasks = all.some((p) => p.source === "task");
  const filtering = filter.kind !== "all";

  const option = (text: string, f: AlbumFilter) => (
    <button key={text + JSON.stringify(f)} type="button" onClick={() => { setFilter(f); setMenuOpen(false); }}
      style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "11px 16px", fontSize: 17, textAlign: "left" }}>
      <span style={{ width: 18, display: "flex", flex: "none" }}>{sameFilter(filter, f) && <Check size={18} />}</span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{text}</span>
    </button>
  );
  const group = (title: string | null, children: ReactNode) => (
    <div style={{ borderTop: "6px solid rgb(from var(--separator) r g b / 0.25)" }}>
      {title && <div style={{ padding: "8px 16px 2px", fontSize: 13, color: "var(--secondary-label)" }}>{title}</div>}
      {children}
    </div>
  );

  return (
    <>
      <NavBar leading={<BarButton onClick={close}>閉じる</BarButton>}
        title={
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
            <span style={{ fontSize: 17, fontWeight: 600 }}>写真</span>
            <span style={{ fontSize: 11, fontWeight: 400, color: "var(--secondary-label)" }}>{name} · {photos.length}枚</span>
          </div>
        }
        trailing={!shared && (
          <button ref={filterButton} type="button" aria-label="写真の絞り込み" onClick={() => setMenuOpen(true)}
            style={{ minWidth: 36, minHeight: 36, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ width: 22, height: 22, flex: "none", borderRadius: "50%", border: `1.6px solid ${filtering ? "var(--accent)" : "var(--label)"}`, background: filtering ? "var(--accent)" : "transparent", color: filtering ? "var(--on-accent)" : "var(--label)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <ListFilter size={13} />
            </span>
          </button>
        )} />
      <Popover open={menuOpen} anchor={filterButton.current} onClose={() => setMenuOpen(false)} width={250}>
        <div style={{ maxHeight: "60vh", overflowY: "auto" }}>
          {option("すべて", { kind: "all" })}
          {workplaces.length > 0 && group("勤務予定", workplaces.map((w) => option(w.name, { kind: "workplace", id: w.id })))}
          {(labels.length > 0 || hasNoLabel) && group("通常予定", (
            <>
              {labels.map((l) => option(l.name, { kind: "label", key: l.id }))}
              {hasNoLabel && option("ラベルなし", { kind: "label", key: Store.noLabelKey })}
            </>
          ))}
          {hasTasks && group(null, option("開始・締切", { kind: "tasks" }))}
        </div>
      </Popover>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: "calc(24px + env(safe-area-inset-bottom))" }}>
        {photos.length === 0 ? (
          <EmptyView filtered={all.length > 0} />
        ) : (
          PhotoAlbum.sections(photos).map((section) => (
            <div key={section.id}>
              <div style={{ fontSize: 15, fontWeight: 700, padding: "14px 14px 8px" }}>{section.title}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 2 }}>
                {section.photos.map((p) => (
                  <button key={p.id} type="button" onClick={() => setViewing(p.id)} aria-label={`${p.date ? PhotoAlbum.longDate(p.date) : "日付未定"} ${p.title}の写真`}
                    style={{ position: "relative", aspectRatio: "3 / 4", overflow: "hidden", background: "var(--secondary-system-fill)", display: "block", padding: 0 }}>
                    <AttachmentImage imageId={p.imageId} fill />
                    <span style={{ position: "absolute", left: 0, right: 0, top: 0, height: 44, background: "linear-gradient(rgb(0 0 0 / 0.42), transparent)", pointerEvents: "none" }} />
                    <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 40, background: "linear-gradient(transparent, rgb(0 0 0 / 0.42))", pointerEvents: "none" }} />
                    <span style={{ position: "absolute", left: 7, top: 6, fontSize: 12, fontWeight: 700, color: "#fff" }}>{p.date ? PhotoAlbum.shortDate(p.date) : "日付未定"}</span>
                    <span style={{ position: "absolute", left: 7, right: 7, bottom: 6, fontSize: 11, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textAlign: "left" }}>
                      {p.title || "(予定名なし)"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
      {viewing !== null && createPortal(
        <PhotoViewer photos={photos} startId={viewing} onClose={() => setViewing(null)}
          onShowDay={(date) => { setViewing(null); close(); onShowDay(date); }} />,
        document.body,
      )}
    </>
  );
}

function EmptyView({ filtered }: { filtered: boolean }) {
  return (
    <div style={{ paddingTop: 120, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center", padding: "120px 32px 0" }}>
      <ImageOff size={44} color="var(--secondary-label)" />
      <div style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>{filtered ? "この絞り込みの写真はありません" : "まだ写真がありません"}</div>
      <div style={{ fontSize: 15, color: "var(--secondary-label)" }}>{filtered ? "右上の絞り込みを「すべて」に戻すと、ほかの写真が出ます" : "予定に写真を付けると、ここに並びます"}</div>
    </div>
  );
}

/** 写真を 1 枚ずつ大きく見る(PhotoViewer)。左右にめくって前後の写真へ。「予定を見る」で、その日の予定一覧を開く */
function PhotoViewer({ photos, startId, onClose, onShowDay }: { photos: AlbumPhoto[]; startId: string; onClose: () => void; onShowDay: (date: string) => void }) {
  const [current, setCurrent] = useState(startId);
  const index = Math.max(0, photos.findIndex((p) => p.id === current));
  const p = photos[index] as AlbumPhoto | undefined;
  const pager = useRef<HTMLDivElement>(null);
  // めくった位置から、見ている写真を決める
  const onScroll = () => {
    const el = pager.current;
    if (!el) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    const next = photos[i];
    if (next && next.id !== current) setCurrent(next.id);
  };
  return (
    <div role="dialog" aria-modal style={{ position: "fixed", inset: 0, zIndex: 2000, background: "#000", color: "#fff", display: "flex", flexDirection: "column", paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}>
      <div style={{ display: "flex", alignItems: "center", minHeight: 44, padding: "0 16px", gap: 4 }}>
        <button type="button" onClick={onClose} style={{ width: 72, textAlign: "left", fontSize: 16, color: "#fff" }}>閉じる</button>
        <span style={{ flex: 1, textAlign: "center", fontSize: 15, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p?.date ? PhotoAlbum.longDate(p.date) : "日付未定"}</span>
        <span style={{ width: 72, textAlign: "right", fontSize: 12, color: "rgb(255 255 255 / 0.7)" }}>{index + 1} / {photos.length}</span>
      </div>
      <div ref={(el) => {
        pager.current = el;
        // 開いた写真から始める
        if (el && el.dataset.started !== "1") {
          el.dataset.started = "1";
          el.scrollLeft = index * el.clientWidth;
        }
      }} onScroll={onScroll}
        style={{ flex: 1, minHeight: 0, display: "flex", overflowX: "auto", overflowY: "hidden", scrollSnapType: "x mandatory", scrollbarWidth: "none" }}>
        {photos.map((photo) => (
          <div key={photo.id} style={{ flex: "0 0 100%", height: "100%", scrollSnapAlign: "center", scrollSnapStop: "always" }}>
            <AttachmentImage imageId={photo.imageId} />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px 20px" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p ? p.title || "(予定名なし)" : ""}</div>
          <div style={{ fontSize: 12, color: "rgb(255 255 255 / 0.7)" }}>{p?.source === "task" ? "開始・締切" : "予定"}</div>
        </div>
        {p?.date && (
          <button type="button" onClick={() => onShowDay(p.date!)}
            style={{ fontSize: 13, fontWeight: 700, color: "#fff", padding: "0 14px", minHeight: 36, borderRadius: 999, background: "rgb(255 255 255 / 0.18)" }}>
            予定を見る
          </button>
        )}
      </div>
    </div>
  );
}
