import { useState } from "react";
import { Rules } from "../../core/rules";
import type { AfterMidnightChoice, LateEndChoice } from "../../core/overnightDisplay";
import type { ShiftEvent } from "../../core/shiftEvent";
import { defaultOvernightChoices, groupDayCount, groupRepresentative, ShiftLineImport, type OvernightChoices, type OvernightGroup, type ShiftLine } from "../../core/shiftLineImport";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { BarLookPreview } from "../editor/BarLookPreview";
import { ChoiceRow } from "./ChoiceRow";

function shortDate(ds: string): string {
  const p = Rules.ymd(ds);
  return `${p.month}/${p.day}(${Rules.weekdayLabels(false)[Rules.weekday(ds)]})`;
}

/**
 * 読み取った時間が24時をこえるとき、取り込み方をまとめて確認する(DaySpanSheet)。
 * 種類(日付をまたぐ / 開始が24時以降)ごとに 1 回選ぶ。種類が2つあるときは、1つずつ順に選んで決める
 * makeEvent: 読み取った 1 行から、取り込んだときと同じ予定を作る(バーの見た目を、実際のカレンダーと同じにするため)
 */
export function DaySpanSheet({ open, onClose, groups, choices, onChange, makeEvent }: {
  open: boolean; onClose: () => void; groups: OvernightGroup[]; choices: OvernightChoices; onChange: (c: OvernightChoices) => void; makeEvent: (l: ShiftLine) => ShiftEvent | null;
}) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      <DaySpan groups={groups} choices={choices} onChange={onChange} makeEvent={makeEvent} />
    </Sheet>
  );
}

function DaySpan({ groups, choices, onChange, makeEvent }: { groups: OvernightGroup[]; choices: OvernightChoices; onChange: (c: OvernightChoices) => void; makeEvent: (l: ShiftLine) => ShiftEvent | null }) {
  const { close } = useSheet();
  const [page, setPage] = useState(0);
  const group = groups[page] as OvernightGroup | undefined;

  /** その選び方で取り込んだときの予定(代表の時間と日付で作る) */
  const eventFor = (g: OvernightGroup, id: string): ShiftEvent | null => {
    const p = groupRepresentative(g);
    if (!p || !p.dates[0]) return null;
    const c = defaultOvernightChoices();
    if (g.kind === "lateEnd") c.lateEnd = id as LateEndChoice;
    else c.afterMidnight = id as AfterMidnightChoice;
    return makeEvent(ShiftLineImport.resolved({ date: p.dates[0], start: p.start, end: p.end, off: false }, c));
  };

  const options = (g: OvernightGroup): { id: string; title: string; sub: string }[] => {
    const p = groupRepresentative(g);
    const s = Rules.minutes(p?.start), e = Rules.minutes(p?.end);
    if (!p || s === null || e === null) return [];
    const range = p.start + "〜" + p.end;
    const nextEnd = e >= 1440 ? ShiftLineImport.timeText(e - 1440) : p.end;
    if (g.kind === "lateEnd") {
      return [
        { id: "fit", title: "1日に収める", sub: range + " のまま、その日の予定にします" },
        { id: "cross", title: "日またぎにする", sub: p.start + "〜翌日" + nextEnd + " の、2日にまたがる予定にします" },
      ];
    }
    const nextStart = ShiftLineImport.timeText(Math.max(0, s - 1440));
    return [
      { id: "keep", title: range + " のまま", sub: "その日の予定として、" + p.start + "から" + p.end + "までにします" },
      { id: "cross", title: p.start + "〜" + nextEnd + " の日またぎ", sub: "その日の" + p.start + "に始まり、翌日" + nextEnd + "に終わります" },
      { id: "next", title: nextStart + "〜" + nextEnd + "(翌日の予定)", sub: "日付が翌日になります。翌日の予定として入ります" },
    ];
  };

  const isOn = (g: OvernightGroup, id: string) => (g.kind === "lateEnd" ? choices.lateEnd === id : choices.afterMidnight === id);
  const choose = (g: OvernightGroup, id: string) =>
    onChange(g.kind === "lateEnd" ? { ...choices, lateEnd: id as LateEndChoice } : { ...choices, afterMidnight: id as AfterMidnightChoice });

  return (
    <>
      <NavBar title="日またぎの確認" leading={page > 0 && <BarButton onClick={() => setPage(page - 1)}>戻る</BarButton>}
        trailing={<BarButton bold onClick={() => (page < groups.length - 1 ? setPage(page + 1) : close())}>決定</BarButton>} />
      <Form>
        <Section><Row last><span style={{ fontSize: 13, color: "var(--secondary-label)" }}>日付をまたぐ予定の表記方法を選んでください。</span></Row></Section>
        {group && (
          <Section header={(group.kind === "lateEnd" ? "日付をまたぐ予定" : "開始が24時以降の予定") + `　${groupDayCount(group)}件` + (groups.length > 1 ? `　(${page + 1}/${groups.length})` : "")}>
            {/* 最初の 1 件を、例として見せる(全部の日付は出さない) */}
            {group.patterns[0]?.dates[0] && (
              <Row><span style={{ fontSize: 15, fontWeight: 600 }}>例:{shortDate(group.patterns[0].dates[0])}{group.patterns[0].start}〜{group.patterns[0].end}</span></Row>
            )}
            {options(group).map((o, i, all) => {
              const ev = eventFor(group, o.id);
              return (
                <ChoiceRow key={o.id} title={o.title} sub={o.sub} on={isOn(group, o.id)} onClick={() => choose(group, o.id)} last={i === all.length - 1}
                  leading={ev && <BarLookPreview event={ev} />} />
              );
            })}
          </Section>
        )}
      </Form>
    </>
  );
}
