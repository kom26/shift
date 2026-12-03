import { Rules } from "../../core/rules";
import type { ShiftEvent } from "../../core/shiftEvent";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { BarLookPreview } from "../editor/BarLookPreview";
import { ChoiceRow } from "./ChoiceRow";

/** 読み取った予定と、同じ日・同じ職場(職場がなければ同じラベル)のいまの予定が重なるときの扱い。keep: いまの予定を残す / replace: 読み取った予定に置き換える / both: どちらも残す */
export type DupChoice = "keep" | "replace" | "both";
/** 読み取った表では休みなのに、カレンダーに予定が残っている日の扱い。keep: 残す / remove: 消す(シフトから外れた) */
export type OffChoice = "keep" | "remove";

/** 予定のカレンダーでの見え方(月カレンダーのマス)。タイトルのない予定は「予定」と出す */
function ChoicePreview({ event }: { event: ShiftEvent }) {
  return <BarLookPreview event={event.title ? event : { ...event, title: "予定" }} />;
}

const note = (text: string) => (
  <Section><Row last><span style={{ fontSize: 13, color: "var(--secondary-label)" }}>{text}</span></Row></Section>
);
const header = <span style={{ fontSize: 15, fontWeight: 700, color: "var(--label)" }}>どちらの予定を残しますか?</span>;

/** その日だけの重複の確認(DupChoiceSheet)。いまの予定と読み取った予定を、カレンダーのマスの見え方で並べて選ぶ */
export function DupChoiceSheet({ target, onClose }: { target: { dateText: string; byLabel: boolean; existing: ShiftEvent[]; incoming: ShiftEvent; choice: DupChoice; onChoose: (c: DupChoice) => void } | null; onClose: () => void }) {
  return (
    <Sheet open={target !== null} onClose={onClose} detents={["medium", "large"]}>
      {target && <DupChoiceBody {...target} />}
    </Sheet>
  );
}

function DupChoiceBody({ dateText, byLabel, existing, incoming, choice, onChoose }: { dateText: string; byLabel: boolean; existing: ShiftEvent[]; incoming: ShiftEvent; choice: DupChoice; onChoose: (c: DupChoice) => void }) {
  const { close } = useSheet();
  const sameTime = existing.some((e) => e.allDay === incoming.allDay && e.startTime === incoming.startTime && e.endTime === incoming.endTime);
  return (
    <>
      <NavBar title={dateText + "の重複"} trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <Form>
        {note(byLabel ? "同じ日に同じラベルの予定が既にあります。" : "同じ日に同じ職場の予定が既にあります。")}
        <Section header={header} footer={sameTime && <span style={{ fontSize: 11, fontWeight: 700, color: "var(--system-red)" }}>時間も同じです</span>}>
          <ChoiceRow title="いまの予定" sub="読み取った予定は追加しません" on={choice === "keep"} onClick={() => onChoose("keep")}>
            {existing.map((e) => <ChoicePreview key={e.id} event={e} />)}
          </ChoiceRow>
          <ChoiceRow title="取り込んだ予定" sub="いまの予定を消して、読み取った予定を入れます" on={choice === "replace"} onClick={() => onChoose("replace")}>
            <ChoicePreview event={incoming} />
          </ChoiceRow>
          <ChoiceRow title="どちらの予定も残す" sub="両方とも、カレンダーに入ります" on={choice === "both"} onClick={() => onChoose("both")} last />
        </Section>
      </Form>
    </>
  );
}

/** 休みの日のマス(日付だけで、予定のバーはなく、薄い字で「休み」)。BarLookPreview と同じ幅と枠 */
function OffDayCell({ date }: { date: string }) {
  const colW = Math.floor(window.innerWidth / 7);
  return (
    <div aria-label="休み" style={{ width: colW, paddingBottom: 4, background: "var(--system-background)", boxShadow: "inset 0 0 0 0.5px rgb(from var(--separator) r g b / calc(alpha * 0.5))", display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ height: 15, paddingLeft: 4, fontSize: 10, fontWeight: 500, color: "var(--secondary-label)", display: "flex", alignItems: "center" }}>{Rules.ymd(date).day}</span>
      <span style={{ minHeight: 18, fontSize: 9, color: "var(--tertiary-label)", display: "flex", alignItems: "center", justifyContent: "center" }}>休み</span>
    </div>
  );
}

/** 読み取った表では休みなのに、カレンダーに予定が残っている日の確認(OffChoiceSheet) */
export function OffChoiceSheet({ target, onClose }: { target: { dateText: string; byLabel: boolean; existing: ShiftEvent[]; date: string; choice: OffChoice; onChoose: (c: OffChoice) => void } | null; onClose: () => void }) {
  return (
    <Sheet open={target !== null} onClose={onClose} detents={["medium", "large"]}>
      {target && <OffChoiceBody {...target} />}
    </Sheet>
  );
}

function OffChoiceBody({ dateText, byLabel, existing, date, choice, onChoose }: { dateText: string; byLabel: boolean; existing: ShiftEvent[]; date: string; choice: OffChoice; onChoose: (c: OffChoice) => void }) {
  const { close } = useSheet();
  return (
    <>
      <NavBar title={dateText + "の予定"} trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <Form>
        {note(byLabel
          ? "読み取った表では休みですが、カレンダーには同じラベルの予定が残っています。シフトから外れた可能性があります。"
          : "読み取った表では休みですが、カレンダーには同じ職場の予定が残っています。シフトから外れた可能性があります。")}
        <Section header={header} footer="選ばないままだと、カレンダーの予定はそのまま残ります。">
          <ChoiceRow title="いまの予定" sub="カレンダーの予定を残します" on={choice === "keep"} onClick={() => onChoose("keep")}>
            {existing.map((e) => <ChoicePreview key={e.id} event={e} />)}
          </ChoiceRow>
          <ChoiceRow title="取り込んだ予定" sub="カレンダーの予定を消します" on={choice === "remove"} onClick={() => onChoose("remove")} last>
            <OffDayCell date={date} />
          </ChoiceRow>
        </Section>
      </Form>
    </>
  );
}
