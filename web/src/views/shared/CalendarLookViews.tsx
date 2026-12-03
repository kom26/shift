import { Check, Gift, Link2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dateText } from "../../core/anniversary";
import { newEvent, type ShiftEvent } from "../../core/shiftEvent";
import { Overnight, type AfterMidnightChoice, type LateEndChoice, type OvernightDisplay } from "../../core/overnightDisplay";
import { Rules } from "../../core/rules";
import type { CalendarMember, SharedCalendar } from "../../sync/calendarService";
import { SharedAnniv, type SharedAnniversary } from "../../sync/sharedAnniversary";
import { Shared, type SharedColorGroup, type SharedEvent } from "../../sync/sharedEvent";
import { useApp, useObserve, useOwnStore } from "../../state/app";
import { useBarSizes, EventBar } from "../calendar/EventBar";
import { showDialog } from "../common/Dialog";
import { Form, Row, Section, SwipeRow } from "../common/Form";
import { AnniversaryIcon, ColorDot } from "../common/icons";
import { useNav } from "../common/NavStack";
import { Popover } from "../common/Popover";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";
import { UserAvatar } from "../common/UserAvatar";
import { BarLookPreview } from "../editor/BarLookPreview";
import { ColorRow } from "../editor/ColorRow";
import { AnniversaryEditorSheet } from "../sidebar/AnniversaryViews";
import { CalendarIconView } from "./calendarIcons";

const secondary = { color: "var(--secondary-label)" } as const;
const Back = () => {
  const nav = useNav();
  return <BarButton onClick={nav.pop}>戻る</BarButton>;
};

// MARK: 24時をこえる予定の見え方(OvernightLookView.swift)

const lateName = (c: LateEndChoice | undefined) => (c === undefined ? "予定作成者の表示のまま" : c === "fit" ? "その日に収める" : "日またぎ");
const afterName = (c: AfterMidnightChoice | undefined) =>
  c === undefined ? "予定作成者の表示のまま" : c === "keep" ? "24:00〜30:00" : c === "cross" ? "日またぎ" : "翌日の予定";

/** 共有カレンダーの設定の「自分だけの見え方」。extra: 段の下に足す行(参加者ごとの色) */
export function OvernightLookSection({ value, onChange, extra }: { value: OvernightDisplay; onChange: (v: OvernightDisplay) => void; extra?: React.ReactNode }) {
  const nav = useNav();
  return (
    <Section header="自分だけの見え方" footer="この共有カレンダーを、あなたが見るときの表示だけが変わります。ほかの人の画面や、予定の中身は変わりません。">
      <Row chevron onClick={() => nav.push(<OvernightLookView kind="lateEnd" value={value} onChange={onChange} />)}>
        <span style={{ flex: 1 }}>日付をまたぐ予定</span><span style={secondary}>{lateName(value.lateEnd)}</span>
      </Row>
      <Row chevron onClick={() => nav.push(<OvernightLookView kind="afterMidnight" value={value} onChange={onChange} />)} last={!extra}>
        <span style={{ flex: 1 }}>開始が24時以降の予定</span><span style={secondary}>{afterName(value.afterMidnight)}</span>
      </Row>
      {extra}
    </Section>
  );
}

function sampleBase(start: string, end: string): ShiftEvent {
  return { ...newEvent(Rules.today()), allDay: false, startTime: start, endTime: end, color: "#7a62d9" };
}

