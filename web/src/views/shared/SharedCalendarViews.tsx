import { Check, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AvatarStyle } from "../../core/avatarStyle";
import { labelNoneColor } from "../../core/eventLabel";
import type { OvernightDisplay } from "../../core/overnightDisplay";
import type { Store } from "../../core/store";
import { CalendarIcon, CalendarKinds, ShareKey, type CalendarKind, type CalendarMember, type InviteCode, type InvitePreview, type SharedCalendar } from "../../sync/calendarService";
import { useApp, useObserve, useOwnStore } from "../../state/app";
import { backgroundName } from "../calendarBackground";
import { actionSheet, confirmDialog, showDialog } from "../common/Dialog";
import { Form, Row, Section, ToggleRow } from "../common/Form";
import { useTapAndLongPress } from "../common/hooks";
import { ColorDot } from "../common/icons";
import { NavStack, useNav } from "../common/NavStack";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";
import { UserAvatar } from "../common/UserAvatar";
import { CalendarBackgroundSheet } from "../sidebar/CalendarBackgroundSheet";
import { AvatarPhoto } from "./avatarPhoto";
import { AvatarEditCircle, usePhotoCrop, CalendarNameField } from "./calendarIcons";
import { MemberColorsView, OvernightLookSection, SharedAnniversarySection, Spinner } from "./CalendarLookViews";
import { ShareReviewSheet } from "./ShareReviewSheet";
import { QRCode } from "./qrCode";

const secondary = { color: "var(--secondary-label)" } as const;
const inputStyle = { flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: 17 } as const;

// MARK: 共有に出す項目

/** その項目(職場・ラベル)に入っている、共有に出せる予定の数(日付のある予定) */
export function shareEventCount(store: Store, key: string): number {
  return store.events.filter((e) => e.placed && e.startDate !== undefined && ShareKey.of(e, store) === key).length;
}

/** いま共有に出せる項目すべて(職場・ラベル・指定なし) */
export function allShareKeys(store: Store): Set<string> {
  return new Set([...store.workplaces.map((w) => ShareKey.workplace(w.id)), ...store.labels.map((l) => ShareKey.label(l.id)), ShareKey.label(null)]);
}

/** 共有に出す勤務予定・ラベルを選ぶ(複数)。1 つの見出しにまとめる(ShareItemsSection) */
export function ShareItemsSection({ selection, onChange, required = false }: { selection: Set<string>; onChange: (s: Set<string>) => void; required?: boolean }) {
  const store = useOwnStore();
  const rows: { name: string; color: string; key: string }[] = [
    ...store.workplaces.map((w) => ({ name: w.name, color: w.color, key: ShareKey.workplace(w.id) })),
    { name: "指定なし", color: labelNoneColor, key: ShareKey.label(null) },
    ...store.labels.map((l) => ({ name: l.name, color: l.color, key: ShareKey.label(l.id) })),
  ];
  const toggle = (key: string) => {
    const n = new Set(selection);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    onChange(n);
  };
  return (
    <Section
      header={<span style={{ display: "flex" }}><span style={{ flex: 1 }}>共有する勤務予定・ラベル</span>{required && selection.size === 0 && <span style={{ color: "var(--system-red)" }}>1つ以上選択必須</span>}</span>}
      footer="選んだ勤務予定・ラベルの予定だけが、タイトルと日時・職場名とラベル名・色だけの形で相手に見えます。給料やメモは見えません。">
      {rows.map((r, i) => (
        <Row key={r.key} onClick={() => toggle(r.key)} last={i === rows.length - 1} style={{ gap: 12 }}>
          <ColorDot hex={r.color} size={14} />
          <span style={{ flex: 1 }}>{r.name}</span>
          <span style={{ fontSize: 13, ...secondary }}>{shareEventCount(store, r.key)}件</span>
          <Check size={18} strokeWidth={2.5} color="var(--accent)" style={{ opacity: selection.has(r.key) ? 1 : 0 }} />
        </Row>
      ))}
    </Section>
  );
}

