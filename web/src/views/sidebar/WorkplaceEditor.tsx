import { useState } from "react";
import { BreakRecalc, type RecalcScope } from "../../core/breakRecalc";
import { BreakRuleDrafts, draftFromRule, type BreakRuleDraft } from "../../core/breakRuleDraft";
import type { BreakRule } from "../../core/breakRules";
import { uuid } from "../../core/json";
import { Rules } from "../../core/rules";
import { defaultColors } from "../../core/shiftEvent";
import {
  isDaily as workplaceIsDaily, newPayRate, newWorkplace, normalizedBonus, payRates, sameAmounts, upsertRate, withPayRates,
  WorkplaceSummary, type PayRate, type Workplace,
} from "../../core/workplace";
import { useOwnStore } from "../../state/app";
import { ColorDot } from "../common/icons";
import { actionSheet } from "../common/Dialog";
import { Form, MoneyRow, Row, Section } from "../common/Form";
import { NavStack, useNav } from "../common/NavStack";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";
import { CustomColorButton } from "../editor/ColorRow";
import { BonusPage, BreakPage, PaydayPage, RateEditSheet, WageHistoryPage, type RateEditTarget } from "./WorkplacePages";

/** 職場の追加・編集(WorkplaceEditor.swift)。workplace が null なら新規 */
export function WorkplaceEditorSheet({ open, onClose, workplace }: { open: boolean; onClose: () => void; workplace: Workplace | null }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      <NavStack>
        <WorkplaceEditor key={workplace?.id ?? "new"} workplace={workplace} />
      </NavStack>
    </Sheet>
  );
}

const text = (v: number | undefined) => (v && v > 0 ? String(v) : "");

