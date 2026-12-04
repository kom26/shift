import {
  Briefcase, Building2, Camera, Coffee, Gamepad2, GraduationCap, Heart, House, Image as ImageIcon, Music, ShoppingCart, Star, Users, UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { AvatarStyle } from "../../core/avatarStyle";
import { CalendarIcon } from "../../sync/calendarService";
import { useOwnStore } from "../../state/app";
import { actionSheet, showDialog } from "../common/Dialog";
import { Popover } from "../common/Popover";
import { UserAvatar } from "../common/UserAvatar";
import { ColorRow } from "../editor/ColorRow";
import { AvatarCropSheet } from "./AvatarCropSheet";
import { AvatarPhoto, loadImageFile, pickImageFile } from "./avatarPhoto";

/** iPhone の SF Symbols の名前を、形の近い Lucide の絵に置きかえる(.fill の記号は、中を塗る) */
const symbols: Record<string, { icon: LucideIcon; filled: boolean }> = {
  "person.2.fill": { icon: Users, filled: true },
  "briefcase.fill": { icon: Briefcase, filled: false },
  "building.2.fill": { icon: Building2, filled: false },
  "cart.fill": { icon: ShoppingCart, filled: false },
  "fork.knife": { icon: UtensilsCrossed, filled: false },
  "cup.and.saucer.fill": { icon: Coffee, filled: false },
  "heart.fill": { icon: Heart, filled: true },
  "house.fill": { icon: House, filled: false },
  "star.fill": { icon: Star, filled: true },
  "graduationcap.fill": { icon: GraduationCap, filled: false },
  "music.note": { icon: Music, filled: false },
  "gamecontroller.fill": { icon: Gamepad2, filled: false },
};

/** 記号 1 つ(色は color、無ければ文字の色) */
export function CalendarSymbol({ name, size, color = "currentColor" }: { name: string; size: number; color?: string }) {
  const s = symbols[name] ?? symbols[CalendarIcon.defaultName];
  const I = s.icon;
  return <I size={size} color={color} fill={s.filled ? color : "none"} strokeWidth={2.2} aria-hidden />;
}

function Photo({ icon, size }: { icon: string; size: number }) {
  const src = AvatarStyle.photo(icon);
  return src ? <img src={src} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flex: "none" }} /> : null;
}

/** 共有カレンダーのアイコン。写真なら丸く切り取って、記号なら、そのまま出す(ドロワー・帯の小さい表示用。CalendarIconView) */
export function CalendarIconView({ icon, size = 24 }: { icon: string; size?: number }) {
  if (CalendarIcon.isPhoto(icon)) return <Photo icon={icon} size={size} />;
  const { name, color } = CalendarIcon.split(icon);
  return (
    <span style={{ width: size, display: "inline-flex", justifyContent: "center", flex: "none" }}>
      <CalendarSymbol name={name} size={size * 0.8} color={color ?? "currentColor"} />
    </span>
  );
}

/** 予定の行につける、共有カレンダーのアイコン(丸)(CalendarBadge) */
export function CalendarBadge({ icon, size = 28 }: { icon: string; size?: number }) {
  if (CalendarIcon.isPhoto(icon)) return <Photo icon={icon} size={size} />;
  const { name, color } = CalendarIcon.split(icon);
  return (
    <span style={{
      width: size, height: size, borderRadius: "50%", flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center",
      background: color ? `rgb(from ${color} r g b / 0.2)` : "var(--accent-soft)",
    }}>
      <CalendarSymbol name={name} size={size * 0.5} color={color ?? "var(--accent)"} />
    </span>
  );
}

/** 共有カレンダーのアイコンを選ぶ(6 つずつ 2 段)(CalendarIconPicker) */
export function CalendarIconPicker({ selection, onChange }: { selection: string; onChange: (icon: string) => void }) {
  const { name: current, color } = CalendarIcon.split(selection);
  const tint = color ?? "var(--accent)";
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 8, padding: "4px 0" }}>
      {CalendarIcon.choices.map((item) => {
        const on = current === item.name;
        return (
          <button key={item.name} type="button" aria-label={item.label} aria-pressed={on}
            onClick={() => onChange(CalendarIcon.join(item.name, color))}
            style={{
              minHeight: 44, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center",
              background: on ? `rgb(from ${tint} r g b / 0.25)` : "var(--tertiary-system-fill)",
              boxShadow: on ? `inset 0 0 0 2px ${tint}` : "none",
            }}>
            <CalendarSymbol name={item.name} size={20} color={tint} />
          </button>
        );
      })}
    </div>
  );
}