/** 選ぶ画面。選んだらすぐ反映する */
function OvernightLookView({ kind, value: initial, onChange }: { kind: "lateEnd" | "afterMidnight"; value: OvernightDisplay; onChange: (v: OvernightDisplay) => void }) {
  const [value, setValue] = useState(initial);
  const pick = (v: OvernightDisplay) => {
    setValue(v);
    onChange(v);
  };
  const mine = "予定を作った人が選んだ表示で出します";
  type Option = { id: string; title: string; sub: string; event: ShiftEvent | null; on: boolean; pick: () => void };
  const late = (c: LateEndChoice | undefined): Partial<OvernightDisplay> => ({ lateEnd: c });
  const after = (c: AfterMidnightChoice | undefined): Partial<OvernightDisplay> => ({ afterMidnight: c });
  const set = (p: Partial<OvernightDisplay>) => {
    const next: OvernightDisplay = { ...value, ...p };
    if (next.lateEnd === undefined) delete next.lateEnd;
    if (next.afterMidnight === undefined) delete next.afterMidnight;
    pick(next);
  };
  const options: Option[] = kind === "lateEnd"
    ? [
      { id: "none", title: "予定作成者の表示のまま", sub: mine, event: null, on: value.lateEnd === undefined, pick: () => set(late(undefined)) },
      { id: "fit", title: "その日に収める", sub: "22:00〜30:00 のまま、始まった日の予定として出します", event: Overnight.apply({ lateEnd: "fit" }, sampleBase("22:00", "30:00")), on: value.lateEnd === "fit", pick: () => set(late("fit")) },
      { id: "cross", title: "日またぎにする", sub: "22:00〜翌日06:00 の、2日にまたがる予定として出します", event: Overnight.apply({ lateEnd: "cross" }, sampleBase("22:00", "30:00")), on: value.lateEnd === "cross", pick: () => set(late("cross")) },
    ]
    : [
      { id: "none", title: "予定作成者の表示のまま", sub: mine, event: null, on: value.afterMidnight === undefined, pick: () => set(after(undefined)) },
      { id: "keep", title: "24:00〜30:00 のまま", sub: "始まった日の予定として、24:00から30:00までで出します", event: Overnight.apply({ afterMidnight: "keep" }, sampleBase("24:00", "30:00")), on: value.afterMidnight === "keep", pick: () => set(after("keep")) },
      { id: "cross", title: "24:00〜06:00 の日またぎ", sub: "始まった日の24:00から、翌日06:00までの予定として出します", event: Overnight.apply({ afterMidnight: "cross" }, sampleBase("24:00", "30:00")), on: value.afterMidnight === "cross", pick: () => set(after("cross")) },
      { id: "next", title: "00:00〜06:00(翌日の予定)", sub: "翌日の予定として出します", event: Overnight.apply({ afterMidnight: "next" }, sampleBase("24:00", "30:00")), on: value.afterMidnight === "next", pick: () => set(after("next")) },
    ];
  const colW = Math.floor(window.innerWidth / 7);
  return (
    <>
      <NavBar title={kind === "lateEnd" ? "日付をまたぐ予定" : "開始が24時以降の予定"} leading={<Back />} />
      <Form>
        <Section header={kind === "lateEnd" ? "例:3日 22:00〜30:00、3日 22:00〜4日 06:00" : "例:3日 24:00〜30:00"}
          footer={kind === "afterMidnight" ? "翌日の00:00からで入っている予定は、ふつうの予定と見分けがつかないため、そのまま出します。" : undefined}>
          {options.map((o, i) => (
            <Row key={o.id} onClick={o.pick} last={i === options.length - 1} style={{ gap: 12 }}>
              <div style={{ width: colW * 2, flex: "none" }}>
                {o.event ? <BarLookPreview event={o.event} /> : (
                  <div style={{ width: colW * 2, height: 37, borderRadius: 4, background: "var(--secondary-system-background)", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", ...secondary }}>作成者のまま</div>
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{o.title}</div>
                <div style={{ fontSize: 11, ...secondary }}>{o.sub}</div>
              </div>
              <Check size={20} strokeWidth={2.5} color="var(--accent)" style={{ opacity: o.on ? 1 : 0, flex: "none" }} />
            </Row>
          ))}
        </Section>
      </Form>
    </>
  );
}

// MARK: 参加者ごとの色(MemberColorsView.swift)

function Dots({ groups }: { groups: SharedColorGroup[] }) {
  const { sharedView } = useApp();
  // 予定ごとに色が混ざっている種類は、混ざっている色をすべて出す
  const colors = groups.flatMap((g) => sharedView.shownColors(g)).slice(0, 5);
  return <span style={{ display: "inline-flex", gap: 4 }}>{colors.map((c, i) => <ColorDot key={i} hex={c} size={14} />)}</span>;
}

/** 予定バーの色を、この端末のこの共有カレンダーでだけ変える */
export function MemberColorsView({ calendar, members, myUid }: { calendar: SharedCalendar; members: CalendarMember[]; myUid: string | null }) {
  const { sharedView } = useApp();
  useObserve(sharedView);
  const nav = useNav();
  // 予定の色は、開いている共有カレンダーの予定から作る。開いていなければ開く
  useEffect(() => {
    if (sharedView.calendar?.id !== calendar.id) void sharedView.open(calendar);
  }, [sharedView, calendar]);
  const active = members.filter((m) => m.status === "active");
  const people = [...active.filter((m) => m.id === myUid), ...active.filter((m) => m.id !== myUid)];
  const name = (m: CalendarMember) => (m.displayName || "(名前なし)") + (m.id === myUid ? "(自分)" : "");
  return (
    <>
      <NavBar title="参加者ごとの色" leading={<Back />} />
      <Form>
        {sharedView.calendar?.id !== calendar.id ? (
          <Section><Row last style={{ justifyContent: "center" }}><Spinner /></Row></Section>
        ) : (
          <>
            <Section header="参加者">
              {people.map((m, i) => (
                <Row key={m.id} chevron last={i === people.length - 1}
                  onClick={() => nav.push(<MemberColorDetail title={m.displayName || "(名前なし)"} ownerUid={m.id} isMe={m.id === myUid} />)}>
                  <UserAvatar uid={m.id} name={m.displayName} avatar={m.avatar} size={30} />
                  <span style={{ flex: 1 }}>{name(m)}</span>
                  <Dots groups={sharedView.colorGroups(m.id)} />
                </Row>
              ))}
            </Section>
            <Section header="このカレンダーで作った予定" footer="予定バーの色を、この共有カレンダーのあなたの画面でだけ変えます。最初は、予定を作った人の色です。">
              <Row chevron last onClick={() => nav.push(<MemberColorDetail title={calendar.name} ownerUid={null} />)}>
                <CalendarIconView icon={calendar.icon || "person.2.fill"} size={30} />
                <span style={{ flex: 1 }}>{calendar.name}</span>
                <Dots groups={sharedView.colorGroups(null)} />
              </Row>
            </Section>
          </>
        )}
      </Form>
    </>
  );
}

export function Spinner({ size = 20 }: { size?: number }) {
  return <span aria-label="読み込み中" style={{ width: size, height: size, borderRadius: "50%", border: "2px solid var(--tertiary-label)", borderTopColor: "transparent", display: "inline-block", animation: "spin 0.8s linear infinite" }} />;
}

/** 参加者 1 人(または、このカレンダーで作った予定)の色。まとめて変えるか、予定の種類ごとに変える */
function MemberColorDetail({ title, ownerUid, isMe = false }: { title: string; ownerUid: string | null; isMe?: boolean }) {
  const { sharedView } = useApp();
  useObserve(sharedView);
  const store = useOwnStore();
  const groups = sharedView.colorGroups(ownerUid);
  const [bulk, setBulk] = useState(() => (groups[0] ? sharedView.color(groups[0].sample) : ""));
  const [editing, setEditing] = useState<SharedEvent | null>(null);
  const { fontSize } = useBarSizes(96, true);
  return (
    <>
      <NavBar title={title} leading={<Back />} />
      <Form>
        {groups.length === 0 ? (
          <Section><Row last><span style={secondary}>共有されている予定はありません。</span></Row></Section>
        ) : (
          <>
            <Section header="まとめて変える" footer={ownerUid === null ? "このカレンダーで作った予定を、すべてこの色にします。"
              : isMe ? "あなたの予定を、この共有カレンダーの上でだけ、すべてこの色にします。自分のカレンダーの色は変わりません。"
                : `${title}さんの予定を、すべてこの色にします。`}>
              <Row><ColorRow color={bulk} onChange={setBulk} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} /></Row>
              <Row last onClick={() => {
                store.rememberColor(bulk);
                sharedView.setGroupColor(bulk, groups);
              }} disabled={!bulk || groups.every((g) => { const s = sharedView.shownColors(g); return s.length === 1 && s[0] === bulk; })}>
                <span style={{ color: "var(--accent)" }}>この色にまとめる</span>
              </Row>
            </Section>
            <Section header={isMe ? "職場・ラベルごと" : "予定の種類ごと"}>
              {groups.map((g, i) => {
                const shown = Shared.shiftEvent(g.sample, sharedView.color(g.sample), sharedView.showsTime(g.sample));
                const colors = sharedView.shownColors(g);
                const mixed = colors.length > 1;
                return (
                  <Row key={g.key} chevron last={i === groups.length - 1} onClick={() => setEditing(g.sample)} style={{ gap: 12 }}>
                    <div style={{ width: 96, height: 18, flex: "none" }}>
                      <EventBar span={{ event: shown, col: 0, span: 1, isStart: true, isEnd: true }} height={18} fontSize={Math.min(10, fontSize)} width={96} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {/* 自分の予定は職場・ラベルの名前。ほかの人の予定は、名前を出さずに「種類 1」 */}
                      <div style={{ fontSize: 15 }}>{isMe ? (g.sample.name || "指定なし") : `種類 ${i + 1}`}</div>
                      <div style={{ fontSize: 12, color: mixed ? "var(--system-orange)" : "var(--secondary-label)" }}>{g.count}件の予定{mixed ? "・色が混ざっています" : ""}</div>
                    </div>
                    <span style={{ display: "inline-flex", gap: 4 }}>{colors.slice(0, 3).map((c, j) => <ColorDot key={j} hex={c} size={14} />)}</span>
                  </Row>
                );
              })}
            </Section>
            <Section>
              <Row last disabled={!groups.some((g) => sharedView.isRecolored(g))} onClick={() => {
                sharedView.setGroupColor(null, groups);
                if (groups[0]) setBulk(sharedView.color(groups[0].sample));
              }}>
                <span style={{ color: "var(--accent)" }}>作成者の色に戻す</span>
              </Row>
            </Section>
          </>
        )}
      </Form>
      <SharedColorSheet event={editing} onClose={() => setEditing(null)} />
    </>
  );
}

// MARK: 共有カレンダー上だけの、職場・ラベルの色(SharedColorSheet)

export function SharedColorSheet({ event, onClose }: { event: SharedEvent | null; onClose: () => void }) {
  return (
    <Sheet open={event !== null} onClose={onClose} detents={["medium", "large"]}>
      {event && <ColorBody event={event} />}
    </Sheet>
  );
}

function ColorBody({ event }: { event: SharedEvent }) {
  const { sharedView } = useApp();
  const store = useOwnStore();
  const { close } = useSheet();
  const [color, setColor] = useState(() => sharedView.color(event));
  /** カレンダー上の表記(true: 時間 / false: 予定名)。初期は共有した人の見た目 */
  const [initialShowsTime] = useState(() => sharedView.showsTime(event) ?? event.barTime);
  const [showsTime, setShowsTime] = useState(initialShowsTime);
  /** 時間のない予定(終日など)は、どちらを選んでも予定名のまま */
  const hasTime = !event.allDay && event.startTime !== null;
  const preview: ShiftEvent = (() => {
    const e = Shared.shiftEvent(event, color, showsTime);
    return e.title ? e : { ...e, title: "タイトル" };
  })();
  const save = () => {
    store.rememberColor(color);
    sharedView.setColor(color === event.color ? null : color, event);
    // 切り替えたときと、すでに自分で決めているときだけ、表記を保存する(それまでは共有した人に合わせる)
    if (showsTime !== initialShowsTime || sharedView.showsTime(event) !== null) sharedView.setShowsTime(showsTime, event);
    close();
  };
  return (
    <>
      <NavBar title="予定の色・表示" leading={<BarButton onClick={close}>キャンセル</BarButton>} trailing={<BarButton bold onClick={save}>保存</BarButton>} />
      <Form>
        <Section footer="同じ職場・ラベルの予定は、すべて同じ色・表記に変わります。変わるのは、この共有カレンダーのあなたの画面上だけです。表記は、最初は共有した人の見た目と同じで、そこからはあなたが切り替えた通りになります。時間のない予定(終日など)は、予定名のままです。">
          <Row><ColorRow color={color} onChange={setColor} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} /></Row>
          <Row>
            <span style={{ flex: 1 }}>カレンダー上の表記</span>
            <TwoWayPicker title="カレンダー上の表記" selection={showsTime} onChange={setShowsTime} first={["予定名", false]} second={["時間", true]} disabled={!hasTime} />
          </Row>
          <Row last>
            <span style={{ whiteSpace: "nowrap" }}>予定バーの見た目</span>
            <span style={{ flex: 1 }} />
            <BarLookPreview event={preview} />
          </Row>
        </Section>
        <Section>
          <Row last disabled={sharedView.color(event) === event.color && sharedView.showsTime(event) === null} onClick={() => {
            sharedView.setColor(null, event);
            sharedView.setShowsTime(null, event);
            close();
          }}>
            <span style={{ color: "var(--accent)" }}>共有された時の色・表記に戻す</span>
          </Row>
        </Section>
      </Form>
    </>
  );
}

// MARK: 共有カレンダーの誕生日・記念日(SharedAnniversarySection.swift)

/** 共有カレンダーの設定の「誕生日・記念日」。押すと一覧が開き、右上の + から追加する */
export function SharedAnniversarySection(p: { calendar: SharedCalendar; canWrite: boolean; names: Record<string, string>; myUid: string | null; displayName: string }) {
  const nav = useNav();
  return (
    <Section>
      <Row chevron last onClick={() => nav.push(<SharedAnniversaryListView {...p} />)}><span style={{ flex: 1 }}>誕生日・記念日</span></Row>
    </Section>
  );
}

/**
 * 共有カレンダーの誕生日・記念日の一覧。右上の + を押すと、新規作成か、自分の誕生日を追加かを選べる(開いている間は × になる)。
 * 自分の誕生日を追加したものは、アカウントの誕生日と連動し、ここからはアイコンと色だけ変えられる
 */
function SharedAnniversaryListView({ calendar, canWrite, names, myUid, displayName }: { calendar: SharedCalendar; canWrite: boolean; names: Record<string, string>; myUid: string | null; displayName: string }) {
  const { sharedView } = useApp();
  const store = useOwnStore();
  const [items, setItems] = useState<SharedAnniversary[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState<{ item: SharedAnniversary | null } | null>(null);
  const plus = useRef<HTMLButtonElement>(null);

  const reload = async () => {
    const list = await sharedView.anniversaries(calendar.id);
    if (list) setItems(list);
  };
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar.id]);

  const message = (text: string) => void showDialog({ title: "お知らせ", message: text, buttons: [{ label: "OK", bold: true }] });
  const newOne = () => {
    setMenuOpen(false);
    // 吹き出しが閉じきってから、編集画面を開く
    setTimeout(() => setEditing({ item: null }), 300);
  };
  const addMine = async () => {
    setMenuOpen(false);
    const mine = store.myBirthday;
    if (!mine) return message("先に、アカウントの「名前とアバター」で、誕生日を登録してください。");
    if (!myUid || items.some((x) => x.id === SharedAnniv.linkedId(myUid))) return message("自分の誕生日は、もう追加されています。");
    if (!(await sharedView.addMyBirthday(mine, displayName, calendar.id))) message("追加できませんでした");
    await reload();
  };
  const remove = async (id: string) => {
    await sharedView.removeAnniversary(id, calendar.id);
    await reload();
  };

  const sorted = [...items].sort((a, b) => (a.month !== b.month ? a.month - b.month : a.day - b.day));
  const target = editing?.item ?? null;
  return (
    <>
      <NavBar title="誕生日・記念日" leading={<Back />} trailing={canWrite ? (
        <button ref={plus} type="button" aria-label={menuOpen ? "閉じる" : "追加"} style={{ color: "var(--accent)", padding: 8 }}
          onClick={() => {
            // アカウントに誕生日がなければ、選ばずに新規作成へ
            if (!store.myBirthday) setEditing({ item: null });
            else setMenuOpen((v) => !v);
          }}>
          <Plus size={22} style={{ transform: `rotate(${menuOpen ? 45 : 0}deg)`, transition: "transform 200ms" }} />
        </button>
      ) : undefined} />
      <Form>
        <Section>
          {sorted.length === 0 && <Row last><span style={secondary}>登録されていません</span></Row>}
          {sorted.map((item, i) => {
            const a = SharedAnniv.anniversary(item);
            const mine = item.ownerUid === myUid;
            return (
              <SwipeRow key={item.id} enabled={canWrite && !(item.linked && !mine)} onDelete={() => void remove(item.id)}>
                <Row last={i === sorted.length - 1} onClick={canWrite ? () => setEditing({ item }) : undefined}>
                  <AnniversaryIcon icon={a.icon} color={a.color} size={22} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{a.name || "(名前なし)"}</div>
                    <div style={{ fontSize: 12, ...secondary }}>{dateText(a)} ・ {mine ? "あなた" : (names[item.ownerUid] ?? "")}</div>
                  </div>
                  {item.linked && <Link2 size={14} color="var(--secondary-label)" />}
                </Row>
              </SwipeRow>
            );
          })}
        </Section>
      </Form>
      <Popover open={menuOpen} anchor={plus.current} onClose={() => setMenuOpen(false)} width={230}>
        <button type="button" onClick={newOne} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: 14, fontSize: 16 }}>
          <Plus size={18} /> 新規作成
        </button>
        <div style={{ height: 0.5, background: "var(--separator)" }} />
        <button type="button" onClick={() => void addMine()} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: 14, fontSize: 16 }}>
          <Gift size={18} /> 自分の誕生日を追加
        </button>
      </Popover>
      <AnniversaryEditorSheet open={editing !== null} onClose={() => setEditing(null)} item={target ? SharedAnniv.anniversary(target) : null}
        onCommit={(a) => void (async () => {
          const owner = items.find((x) => x.id === a.id)?.ownerUid;
          if (!(await sharedView.saveAnniversary(a, calendar.id, owner))) message("保存できませんでした");
          await reload();
        })()}
        // 連動した誕生日は、本人しか消せない
        onRemove={target && !(target.linked && target.ownerUid !== myUid) ? () => void remove(target.id) : undefined} />
    </>
  );
}
