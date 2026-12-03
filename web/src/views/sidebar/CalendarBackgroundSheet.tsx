import type { Store } from "../../core/store";
import { Rules } from "../../core/rules";
import { DisplayStoreProvider, usePref } from "../../state/app";
import { useScheme } from "../appearance";
import { backgroundColor, backgroundName, backgroundOptions } from "../calendarBackground";
import { CalendarEnvProvider } from "../calendar/calendarEnv";
import { MonthView } from "../calendar/MonthView";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";

/** カレンダー背景を、実際のカレンダーを見ながら選ぶ(CalendarBackgroundSheet)。カレンダーは操作できない。下に候補を横スクロールで並べる */
export function CalendarBackgroundSheet({ open, onClose, title, selection, onChange, previewStore, shared = false }: {
  open: boolean; onClose: () => void; title: string; selection: string; onChange: (key: string) => void;
  /** プレビューに出す予定の入れ物。共有カレンダーでは、その共有カレンダーの中身(null なら、自分のカレンダー) */
  previewStore?: Store | null; shared?: boolean;
}) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]} background="var(--system-background)">
      {open && <Background title={title} selection={selection} onChange={onChange} previewStore={previewStore ?? null} shared={shared} />}
    </Sheet>
  );
}

function Background({ title, selection, onChange, previewStore, shared }: { title: string; selection: string; onChange: (k: string) => void; previewStore: Store | null; shared: boolean }) {
  const { close } = useSheet();
  const scheme = useScheme();
  const [startMonday] = usePref("startMonday", false);
  const bg = backgroundColor(selection, scheme);
  const noop = () => {};
  const view = (
    <MonthView anchor={Rules.today()} startMonday={startMonday} summaryOn={false} selectedDate={null} onSelectDay={noop} onSelectEvent={noop}
      onTapEvent={noop} onDropEvent={noop} onSelectPayday={noop} onLongPressDay={noop} />
  );
  return (
    <>
      <NavBar title={title} trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <div style={{ height: 0.5, background: "var(--separator)" }} />
      <div style={{ flex: 1, minHeight: 0, pointerEvents: "none", background: bg }}>
        {/* 共有カレンダーのプレビューは、共有カレンダーの見え方にする(重複の印などを出さない) */}
        <CalendarEnvProvider value={{ background: bg, isStamping: false, isSharedView: shared, scheme }}>
          {previewStore ? <DisplayStoreProvider store={previewStore}>{view}</DisplayStoreProvider> : view}
        </CalendarEnvProvider>
      </div>
      <div style={{ height: 0.5, background: "var(--separator)" }} />
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
          <span>背景色</span>
          <span style={{ fontWeight: 600, color: "var(--accent)" }}>{backgroundName(selection)}</span>
          <span style={{ flex: 1 }} />
          <button type="button" disabled={!selection} onClick={() => onChange("")} style={{ fontSize: 13, color: selection ? "var(--accent)" : "var(--tertiary-label)" }}>標準に戻す</button>
        </div>
        <div style={{ display: "flex", gap: 10, overflowX: "auto", padding: "6px 4px", scrollbarWidth: "none" }}>
          {backgroundOptions.map((o) => (
            <button key={o.key} type="button" aria-label={o.name} onClick={() => onChange(o.key)}
              style={{ width: 54, height: 72, flex: "none", borderRadius: 12, background: backgroundColor(o.key, scheme), border: "1px solid var(--separator)", outline: selection === o.key ? "3px solid var(--accent)" : "none", outlineOffset: 3 }} />
          ))}
        </div>
      </div>
    </>
  );
}
