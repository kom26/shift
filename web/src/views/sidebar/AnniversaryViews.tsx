import { Plus } from "lucide-react";
import { useState } from "react";
import { anniversaryIconLabel, anniversaryIcons, dateText, elapsedText, isAccountBirthday, newAnniversary, type Anniversary } from "../../core/anniversary";
import { Rules } from "../../core/rules";
import { defaultColors } from "../../core/shiftEvent";
import { useApp, useObserve, useOwnStore, useStore } from "../../state/app";
import { confirmDialog } from "../common/Dialog";
import { Form, MenuPickerRow, Row, Section, SwipeRow, ToggleRow } from "../common/Form";
import { AnniversaryIcon } from "../common/icons";
import { useNav } from "../common/NavStack";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";

const secondary = { color: "var(--secondary-label)" } as const;

/** 設定 → 記念日・誕生日 の一覧(AnniversaryViews.swift)。タップで詳細 */
export function AnniversaryListView() {
  const store = useOwnStore();
  const nav = useNav();
  const [adding, setAdding] = useState(false);
  const today = Rules.today();
  return (
    <>
      <NavBar title="記念日・誕生日" leading={<BarButton onClick={nav.pop}>戻る</BarButton>}
        trailing={<button type="button" aria-label="追加" onClick={() => setAdding(true)} style={{ color: "var(--accent)", padding: 8 }}><Plus size={22} /></button>} />
      <Form>
        <Section>
          {store.anniversaries.length === 0 && <Row last><span style={secondary}>登録されていません</span></Row>}
          {store.anniversaries.map((a, i) => (
            // 自分の誕生日は、ここでは消せない(アカウント設定で、登録をやめる)
            <SwipeRow key={a.id} enabled={!isAccountBirthday(a)} onDelete={() => store.deleteAnniversary(a.id)}>
              <Row chevron last={i === store.anniversaries.length - 1} onClick={() => nav.push(<AnniversaryDetailPage id={a.id} />)}>
                <AnniversaryIcon icon={a.icon} color={a.color} size={22} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div>{a.name || "(名前なし)"}</div>
                  <div style={{ fontSize: 12, ...secondary }}>{dateText(a)}</div>
                </div>
                {elapsedText(a, today) && <span style={{ fontSize: 15, fontVariantNumeric: "tabular-nums", ...secondary }}>{elapsedText(a, today)}</span>}
              </Row>
            </SwipeRow>
          ))}
        </Section>
      </Form>
      <AnniversaryEditorSheet open={adding} onClose={() => setAdding(false)} item={null} />
    </>
  );
}

/** 詳細の中身(名前・日付・経過・繰り返し・メモ)。asOf はタップした日(年齢などをその日時点で出す) */
function AnniversaryDetailBody({ a, asOf }: { a: Anniversary; asOf: string }) {
  const e = elapsedText(a, asOf);
  return (
    <Form>
      <Section>
        <Row>
          <AnniversaryIcon icon={a.icon} color={a.color} size={36} />
          <div style={{ flex: 1, minWidth: 0, paddingLeft: 4 }}>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{a.name || "(名前なし)"}</div>
            <div style={secondary}>{dateText(a)}</div>
          </div>
        </Row>
        {e && <Row><span style={{ flex: 1 }}>{a.kind === "birthday" ? "年齢" : "経過"}</span><span style={secondary}>{e}</span></Row>}
        <Row last={a.kind !== "anniversary"}><span style={{ flex: 1 }}>種類</span><span style={secondary}>{a.kind === "birthday" ? "誕生日" : "記念日"}</span></Row>
        {a.kind === "anniversary" && <Row last><span style={{ flex: 1 }}>くり返し</span><span style={secondary}>{a.monthly ? "毎月" : "毎年"}</span></Row>}
      </Section>
      {a.memo && <Section header="メモ"><Row last><span style={{ whiteSpace: "pre-wrap" }}>{a.memo}</span></Row></Section>}
    </Form>
  );
}

/**
 * 詳細の「編集」。共有カレンダーを開いているときは、共有カレンダーに保存する(入れた人のまま)。
 * 共有カレンダーの、連動した誕生日は、本人しか消せない
 */
