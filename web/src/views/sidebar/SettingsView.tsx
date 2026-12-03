import { ChevronRight } from "lucide-react";
import { usePref } from "../../state/app";
import { appearanceKey, appearanceTitle, type Appearance } from "../appearance";
import { backgroundName, personalBackgroundKey } from "../calendarBackground";
import { Form, Row, Section, ToggleRow } from "../common/Form";
import { NavStack, useNav } from "../common/NavStack";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { useState } from "react";
import { BarFontSheet } from "./BarFontSheet";
import { CalendarBackgroundSheet } from "./CalendarBackgroundSheet";
import { PageBar } from "./WorkplacePages";

/**
 * 設定(SettingsView.swift)。アカウントを一番上に置き、カレンダー・誕生日と記念日は、それぞれの画面へ。
 * ウィジェット設定とアラーム音は、PWA 版には無い
 */
export function SettingsSheet({ open, onClose, account, anniversaries }: { open: boolean; onClose: () => void; account?: React.ReactNode; anniversaries?: () => React.ReactNode }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      <NavStack>
        <Settings account={account} anniversaries={anniversaries} />
      </NavStack>
    </Sheet>
  );
}

function Settings({ account, anniversaries }: { account?: React.ReactNode; anniversaries?: () => React.ReactNode }) {
  const { close } = useSheet();
  const nav = useNav();
  const [appearance, setAppearance] = usePref<Appearance>(appearanceKey, "light");
  return (
    <>
      <NavBar title="設定" trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <Form>
        {account}
        <Section>
          <Row chevron onClick={() => nav.push(<CalendarSettings />)} last={!anniversaries}>
            <span style={{ flex: 1 }}>カレンダー設定</span>
          </Row>
          {anniversaries && (
            <Row chevron onClick={() => nav.push(anniversaries())} last>
              <span style={{ flex: 1 }}>誕生日・記念日</span>
            </Row>
          )}
        </Section>
        <Section header="表示">
          <Row last>
            <div role="radiogroup" aria-label="外観" style={{ display: "flex", width: "100%", padding: 2, borderRadius: 9, background: "var(--tertiary-system-fill)" }}>
              {(["system", "light", "dark"] as Appearance[]).map((a) => (
                <button key={a} type="button" role="radio" aria-checked={appearance === a} onClick={() => setAppearance(a)}
                  style={{ flex: 1, height: 28, borderRadius: 7, fontSize: 13, fontWeight: appearance === a ? 600 : 400, background: appearance === a ? "var(--segment-thumb)" : "transparent", boxShadow: appearance === a ? "0 3px 8px rgb(0 0 0 / 0.12)" : "none" }}>
                  {appearanceTitle[a]}
                </button>
              ))}
            </div>
          </Row>
        </Section>
      </Form>
    </>
  );
}

/** カレンダー設定。週の始まり・背景・予定バー・予定の重複(ダブルブッキング) */
function CalendarSettings() {
  const [startMonday, setStartMonday] = usePref("startMonday", false);
  const [conflictWarningOn, setConflictWarningOn] = usePref("conflictWarningOn", true);
  const [conflictGapMinutes, setConflictGapMinutes] = usePref("conflictGapMinutes", 0);
  const [eventSecondTapEdits, setEventSecondTapEdits] = usePref("eventSecondTapEdits", false);
  const [calendarBackgroundKey, setCalendarBackgroundKey] = usePref(personalBackgroundKey, "");
  const [showBarFont, setShowBarFont] = useState(false);
  const [showBackground, setShowBackground] = useState(false);
  return (
    <>
      <PageBar title="カレンダー設定" />
      <Form>
        <Section>
          <ToggleRow label="週の始まりを月曜にする" checked={startMonday} onChange={setStartMonday} />
          {/* 共有カレンダーの背景は、それぞれの共有カレンダーの設定で選ぶ(参加者みんなに同じ背景が出る) */}
          <Row onClick={() => setShowBackground(true)}>
            <span style={{ flex: 1 }}>自分のカレンダーの背景</span>
            <span style={{ fontSize: 14, color: "var(--secondary-label)" }}>{backgroundName(calendarBackgroundKey)}</span>
            <ChevronRight size={15} color="var(--tertiary-label)" />
          </Row>
          <Row onClick={() => setShowBarFont(true)} last>
            <span style={{ flex: 1 }}>予定バーの文字と太さ</span>
            <ChevronRight size={15} color="var(--tertiary-label)" />
          </Row>
        </Section>
        <Section header="予定のタップ" footer={eventSecondTapEdits ? "選択中の日の予定をタップすると、その予定の編集画面を開きます。" : "選択中の日の予定をタップすると、その日の予定一覧を開きます。"}>
          <ToggleRow label="2回目のタップで予定を編集" checked={eventSecondTapEdits} onChange={setEventSecondTapEdits} last />
        </Section>
        <Section header="予定の重複(ダブルブッキング)" footer={<span style={{ whiteSpace: "pre-line" }}>{"※終日予定は重複にカウントされません。\n初期設定(0分):予定が1分でも重なる場合"}</span>}>
          <ToggleRow label="予定重複を赤く注意表示" checked={conflictWarningOn} onChange={setConflictWarningOn} last={!conflictWarningOn} />
          {conflictWarningOn && (
            <Row last>
              <span style={{ whiteSpace: "nowrap" }}>予定の間の時間が</span>
              <span style={{ flex: 1 }} />
              {/* 0 のときは空にして、グレーの「0」(プレースホルダー)で入力欄だと分かるようにする */}
              <input inputMode="numeric" placeholder="0" value={conflictGapMinutes === 0 ? "" : String(conflictGapMinutes)}
                onChange={(e) => setConflictGapMinutes(Math.min(Math.max(Number(e.target.value.replace(/\D/g, "").slice(0, 6)) || 0, 0), 1440))}
                style={{ width: 50, textAlign: "right", border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
              <span style={{ whiteSpace: "nowrap" }}>分未満のとき</span>
            </Row>
          )}
        </Section>
      </Form>
      <BarFontSheet open={showBarFont} onClose={() => setShowBarFont(false)} />
      <CalendarBackgroundSheet open={showBackground} onClose={() => setShowBackground(false)} title="自分のカレンダーの背景" selection={calendarBackgroundKey} onChange={setCalendarBackgroundKey} />
    </>
  );
}
