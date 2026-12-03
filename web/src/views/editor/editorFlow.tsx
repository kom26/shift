import { Check, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { labelNoneColor } from "../../core/eventLabel";
import { newUnplacedEvent, type ShiftEvent } from "../../core/shiftEvent";
import { AttachmentSession, calendarIdOf } from "../../platform/attachments";
import { CalendarIcon } from "../../sync/calendarService";
import { calendarKey, makeShared, type SharedEvent } from "../../sync/sharedEvent";
import { useApp, useObserve, useOwnStore } from "../../state/app";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { UserAvatar } from "../common/UserAvatar";
import { CalendarIconView } from "../shared/calendarIcons";
import { SharedEventEditor } from "../shared/SharedEventEditor";
import { EventEditor } from "./EventEditor";

/** 保存先の候補。calendarId が null のものが、自分のカレンダー(EventEditorFlow.swift) */
export interface DestinationChoice {
  calendarId: string | null;
  name: string;
  /** 共有カレンダーのアイコン(自分のカレンダーは空) */
  icon: string;
  enabled: boolean;
}

/** 編集中の予定(自分の形式か、共有の形式) */
export type FlowDraft = { kind: "own"; event: ShiftEvent } | { kind: "shared"; event: SharedEvent };

/** 編集画面に渡す、保存先まわりの受け渡し */
export interface EditorFlow {
  /** いまの保存先(null は自分のカレンダー) */
  destination: string | null;
  /** 予定が保存されている場所(新しい予定は、開いた場所) */
  origin: string | null;
  choices: DestinationChoice[];
  /** 保存先を切り替える(いまの入力を、一緒に渡す) */
  switchTo: (dest: string | null, draft: FlowDraft) => void;
  /** 保存できた。元の予定が別の場所にあれば消して、保存先のカレンダーで、その月の予定一覧を開く */
  saved: (date: string | null) => void;
  /** 保存先が、元と同じか(違うときは、削除は出さない。元の予定は、保存したときに消える) */
  isAtOrigin: boolean;
}

/** 自分のカレンダーのアイコン。ログインしていれば自分のアバター、していなければカレンダーの記号(MyCalendarIcon) */
export function MyCalendarIcon({ size = 24 }: { size?: number }) {
  const { auth, profile } = useApp();
  useObserve(auth);
  useObserve(profile);
  const account = auth.account;
  if (account) return <UserAvatar uid={account.uid} name={profile.displayName(account)} avatar={profile.avatar} size={size} />;
  return (
    <span style={{ width: size, display: "inline-flex", justifyContent: "center", color: "var(--accent)" }}>
      <svg width={size * 0.85} height={size * 0.85} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect width="18" height="18" x="3" y="4" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="M3 10h18" />
      </svg>
    </span>
  );
}

/** 保存先のアイコン。自分のカレンダーは自分のプロフィールのアイコン、共有カレンダーはそのアイコン */
function DestinationIcon({ choice, size = 24 }: { choice: DestinationChoice; size?: number }) {
  if (choice.calendarId === null) return <MyCalendarIcon size={size} />;
  return <CalendarIconView icon={choice.icon || CalendarIcon.defaultName} size={size} />;
}

/** 編集画面の一番上に置く「保存先」の行。押すと、保存先を選ぶシートが開く */
export function DestinationSection({ flow, draft }: { flow: EditorFlow; draft: () => FlowDraft }) {
  const [picking, setPicking] = useState(false);
  const current = flow.choices.find((c) => c.calendarId === flow.destination);
  return (
    <Section>
      <Row last onClick={() => setPicking(true)}>
        <span style={{ flex: 1 }}>保存先</span>
        {current && (
          <>
            <DestinationIcon choice={current} size={20} />
            <span style={{ color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "50%" }}>{current.name}</span>
          </>
        )}
        <ChevronRight size={16} strokeWidth={2.5} color="var(--tertiary-label)" />
      </Row>
      <Sheet open={picking} onClose={() => setPicking(false)} detents={["medium", "large"]}>
        {picking && <DestinationSheet flow={flow} draft={draft} />}
      </Sheet>
    </Section>
  );
}

/** 保存先のカレンダーを選ぶシート */
function DestinationSheet({ flow, draft }: { flow: EditorFlow; draft: () => FlowDraft }) {
  const { close } = useSheet();
  return (
    <>
      <NavBar title="保存先のカレンダー" leading={<BarButton onClick={close}>閉じる</BarButton>} />
      <Form>
        <Section header="この予定を保存するカレンダー" footer="共有カレンダーに保存した予定は参加者全員が修正・削除できます。">
          {flow.choices.map((c, i) => {
            const selected = c.calendarId === flow.destination;
            const isOrigin = c.calendarId === flow.origin;
            return (
              <Row key={c.calendarId ?? "own"} last={i === flow.choices.length - 1} disabled={!c.enabled} style={{ gap: 12 }} onClick={() => {
                if (!selected) flow.switchTo(c.calendarId, draft());
                close();
              }}>
                <DestinationIcon choice={c} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div>{c.name}</div>
                  {c.calendarId !== null && <div style={{ fontSize: 11, color: "var(--secondary-label)" }}>共有</div>}
                </div>
                {selected ? <Check size={20} color="var(--accent)" />
                  // 変えたあとで、保存せずに元へ戻す(お知らせは出さない)
                  : isOrigin ? <span style={{ fontSize: 15, fontWeight: 600, color: "var(--system-red)" }}>元に戻す</span> : null}
              </Row>
            );
          })}
        </Section>
      </Form>
    </>
  );
}

/** 自分の形式と共有の形式の、どちらにもある項目 */
interface Common {
  title: string;
  placed: boolean;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  color: string;
  memo: string;
  /** 空は無し */
  url: string;
  imageId: string | null;
}

function common(d: FlowDraft): Common {
  if (d.kind === "own") {
    const e = d.event;
    return {
      title: e.title, placed: e.placed && e.startDate !== undefined, startDate: e.startDate ?? "", endDate: e.endDate ?? e.startDate ?? "",
      startTime: e.startTime ?? null, endTime: e.endTime ?? null, allDay: e.allDay, color: e.color, memo: e.memo, url: e.url ?? "", imageId: e.imageId ?? null,
    };
  }
  const s = d.event;
  return {
    title: s.title, placed: s.placed && s.startDate !== "", startDate: s.startDate, endDate: s.endDate, startTime: s.startTime, endTime: s.endTime,
    allDay: s.allDay, color: s.color, memo: s.memo, url: s.url, imageId: s.imageId,
  };
}

function toShared(c: Common, base: SharedEvent): SharedEvent {
  return {
    ...base, title: c.title, startDate: c.placed ? c.startDate : "", endDate: c.placed ? c.endDate : "",
    startTime: c.allDay ? null : c.startTime, endTime: c.allDay ? null : c.endTime, allDay: c.allDay, color: c.color,
    placed: c.placed, memo: c.memo, url: c.url, imageId: c.imageId,
  };
}

function toOwn(c: Common, base: ShiftEvent): ShiftEvent {
  const e: ShiftEvent = { ...base, title: c.title, placed: c.placed, allDay: c.allDay, memo: c.memo };
  if (c.placed) {
    e.startDate = c.startDate;
    e.endDate = c.endDate;
  } else {
    delete e.startDate;
    delete e.endDate;
  }
  if (!c.allDay && c.startTime !== null) e.startTime = c.startTime; else delete e.startTime;
  if (!c.allDay && c.endTime !== null) e.endTime = c.endTime; else delete e.endTime;
  if (c.url) e.url = c.url; else delete e.url;
  if (c.imageId !== null) e.imageId = c.imageId; else delete e.imageId;
  // 職場・ラベルのない予定は、選んだ色をそのまま使う。ある予定は、色を変えたときだけ個別カラーにする
  if (base.workplaceId === undefined && base.labelId === undefined) e.ownColor = c.color !== labelNoneColor;
  else if (c.color !== base.color) e.ownColor = true;
  e.color = c.color;
  return e;
}

const placeholder = makeShared({ id: "", ownerUid: "", sourceKey: calendarKey, title: "", startDate: "", endDate: "", allDay: true, name: "", color: labelNoneColor });

export type FlowStart = { kind: "own"; event: ShiftEvent; isNew: boolean } | { kind: "shared"; event: SharedEvent; calendarId: string; isNew: boolean };

/**
 * 予定の編集(EventEditorFlow)。自分のカレンダーと共有カレンダーのどちらにも保存できて、「保存先」を切り替えると、
 * 編集画面の形が切り替わる(共有は、職場・ラベル・休憩のない形)。実際に移るのは、保存したとき。
 * onEventSaved: 保存した予定の日付(日付なしは null)と、保存先の共有カレンダー(自分のカレンダーは null)
 */
export function EventEditorFlow({ start, onEventSaved }: { start: FlowStart; onEventSaved: (date: string | null, calendarId: string | null) => void }) {
  const store = useOwnStore();
  const { sharedView } = useApp();
  useObserve(sharedView);
  /** 画像の追加と取り外し。保存先を切り替えても続けて覚えておく */
  const attachments = useMemo(() => new AttachmentSession(), []);
  /** 保存先を変えたときに作った、画像の写し(写し → 元の画像) */
  const copiedFrom = useRef(new Map<string, string>());
  const [switching, setSwitching] = useState(false);
  const isNew = start.isNew;
  const originOwn = start.kind === "own" ? start.event : null;
  const originShared = start.kind === "shared" ? start.event : null;
  const origin = start.kind === "shared" ? start.calendarId : null;
  const [destination, setDestination] = useState<string | null>(origin);
  const [ownDraft, setOwnDraft] = useState<ShiftEvent>(() => originOwn ?? newUnplacedEvent());
  const [sharedDraft, setSharedDraft] = useState<SharedEvent>(() => originShared ?? placeholder);
  const originImageId = originOwn?.imageId ?? originShared?.imageId ?? null;

  // 保存しないで閉じたら、この編集で足した画像(保存先を変えたときの写しも)を消す
  useEffect(() => () => attachments.discardIfUncommitted(), [attachments]);

  const choices: DestinationChoice[] = [
    // 共有カレンダーの中で作った予定は、だれでも直せる・消せるので、自分のカレンダーへも移せる
    { calendarId: null, name: "自分のカレンダー", icon: "", enabled: true },
    ...sharedView.writableCalendars().map((c) => ({ calendarId: c.id, name: c.name, icon: c.icon, enabled: true })),
  ];

  /**
   * 画像を、保存先のカレンダーの置き場へ写す。元の保存先に戻したときは、元の画像に戻す。写せなかったときは、画像を外す
   */
  const relocatedImage = async (id: string | null, dest: string | null): Promise<string | null> => {
    if (id === null || calendarIdOf(id) === dest) return id;
    const source = copiedFrom.current.get(id) ?? id;
    if (source === originImageId && calendarIdOf(source) === dest) {
      if (source !== id) attachments.didRemove(id);
      return source;
    }
    const copy = (await sharedView.imageCopier?.duplicate(id, dest ?? "")) ?? null;
    if (copy === null) return null;
    // この編集で足した画像や写しは、もう使わないので消す(元の予定の画像は、保存するまで残す)
    if (attachments.added.includes(id)) attachments.didRemove(id);
    attachments.didAdd(copy);
    copiedFrom.current.set(copy, source);
    return copy;
  };

  const request = (dest: string | null, draft: FlowDraft) => {
    if (dest === destination || switching) return;
    setSwitching(true);
    void (async () => {
      const c = common(draft);
      c.imageId = await relocatedImage(c.imageId, dest);
      if (dest !== null) {
        // 元の共有カレンダーに戻すときは、元の予定(同じ ID)から、それ以外は新しい予定として作る
        const base = (dest === origin ? originShared : null) ?? sharedView.newDraft() ?? placeholder;
        setSharedDraft(toShared(c, base));
      } else {
        // 自分のカレンダーに戻すときは、元の予定(職場・ラベル・メモなど)に、入力した内容を重ねる
        setOwnDraft(toOwn(c, originOwn ?? newUnplacedEvent()));
      }
      setDestination(dest);
      setSwitching(false);
    })();
  };

  /** 保存できたあと。保存先が元と違うときは、元の予定を消す(新しい予定には、消すものがない) */
  const finish = (date: string | null) => {
    if (!isNew && destination !== origin) {
      if (origin === null && originOwn) store.delete(originOwn.id);
      else if (originShared) {
        void (async () => {
          if ((await sharedView.delete(originShared.id)) && originShared.imageId !== null) await sharedView.imageCopier?.remove(originShared.imageId);
        })();
      }
    }
    onEventSaved(date, destination);
  };

  // 選べる保存先が 1 つしかなければ、「保存先」の行は出さない
  const flow: EditorFlow | undefined = choices.filter((c) => c.enabled).length > 1
    ? { destination, origin, choices, switchTo: request, saved: finish, isAtOrigin: destination === origin }
    : undefined;

  // 保存先を切り替えると、編集画面を作り直す(入力は、切り替える前に写してある)
  return destination !== null ? (
    <SharedEventEditor key={destination} event={sharedDraft} isNew={isNew} flow={flow} session={attachments} />
  ) : (
    <EventEditor key="own" original={ownDraft} isNew={isNew} flow={flow} session={attachments} />
  );
}