// MARK: 作る

/** 共有カレンダーを作る。作ったあとは招待(QR とリンク)を見せる(CalendarCreateSheet) */
export function CalendarCreateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose}>
      {open && <Create />}
    </Sheet>
  );
}

function Create() {
  const { calendars, auth, sharedView, profile } = useApp();
  useObserve(calendars);
  const { close } = useSheet();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(CalendarIcon.defaultName);
  const [displayName, setDisplayName] = useState(() => profile.displayName(auth.account));
  const [avatar, setAvatar] = useState(() => profile.avatar);
  const [kind, setKind] = useState<CalendarKind>("mutual");
  const [requireApproval, setRequireApproval] = useState(false);
  // 共有する勤務予定・ラベルは、最初はどれも選ばない(間違って見せないよう、1 つ以上を自分で選ぶ)
  const [shared, setShared] = useState<Set<string>>(new Set());
  const [made, setMade] = useState<{ calendar: SharedCalendar; invite: InviteCode } | null>(null);
  useEffect(() => calendars.setError(null), [calendars]);
  const canCreate = !!name.trim() && !!displayName.trim() && shared.size > 0;
  const create = async () => {
    const result = await calendars.create({ name, displayName, kind, requireApproval, sharedKeys: [...shared].sort(), icon, avatar });
    setMade(result);
    // 作ったカレンダーを開いておく(シートを閉じると、そのカレンダーが見える)
    if (result) await sharedView.open(result.calendar);
  };
  return (
    <>
      <NavBar title={made ? "作成しました" : "共有カレンダーを作る"} leading={<BarButton onClick={close}>{made ? "閉じる" : "キャンセル"}</BarButton>}
        trailing={made ? undefined : <BarButton bold onClick={() => void create()} disabled={calendars.busy || !canCreate}>作成</BarButton>} />
      <Form>
        {made ? <InviteSection code={made.invite} calendarName={made.calendar.name} /> : (
          <>
            <Section header="カレンダー名">
              <Row last><CalendarNameField name={name} onName={setName} icon={icon} onIcon={setIcon} /></Row>
            </Section>
            <Section header="相手に見える自分の名前">
              <Row last style={{ gap: 12 }}>
                <AvatarEditCircle avatar={avatar} onChange={setAvatar} uid={auth.account?.uid ?? ""} name={displayName} />
                <input value={displayName} placeholder="名前" onChange={(e) => setDisplayName(e.target.value)} style={inputStyle} />
              </Row>
            </Section>
            <Section footer={CalendarKinds.detail(kind) + (requireApproval ? "\n承認するまで予定を見られません。" : "")}>
              <Row>
                <span style={{ flex: 1 }}>種類</span>
                <TwoWayPicker<CalendarKind> title="種類" selection={kind} onChange={setKind} first={[CalendarKinds.title("oneway"), "oneway"]} second={[CalendarKinds.title("mutual"), "mutual"]} />
              </Row>
              <ToggleRow label="参加を許可制にする" checked={requireApproval} onChange={setRequireApproval} last />
            </Section>
            <ShareItemsSection selection={shared} onChange={setShared} required />
            {calendars.errorMessage && <Section><Row last><span style={{ color: "var(--system-red)" }}>{calendars.errorMessage}</span></Row></Section>}
          </>
        )}
      </Form>
    </>
  );
}

// MARK: 参加する

/** 招待リンク(QR)で参加する。内容を確認してから、名前と共有する項目を選んで参加する(CalendarJoinSheet) */
export function CalendarJoinSheet({ code, onClose }: { code: string | null; onClose: () => void }) {
  return (
    <Sheet open={code !== null} onClose={onClose}>
      {code !== null && <Join code={code} />}
    </Sheet>
  );
}

