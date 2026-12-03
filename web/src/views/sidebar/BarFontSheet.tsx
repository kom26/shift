import { useEffect, useMemo, useState } from "react";
import { LayoutMath } from "../../core/layoutMath";
import { Rules } from "../../core/rules";
import { newEvent, type ShiftEvent } from "../../core/shiftEvent";
import { Store } from "../../core/store";
import { MemoryDefaults } from "../../platform/defaults";
import { DisplayStoreProvider, useApp, usePref } from "../../state/app";
import { barFontChoices, barFontFamily, barFontKey, barFontLabel, parseBarFont, type BarFontChoice } from "../appFont";
import { BarFontSize } from "../calendar/barFontSize";
import { fitSize } from "../calendar/fixedWidthTime";
import { MonthView } from "../calendar/MonthView";
import { WeekView } from "../calendar/WeekView";
import type { CalendarMode } from "../RootView";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";

/** 予定バーの設定のプレビューに使う、架空の予定(BarSample)。今月の週ごとに、2 種類のひな形を交互に入れる */
const purple = "#7a62d9", green = "#2f9e6a", orange = "#d98a1f", pink = "#d94f7a", blue = "#2f6fed";
type Item = [col: number, span: number, title: string, color: string, time: [string, string] | null];
const even: Item[] = [
  [0, 3, "研修", purple, null], [1, 1, "早番", green, ["9:00", "17:00"]], [3, 1, "歯医者", pink, null], [4, 1, "会議", orange, ["10:00", "18:00"]],
  [5, 1, "ごはん", blue, null], [0, 1, "夜勤", green, ["17:00", "21:00"]], [2, 1, "面談", orange, ["13:00", "18:00"]], [6, 1, "映画", pink, ["15:00", "22:00"]],
];
const odd: Item[] = [
  [0, 1, "早番", green, ["9:00", "17:00"]], [2, 3, "出張", blue, null], [5, 2, "旅行", pink, null], [1, 1, "勉強会", purple, ["19:00", "21:00"]],
  [3, 1, "歯医者", pink, ["9:00", "12:00"]], [5, 1, "会議", orange, ["8:00", "12:00"]],
];

export function barSampleStore(startMonday: boolean, today = Rules.today()): Store {
  const store = new Store(new MemoryDefaults(), "bar-sample");
  const p = Rules.ymd(today);
  Rules.monthGrid(p.year, p.month, startMonday).forEach((days, w) => {
    (w % 2 === 0 ? even : odd).forEach(([col, span, title, color, time], i) => {
      const e: ShiftEvent = { ...newEvent(days[col]), id: `sample-${w}-${i}`, title, color, ownColor: true, endDate: days[Math.min(6, col + span - 1)] };
      if (time) Object.assign(e, { allDay: false, startTime: time[0], endTime: time[1] });
      else Object.assign(e, { allDay: true, barShowsTitle: true });
      store.save(e);
    });
  });
  return store;
}

/**
 * 予定バーのフォント・文字サイズ(タイトルと時間を別々に)・太さを、実際のカレンダーを見ながら調整する(BarFontSheet)。
 * 予定が入っていなくても見た目が分かるよう、はじめは、架空の予定(例)を出す。「自分の予定」にも切り替えられる
 */
export function BarFontSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]} background="var(--system-background)">
      {open && <BarFont />}
    </Sheet>
  );
}

