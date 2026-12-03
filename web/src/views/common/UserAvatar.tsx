import { AvatarStyle } from "../../core/avatarStyle";

/** 参加者・自分のアバター(UserAvatar)。写真・絵文字・頭文字(色は uid から決まる) */
export function UserAvatar({ uid, name, avatar = "", size = 28 }: { uid: string; name: string; avatar?: string; size?: number }) {
  const photo = AvatarStyle.photo(avatar);
  if (photo) return <img src={photo} alt={name || "参加者"} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flex: "none" }} />;
  const custom = AvatarStyle.customBackground(avatar);
  const showsInitial = !avatar || custom !== null;
  return (
    <span aria-label={name || "参加者"}
      style={{ width: size, height: size, borderRadius: "50%", flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", background: custom ?? AvatarStyle.color(uid), color: "#fff", fontWeight: 700, fontSize: size * (showsInitial ? 0.46 : 0.58) }}>
      {showsInitial ? AvatarStyle.initial(name) : avatar}
    </span>
  );
}