function Join({ code }: { code: string }) {
  const { calendars, auth, profile } = useApp();
  useObserve(calendars);
  const store = useOwnStore();
  const { close } = useSheet();
  const [found, setFound] = useState<{ code: InviteCode; preview: InvitePreview } | null>(null);
  const [displayName, setDisplayName] = useState(() => profile.displayName(auth.account));
  const [avatar, setAvatar] = useState(() => profile.avatar);
  const [shared, setShared] = useState<Set<string>>(() => allShareKeys(store));
  const [joined, setJoined] = useState<SharedCalendar | null>(null);
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    // 起動直後は、ログインの引き継ぎが終わるまで少し待つ(待たないと、何も出ずに失敗する)
    for (let waited = 0; !calendars.isReady && waited < 25; waited++) await new Promise((r) => setTimeout(r, 200));
    const result = await calendars.preview(code);
    if (result) setFound(result);
    else if (calendars.errorMessage === null) calendars.setError("招待を確認できませんでした。通信を確認して、もう一度お試しください");
    setChecking(false);
  };
  useEffect(() => {
    calendars.setError(null);
    // コードが入った状態で始まるので、そのまま内容を確認する
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const join = async () => {
    if (!found) return;
    setJoined(await calendars.join(found.code, displayName, found.preview.kind === "mutual" ? [...shared].sort() : [], avatar));
  };

  return (
    <>
      <NavBar title="共有カレンダーに参加" leading={<BarButton onClick={close}>{joined ? "閉じる" : "キャンセル"}</BarButton>}
        trailing={!joined && found ? <BarButton bold onClick={() => void join()} disabled={calendars.busy || !displayName.trim()}>参加</BarButton> : undefined} />
      <Form>
        {joined ? (
          <Section><Row last><span style={{ whiteSpace: "pre-wrap" }}>{joined.status === "pending" ? `「${joined.name}」に参加を申し込みました。\n承認されると予定が見られます。` : `「${joined.name}」に参加しました。`}</span></Row></Section>
        ) : found ? (
          <>
            <Section footer={found.preview.requireApproval ? "許可制です。持ち主が承認するまで予定は見られません。" : undefined}>
              <Row><span style={{ flex: 1 }}>カレンダー</span><span style={secondary}>{found.preview.calendarName}</span></Row>
              {found.preview.ownerName && <Row><span style={{ flex: 1 }}>持ち主</span><span style={secondary}>{found.preview.ownerName}</span></Row>}
              <Row last><span style={{ flex: 1 }}>種類</span><span style={secondary}>{CalendarKinds.title(found.preview.kind)}</span></Row>
            </Section>
            <Section header="相手に見える自分の名前">
              <Row last style={{ gap: 12 }}>
                <AvatarEditCircle avatar={avatar} onChange={setAvatar} uid={auth.account?.uid ?? ""} name={displayName} />
                <input value={displayName} placeholder="名前" onChange={(e) => setDisplayName(e.target.value)} style={inputStyle} />
              </Row>
            </Section>
            {found.preview.kind === "mutual" && <ShareItemsSection selection={shared} onChange={setShared} />}
          </>
        ) : (
          <Section>
            {checking || calendars.busy ? (
              <Row last style={{ gap: 10 }}><Spinner /><span>招待を確認しています…</span></Row>
            ) : (
              <Row last onClick={() => void check()}><span style={{ color: "var(--accent)" }}>もう一度確認する</span></Row>
            )}
          </Section>
        )}
        {!joined && calendars.errorMessage && <Section><Row last><span style={{ color: "var(--system-red)" }}>{calendars.errorMessage}</span></Row></Section>}
      </Form>
    </>
  );
}

// MARK: 設定(CalendarDetailSheet)

/** 参加している共有カレンダーの情報。招待、参加者、自分の共有する項目、退出 */
export function CalendarDetailSheet({ calendar, onClose }: { calendar: SharedCalendar | null; onClose: () => void }) {
  return (
    <Sheet open={calendar !== null} onClose={onClose}>
      {calendar && <NavStack><Detail calendar={calendar} /></NavStack>}
    </Sheet>
  );
}

function Detail({ calendar }: { calendar: SharedCalendar }) {
  const { calendars, auth, sharedView, publisher } = useApp();
  useObserve(calendars);
  useObserve(publisher);
  useObserve(sharedView);
  const { close } = useSheet();
  const nav = useNav();
  const uid = auth.account?.uid ?? null;
  const [invite, setInvite] = useState<InviteCode | null>(null);
  const [members, setMembers] = useState<CalendarMember[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [shared, setShared] = useState<Set<string>>(new Set());
  const [avatar, setAvatar] = useState("");
  /** 頭文字の背景色の選択を開いているか(選択中の頭文字をもう一度タップで開く) */
  const [showBackgroundColors, setShowBackgroundColors] = useState(false);
  const [calName, setCalName] = useState(calendar.name);
  const [calIcon, setCalIcon] = useState(calendar.icon);
  const [calApproval, setCalApproval] = useState(calendar.requireApproval);
  const [shareManual, setShareManual] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [calendarBackgroundKey, setCalendarBackgroundKey] = useState("");
  const [showCalendarBackground, setShowCalendarBackground] = useState(false);
  const [overnight, setOvernight] = useState<OvernightDisplay>(() => sharedView.overnightDisplay(calendar.id));
  const photo = usePhotoCrop(setAvatar);

  /** 見せるだけのカレンダーの持ち主か(相互に共有するカレンダーには、持ち主という立場はない) */
  const isOwner = calendar.kind === "oneway" && calendar.ownerUid === uid;
  /** 設定・招待・承認・参加者の削除ができるか */
  const canManage = calendar.kind === "mutual" || isOwner;
  /** 自分が、参加している最後の 1 人か(退出ではなく、カレンダーの削除になる) */
  const isLastMember = calendar.kind === "mutual" && members.filter((m) => m.status === "active").length <= 1 && members.length > 0;
  const canShareMine = calendar.kind === "mutual" || isOwner;
  const pendingCount = members.filter((m) => m.status === "pending").length;

  const actionError = (text: string) => void showDialog({ title: "できませんでした", message: text, buttons: [{ label: "OK", bold: true }] });

  useEffect(() => {
    void (async () => {
      setCalendarBackgroundKey(await sharedView.backgroundKey(calendar.id));
    })();
    if (calendar.status !== "active") return;
    void (async () => {
      if (canManage) setInvite(await calendars.invite(calendar));
      const list = (await calendars.members(calendar)) ?? [];
      setMembers(list);
      const me = list.find((m) => m.id === uid);
      if (me) {
        setDisplayName(me.displayName);
        setShared(new Set(me.sharedKeys));
        setAvatar(me.avatar);
        setShareManual(me.shareManual);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 承認待ちの画面を開いている間に承認されたら、そのまま共有カレンダーを開く
  useEffect(() => {
    if (calendar.status !== "pending") return;
    const c = calendars.calendars.find((x) => x.id === calendar.id);
    if (c && c.status === "active") {
      close();
      void sharedView.open(c);
    }
  }, [calendars.calendars, calendar, close, sharedView]);

  /** 見え方は、選んだらすぐ反映する(保存ボタンは押さなくてよい) */
  const changeOvernight = (v: OvernightDisplay) => {
    setOvernight(v);
    sharedView.setOvernightDisplay(v, calendar.id);
  };

  /** カレンダーの設定(持ち主だけ)と自分の設定を保存して、そのカレンダーを開く */
  const performSave = async () => {
    if (canManage && (calName !== calendar.name || calIcon !== calendar.icon || calApproval !== calendar.requireApproval)) {
      if (!(await calendars.updateCalendar(calendar, calName, calIcon, calApproval))) return actionError(calendars.errorMessage ?? "保存できませんでした");
    }
    const ok = await calendars.updateMine(calendar, displayName, canShareMine ? [...shared].sort() : [], avatar, canShareMine ? shareManual : false);
    if (!ok) return actionError(calendars.errorMessage ?? "保存できませんでした");
    const updated = calendars.calendars.find((c) => c.id === calendar.id) ?? calendar;
    close();
    await sharedView.open(updated);
  };

  /** 保存する。許可制をやめるとき、申請中の人がいれば、全員許可されることを先に確かめる */
  const save = async () => {
    if (canManage && calendar.requireApproval && !calApproval && pendingCount > 0) {
      if (!(await confirmDialog({ title: "許可制をやめますか?", message: `申請中の${pendingCount}人は、全員参加が許可されます。`, confirm: "許可して保存" }))) return;
    }
    // 手動から自動へ切り替えると、確認を待っている変更が、すぐ共有される
    if (calendar.myShareManual && !shareManual && publisher.pendingCount(calendar.id) > 0) {
      if (!(await confirmDialog({ title: "自動に切り替えますか?", message: `まだ共有していない${publisher.pendingCount(calendar.id)}件の変更が、すぐに共有されます。`, confirm: "切り替えて共有する" }))) return;
    }
    await performSave();
  };

  const leave = async () => {
    if (!(await confirmDialog({ title: "退出しますか?", message: "もう一度参加するには、招待が必要です。", confirm: "退出", destructive: true }))) return;
    if (sharedView.calendar?.id === calendar.id) sharedView.close();
    await sharedView.removeMyLinkedBirthday(calendar.id);
    await calendars.leave(calendar);
    close();
  };

  const deleteCalendar = async () => {
    if (!(await confirmDialog({ title: "削除しますか?", message: `「${calendar.name}」を削除します。この操作は取り消せません。`, confirm: "削除", destructive: true }))) return;
    if (sharedView.calendar?.id === calendar.id) sharedView.close();
    await sharedView.removeMyLinkedBirthday(calendar.id);
    if (await calendars.delete(calendar)) close();
    else actionError(calendars.errorMessage ?? "削除できませんでした");
  };

  const removeMember = async (m: CalendarMember) => {
    if (!(await confirmDialog({ title: `${m.displayName}さんを削除しますか?`, message: "削除された人は、このカレンダーの予定が見られなくなります。残った人にお知らせが出ます。招待があれば、また参加できます。", confirm: "削除", destructive: true }))) return;
    if (await calendars.remove(m, calendar)) setMembers((list) => list.filter((x) => x.id !== m.id));
  };

  const approve = async (m: CalendarMember) => {
    if (await calendars.approve(m, calendar)) setMembers((await calendars.members(calendar)) ?? members);
  };

  /** 頭文字の状態か(絵文字や写真でなければ)。このとき、背景の色を選べる */
  const isInitialMode = avatar === "" || AvatarStyle.customBackground(avatar) !== null;
  const initialBackground = AvatarStyle.customBackground(avatar) ?? AvatarStyle.color(uid ?? "");
  const backgroundChoices = [...AvatarStyle.palette, "#8e8e93", "#3a3a3c"];
  const colorInput = useRef<HTMLInputElement>(null);
  const ring = (on: boolean) => ({ boxShadow: on ? "0 0 0 3px var(--secondary-system-grouped-background), 0 0 0 6px var(--accent)" : "none", borderRadius: "50%" });

  const n = publisher.pendingCount(calendar.id);
  return (
    <>
      <NavBar title={calendar.name} leading={<BarButton onClick={close}>閉じる</BarButton>}
        trailing={calendar.status === "active" ? (
          <BarButton bold onClick={() => void save()} disabled={calendars.busy || !displayName.trim() || (canManage && !calName.trim())}>保存</BarButton>
        ) : undefined} />
      <Form>
        {/* 作るときと同じ項目を、管理できる人はここから変えられる */}
        {canManage && calendar.status === "active" ? (
          <>
            <Section header="カレンダー名">
              <Row><CalendarNameField name={calName} onName={setCalName} icon={calIcon} onIcon={setCalIcon} /></Row>
              {/* 背景は参加者みんなに出るので、このカレンダーを開いて、その予定を見ながら選ぶ */}
              <Row last chevron onClick={() => void (async () => {
                if (sharedView.calendar?.id !== calendar.id) await sharedView.open(calendar);
                setShowCalendarBackground(true);
              })()}>
                <span style={{ flex: 1 }}>カレンダー背景</span>
                <span style={{ fontSize: 14, ...secondary }}>{backgroundName(calendarBackgroundKey)}</span>
              </Row>
            </Section>
            <Section footer={calApproval ? "承認するまで予定を見られません。" : "招待を受け取った人は、すぐに参加できます。"}>
              <Row><span style={{ flex: 1 }}>種類</span><span style={secondary}>{CalendarKinds.title(calendar.kind)}</span></Row>
              <ToggleRow label="参加を許可制にする" checked={calApproval} onChange={setCalApproval} last />
            </Section>
          </>
        ) : (
          <Section>
            <Row last={!calendar.requireApproval}><span style={{ flex: 1 }}>種類</span><span style={secondary}>{CalendarKinds.title(calendar.kind)}</span></Row>
            {calendar.requireApproval && <Row last><span style={{ flex: 1 }}>参加</span><span style={secondary}>許可制</span></Row>}
          </Section>
        )}
        {calendar.status === "active" && (
          <OvernightLookSection value={overnight} onChange={changeOvernight} extra={
            <Row chevron last onClick={() => nav.push(<MemberColorsView calendar={calendar} members={members} myUid={uid} />)}>
              <span style={{ flex: 1 }}>参加者ごとの色</span>
            </Row>
          } />
        )}
        {calendar.status === "pending" ? (
          <Section><Row last><span>承認待ちです。持ち主が承認すると、予定が見られるようになります。</span></Row></Section>
        ) : (
          <>
            {canManage && (invite ? (
              <InviteSection code={invite} calendarName={calendar.name} onReissue={async () => {
                const renewed = await calendars.reissueInvite(calendar);
                if (renewed) setInvite(renewed);
              }} />
            ) : calendars.errorMessage ? (
              <Section header="招待"><Row last><span style={{ color: "var(--system-red)" }}>{calendars.errorMessage}</span></Row></Section>
            ) : (
              <Section header="招待"><Row last><Spinner /></Row></Section>
            ))}
            <Section header="参加者">
              {members.map((m, i) => (
                <Row key={m.id} last={i === members.length - 1}>
                  <UserAvatar uid={m.id} name={m.displayName} avatar={m.avatar} size={30} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{m.displayName || "(名前なし)"}</div>
                    {m.isOwner && calendar.kind === "oneway" ? <div style={{ fontSize: 13, ...secondary }}>持ち主</div>
                      : m.status === "pending" ? <div style={{ fontSize: 13, color: "var(--system-orange)" }}>承認待ち</div> : null}
                  </div>
                  {canManage && m.id !== uid && (
                    <>
                      {m.status === "pending" && <button type="button" onClick={() => void approve(m)} style={{ color: "var(--accent)", fontSize: 17, padding: "0 6px" }}>承認</button>}
                      <button type="button" onClick={() => void removeMember(m)} style={{ color: "var(--system-red)", fontSize: 17, padding: "0 6px" }}>{m.status === "pending" ? "却下" : "削除"}</button>
                    </>
                  )}
                </Row>
              ))}
            </Section>
            <Section header="相手に見える自分の名前">
              <Row last><input value={displayName} placeholder="名前" onChange={(e) => setDisplayName(e.target.value)} style={inputStyle} /></Row>
            </Section>
            <Section header="アバター" footer="この共有カレンダーの中で、あなたの予定のそばに表示されます。写真は正方形に切り取って丸く表示します。">
              <Row last>
                <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 0", width: "100%" }}>
                  <div style={{ display: "flex", gap: 16 }}>
                    {/* 名前の頭文字。タップすると頭文字に切り替わり、もう一度で背景の色を選べる */}
                    <button type="button" aria-label="名前の頭文字" aria-pressed={isInitialMode} style={ring(isInitialMode)} onClick={() => {
                      if (isInitialMode) setShowBackgroundColors((v) => !v);
                      else {
                        setAvatar("");
                        setShowBackgroundColors(false);
                      }
                    }}>
                      <UserAvatar uid={uid ?? ""} name={displayName} avatar={isInitialMode ? avatar : ""} size={48} />
                    </button>
                    {/* 写真から選ぶ。選んだ写真があれば、それを丸く見せる */}
                    <button type="button" aria-label="写真から選ぶ" style={ring(AvatarPhoto.isPhoto(avatar))} onClick={() => void photo.pick()}>
                      {AvatarPhoto.isPhoto(avatar) ? <UserAvatar uid={uid ?? ""} name={displayName} avatar={avatar} size={48} /> : (
                        <span style={{ width: 48, height: 48, flex: "none", borderRadius: "50%", background: "var(--tertiary-system-fill)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>
                          <ImageGlyph />
                        </span>
                      )}
                    </button>
                  </div>
                  {isInitialMode && showBackgroundColors && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <span style={{ fontSize: 12, ...secondary }}>頭文字の背景の色</span>
                      <div style={{ display: "flex", gap: 12, overflowX: "auto", padding: 5 }}>
                        <Swatch hex={AvatarStyle.color(uid ?? "")} selected={avatar === ""} label="自動" onClick={() => setAvatar("")} />
                        {backgroundChoices.map((hex) => (
                          <Swatch key={hex} hex={hex} selected={AvatarStyle.customBackground(avatar) === hex} label={hex} onClick={() => setAvatar(AvatarStyle.backgroundPrefix + hex)} />
                        ))}
                        <button type="button" aria-label="好きな色" onClick={() => colorInput.current?.click()}
                          style={{ position: "relative", width: 30, height: 30, flex: "none", borderRadius: "50%", background: "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)" }}>
                          <input ref={colorInput} type="color" value={initialBackground} onChange={(e) => setAvatar(AvatarStyle.backgroundPrefix + e.target.value)}
                            style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%" }} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </Row>
            </Section>
            <SharedAnniversarySection calendar={calendar} canWrite={canShareMine} names={Object.fromEntries(members.map((m) => [m.id, m.displayName]))} myUid={uid} displayName={displayName} />
            {canShareMine && (
              <>
                <Section header="共有のしかた" footer={shareManual
                  ? "予定を入れても、すぐには共有されません。「共有の内容を確認する」で、新しく共有される予定と、共有から消える予定をカレンダーで見て、よければ共有します。確認するまで、相手には前回の内容のまま見えます。"
                  : "予定を入れたり直したりすると、すぐに相手のカレンダーに反映されます。"}>
                  <Row last={!(shareManual && calendar.myShareManual)}>
                    <span style={{ flex: 1 }}>共有のしかた</span>
                    <TwoWayPicker title="共有のしかた" selection={shareManual} onChange={setShareManual} first={["自動", false]} second={["手動(確認してから)", true]} />
                  </Row>
                  {/* 手動に切り替えて保存したあとに、確認を開ける */}
                  {shareManual && calendar.myShareManual && (
                    <Row last chevron onClick={() => setReviewing(true)}>
                      <span style={{ flex: 1, color: "var(--accent)", fontWeight: 600 }}>共有の内容を確認する</span>
                      {n > 0 && <span style={{ fontSize: 13, fontWeight: 700, color: "#fff", background: "var(--system-red)", borderRadius: 11, minWidth: 22, height: 22, padding: "0 7px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n}</span>}
                    </Row>
                  )}
                </Section>
                <ShareItemsSection selection={shared} onChange={setShared} />
              </>
            )}
          </>
        )}
        {!isOwner && !isLastMember ? (
          <Section footer={calendar.kind === "mutual" ? "退出すると、残った人にお知らせが出ます。もう一度参加するには、招待が必要です。" : undefined}>
            <Row last onClick={() => void leave()}><span style={{ color: "var(--system-red)" }}>このカレンダーから退出</span></Row>
          </Section>
        ) : (
          <Section footer={isLastMember
            ? "あなたが最後の1人です。削除すると、共有カレンダーの中で作った予定も消えます。それぞれの元の予定は消えません。"
            : "参加者の画面からも消えます。共有カレンダーの中で作った予定も消えます。それぞれの元の予定は消えません。"}>
            <Row last onClick={() => void deleteCalendar()}><span style={{ color: "var(--system-red)" }}>このカレンダーを削除</span></Row>
          </Section>
        )}
      </Form>
      {photo.sheet}
      <ShareReviewSheet calendar={calendar} open={reviewing} onClose={() => setReviewing(false)} />
      <CalendarBackgroundSheet open={showCalendarBackground} onClose={() => setShowCalendarBackground(false)} title="カレンダー背景" shared
        selection={calendarBackgroundKey} onChange={(key) => {
          setCalendarBackgroundKey(key);
          void sharedView.setBackground(key, calendar.id);
        }}
        previewStore={sharedView.calendar?.id === calendar.id ? sharedView.store : null} />
    </>
  );
}

function ImageGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

function Swatch({ hex, selected, label, onClick }: { hex: string; selected: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-pressed={selected} onClick={onClick}
      style={{ width: 30, height: 30, flex: "none", borderRadius: "50%", background: hex, boxShadow: selected ? "0 0 0 3px var(--secondary-system-grouped-background), 0 0 0 5px var(--label)" : "none" }} />
  );
}

// MARK: 招待

/** 招待の表示。QR(画像で保存できる)とリンク(InviteSection) */
function InviteSection({ code, calendarName, onReissue }: { code: InviteCode; calendarName: string; onReissue?: () => Promise<void> }) {
  const link = code.link;
  const src = useMemo(() => QRCode.canvas(link).toDataURL("image/png"), [link]);
  const [notice, setNotice] = useState<string | null>(null);
  const show = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 2500);
  };
  const save = () => {
    const a = document.createElement("a");
    a.href = QRCode.canvas(link, 10, 40).toDataURL("image/png");
    a.download = `${calendarName || "招待"}-QR.png`;
    a.click();
    show("QR コードを保存しました");
  };
  // QR コードを長押しすると、画像の保存と、招待の作り直しのメニューが出る(普段は使わない機能)
  const menu = async () => {
    const buttons = [{ label: "画像を保存" }, ...(onReissue ? [{ label: "招待を作り直す", role: "destructive" as const }] : []), { label: "キャンセル", role: "cancel" as const }];
    const i = await actionSheet({ buttons });
    if (i === 0) save();
    else if (i === 1 && onReissue) {
      if (!(await confirmDialog({ title: "招待を作り直しますか?", message: "いまの QR コードと招待リンクは使えなくなります。すでに参加している人は、そのままです。", confirm: "作り直す", destructive: true }))) return;
      await onReissue();
      show("新しい招待に変わりました");
    }
  };
  const press = useTapAndLongPress(() => {}, () => void menu());
  const share = async () => {
    const text = `シフトパレットの共有カレンダー「${calendarName}」に招待されました。`;
    try {
      if (navigator.share) await navigator.share({ text, url: link });
      else {
        await navigator.clipboard.writeText(`${text}\n${link}`);
        show("招待リンクをコピーしました");
      }
    } catch {
      // 送るのをやめたとき
    }
  };
  return (
    <Section header="招待">
      <Row>
        <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "6px 0" }}>
          {/* 白い板に乗せて、周りに白い余白(クワイエットゾーン)をつける(ダークモードでも読み取れるように) */}
          <div style={{ background: "#fff", padding: 14, borderRadius: 12, lineHeight: 0 }}>
            <img src={src} alt="招待の QR コード" width={200} height={200} {...press} onContextMenu={(e) => e.preventDefault()}
              style={{ display: "block", imageRendering: "pixelated", WebkitTouchCallout: "none", userSelect: "none" } as React.CSSProperties} draggable={false} />
          </div>
          {notice && <span style={{ fontSize: 12, ...secondary }}>{notice}</span>}
        </div>
      </Row>
      <Row last onClick={() => void share()}>
        <Share2 size={18} color="var(--accent)" />
        <span style={{ color: "var(--accent)" }}>招待リンクを送る</span>
      </Row>
    </Section>
  );
}
