import { ChevronRight, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { BreakRuleDrafts, newDraft, type BreakRuleDraft } from "../../core/breakRuleDraft";
import type { BreakComparison } from "../../core/breakRules";
import { uuid } from "../../core/json";
import { Rules } from "../../core/rules";
import { insertEarlierRate, newPayRate, sameAmounts, upsertRate, WorkplaceSummary, type PayRate } from "../../core/workplace";
import { confirmDialog } from "../common/Dialog";
import { Form, MenuPickerRow, MoneyRow, Row, Section, SwipeRow, ToggleRow } from "../common/Form";
import { useNav } from "../common/NavStack";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";
import { DateChip } from "../editor/DateTimeChips";
import { LabeledRow } from "../editor/PayBreakdownRows";

// 職場の設定画面から開くサブページ(曜日・祝日加給、休憩、給料日、給与の履歴)と、改定の追加・編集(WorkplacePages.swift)

const dayLabels = ["日", "月", "火", "水", "木", "金", "土"];
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 7);

/** 画面送りの先の見出し(戻るボタンつき) */
export function PageBar({ title, trailing }: { title: string; trailing?: React.ReactNode }) {
  const nav = useNav();
  return (
    <NavBar title={title}
      leading={<button type="button" onClick={nav.pop} style={{ display: "flex", alignItems: "center", color: "var(--accent)", fontSize: 17, minHeight: 44 }}><ChevronRight size={22} style={{ transform: "rotate(180deg)" }} />戻る</button>}
      trailing={trailing} />
  );
}

/** 曜日別の加給を、1 行に 7 マスで入れる(BonusGrid) */
export function BonusGrid({ bonus, onChange }: { bonus: string[]; onChange: (b: string[]) => void }) {
  return (
    <div style={{ display: "flex", gap: 4, padding: "4px 0", width: "100%" }}>
      {bonus.map((b, i) => (
        <label key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <span style={{ fontSize: 13, color: "var(--secondary-label)" }}>{dayLabels[i]}</span>
          <input inputMode="numeric" value={b} placeholder="0" aria-label={`${dayLabels[i]}曜日の加給`}
            onChange={(e) => onChange(bonus.map((x, j) => (j === i ? digits(e.target.value) : x)))}
            style={{ width: "100%", minHeight: 36, textAlign: "center", border: "none", outline: "none", borderRadius: 8, background: "var(--system-gray6)", fontSize: 15, fontVariantNumeric: "tabular-nums" }} />
        </label>
      ))}
    </div>
  );
}

/** 曜日・祝日加給 */
export function BonusPage({ bonus, setBonus, holidayBonus, setHolidayBonus }: { bonus: string[]; setBonus: (b: string[]) => void; holidayBonus: string; setHolidayBonus: (v: string) => void }) {
  const [b, setB] = useState(bonus);
  const [h, setH] = useState(holidayBonus);
  return (
    <>
      <PageBar title="曜日・祝日加給" />
      <Form>
        <Section header="曜日別の加給(円/時)">
          <Row last><BonusGrid bonus={b} onChange={(x) => { setB(x); setBonus(x); }} /></Row>
        </Section>
        <Section header="祝日の加給" footer="祝日は、曜日の加給のかわりにこちらを使います">
          <MoneyRow label="祝日" text={h} onChange={(v) => { setH(v); setHolidayBonus(v); }} unit="円/時" last />
        </Section>
      </Form>
    </>
  );
}