function BarFont() {
  const { close } = useSheet();
  const { store } = useApp();
  const [calendarMode] = usePref<CalendarMode>("mode", "week");
  const [startMonday] = usePref("startMonday", false);
  const [summaryOn] = usePref("summaryOn", false);
  const [monthDelta, setMonthDelta] = usePref(BarFontSize.monthKey, 0);
  const [weekDelta, setWeekDelta] = usePref(BarFontSize.weekKey, 0);
  const [monthTitleDelta, setMonthTitleDelta] = usePref(BarFontSize.monthTitleKey, 0);
  const [weekTitleDelta, setWeekTitleDelta] = usePref(BarFontSize.weekTitleKey, 0);
  const [barFont, setBarFont] = usePref(barFontKey, "zen");
  const [thickness, setThickness] = usePref(BarFontSize.thicknessKey, 0);
  const [scrollOnOverflow, setScrollOnOverflow] = usePref(BarFontSize.scrollKey, false);
  const [target, setTarget] = useState<CalendarMode>(calendarMode);
  const [useSample, setUseSample] = useState(true);
  const sampleStore = useMemo(() => barSampleStore(startMonday), [startMonday]);
  const choice = parseBarFont(barFont);

  const timeDelta = target === "month" ? monthDelta : weekDelta;
  const setTimeDelta = target === "month" ? setMonthDelta : setWeekDelta;
  const titleDelta = target === "month" ? monthTitleDelta : weekTitleDelta;
  const setTitleDelta = target === "month" ? setMonthTitleDelta : setWeekTitleDelta;

  /** 月表示の文字の大きさ(実際のバーと同じ計算)。タイトルと時間の大きいほう */
  const monthFont = Math.max(5, fitSize(Math.floor(window.innerWidth / 7) - 2 - BarFontSize.sidePadding, barFontFamily[choice]) + Math.max(monthDelta, monthTitleDelta));
  /** 文字が入る、いちばん細いバーの太さ */
  const minThickness = Math.min(BarFontSize.thicknessMax - 1, BarFontSize.minBar(monthFont));
  // 文字を大きくして、いまのバーに入らなくなったら、バーも太くする
  useEffect(() => {
    if (thickness > 0 && thickness < minThickness) setThickness(minThickness);
  }, [thickness, minThickness, setThickness]);

  /** カレンダーの高さ。アプリの月・週の表示と同じ決まり(曜日の行 + 5 週 + 月計) */
  const calendarHeight = LayoutMath.monthCalendarHeight(window.innerHeight - 140, 5);
  const label = (v: number) => (v === 0 ? "標準" : (v > 0 ? "+" : "") + v.toFixed(1));
  const today = Rules.today();
  const noop = () => {};
  const pageProps = { anchor: today, startMonday, summaryOn, selectedDate: null, onSelectDay: noop, onSelectEvent: noop, onTapEvent: noop, onDropEvent: noop, onSelectPayday: noop, onLongPressDay: noop };

  const slider = (name: string, value: number, set: (v: number) => void) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
        <span style={{ flex: 1 }}>{name}</span>
        <span style={{ fontWeight: 600, color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>{label(value)}</span>
        <button type="button" disabled={value === 0} onClick={() => set(0)} style={{ fontSize: 13, color: value === 0 ? "var(--tertiary-label)" : "var(--accent)" }}>標準に戻す</button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>小</span>
        <input type="range" min={BarFontSize.range[0]} max={BarFontSize.range[1]} step={0.1} value={value} onChange={(e) => set(Math.round(Number(e.target.value) * 10) / 10)} style={{ flex: 1, accentColor: "var(--accent)" }} />
        <span style={{ fontSize: 15, color: "var(--secondary-label)" }}>大</span>
      </div>
    </div>
  );

  return (
    <>
      <NavBar title="予定バーの文字と太さ" trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 16px", alignItems: "stretch" }}>
          <TwoWayPicker title="表示" selection={target} onChange={setTarget} first={["週", "week"]} second={["月", "month"]} />
          <TwoWayPicker title="プレビュー" selection={useSample} onChange={setUseSample} first={["予定(例)", true]} second={["自分の予定", false]} />
        </div>
        <div style={{ height: 0.5, background: "var(--separator)" }} />
        <div style={{ height: calendarHeight, overflow: "hidden", pointerEvents: "none" }}>
          <DisplayStoreProvider store={useSample ? sampleStore : store}>
            {target === "month" ? <MonthView {...pageProps} /> : <WeekView {...pageProps} />}
          </DisplayStoreProvider>
        </div>
        {/* 設定の部分。スクロールせず、項目を全部出す。カレンダーの下のほうは、この下に隠れる */}
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "14px 16px 12px", display: "flex", flexDirection: "column", gap: 12, background: "var(--system-background)", borderRadius: "18px 18px 0 0", boxShadow: "0 -3px 10px rgb(0 0 0 / 0.18)" }}>
          <div style={{ display: "flex", alignItems: "center", fontSize: 14 }}>
            <span style={{ flex: 1 }}>フォント</span>
            <span style={{ position: "relative", color: "var(--accent)" }}>
              {barFontLabel[choice]} ⌃⌄
              <select aria-label="フォント" value={choice} onChange={(e) => setBarFont(e.target.value as BarFontChoice)} style={{ position: "absolute", inset: 0, opacity: 0 }}>
                {barFontChoices.map((c) => <option key={c} value={c}>{barFontLabel[c]}</option>)}
              </select>
            </span>
          </div>
          {slider("タイトルの文字サイズ", titleDelta, setTitleDelta)}
          {slider("時間の文字サイズ", timeDelta, setTimeDelta)}
          {target === "month" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
                <span style={{ flex: 1 }}>バーの太さ</span>
                <span style={{ fontWeight: 600, color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>{thickness === 0 ? "標準" : `${Math.round(thickness)}px`}</span>
                <button type="button" disabled={thickness === 0} onClick={() => setThickness(0)} style={{ fontSize: 13, color: thickness === 0 ? "var(--tertiary-label)" : "var(--accent)" }}>標準に戻す</button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>細</span>
                <input type="range" min={minThickness} max={BarFontSize.thicknessMax} step={1}
                  value={thickness === 0 ? Math.max(14, minThickness) : Math.max(thickness, minThickness)}
                  onChange={(e) => setThickness(Number(e.target.value))} style={{ flex: 1, accentColor: "var(--accent)" }} />
                <span style={{ fontSize: 15, color: "var(--secondary-label)" }}>太</span>
              </div>
              <span style={{ fontSize: 12, color: "var(--secondary-label)" }}>文字が入る、いちばん細い太さは {minThickness}px です。</span>
              <span style={{ fontSize: 14, marginTop: 2 }}>入りきらない予定</span>
              <TwoWayPicker title="入りきらない予定" selection={scrollOnOverflow} onChange={setScrollOnOverflow} first={["+件数で表示", false]} second={["縦にスクロール", true]} />
              <span style={{ fontSize: 12, color: "var(--secondary-label)" }}>{scrollOnOverflow ? "予定が多い週は、月の表示が縦にスクロールします。" : "入りきらない予定は「+件数」で表示します。"}</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