function useAnniversaryEditing(a: Anniversary) {
  const { sharedView } = useApp();
  useObserve(sharedView);
  const cid = sharedView.calendar?.id;
  if (!sharedView.isOpen || !cid) return { canEdit: true, onCommit: undefined, onRemove: undefined };
  return {
    canEdit: sharedView.canEditAnniversary(a.id),
    onCommit: (x: Anniversary) => void sharedView.saveAnniversary(x, cid, sharedView.anniversaryOwners[x.id]),
    onRemove: isAccountBirthday(a) && sharedView.anniversaryOwners[a.id] !== sharedView.myUid ? undefined : () => void sharedView.removeAnniversary(a.id, cid),
  };
}

/** 一覧から開く詳細(戻るボタンつき) */
function AnniversaryDetailPage({ id }: { id: string }) {
  const store = useStore();
  const nav = useNav();
  const [editing, setEditing] = useState(false);
  const a = store.anniversaries.find((x) => x.id === id);
  return (
    <>
      <NavBar title="詳細" leading={<BarButton onClick={nav.pop}>戻る</BarButton>}
        trailing={a ? <EditButton a={a} onEdit={() => setEditing(true)} /> : undefined} />
      {a ? <AnniversaryDetailBody a={a} asOf={Rules.today()} /> : <Deleted />}
      {a && <EditorFor a={a} open={editing} onClose={() => setEditing(false)} />}
    </>
  );
}

function EditButton({ a, onEdit }: { a: Anniversary; onEdit: () => void }) {
  const { canEdit } = useAnniversaryEditing(a);
  return canEdit ? <BarButton onClick={onEdit}>編集</BarButton> : null;
}

function EditorFor({ a, open, onClose }: { a: Anniversary; open: boolean; onClose: () => void }) {
  const { onCommit, onRemove } = useAnniversaryEditing(a);
  return <AnniversaryEditorSheet open={open} onClose={onClose} item={a} onCommit={onCommit} onRemove={onRemove} />;
}

function Deleted() {
  return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", ...secondary }}>削除されました</div>;
}

/** カレンダーのアイコン・日の一覧から開く詳細(閉じるボタンつき)(AnniversaryDetailSheet) */
export function AnniversaryDetailSheet({ target, onClose }: { target: { id: string; asOf: string } | null; onClose: () => void }) {
  return (
    <Sheet open={target !== null} onClose={onClose} detents={["medium", "large"]}>
      {target && <DetailSheetBody id={target.id} asOf={target.asOf} />}
    </Sheet>
  );
}

function DetailSheetBody({ id, asOf }: { id: string; asOf: string }) {
  const store = useStore();
  const { close } = useSheet();
  const [editing, setEditing] = useState(false);
  const a = store.anniversaries.find((x) => x.id === id);
  return (
    <>
      <NavBar title="詳細" leading={<BarButton onClick={close}>閉じる</BarButton>}
        trailing={a ? <EditButton a={a} onEdit={() => setEditing(true)} /> : undefined} />
      {a ? <AnniversaryDetailBody a={a} asOf={asOf} /> : <Deleted />}
      {a && <EditorFor a={a} open={editing} onClose={() => setEditing(false)} />}
    </>
  );
}

/**
 * 記念日・誕生日の編集(AnniversaryEditor)。
 * onCommit・onRemove があれば(共有カレンダーの中)、自分の端末に保存せず、それで渡す
 */
export function AnniversaryEditorSheet({ open, onClose, item, onCommit, onRemove }: {
  open: boolean; onClose: () => void; item: Anniversary | null; onCommit?: (a: Anniversary) => void; onRemove?: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose}>
      {open && <AnniversaryEditor item={item} onCommit={onCommit} onRemove={onRemove} />}
    </Sheet>
  );
}

