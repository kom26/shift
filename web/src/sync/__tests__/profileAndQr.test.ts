import { describe, expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { QRCode } from "../../views/shared/qrCode";
import { AvatarStyle } from "../../core/avatarStyle";
import { ProfileSettings } from "../profileSettings";

/** CalendarServiceTests.swift の ProfileAndAvatarTests と QR コード、SharedEventsTests.swift のアバター */
describe("ProfileAndAvatarTests", () => {
  test("profileNameFallsBackToTheLinkedNameAndCanBeOverridden", () => {
    const profile = new ProfileSettings(new MemoryDefaults());
    const linked = { uid: "u", name: "田中 花子", email: "hana@example.com", provider: "Apple" };
    expect(profile.displayName(linked)).toBe("田中 花子");
    profile.customName = "  はな  ";
    expect(profile.displayName(linked)).toBe("はな");
    profile.customName = "";
    const noName = { uid: "u", name: null, email: "hana@example.com", provider: "Google" };
    expect(profile.displayName(noName)).toBe("hana");
    expect(profile.displayName(null)).toBe("");
  });

  test("profileIsKeptAcrossInstances", () => {
    const d = new MemoryDefaults();
    const a = new ProfileSettings(d);
    a.customName = "はな";
    a.avatar = "img:AAAA";
    const b = new ProfileSettings(d);
    expect(b.customName).toBe("はな");
    expect(b.avatar).toBe("img:AAAA");
  });

  test("avatarBackgroundCanBeChosenForTheInitial", () => {
    expect(AvatarStyle.customBackground("")).toBeNull();
    expect(AvatarStyle.customBackground("img:AAAA")).toBeNull();
    expect(AvatarStyle.customBackground("bg:#e0707a")).toBe("#e0707a");
  });

  test("avatarColorIsStableAndInitialIsTheFirstCharacter", () => {
    expect(AvatarStyle.color("abc123")).toBe(AvatarStyle.color("abc123"));
    expect(AvatarStyle.initial(" ゆう ")).toBe("ゆ");
    expect(AvatarStyle.initial("")).toBe("?");
  });
});

describe("QRCode", () => {
  /** iOS の qrCodeIsDrawnForTheLinkAndPaddedForSaving に当たる(画像は jsdom で描けないので、点の並びを確かめる) */
  test("qrCodeIsDrawnForTheLink", () => {
    const m = QRCode.matrix("https://shift-palette.web.app/join/abc-def");
    expect(m.length).toBeGreaterThan(20);
    expect(m.every((row) => row.length === m.length)).toBe(true);
    // 左上の位置合わせの模様(7x7 の枠)
    expect(m[0].slice(0, 7).every(Boolean)).toBe(true);
  });
});
