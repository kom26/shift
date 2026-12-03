import { useEffect, useState } from "react";
import { useApp, useObserve } from "../../state/app";
import { showDialog, confirmDialog } from "../common/Dialog";
import { Form, Row, Section } from "../common/Form";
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
          <span aria-hidden style={{ width: 20, height: 20, borderRadius: "50%", background: "var(--label)", color: "var(--system-background)", fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>G</span>
          Google でサインイン
        </button>
      </div>
    </Section>
  );
}

/**
 * 名前とアバターの画面。いちばん下に、ログアウトとアカウントの削除(AccountManageSection)。
 * アバターの写真・絵文字・色の選び方は、段階 2(共有カレンダー)で AvatarEditCircle を移したときに足す
 */
function ProfileSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      {open && <Profile />}
    </Sheet>
  );
}

function Profile() {
  const { auth, profile } = useApp();
  const { close } = useSheet();
  const [name, setName] = useState(profile.customName);
  const save = () => {
    profile.customName = name.trim();
    close();
  };
  return (
    <>
      <NavBar title="名前とアバター" leading={<BarButton onClick={close}>キャンセル</BarButton>} trailing={<BarButton bold onClick={save}>保存</BarButton>} />
      <Form>
        <Section header="アプリの中での名前" footer="空にすると、ログインしたアカウントの名前を使います。">
          <Row last>
            <input value={name} placeholder={auth.account ? (auth.account.name ?? "") : ""} onChange={(e) => setName(e.target.value)}
              style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
          </Row>
        </Section>
        <AccountManageSection onDone={close} />
      </Form>
    </>
  );
}

/** ログアウトとアカウントの削除(AccountManageSection.swift)。共有カレンダーの退会・削除は、段階 2 でつなぐ */
function AccountManageSection({ onDone }: { onDone: () => void }) {
  const { auth, sync, store } = useApp();
  const [checking, setChecking] = useState(false);
  const [working, setWorking] = useState(false);

  /** ログアウトして、端末のデータと設定をまっさらにする。ログインし直すと、アカウントから戻る */
  const performLogout = async () => {
    if (!(await auth.signOut())) return;
    sync.eraseLocalMemo();
    store.wipeLocalData();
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

  const deleteAccount = async () => {
    if (!(await confirmDialog({ title: "アカウントを削除しますか?", message: "この操作は取り消せません。", confirm: "削除", destructive: true }))) return;
    setWorking(true);
    // アカウントのデータを消す。削除に失敗したら、端末のデータをもう一度送って元に戻す
    const uid = auth.account?.uid;
    await sync.eraseRemote();
    if (!(await auth.deleteAccount()) && uid) await sync.start(uid);
    setWorking(false);
  };

  return (
    <Section footer="アカウント削除すると共有カレンダーは全て退出し、見せるだけの共有カレンダーやバックアップが全て削除されます。端末の予定(自分のカレンダー)は残ります。">
      <Row onClick={async () => {
        if (await confirmDialog({ title: "ログアウトしますか?", message: "この端末の予定や設定は、消えます。もう一度ログインすると、アカウントに保存したデータが戻ります。ログアウトの前に、すべてのデータが保存されているか確認します。", confirm: "ログアウト", destructive: true })) void tryLogout();
      }} disabled={checking || working}>
        <span style={{ color: "var(--accent)" }}>ログアウト</span>
      </Row>
      {checking && <Row><span style={{ color: "var(--secondary-label)" }}>保存されているか確認しています…</span></Row>}
      <Row onClick={() => void deleteAccount()} disabled={working} last={!working}>
        <span style={{ color: "var(--system-red)" }}>アカウントを削除</span>
      </Row>
      {working && <Row last><span style={{ color: "var(--secondary-label)" }}>削除しています…</span></Row>}
    </Section>
  );
}