function AnniversaryEditor({ item, onCommit, onRemove }: { item: Anniversary | null; onCommit?: (a: Anniversary) => void; onRemove?: () => void }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const [a, setA] = useState<Anniversary>(() => item ?? newAnniversary());
  const [knowsYear, setKnowsYear] = useState(item?.year !== undefined);
  const [yearValue, setYearValue] = useState(item?.year ?? 2000);
  const thisYear = Rules.ymd(Rules.today()).year;
  // 自分の誕生日は、アイコンと色だけ変えられる(ほかは、アカウント設定から)
  const locked = isAccountBirthday(a);
  const lockStyle = locked ? { opacity: 0.5, pointerEvents: "none" as const } : undefined;
  const set = (p: Partial<Anniversary>) => setA((x) => ({ ...x, ...p }));
  const years: [string, number][] = [];
  for (let y = thisYear; y >= 1900; y--) years.push([`${y}年`, y]);
  const months: [string, number][] = Array.from({ length: 12 }, (_, i) => [`${i + 1}月`, i + 1]);
  const days: [string, number][] = Array.from({ length: 31 }, (_, i) => [`${i + 1}日`, i + 1]);

  const save = () => {
    const out: Anniversary = { ...a, name: a.name.trim() };
    if (knowsYear) out.year = yearValue;
    else delete out.year;
    if (out.kind === "birthday") out.monthly = false;
    if (onCommit) onCommit(out);
    else store.saveAnniversary(out);
    close();
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: "削除しますか?", confirm: "削除", destructive: true }))) return;
    if (onRemove) onRemove();
    else store.deleteAnniversary(a.id);
    close();
  };

  return (
    <>
      <NavBar title={item === null ? "記念日・誕生日を追加" : "編集"} leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold onClick={save} disabled={!a.name.trim()}>保存</BarButton>} />
      <Form>
        {locked && (
          <Section><Row last><span style={{ fontSize: 13, ...secondary }}>自分の誕生日はアカウント設定からのみ変更できます。</span></Row></Section>
        )}
        <div style={lockStyle}>
          <Section>
            <Row>
              <span style={{ flex: 1 }}>種類</span>
              <TwoWayPicker<Anniversary["kind"]> title="種類" selection={a.kind} onChange={(k) => set({ kind: k })} first={["誕生日", "birthday"]} second={["記念日", "anniversary"]} />
            </Row>
            <Row last>
              <input value={a.name} placeholder="名前(記念日の名前でもOK)" onChange={(e) => set({ name: e.target.value })}
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
            </Row>
          </Section>
          <Section>
            {a.kind === "anniversary" && (
              <Row>
                <span style={{ flex: 1 }}>くり返し</span>
                <TwoWayPicker title="くり返し" selection={a.monthly} onChange={(m) => set({ monthly: m })} first={["毎年", false]} second={["毎月", true]} />
              </Row>
            )}
            <ToggleRow label={a.kind === "birthday" ? "生まれ年を入力" : "年を入力"} checked={knowsYear} onChange={setKnowsYear} />
            {knowsYear && <MenuPickerRow label="年" value={yearValue} options={years} onChange={setYearValue} />}
            <MenuPickerRow label="月" value={a.month} options={months} onChange={(m) => set({ month: m })} />
            <MenuPickerRow label="日" value={a.day} options={days} onChange={(d) => set({ day: d })} last />
          </Section>
        </div>
        <Section header="アイコン">
          <Row>
            <div style={{ display: "flex", gap: 14 }}>
              {anniversaryIcons.map((ic) => (
                <button key={ic} type="button" aria-label={anniversaryIconLabel[ic]} aria-pressed={a.icon === ic} onClick={() => set({ icon: ic })}
                  style={{ padding: 8, borderRadius: 10, background: "var(--secondary-system-fill)", outline: a.icon === ic ? "2px solid var(--accent)" : "none", outlineOffset: -2 }}>
                  <AnniversaryIcon icon={ic} color={a.color} size={28} />
                </button>
              ))}
            </div>
          </Row>
          <Row last>
            <div style={{ display: "flex", gap: 10, overflowX: "auto", padding: 4 }}>
              {defaultColors.map((c) => (
                <button key={c} type="button" aria-label={c} aria-pressed={a.color === c} onClick={() => set({ color: c })}
                  style={{ width: 26, height: 26, flex: "none", borderRadius: "50%", background: c, boxShadow: a.color === c ? "0 0 0 2px var(--secondary-system-grouped-background), 0 0 0 5px var(--accent)" : "none", margin: 3 }} />
              ))}
            </div>
          </Row>
        </Section>
        <div style={lockStyle}>
          <Section header="メモ">
            <Row last>
              <textarea value={a.memo} placeholder="メモ(任意)" rows={2} onChange={(e) => set({ memo: e.target.value })}
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17, resize: "none", fieldSizing: "content", minHeight: 44, maxHeight: 150 } as React.CSSProperties} />
            </Row>
          </Section>
        </div>
        {item !== null && (!locked || onRemove !== undefined) && (
          <Section>
            <Row last onClick={() => void remove()}><span style={{ color: "var(--system-red)" }}>削除</span></Row>
          </Section>
        )}
      </Form>
    </>
  );
}
