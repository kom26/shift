import { ChevronRight, Users } from "lucide-react";
import { useState } from "react";
import { Rules } from "../../core/rules";
import { Shared, type SharedEvent } from "../../sync/sharedEvent";
import { useApp, useObserve } from "../../state/app";
import { Row } from "../common/Form";
import { ColorDot } from "../common/icons";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { UserAvatar } from "../common/UserAvatar";
import { EventEditorFlow } from "../editor/editorFlow";
import { SharedColorSheet } from "./CalendarLookViews";

function dateText(ds: string): string {
  if (Rules.parse(ds) === null) return "日付なし";
  const p = Rules.ymd(ds);
  const wd = Rules.weekdayLabels(false)[Rules.weekday(ds)];
  return `${p.year}年${p.month}月${p.day}日(${wd})`;
}

/**
 * 共有カレンダーの予定の詳細(SharedEventDetail)。予定者のアバター、タイトル、時間と、「職場・ラベルカラー」だけ。
 * 色は、この端末の共有カレンダー上だけで変えられる(自分の予定でも、相手の予定でも)
 */
export function SharedEventDetailSheet({ eventId, onClose, onEventSaved }: { eventId: string | null; onClose: () => void; onEventSaved: (date: string | null, calendarId: string | null) => void }) {
  return (
    <Sheet open={eventId !== null} onClose={onClose} detents={["medium", "large"]} background="var(--system-background)">
      {eventId !== null && <Detail eventId={eventId} onEventSaved={onEventSaved} />}
    </Sheet>
  );
}

function Detail({ eventId, onEventSaved }: { eventId: string; onEventSaved: (date: string | null, calendarId: string | null) => void }) {
  const { sharedView } = useApp();
  useObserve(sharedView);
  const { close } = useSheet();
  const [pickingColor, setPickingColor] = useState(false);
  const [editing, setEditing] = useState<SharedEvent | null>(null);
  const e = sharedView.event(eventId);
  const editable = sharedView.isEditable(eventId);
  return (
    <>
      <NavBar leading={<BarButton onClick={close}>閉じる</BarButton>}
        trailing={editable && e ? <BarButton onClick={() => setEditing(e)}>編集</BarButton> : undefined} />
      {e ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          <Content e={e} eventId={eventId} />
          <div style={{ padding: "0 16px" }}>
            <Row last onClick={() => setPickingColor(true)}>
              <span style={{ flex: 1 }}>予定の色・表示</span>
              <ColorDot hex={sharedView.color(e)} size={16} />
              <ChevronRight size={16} strokeWidth={2.5} color="var(--tertiary-label)" />
            </Row>
          </div>
          <SharedColorSheet event={pickingColor ? e : null} onClose={() => setPickingColor(false)} />
        </div>
      ) : (
        // 消された予定
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--secondary-label)" }}>この予定は削除されました</div>
      )}
      <Sheet open={editing !== null} onClose={() => {
        setEditing(null);
        if (sharedView.event(eventId) === null) close();
      }}>
        {editing && <EventEditorFlow start={{ kind: "shared", event: editing, calendarId: sharedView.calendarIdOf(editing.id) ?? "", isNew: false }} onEventSaved={onEventSaved} />}
      </Sheet>
    </>
  );
}

function Content({ e, eventId }: { e: SharedEvent; eventId: string }) {
  const { sharedView } = useApp();
  const owner = sharedView.owner(eventId);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "8px 16px 16px", textAlign: "center" }}>
      {!Shared.isCalendarOwned(e) && owner ? (
        <>
          <UserAvatar uid={owner.uid} name={owner.name} avatar={owner.avatar} size={56} />
          {owner.name && <span style={{ fontSize: 13, color: "var(--secondary-label)" }}>{owner.name}</span>}
        </>
      ) : (
        <Users size={30} color="var(--secondary-label)" fill="var(--secondary-label)" />
      )}
      <div style={{ fontSize: 24, fontWeight: 700 }}>{e.title || "(タイトルなし)"}</div>
      <TimeRow e={e} />
    </div>
  );
}

function TimeRow({ e }: { e: SharedEvent }) {
  if (!e.placed) {
    return (
      <div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>日付なし(未配置)</div>
        <div style={{ fontSize: 13, color: "var(--secondary-label)" }}>{e.allDay ? "終日" : `${e.startTime ?? ""} - ${e.endTime ?? ""}`}</div>
      </div>
    );
  }
  if (e.allDay) {
    return (
      <div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{e.startDate === e.endDate ? dateText(e.startDate) : `${dateText(e.startDate)} 〜 ${dateText(e.endDate)}`}</div>
        <div style={{ fontSize: 13, color: "var(--secondary-label)" }}>終日</div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div>
        <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{dateText(e.startDate)}</div>
        <div style={{ fontSize: 30, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{e.startTime ?? ""}</div>
      </div>
      <ChevronRight size={20} color="var(--tertiary-label)" />
      <div>
        <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{dateText(e.endDate)}</div>
        <div style={{ fontSize: 30, fontVariantNumeric: "tabular-nums" }}>{e.endTime ?? ""}</div>
      </div>
    </div>
  );
}