/** 休憩ルールの 1 行(BreakRuleRow) */
function BreakRuleRow({ rule, onChange, onDelete }: { rule: BreakRuleDraft; onChange: (r: BreakRuleDraft) => void; onDelete: () => void }) {
  const input = { border: "none", outline: "none", background: "transparent", fontSize: 17, textAlign: "right" as const };
  return (
    <Row>
      <input inputMode="decimal" value={rule.hours} placeholder="0" style={{ ...input, width: 40 }}
        onChange={(e) => {
          let seenDot = false;
          const cleaned = [...e.target.value].filter((ch) => {
            if (ch === "." && !seenDot) return (seenDot = true);
            return ch >= "0" && ch <= "9";
          }).join("");
          onChange({ ...rule, hours: cleaned.slice(0, 5) });
        }} />
      <span style={{ whiteSpace: "nowrap" }}>時間</span>
      <span style={{ position: "relative", color: "var(--accent)", whiteSpace: "nowrap" }}>
        {rule.comparison === "atLeast" ? "以上" : "を超える"} ⌃⌄
        <select aria-label="条件" value={rule.comparison} onChange={(e) => onChange({ ...rule, comparison: e.target.value as BreakComparison })} style={{ position: "absolute", inset: 0, opacity: 0 }}>
          <option value="atLeast">以上</option>
          <option value="over">を超える</option>
        </select>
      </span>
      <span style={{ flex: 1 }} />
      <input inputMode="numeric" value={rule.minutes} placeholder="0" style={{ ...input, width: 34 }} onChange={(e) => onChange({ ...rule, minutes: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
      <span style={{ whiteSpace: "nowrap" }}>分</span>
      <button type="button" aria-label="削除" onClick={onDelete} style={{ color: "var(--system-red)", padding: 4 }}><Trash2 size={18} /></button>
    </Row>
  );
}

/** 休憩(BreakPage)。戻ったときに onClose を呼ぶ */
export function BreakPage({ rules, setRules, breakFromNight, setBreakFromNight, onClose }: {
  rules: BreakRuleDraft[]; setRules: (r: BreakRuleDraft[]) => void; breakFromNight: boolean; setBreakFromNight: (v: boolean) => void; onClose: () => void;
}) {
  const nav = useNav();
  const [list, setList] = useState(rules);
  const [night, setNight] = useState(breakFromNight);
  const update = (next: BreakRuleDraft[]) => {
    setList(next);
    setRules(next);
  };
  return (
    <>
      <NavBar title="休憩" leading={<button type="button" onClick={() => { nav.pop(); onClose(); }} style={{ display: "flex", alignItems: "center", color: "var(--accent)", fontSize: 17, minHeight: 44 }}><ChevronRight size={22} style={{ transform: "rotate(180deg)" }} />戻る</button>} />
      <Form>
        <Section header="独自の休憩ルール" footer={list.length === 0 ? "設定がなければ法定(6時間超45分、8時間超60分)" : undefined}>
          {list.map((r) => (
            <SwipeRow key={r.id} onDelete={() => update(list.filter((x) => x.id !== r.id))}>
              <BreakRuleRow rule={r} onChange={(x) => update(list.map((y) => (y.id === r.id ? x : y)))} onDelete={() => update(list.filter((x) => x.id !== r.id))} />
            </SwipeRow>
          ))}
          <Row onClick={() => update([...list, newDraft()])} last={!BreakRuleDrafts.hasDuplicateThreshold(list)}>
            <span style={{ color: "var(--accent)" }}>＋ 独自の休憩ルールを追加</span>
          </Row>
          {BreakRuleDrafts.hasDuplicateThreshold(list) && (
            <Row last><span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--system-orange)" }}><TriangleAlert size={14} />時間(しきい値)が同じルールがあります。一番下の行が使われます</span></Row>
          )}
        </Section>
        <Section header="休憩を引く時間帯の既定">
          <MenuPickerRow label="休憩を引く時間帯" value={night} options={[["深夜帯から引く", true], ["深夜帯以外から引く", false]]}
            onChange={(v) => { setNight(v); setBreakFromNight(v); }} last />
        </Section>
      </Form>
    </>
  );
}

const dayOptions: [string, number][] = [["末日", 0], ...Array.from({ length: 31 }, (_, i) => [`${i + 1}日`, i + 1] as [string, number])];

/** 給料日(PaydayPage) */
export function PaydayPage(p: {
  isDaily: boolean; dailyMonthly: boolean; setDailyMonthly: (v: boolean) => void; closingDay: number; setClosingDay: (v: number) => void;
  paydayOn: boolean; setPaydayOn: (v: boolean) => void; paydayDay: number; setPaydayDay: (v: number) => void; paydayOffset: number; setPaydayOffset: (v: number) => void;
}) {
  const [s, setS] = useState({ dailyMonthly: p.dailyMonthly, closingDay: p.closingDay, paydayOn: p.paydayOn, paydayDay: p.paydayDay, paydayOffset: p.paydayOffset });
  const set = <K extends keyof typeof s>(k: K, v: (typeof s)[K], f: (v: (typeof s)[K]) => void) => {
    setS({ ...s, [k]: v });
    f(v);
  };
  /** 締め日・給料日の設定を出すか(時給、または月払いの日給) */
  const usesCycle = !p.isDaily || s.dailyMonthly;
  return (
    <>
      <PageBar title="給料日" />
      <Form>
        <Section footer={usesCycle ? "例: 末日締め・翌月25日払い" : undefined}>
          {p.isDaily && (
            <Row last={!usesCycle}>
              <TwoWayPicker title="支払い" selection={s.dailyMonthly} onChange={(v) => set("dailyMonthly", v, p.setDailyMonthly)} first={["日払い", false]} second={["月払い", true]} width={300} />
            </Row>
          )}
          {usesCycle && (
            <>
              <MenuPickerRow label="締め日" value={s.closingDay} options={dayOptions} onChange={(v) => set("closingDay", v, p.setClosingDay)} />
              <ToggleRow label="給料日を設定する" checked={s.paydayOn} onChange={(v) => set("paydayOn", v, p.setPaydayOn)} last={!s.paydayOn} />
              {s.paydayOn && (
                <>
                  <MenuPickerRow label="支払い月" value={s.paydayOffset} options={[["当月", 0], ["翌月", 1], ["翌々月", 2]]} onChange={(v) => set("paydayOffset", v, p.setPaydayOffset)} />
                  <MenuPickerRow label="給料日" value={s.paydayDay} options={dayOptions} onChange={(v) => set("paydayDay", v, p.setPaydayDay)} last />
                </>
              )}
            </>
          )}
        </Section>
      </Form>
    </>
  );
}

export type RateEditMode = { kind: "add"; autofill: boolean } | { kind: "edit" } | { kind: "earlier"; maxEnd: string };

export interface RateEditTarget {
  rate: PayRate;
  mode: RateEditMode;
}

/** 給与の履歴(WageHistoryPage) */
export function WageHistoryPage({ rates, setRates, today }: { rates: PayRate[]; setRates: (r: PayRate[]) => void; today: string }) {
  const [list, setList] = useState(rates);
  const [editing, setEditing] = useState<RateEditTarget | null>(null);
  const update = (r: PayRate[]) => {
    setList(r);
    setRates(r);
  };
  let todayIndex = 0;
  list.forEach((r, i) => { if (r.from <= today) todayIndex = i; });
  const title = (i: number) => {
    const r = list[i];
    if (r.from) return WorkplaceSummary.date(r.from) + "から";
    if (list.length > 1) return "最初 〜 " + WorkplaceSummary.date(Rules.addDays(list[1].from, -1));
    return "最初から";
  };
  const detail = (r: PayRate) => {
    let first = "時給 " + WorkplaceSummary.yen(r.hourlyWage);
    if (r.transport > 0) first += " ・ 交通費 " + WorkplaceSummary.yen(r.transport);
    const bonus = WorkplaceSummary.bonus(r.weekdayBonus, r.holidayBonus);
    return bonus === "なし" ? first : first + "\n" + bonus;
  };
  /** 「前の時給」の終わりの日として選べる最後の日。次の改定の前日と、昨日のうち早いほう */
  const yesterday = Rules.addDays(today, -1);
  const earliestEnd = list.length > 1 ? [yesterday, Rules.addDays(list[1].from, -1)].sort()[0] : yesterday;
  return (
    <>
      <PageBar title="給与の履歴" />
      <Form>
        <Section footer="予定の給与は、その予定の開始日の設定で計算します。">
          {[...list.keys()].reverse().map((i, k, arr) => (
            <SwipeRow key={list[i].id} enabled={!!list[i].from} onDelete={() => update(list.filter((x) => x.id !== list[i].id))}>
              <Row onClick={() => setEditing({ rate: list[i], mode: { kind: "edit" } })} chevron last={k === arr.length - 1}>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {title(i)}
                    {i === todayIndex ? (
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#fff", background: "var(--accent)", borderRadius: 999, padding: "2px 7px" }}>いま</span>
                    ) : list[i].from > today ? (
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--accent)", background: "rgb(from var(--accent) r g b / 0.14)", borderRadius: 999, padding: "2px 7px" }}>これから</span>
                    ) : null}
                  </span>
                  <span style={{ fontSize: 13, color: "var(--secondary-label)", whiteSpace: "pre-line", fontVariantNumeric: "tabular-nums" }}>{detail(list[i])}</span>
                </div>
              </Row>
            </SwipeRow>
          ))}
        </Section>
        <Section footer="昇給・最低賃金の改定・契約の更新など。過去の日付も、先の日付も入れられます。">
          <Row onClick={() => setEditing({ rate: { ...list[todayIndex], id: uuid(), from: today }, mode: { kind: "add", autofill: true } })} last>
            <span style={{ color: "var(--accent)" }}>＋ 改定を追加</span>
          </Row>
        </Section>
        <Section footer="いちばん古い設定より前の時給を、いつまでだったかと一緒に入れます。">
          <Row onClick={() => setEditing({ rate: { ...list[0], id: uuid(), from: earliestEnd }, mode: { kind: "earlier", maxEnd: earliestEnd } })} last>
            <span style={{ color: "var(--accent)" }}>＋ これより前の時給を入れる</span>
          </Row>
        </Section>
      </Form>
      <RateEditSheet target={editing} existing={list} onClose={() => setEditing(null)}
        onSave={(saved) => {
          if (editing?.mode.kind === "earlier") update(insertEarlier(saved, list));
          else update(upsert(saved, list));
        }} />
    </>
  );
}

const upsert = (r: PayRate, a: PayRate[]) => upsertRate(r, a);
const insertEarlier = (r: PayRate, a: PayRate[]) => insertEarlierRate(r, r.from, a);

/** 改定を追加・編集(RateEditSheet) */
export function RateEditSheet({ target, existing, onSave, onClose }: { target: RateEditTarget | null; existing: PayRate[]; onSave: (r: PayRate) => void; onClose: () => void }) {
  return (
    <Sheet open={target !== null} onClose={onClose} detents={["large"]}>
      {target && <RateEdit key={target.rate.id} target={target} existing={existing} onSave={onSave} />}
    </Sheet>
  );
}

function RateEdit({ target, existing, onSave }: { target: RateEditTarget; existing: PayRate[]; onSave: (r: PayRate) => void }) {
  const { close } = useSheet();
  const text = (v: number) => (v > 0 ? String(v) : "");
  const r0 = target.rate;
  const [prefill, setPrefill] = useState(r0);
  const [date, setDate] = useState(r0.from || Rules.today());
  const [wage, setWage] = useState(text(r0.hourlyWage));
  const [transport, setTransport] = useState(text(r0.transport));
  const [bonus, setBonus] = useState(Array.from({ length: 7 }, (_, i) => text(r0.weekdayBonus[i] ?? 0)));
  const [holidayBonus, setHolidayBonus] = useState(text(r0.holidayBonus));
  const isBase = r0.from === "";
  const fromText = isBase ? "" : date;
  const isEarlier = target.mode.kind === "earlier";
  const autofill = target.mode.kind === "add" && target.mode.autofill;
  const built = (d = fromText): PayRate => newPayRate({ id: r0.id, from: d, hourlyWage: Number(wage) || 0, transport: Number(transport) || 0, weekdayBonus: bonus.map((b) => Number(b) || 0), holidayBonus: Number(holidayBonus) || 0 });
  /** 同じ日付の、別の改定(「前の時給」は日付の範囲を絞っているので、重ならない) */
  const clash = !isBase && !isEarlier ? existing.find((x) => x.id !== r0.id && x.from === fromText) : undefined;
  const title = target.mode.kind === "add" ? "改定を追加" : target.mode.kind === "earlier" ? "前の時給を入れる" : isBase ? "最初の設定" : "改定を編集";

  /** 日付を変えたら、手で直していない限り、その日の時点の設定を入れ直す */
  const changeDate = (d: string) => {
    setDate(d);
    if (!autofill || !sameAmounts(built(d), prefill)) return;
    let r = existing[0] ?? prefill;
    for (const x of existing) if (x.from <= d) r = x;
    setWage(text(r.hourlyWage));
    setTransport(text(r.transport));
    setBonus(Array.from({ length: 7 }, (_, i) => text(r.weekdayBonus[i] ?? 0)));
    setHolidayBonus(text(r.holidayBonus));
    setPrefill(r);
  };

  const finish = () => {
    onSave(built());
    close();
  };

  return (
    <>
      <NavBar title={title} leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold onClick={async () => {
          if (clash && !(await confirmDialog({ title: `${WorkplaceSummary.date(fromText)}の改定は、すでにあります。上書きしますか?`, confirm: "上書きする", destructive: true }))) return;
          finish();
        }}>{target.mode.kind === "edit" ? "保存" : "追加"}</BarButton>} />
      <Form>
        <Section footer={isEarlier ? "この日までの予定を、ここに入れた時給で計算します" : !isBase ? "この日より前の予定は、これまでの設定のまま計算します" : undefined}>
          {isBase ? <LabeledRow label="適用する日" value="最初から" last /> : (
            <Row last>
              <span style={{ flex: 1 }}>{isEarlier ? "いつまで" : "適用する日"}</span>
              <DateChip value={date} onChange={changeDate} max={target.mode.kind === "earlier" ? target.mode.maxEnd : undefined} />
            </Row>
          )}
        </Section>
        <Section header="給与">
          <MoneyRow label="基本時給" text={wage} onChange={setWage} />
          <MoneyRow label="交通費(片道)" text={transport} onChange={setTransport} last />
        </Section>
        <Section header="曜日・祝日加給(円/時)" footer={isEarlier ? "いちばん古い設定を入れてあります。前の時給に直してください。" : autofill ? "選んだ日の時点の設定を入れてあります。変わるところだけ直してください。" : undefined}>
          <Row><BonusGrid bonus={bonus} onChange={setBonus} /></Row>
          <MoneyRow label="祝日の加給" text={holidayBonus} onChange={setHolidayBonus} unit="円/時" last />
        </Section>
      </Form>
    </>
  );
}