/** 写真を選んで、範囲を合わせる画面を開く(写真を選ぶ → AvatarCropSheet) */
export function usePhotoCrop(onDone: (avatar: string) => void) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const pick = async () => {
    const file = await pickImageFile();
    if (!file) return;
    try {
      setImage(await loadImageFile(file));
    } catch {
      await showDialog({ title: "写真を読み込めませんでした", buttons: [{ label: "OK", bold: true }] });
    }
  };
  const sheet = <AvatarCropSheet image={image} onClose={() => setImage(null)} onDone={onDone} />;
  return { pick, sheet };
}

/** カレンダー名の入力。左のアイコンをタップすると、アイコンを選び直せる(記号、または写真)(CalendarNameField) */
export function CalendarNameField({ name, onName, icon, onIcon }: { name: string; onName: (v: string) => void; icon: string; onIcon: (v: string) => void }) {
  const store = useOwnStore();
  const anchor = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const photo = usePhotoCrop(onIcon);
  const { name: symbol, color } = CalendarIcon.split(icon);
  const tint = color ?? "var(--accent)";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, width: "100%" }}>
      <button ref={anchor} type="button" aria-label="アイコンを変える" onClick={() => setPicking(true)} style={{ flex: "none" }}>
        {CalendarIcon.isPhoto(icon) ? <CalendarBadge icon={icon} size={44} /> : (
          <span style={{ width: 44, height: 44, flex: "none", borderRadius: 12, display: "inline-flex", alignItems: "center", justifyContent: "center", background: `rgb(from ${tint} r g b / 0.2)` }}>
            <CalendarSymbol name={symbol} size={20} color={tint} />
          </span>
        )}
      </button>
      <input value={name} placeholder="カレンダー名" onChange={(e) => onName(e.target.value)}
        style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
      <Popover open={picking} anchor={anchor.current} onClose={() => setPicking(false)} width={320}>
        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <CalendarIconPicker selection={icon} onChange={onIcon} />
          {!CalendarIcon.isPhoto(icon) && (
            // アイコンの色(参加者全員に同じ色で見える)。予定の色と同じ、決まった色と好きな色
            <ColorRow color={color ?? "#7a62d9"} onChange={(c) => onIcon(CalendarIcon.join(symbol, c))} recent={store.customColors}
              onDeleteRecent={(c) => store.removeCustomColor(c)} iconPreview={<CalendarSymbol name={symbol} size={28} color={color ?? "#7a62d9"} />} />
          )}
          <button type="button" onClick={() => {
            setPicking(false);
            void photo.pick();
          }} style={{ minHeight: 40, borderRadius: 10, background: "var(--tertiary-system-fill)", fontSize: 15, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <ImageIcon size={17} /> 写真から選ぶ
          </button>
          <button type="button" onClick={() => setPicking(false)}
            style={{ minHeight: 44, borderRadius: 10, background: "var(--accent)", color: "var(--on-accent)", fontSize: 16, fontWeight: 700 }}>
            完了
          </button>
        </div>
      </Popover>
      {photo.sheet}
    </div>
  );
}

/**
 * 名前の横の丸いアバター(AvatarEditCircle)。頭文字のときは、タップして写真を選び、ピンチ・回転で範囲を合わせて決める。
 * 写真のときは、タップして「頭文字に戻す」か「写真を選び直す」を選べる
 */
export function AvatarEditCircle({ avatar, onChange, uid, name, size = 52 }: { avatar: string; onChange: (a: string) => void; uid: string; name: string; size?: number }) {
  const isPhoto = AvatarPhoto.isPhoto(avatar);
  const photo = usePhotoCrop(onChange);
  const tap = async () => {
    if (!isPhoto) return photo.pick();
    const i = await actionSheet({ buttons: [{ label: "写真を選び直す" }, { label: "デフォルトに戻す(頭文字)", role: "destructive" }, { label: "キャンセル", role: "cancel" }] });
    if (i === 0) await photo.pick();
    else if (i === 1) onChange("");
  };
  return (
    <>
      <button type="button" onClick={() => void tap()} aria-label={isPhoto ? "アバター(写真)。タップで変更" : "アバター(頭文字)。タップで写真を選ぶ"}
        style={{ position: "relative", flex: "none", width: size, height: size }}>
        <UserAvatar uid={uid} name={name} avatar={isPhoto ? avatar : ""} size={size} />
        {!isPhoto && (
          // 押すと写真を選べることを、小さなカメラで示す
          <span style={{
            position: "absolute", right: -2, bottom: -2, width: size * 0.36, height: size * 0.36, borderRadius: "50%",
            background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <Camera size={size * 0.2} strokeWidth={2.8} fill="currentColor" stroke="var(--accent)" />
          </span>
        )}
      </button>
      {photo.sheet}
    </>
  );
}
