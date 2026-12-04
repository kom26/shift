import { useEffect, useState } from "react";
import { useApp, useObserve } from "../../state/app";
import { showDialog, confirmDialog } from "../common/Dialog";
import { Form, MenuPickerRow, Row, Section, ToggleRow } from "../common/Form";
import { Rules } from "../../core/rules";
import { ProfileSettings } from "../../sync/profileSettings";
import { useOwnStore } from "../../state/app";
import { AvatarEditCircle } from "../shared/calendarIcons";
import { Spinner } from "../shared/CalendarLookViews";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { UserAvatar } from "../common/UserAvatar";

/** 日時の表示(「2026/12/03 17:40」) */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * 設定の「アカウント」(AccountSection.swift)。ログインは任意で、していなくても今までどおり使える。
 * Firebase の設定が無い(まだ用意していない)ときは、出さない
 */
export function AccountSection() {
  const { auth, sync, profile } = useApp();
  useObserve(auth);
  useObserve(sync.status);
  useObserve(profile);
  const [editingProfile, setEditingProfile] = useState(false);
  useEffect(() => {
    const msg = auth.errorMessage;
    if (!msg) return;
    auth.setError(null);
    void showDialog({ title: "エラー", message: msg, buttons: [{ label: "OK", bold: true }] });
  }, [auth, auth.errorMessage]);
  if (!auth.available) return null;
  const account = auth.account;
  if (account) {
    const shown = profile.displayName(account);
    return (
      <Section header="アカウント">
        {/* 名前(とアバター)をタップすると、アプリの中での表示を直せる */}
        <Row chevron onClick={() => setEditingProfile(true)}>
          <UserAvatar uid={account.uid} name={shown} avatar={profile.avatar} size={40} />
          <div style={{ flex: 1 }}>
            <div>{shown || "ログイン中"}</div>
            <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{account.provider} でログイン中</div>
          </div>
        </Row>
        {/* ログインしているあいだは、いつも出す(まだ同期していなければ、その旨) */}
        <Row last>
          <span style={{ flex: 1 }}>最後の同期</span>
          <span style={{ color: "var(--secondary-label)" }}>{sync.status.lastSync ? formatDateTime(sync.status.lastSync) : "まだ同期していません"}</span>
        </Row>
        <ProfileSheet open={editingProfile} onClose={() => setEditingProfile(false)} />
      </Section>
    );
  }
  return (
    <Section header="アカウント" footer="アカウント登録かログインすると、予定などがアカウントに保存され、機種変更でも引き継げます。「共有カレンダー」と「画像から予定追加」は、アカウントが必要です。">
      <div style={{ padding: "8px 16px 4px" }}>
        <button type="button" onClick={() => void auth.signInWithApple()} disabled={auth.busy}
          style={{ width: "100%", height: 44, borderRadius: 8, background: "var(--label)", color: "var(--system-background)", fontSize: 17, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <span aria-hidden style={{ fontSize: 19 }}></span> Apple でサインイン
        </button>
      </div>
      <div style={{ padding: "4px 16px 8px" }}>
        <button type="button" onClick={() => void auth.signInWithGoogle()} disabled={auth.busy}
          style={{ width: "100%", height: 44, borderRadius: 8, border: "1px solid rgb(from var(--secondary-label) r g b / 0.5)", fontSize: 17, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <span aria-hidden style={{ width: 20, height: 20, flex: "none", borderRadius: "50%", background: "var(--label)", color: "var(--system-background)", fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>G</span>
          Google でサインイン
        </button>
      </div>
    </Section>
  );
}

/** アカウントの「名前とアバター」を直す画面(ProfileEditSheet)。ここで決めたものが、共有カレンダーを作る・参加するときの初期値になる */
function ProfileSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      {open && <Profile />}
    </Sheet>
  );
}

function Profile() {
  const { auth, profile, sharedView } = useApp();
  const store = useOwnStore();
  const { close } = useSheet();
  const [name, setName] = useState(profile.customName);
  const [avatar, setAvatar] = useState(profile.avatar);
  /** 誕生日(登録すると、誕生日・記念日に自動で入る) */
  const b = store.myBirthday;
  const [hasBirthday, setHasBirthday] = useState(b !== undefined);
  const [knowsYear, setKnowsYear] = useState(b?.year !== undefined);
  const [birthYear, setBirthYear] = useState(b?.year ?? 2000);
  const [birthMonth, setBirthMonth] = useState(b?.month ?? 1);
  const [birthDay, setBirthDay] = useState(b?.day ?? 1);
  const providerName = ProfileSettings.providerName(auth.account);
  const shownName = name.trim() || providerName;
  const thisYear = Rules.ymd(Rules.today()).year;
  const years: [string, number][] = [];
  for (let y = thisYear; y >= 1900; y--) years.push([`${y}年`, y]);

  const save = () => {
    profile.customName = name.trim();
    profile.avatar = avatar;
    // 自分の誕生日を、誕生日・記念日に入れる(名前を変えたときも、名前を合わせる)
    if (hasBirthday) store.setMyBirthday(shownName, knowsYear ? birthYear : undefined, birthMonth, birthDay);
    else store.clearMyBirthday();
    // 共有カレンダーに入れてある自分の誕生日も、合わせる
    void sharedView.syncMyBirthday(store.myBirthday ?? null);
    close();
  };
  return (
    <>
      <NavBar title="名前とアバター" leading={<BarButton onClick={close}>キャンセル</BarButton>} trailing={<BarButton bold onClick={save}>保存</BarButton>} />
      <Form>
        <Section header="名前とアバター">
          <Row last style={{ gap: 14, padding: "10px 16px" }}>
            <AvatarEditCircle avatar={avatar} onChange={setAvatar} uid={auth.account?.uid ?? ""} name={shownName} size={64} />
            <input value={name} placeholder={providerName || "名前"} onChange={(e) => setName(e.target.value)}
              style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
          </Row>
        </Section>
        {name.trim() !== "" && providerName !== "" && (
          <Section>
            <Row last onClick={() => setName("")}><span style={{ color: "var(--accent)" }}>連携した名前({providerName})に戻す</span></Row>
          </Section>
        )}
        <Section header="誕生日">
          <ToggleRow label="誕生日を登録" checked={hasBirthday} onChange={setHasBirthday} last={!hasBirthday} />
          {hasBirthday && (
            <>
              <ToggleRow label="生まれ年も入力" checked={knowsYear} onChange={setKnowsYear} />
              {knowsYear && <MenuPickerRow label="年" value={birthYear} options={years} onChange={setBirthYear} />}
              <MenuPickerRow label="月" value={birthMonth} options={Array.from({ length: 12 }, (_, i) => [`${i + 1}月`, i + 1] as [string, number])} onChange={setBirthMonth} />
              <MenuPickerRow label="日" value={birthDay} options={Array.from({ length: 31 }, (_, i) => [`${i + 1}日`, i + 1] as [string, number])} onChange={setBirthDay} last />
            </>
          )}
        </Section>
        <AccountManageSection onDone={close} />
      </Form>
    </>
  );
}

/** ログアウトとアカウントの削除(AccountManageSection.swift) */
function AccountManageSection({ onDone }: { onDone: () => void }) {
  const { auth, sync, store, calendars, sharedView, defaults } = useApp();
  useObserve(calendars);
  const [checking, setChecking] = useState(false);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const uid = auth.account?.uid ?? null;
  /** 見せるだけのカレンダーの持ち主(先にカレンダーを削除する)。相互に共有するカレンダーは、退出すれば済む */
  const owned = calendars.calendars.filter((c) => c.kind === "oneway" && c.ownerUid === uid);
  const joined = calendars.calendars.filter((c) => !(c.kind === "oneway" && c.ownerUid === uid));

  /** ログアウトして、端末のデータと設定をまっさらにする。ログインし直すと、アカウントから戻る */
  const performLogout = async () => {
    if (!(await auth.signOut())) return;
    sync.eraseLocalMemo();
    sharedView.close();
    store.wipeLocalData();
    defaults.remove("pending-invites");
    onDone();
  };

  /** ログアウトの前に、すべて保存されているか確かめる。確かめられたら、端末を消してログアウトする */
  const tryLogout = async (): Promise<void> => {
    setChecking(true);
    const check = await sync.prepareLogout();
    setChecking(false);
    if (check.kind === "ready") return performLogout();
    let text = "通信できる場所で、もう一度お試しください。";
    if (check.lastConfirmed) text = formatDateTime(check.lastConfirmed) + " 以降の変更は、アカウントに保存されていません。\n" + text;
    text += "\nこのままログアウトすると、保存されていない変更は消えます。";
    const i = await showDialog({ title: "保存できていないデータがあります", message: text, buttons: [{ label: "もう一度確認" }, { label: "それでもログアウト", role: "destructive" }, { label: "キャンセル", role: "cancel" }] });
    if (i === 0) return tryLogout();
    if (i === 1) return performLogout();
  };

  const confirmMessage = () => {
    const lines: string[] = [];
    if (owned.length) lines.push("見せるだけの共有カレンダー「" + owned.map((c) => c.name).join("」「") + "」は削除されます。");
    if (joined.length) lines.push(`参加している共有カレンダー(${joined.length}件)からは、退会します。`);
    lines.push("この操作は取り消せません。");
    return lines.join("\n");
  };

  const deleteAccount = async () => {
    if (!(await confirmDialog({ title: "アカウントを削除しますか?", message: confirmMessage(), confirm: "削除", destructive: true }))) return;
    setWorking(true);
    setFailed(false);
    try {
      // 見せるだけの共有カレンダーは、削除する(参加者には、削除されたことが知らされる)
      for (const cal of owned) {
        if (sharedView.calendar?.id === cal.id) sharedView.close();
        if (!(await calendars.delete(cal))) {
          setFailed(true);
          return;
        }
      }
      // 参加している共有カレンダーから、先に退会する(連動した誕生日も消える)
      for (const cal of joined) {
        if (sharedView.calendar?.id === cal.id) sharedView.close();
        await sharedView.removeMyLinkedBirthday(cal.id);
        await calendars.leave(cal);
      }
      if (calendars.calendars.length) {
        setFailed(true);
        return;
      }
      // 次にアカウントのデータを消す。削除に失敗したら、端末のデータをもう一度送って元に戻す
      await sync.eraseRemote();
      if (!(await auth.deleteAccount()) && auth.account) await sync.start(auth.account.uid);
    } finally {
      setWorking(false);
    }
  };

  return (
    <Section footer="アカウント削除すると共有カレンダーは全て退出し、見せるだけの共有カレンダーやバックアップが全て削除されます。端末の予定(自分のカレンダー)は残ります。">
      <Row onClick={async () => {
        if (await confirmDialog({ title: "ログアウトしますか?", message: "この端末の予定や設定は、消えます。もう一度ログインすると、アカウントに保存したデータが戻ります。ログアウトの前に、すべてのデータが保存されているか確認します。", confirm: "ログアウト", destructive: true })) void tryLogout();
      }} disabled={checking || working}>
        <span style={{ color: "var(--accent)" }}>ログアウト</span>
      </Row>
      {checking && <Row><Spinner /><span style={{ color: "var(--secondary-label)" }}>保存されているか確認しています…</span></Row>}
      <Row onClick={() => void deleteAccount()} disabled={working} last={!working && !failed}>
        <span style={{ color: "var(--system-red)" }}>アカウントを削除</span>
      </Row>
      {working && <Row last={!failed}><Spinner /><span style={{ color: "var(--secondary-label)" }}>削除しています…</span></Row>}
      {failed && <Row last><span style={{ fontSize: 13, color: "var(--system-red)" }}>共有カレンダーの削除・退会ができませんでした。通信を確認して、もう一度お試しください。</span></Row>}
    </Section>
  );
}