function WorkplaceEditor({ workplace }: { workplace: Workplace | null }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const nav = useNav();
  const today = Rules.today();

  const [name, setName] = useState(workplace?.name ?? "");
  const [color, setColor] = useState(workplace?.color ?? defaultColors[1]);
  /** 給与の単価。先頭が「最初」、そのあとに改定が日付の昇順 */
  const [rates, setRatesState] = useState<PayRate[]>(() => (workplace ? payRates(workplace) : [newPayRate({ id: "base", from: "", hourlyWage: 0, transport: 0, weekdayBonus: [], holidayBonus: 0 })]));
  const rateAtToday = (list: PayRate[]) => {
    let r = list[0];
    for (const x of list) if (x.from <= today) r = x;
    return r;
  };
  const r0 = rateAtToday(rates);
  // 下の 4 つは「今日の時点」の単価の入力欄
  const [wage, setWage] = useState(text(r0.hourlyWage));
  const [transport, setTransport] = useState(text(r0.transport));
  const [bonus, setBonus] = useState(Array.from({ length: 7 }, (_, i) => text(r0.weekdayBonus[i] ?? 0)));
  const [holidayBonus, setHolidayBonus] = useState(text(r0.holidayBonus));
  const [rules, setRules] = useState<BreakRuleDraft[]>((workplace?.breakRules ?? []).map(draftFromRule));
  const [breakFromNight, setBreakFromNight] = useState(workplace?.breakFromNight ?? true);
  const [closingDay, setClosingDay] = useState(workplace?.closingDay ?? 0);
  const [paydayOn, setPaydayOn] = useState(workplace?.paydayDay !== undefined);
  const [paydayDay, setPaydayDay] = useState(workplace?.paydayDay ?? 25);
  const [paydayOffset, setPaydayOffset] = useState(workplace?.paydayMonthOffset ?? 1);
  const [isDaily, setIsDaily] = useState(workplace ? workplaceIsDaily(workplace) : false);
  const [dailyMonthly, setDailyMonthly] = useState(workplace?.dailyPaidMonthly ?? false);
  /** 保存してある休憩ルール。すでにある職場の休憩は、休憩の画面から戻ったときに保存する */
  const [savedBreak, setSavedBreak] = useState<{ rules: BreakRule[]; night: boolean }>({ rules: workplace?.breakRules ?? [], night: workplace?.breakFromNight ?? true });
  const [pickingRate, setPickingRate] = useState<RateEditTarget | null>(null);

  // 単価の一覧が変わったら、入力欄を、今日の時点の単価にそろえる(履歴の画面で直したあと)
  const setRates = (next: PayRate[]) => {
    setRatesState(next);
    const r = rateAtToday(next);
    setWage(text(r.hourlyWage));
    setTransport(text(r.transport));
    setBonus(Array.from({ length: 7 }, (_, i) => text(r.weekdayBonus[i] ?? 0)));
    setHolidayBonus(text(r.holidayBonus));
  };

  const trimmed = name.trim();
  const affectedCount = workplace ? store.eventCountForWorkplace(workplace.id) : 0;
  const changed = !!workplace && (trimmed !== workplace.name || color !== workplace.color);
  let todayIndex = 0;
  rates.forEach((r, i) => { if (r.from <= today) todayIndex = i; });
  const currentRate = rates[todayIndex];
  /** 入力欄の単価(id・日付は今日の時点のもの) */
  const draftRate: PayRate = { ...currentRate, hourlyWage: Number(wage) || 0, transport: Number(transport) || 0, weekdayBonus: normalizedBonus(bonus.map((b) => Number(b) || 0)), holidayBonus: Number(holidayBonus) || 0 };
  const rateEdited = !sameAmounts(draftRate, currentRate);
  const currentFromLabel = currentRate.from ? WorkplaceSummary.date(currentRate.from) + "から" : "最初から";

  const rateChangeMessage = (pastCount: number) => {
    const a = currentRate, b = draftRate;
    let head: string;
    if (a.hourlyWage !== b.hourlyWage) head = `基本時給を ${WorkplaceSummary.yen(a.hourlyWage)} から ${WorkplaceSummary.yen(b.hourlyWage)} に変えました。`;
    else {
      const items: string[] = [];
      if (a.transport !== b.transport) items.push("交通費");
      if (a.weekdayBonus.join() !== b.weekdayBonus.join() || a.holidayBonus !== b.holidayBonus) items.push("曜日・祝日加給");
      head = items.join("・") + "を変えました。";
    }
    return head + `入力ミスを直すときは、これまでの予定 ${pastCount}件の給与も変わります`;
  };

  /** 先の日付の改定(いちばん近いもの)の文言 */
  const upcomingText = (() => {
    const next = rates.find((r) => r.from > today);
    if (!next) return null;
    let prev = rates[0];
    for (const r of rates) if (r.from < next.from) prev = r;
    if (next.hourlyWage !== prev.hourlyWage) return `${WorkplaceSummary.date(next.from)}から ${WorkplaceSummary.yen(next.hourlyWage)}に変わります`;
    return `${WorkplaceSummary.date(next.from)}から 設定が変わります`;
  })();

  // MARK: 休憩ルール

  const newBreakRules = BreakRuleDrafts.clean(rules);
  const breakPlan = (scope: RecalcScope, list = newBreakRules) =>
    workplace ? BreakRecalc.plan(store.events, workplace.id, savedBreak.rules, list, scope) : { updates: {}, changed: 0, manual: 0 };

  /** 休憩ルールを職場に保存し、選んだ範囲の予定を計算し直す */
  const saveBreak = (scope: RecalcScope, list: BreakRule[], night: boolean) => {
    const w = workplace && store.workplaces.find((x) => x.id === workplace.id);
    if (!w) return;
    // 前のルールで見分けるので、職場を書き換える前に計算しておく
    const plan = breakPlan(scope, list);
    store.updateWorkplaceDetails({ ...w, breakRules: list, breakFromNight: night });
    store.applyBreakRecalc(plan);
    setSavedBreak({ rules: list, night });
  };

  /**
   * 休憩の画面から戻ったとき。すでにある職場なら、休憩をその場で保存する。
   * ルールを変えていて、休憩が変わる予定があれば、どの予定に使うか聞いてから保存する
   */
  const breakPageClosed = async (draft: BreakRuleDraft[], night: boolean) => {
    if (!workplace || isDaily) return;
    const list = BreakRuleDrafts.clean(draft);
    const edited = !BreakRecalc.sameRules(list, savedBreak.rules);
    if (edited && breakPlan({ kind: "all" }, list).changed > 0) {
      const fromToday = breakPlan({ kind: "from", day: today }, list).changed;
      const all = breakPlan({ kind: "all" }, list);
      let message = "休憩を手動で修正していない予定だけ新しいルールが適用されます。";
      if (all.manual > 0) message += `休憩を手動修正した予定(${all.manual}件)は変更されません。`;
      const buttons = [
        ...(fromToday > 0 ? [{ label: `今日以降の予定(${fromToday}件)` }] : []),
        { label: `すべての予定(${all.changed}件)` },
        { label: "これから作る予定だけ" },
        { label: "キャンセル", role: "cancel" as const },
      ];
      const i = await actionSheet({ title: "すでにある予定にも、新しい休憩ルールを使いますか?", message, buttons });
      const chosen = buttons[i]?.label;
      if (chosen?.startsWith("今日以降")) saveBreak({ kind: "from", day: today }, list, night);
      else if (chosen?.startsWith("すべて")) saveBreak({ kind: "all" }, list, night);
      else if (chosen === "これから作る予定だけ") saveBreak({ kind: "none" }, list, night);
      else {
        // 「キャンセル」: 休憩ルールを、保存してあるものに戻す
        setRules(savedBreak.rules.map(draftFromRule));
        setBreakFromNight(savedBreak.night);
      }
    } else if (edited || night !== savedBreak.night) {
      saveBreak({ kind: "none" }, list, night);
    }
  };

  // MARK: 保存

  const built = (id: string, list: PayRate[]): Workplace =>
    withPayRates(newWorkplace({
      id, name: trimmed, color, breakRules: BreakRuleDrafts.clean(rules), breakFromNight, closingDay,
      paydayDay: paydayOn && (!isDaily || dailyMonthly) ? paydayDay : undefined, paydayMonthOffset: paydayOffset,
      payType: isDaily ? "daily" : "hourly", dailyPaidMonthly: isDaily && dailyMonthly,
    }), list);

  const commit = (applyToEvents: boolean, list: PayRate[]) => {
    if (workplace) {
      store.updateWorkplace(workplace.id, trimmed, color, applyToEvents);
      store.updateWorkplaceDetails(built(workplace.id, list));
    } else store.addWorkplace(built(uuid(), list));
    close();
  };

  const finishSave = async (list: PayRate[]) => {
    if (workplace && changed && affectedCount >= 1) {
      const i = await actionSheet({
        title: `タイトルが『${workplace.name}』の予定 ${affectedCount} 件にも変更を反映しますか?`,
        buttons: [{ label: "反映する" }, { label: "この職場だけ変更" }, { label: "キャンセル", role: "cancel" }],
      });
      if (i === 0) commit(true, list);
      else if (i === 1) commit(false, list);
    } else commit(false, list);
  };

  /** 入力欄の単価で、今日の時点の区切りを書き換える */
  const overwritten = () => (rateEdited ? rates.map((r, i) => (i === todayIndex ? draftRate : r)) : rates);

  const save = async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    if (workplace && !isDaily && rateEdited) {
      // 今日の時点の区切りに入る、今日より前の予定があれば、いつからの設定か聞く
      const from = currentRate.from ? currentRate.from : undefined;
      const pastCount = store.eventCountInRange(workplace.id, from, Rules.addDays(today, -1));
      if (pastCount > 0) {
        const i = await actionSheet({
          title: "いつからの設定ですか?", message: rateChangeMessage(pastCount),
          buttons: [{ label: `今日(${WorkplaceSummary.monthDay(today)})から` }, { label: "日付を選ぶ" }, { label: `${currentFromLabel}(入力ミスを直す)` }, { label: "キャンセル", role: "cancel" }],
        });
        if (i === 0) {
          const next = upsertRate({ ...draftRate, id: uuid(), from: today }, rates);
          setRatesState(next);
          void finishSave(next);
        } else if (i === 1) {
          setPickingRate({ rate: { ...draftRate, id: uuid(), from: today }, mode: { kind: "add", autofill: false } });
        } else if (i === 2) void finishSave(overwritten());
        return;
      }
    }
    void finishSave(overwritten());
  };

  return (
    <>
      <NavBar title={workplace ? "職場を編集" : "職場を追加"} leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold disabled={!trimmed} onClick={() => void save()}>保存</BarButton>} />
      <Form>
        <Section>
          <Row last>
            <input value={name} placeholder="職場の名前" onChange={(e) => setName(e.target.value)} style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
          </Row>
        </Section>
        <Section header="色">
          <Row>
            <div style={{ display: "flex", gap: 10, overflowX: "auto", padding: 5, scrollbarWidth: "none" }}>
              {defaultColors.map((c) => (
                <button key={c} type="button" aria-label={c} onClick={() => setColor(c)} style={{ borderRadius: "50%", flex: "none", outline: color === c ? "2px solid var(--label)" : "none", outlineOffset: 3 }}>
                  <ColorDot hex={c} size={24} />
                </button>
              ))}
            </div>
          </Row>
          <Row last><div style={{ width: "100%" }}><CustomColorButton color={color} onChange={setColor} taskLook={false} /></div></Row>
        </Section>
        <Section header="給与" footer={!isDaily ? "交通費は1予定ごとに往復(×2)で計算します" : undefined}>
          <Row last={isDaily && false}>
            <TwoWayPicker title="給与の形態" selection={isDaily} onChange={setIsDaily} first={["時給", false]} second={["日給", true]} width={330} />
          </Row>
          {isDaily ? (
            <Row last><span style={{ fontSize: 12, color: "var(--secondary-label)" }}>日給は予定ごとに入力します</span></Row>
          ) : (
            <>
              <MoneyRow label="基本時給" text={wage} onChange={setWage} />
              <MoneyRow label="交通費(片道)" text={transport} onChange={setTransport} />
              <Row chevron onClick={() => nav.push(<BonusPage bonus={bonus} setBonus={setBonus} holidayBonus={holidayBonus} setHolidayBonus={setHolidayBonus} />)}>
                <div style={{ flex: 1 }}>
                  <div>曜日・祝日加給</div>
                  <div style={{ fontSize: 13, color: "var(--secondary-label)" }}>{WorkplaceSummary.bonus(bonus.map((b) => Number(b) || 0), Number(holidayBonus) || 0)}</div>
                </div>
              </Row>
              <Row chevron last onClick={() => nav.push(<WageHistoryPage rates={rates} setRates={setRates} today={today} />)}>
                <div style={{ flex: 1 }}>
                  <div>給与の履歴</div>
                  {upcomingText && <div style={{ fontSize: 13, color: "var(--secondary-label)" }}>{upcomingText}</div>}
                </div>
                <span style={{ color: "var(--secondary-label)", fontVariantNumeric: "tabular-nums" }}>{rates.length}件</span>
              </Row>
            </>
          )}
        </Section>
        <Section header="勤務と支払い">
          {!isDaily && (
            <Row chevron onClick={() => {
              let draft = rules, night = breakFromNight;
              nav.push(<BreakPage rules={rules} setRules={(r) => { draft = r; setRules(r); }} breakFromNight={breakFromNight}
                setBreakFromNight={(v) => { night = v; setBreakFromNight(v); }} onClose={() => void breakPageClosed(draft, night)} />);
            }}>
              <span style={{ flex: 1 }}>休憩</span>
              <span style={{ color: "var(--secondary-label)" }}>{WorkplaceSummary.breaks(BreakRuleDrafts.clean(rules))}</span>
            </Row>
          )}
          <Row chevron last onClick={() => nav.push(
            <PaydayPage isDaily={isDaily} dailyMonthly={dailyMonthly} setDailyMonthly={setDailyMonthly} closingDay={closingDay} setClosingDay={setClosingDay}
              paydayOn={paydayOn} setPaydayOn={setPaydayOn} paydayDay={paydayDay} setPaydayDay={setPaydayDay} paydayOffset={paydayOffset} setPaydayOffset={setPaydayOffset} />,
          )}>
            <span style={{ flex: 1 }}>給料日</span>
            <span style={{ color: "var(--secondary-label)" }}>{WorkplaceSummary.payday(isDaily, dailyMonthly, closingDay, paydayOn ? paydayDay : undefined, paydayOffset)}</span>
          </Row>
        </Section>
      </Form>
      <RateEditSheet target={pickingRate} existing={rates} onClose={() => setPickingRate(null)}
        onSave={(saved) => {
          const next = upsertRate(saved, rates);
          setRatesState(next);
          // 改定の画面で追加したら、閉じたあとに保存を続ける
          window.setTimeout(() => void finishSave(next), 350);
        }} />
    </>
  );
}
