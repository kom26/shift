import { describe, expect, test } from "vitest";
import { ev } from "../../core/__tests__/fixtures";
import { labelNoneColor } from "../../core/eventLabel";
import { Store } from "../../core/store";
import "../../core/storeExtensions";
import { MemoryDefaults } from "../../platform/defaults";
import { CalendarIcon, CalendarService, InviteCode, ShareKey, type CalendarKind, type CalendarMember, type NewCalendar } from "../calendarService";
import { calendarKey, makeShared, Shared, type SharedEvent } from "../sharedEvent";
import { SharedViewState } from "../sharedViewState";
import { FakeCalendars, flush, ListeningEvents, RecordingEvents } from "./calendarFakes";

/** CalendarServiceTests.swift */

function spec(name = "家族", kind: CalendarKind = "mutual", approval = false, keys: string[] = ["w:w1"]): NewCalendar {
  return { name, displayName: "わたし", kind, requireApproval: approval, sharedKeys: keys, icon: CalendarIcon.defaultName, avatar: "" };
}

function service(backing = new FakeCalendars()) {
  return new CalendarService(backing, new MemoryDefaults());
}

describe("CalendarServiceTests", () => {
  test("inviteCodeRoundTripsAndRejectsMalformedText", () => {
    const code = new InviteCode("abc123", "xyz789");
    expect(InviteCode.parse(code.text)?.equals(code)).toBe(true);
    expect(InviteCode.parse(`  ${code.text}\n`)?.equals(code)).toBe(true);
    expect(InviteCode.parse(`https://shift-palette.web.app/join/${code.text}`)?.equals(code)).toBe(true);
    expect(InviteCode.parse("abc123")).toBeNull();
    expect(InviteCode.parse("a-b-c")).toBeNull();
    expect(InviteCode.parse("-xyz")).toBeNull();
    expect(InviteCode.parse("あ-い")).toBeNull();
    expect(InviteCode.parse("")).toBeNull();
  });

  test("inviteLinkContainsTheCodeAndParsesBack", () => {
    const code = new InviteCode("abc123", "xyz789");
    expect(code.link).toBe("https://shift-palette.web.app/join/abc123-xyz789");
    expect(InviteCode.parse(code.link)?.equals(code)).toBe(true);
  });

  test("randomIdsUseOnlySafeCharacters", () => {
    const id = InviteCode.random(16);
    expect(id.length).toBe(16);
    expect(InviteCode.parse(`${id}-${id}`)).not.toBeNull();
  });

  test("shareKeysSeparateWorkplacesFromLabels", () => {
    expect(ShareKey.workplace("w1")).toBe("w:w1");
    expect(ShareKey.label("x")).toBe("l:x");
    expect(ShareKey.label(undefined)).toBe("l:");
  });

  test("createdCalendarAppearsInTheListWithItsSettings", async () => {
    const s = service();
    await s.start("me");
    const made = await s.create(spec("  家族 ", "oneway", true));
    expect(made?.calendar.name).toBe("家族");
    expect(made?.calendar.ownerUid).toBe("me");
    expect(made?.calendar.kind).toBe("oneway");
    expect(made?.calendar.requireApproval).toBe(true);
    expect(s.calendars.map((c) => c.name)).toEqual(["家族"]);
  });

  test("iconsFallBackToTheDefaultWhenUnknown", () => {
    expect(CalendarIcon.choices.length).toBe(12);
    expect(CalendarIcon.resolved("heart.fill")).toBe("heart.fill");
    expect(CalendarIcon.resolved("")).toBe(CalendarIcon.defaultName);
    expect(CalendarIcon.resolved("no.such.symbol")).toBe(CalendarIcon.defaultName);
    expect(CalendarIcon.resolved("img:AAAA")).toBe("img:AAAA");
    expect(CalendarIcon.isPhoto("img:AAAA")).toBe(true);
    expect(CalendarIcon.resolved("img:")).toBe(CalendarIcon.defaultName);
  });

  test("ownerCanChangeNameIconAndApprovalAndOpeningApprovalAdmitsEveryoneWaiting", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create({ ...spec("家族", "mutual", true), icon: "heart.fill" }))!;
    const calendar = made.calendar;
    expect(calendar.icon).toBe("heart.fill");

    const a = service(backing);
    await a.start("a");
    const b = service(backing);
    await b.start("b");
    await a.join(made.invite, "A", []);
    await b.join(made.invite, "B", []);
    expect(backing.membersByCalendar[calendar.id].filter((m) => m.status === "pending").length).toBe(2);

    const ok = await owner.updateCalendar(calendar, "  カップル  ", "house.fill", false);
    expect(ok).toBe(true);
    expect(backing.membersByCalendar[calendar.id].every((m) => m.status === "active")).toBe(true);
    expect(owner.calendars[0].name).toBe("カップル");
    expect(owner.calendars[0].icon).toBe("house.fill");
    expect(owner.calendars[0].requireApproval).toBe(false);
    expect(backing.calendars[calendar.id].name).toBe("カップル");
  });

  test("iconChangeReachesOtherMembersWithoutRestartingTheApp", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create(spec("家族")))!;
    const guest = service(backing);
    await guest.start("you");
    const changed: string[] = [];
    guest.onInfoChange = (c) => changed.push(c.icon);
    await guest.join(made.invite, "あなた", []);
    expect(guest.calendars[0].icon).not.toBe("house.fill");

    expect(await owner.updateCalendar(made.calendar, "うち", "house.fill", false)).toBe(true);
    await flush();
    expect(guest.calendars[0].icon).toBe("house.fill");
    expect(guest.calendars[0].name).toBe("うち");
    expect(changed).toEqual(["house.fill"]);

    await guest.leave(made.calendar);
    expect(backing.infoHandlers[made.calendar.id].size).toBe(1);
  });

  test("approvalReachesAWaitingMemberWithoutRestartingTheApp", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create(spec("家族", "mutual", true)))!;
    const guest = service(backing);
    await guest.start("you");
    const approved: string[] = [];
    guest.onApproved = (c) => approved.push(c.name);
    const joined = await guest.join(made.invite, "あなた", []);
    expect(joined?.status).toBe("pending");

    const waiting: CalendarMember = { id: "you", displayName: "あなた", isOwner: false, status: "pending", sharedKeys: [], avatar: "", shareManual: false };
    expect(await owner.approve(waiting, made.calendar)).toBe(true);
    await flush();
    expect(guest.calendars[0].status).toBe("active");
    expect(approved).toEqual(["家族"]);
  });

  test("refreshPicksUpAnApprovalMadeWhileTheAppWasClosed", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create(spec("家族", "mutual", true)))!;
    const guest = service(backing);
    await guest.start("you");
    await guest.join(made.invite, "あなた", []);
    backing.statusHandlers = {};
    await backing.setStatus(made.calendar.id, "you", "active");
    expect(guest.calendars[0].status).toBe("pending");
    await guest.refresh();
    expect(guest.calendars[0].status).toBe("active");
  });

  test("reissuingTheInviteMakesTheOldCodeUselessAndOnlyTheOwnerCanDoIt", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create(spec("家族", "oneway")))!;
    const old = made.invite;
    const renewed = await owner.reissueInvite(made.calendar);
    expect(renewed).not.toBeNull();
    expect(renewed!.equals(old)).toBe(false);
    const guest = service(backing);
    await guest.start("you");
    expect(await guest.preview(old.text)).toBeNull();
    expect(await guest.preview(renewed!.text)).not.toBeNull();
    expect(await guest.reissueInvite(made.calendar)).toBeNull();
  });

  test("onlyTheOwnerCanChangeTheCalendar", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create(spec("家族", "oneway")))!;
    const member = service(backing);
    await member.start("you");
    const joined = (await member.join(made.invite, "あなた", []))!;
    expect(await member.updateCalendar(joined, "のっとり", "star.fill", true)).toBe(false);
    expect(backing.calendars[made.calendar.id].name).toBe("家族");
    expect(await owner.updateCalendar(made.calendar, "   ", "star.fill", false)).toBe(false);
  });

  test("blankNamesOrSignedOutCreateNothing", async () => {
    const s = service();
    expect(await s.create(spec())).toBeNull();
    await s.start("me");
    expect(await s.create(spec("   "))).toBeNull();
    expect(await s.create({ ...spec(), displayName: "  " })).toBeNull();
    expect(s.calendars).toEqual([]);
  });

  test("previewShowsTheInviteBeforeJoining", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec("家族", "oneway", true)))!;
    const guest = service(backing);
    await guest.start("guest");
    const result = await guest.preview(made.invite.text);
    expect(result?.preview.kind).toBe("oneway");
    expect(result?.preview.requireApproval).toBe(true);
    expect(result?.code.equals(made.invite)).toBe(true);
  });

  test("joiningAMutualCalendarKeepsWhatIShare", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec()))!;
    const guest = service(backing);
    await guest.start("guest");
    const joined = await guest.join(made.invite, "ゲスト", ["l:"]);
    expect(joined?.status).toBe("active");
    const members = await owner.members(made.calendar);
    expect(members?.find((m) => m.id === "guest")?.sharedKeys).toEqual(["l:"]);
  });

  test("joiningAOnewayCalendarSharesNothing", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec("家族", "oneway")))!;
    const guest = service(backing);
    await guest.start("guest");
    await guest.join(made.invite, "ゲスト", ["w:w1"]);
    const members = await owner.members(made.calendar);
    expect(members?.find((m) => m.id === "guest")?.sharedKeys).toEqual([]);
  });

  test("approvalCalendarPutsGuestsOnHoldUntilTheOwnerApproves", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec("家族", "oneway", true)))!;
    const guest = service(backing);
    await guest.start("guest");
    const joined = (await guest.join(made.invite, "ゲスト", []))!;
    expect(joined.status).toBe("pending");
    const pending = (await owner.members(made.calendar))!.find((m) => m.id === "guest")!;
    expect(pending.status).toBe("pending");
    expect(await guest.approve(pending, joined)).toBe(false);
    expect(await owner.approve(pending, made.calendar)).toBe(true);
    expect((await owner.members(made.calendar))!.find((m) => m.id === "guest")?.status).toBe("active");
  });

  test("ownerCanRemoveAGuestButNotThemselves", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec("家族", "oneway")))!;
    const guest = service(backing);
    await guest.start("guest");
    const joined = (await guest.join(made.invite, "ゲスト", []))!;
    const all = (await owner.members(made.calendar))!;
    expect(await owner.remove(all.find((m) => m.isOwner)!, made.calendar)).toBe(false);
    const g = all.find((m) => m.id === "guest")!;
    expect(await guest.remove(g, joined)).toBe(false);
    expect(await owner.remove(g, made.calendar)).toBe(true);
    expect((await owner.members(made.calendar))!.map((m) => m.id)).toEqual(["owner"]);
  });

  test("updatingMySettingsChangesNameAndSharedItems", async () => {
    const s = service();
    await s.start("me");
    const made = (await s.create(spec()))!;
    expect(await s.updateMine(made.calendar, " ゆう ", ["l:", "w:w2"])).toBe(true);
    const me = (await s.members(made.calendar))!.find((m) => m.id === "me");
    expect(me?.displayName).toBe("ゆう");
    expect(me?.sharedKeys).toEqual(["l:", "w:w2"]);
    expect(await s.updateMine(made.calendar, "  ", [])).toBe(false);
  });

  test("invalidOrMalformedCodeShowsAMessage", async () => {
    const s = service();
    await s.start("me");
    expect(await s.preview("c9-wrong")).toBeNull();
    expect(s.errorMessage).toBe("招待コードが無効か、期限が切れています");
    expect(await s.preview("なにか")).toBeNull();
    expect(s.errorMessage).toBe("招待コードの形が正しくありません");
  });

  test("backingFailureSurfacesAsMessageNotCrash", async () => {
    const backing = new FakeCalendars();
    backing.fail = true;
    const s = service(backing);
    await s.start("me");
    expect(await s.create(spec())).toBeNull();
    expect(s.errorMessage).toBe("共有カレンダーを作れませんでした");
    expect(s.busy).toBe(false);
  });

  test("memberCanLeaveButOwnerCannot", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec("家族", "oneway")))!;
    const guest = service(backing);
    await guest.start("guest");
    const joined = (await guest.join(made.invite, "ゲスト", []))!;
    await guest.leave(joined);
    expect(guest.calendars).toEqual([]);
    await owner.leave(made.calendar);
    expect(owner.calendars.map((c) => c.id)).toEqual([made.calendar.id]);
  });

  test("onlyTheOwnerCanDeleteACalendar", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("owner");
    const made = (await owner.create(spec("家族", "oneway")))!;
    const guest = service(backing);
    await guest.start("guest");
    const joined = (await guest.join(made.invite, "ゲスト", []))!;
    expect(await guest.delete(joined)).toBe(false);
    expect(backing.calendars[made.calendar.id]).toBeDefined();
    expect(await owner.delete(made.calendar)).toBe(true);
    expect(owner.calendars).toEqual([]);
    expect(backing.calendars[made.calendar.id]).toBeUndefined();
  });

  test("mutualCalendarHasNoOwnerEveryoneCanManageIt", async () => {
    const backing = new FakeCalendars();
    const a = service(backing);
    await a.start("a");
    const made = (await a.create(spec()))!;
    const b = service(backing);
    await b.start("b");
    const joined = (await b.join(made.invite, "ビー", []))!;
    expect(await b.reissueInvite(joined)).not.toBeNull();
    expect(await b.updateCalendar(joined, "新しい名前", "star.fill", false)).toBe(true);
    const creator = (await b.members(joined))!.find((m) => m.id === "a")!;
    expect(await b.remove(creator, joined)).toBe(true);
    expect((await b.members(joined))!.map((m) => m.id)).toEqual(["b"]);
  });

  test("creatorOfAMutualCalendarCanLeaveAndLastPersonDeletesIt", async () => {
    const backing = new FakeCalendars();
    const a = service(backing);
    await a.start("a");
    const made = (await a.create(spec()))!;
    const b = service(backing);
    await b.start("b");
    const joined = (await b.join(made.invite, "ビー", []))!;
    await a.leave(made.calendar);
    expect(a.calendars).toEqual([]);
    expect(backing.calendars[made.calendar.id]).toBeDefined();
    expect(backing.noticeLog.map((n) => n.kind)).toEqual(["left"]);
    await b.leave(joined);
    expect(b.calendars).toEqual([]);
    expect(backing.calendars[made.calendar.id]).toBeUndefined();
  });

  test("noticesShowOnlyWhatHappenedAfterTheFirstLook", async () => {
    const backing = new FakeCalendars();
    const a = service(backing);
    await a.start(`notice-a-${crypto.randomUUID()}`);
    const made = (await a.create(spec()))!;
    backing.noticeLog = [{ id: "old", kind: "left", name: "むかし", byUid: "x", at: 1 }];
    expect(await a.takeNotices(made.calendar.id)).toEqual([]);
    const later = Math.round(Date.now()) + 1000;
    backing.noticeLog.push({ id: "new", kind: "removed", name: "つぎ", byUid: "x", at: later });
    expect(await a.takeNotices(made.calendar.id)).toEqual(["つぎさんが外されました"]);
    expect(await a.takeNotices(made.calendar.id)).toEqual([]);
  });

  test("stopClearsTheList", async () => {
    const s = service();
    await s.start("me");
    await s.create(spec());
    s.stop();
    expect(s.calendars).toEqual([]);
    expect(await s.create(spec("また"))).toBeNull();
  });
});

function event(id: string, o: { owner?: string; key?: string; start?: string; end?: string; times?: [string, string] } = {}): SharedEvent {
  return makeShared({
    id, ownerUid: o.owner ?? "you", sourceKey: o.key ?? "l:", title: id, startDate: o.start ?? "2026-11-10", endDate: o.end ?? "2026-11-10",
    startTime: o.times?.[0] ?? null, endTime: o.times?.[1] ?? null, allDay: !o.times, name: "", color: "#bec1cc",
  });
}

const emptySpec: NewCalendar = { name: "家族", displayName: "わたし", kind: "mutual", requireApproval: false, sharedKeys: [], icon: CalendarIcon.defaultName, avatar: "" };

describe("SharedDragTests", () => {
  test("movingKeepsTheLengthAndAnUnplacedTimedEventCrossesMidnightWhenNeeded", () => {
    const span = Shared.moved(event("a", { start: "2026-11-10", end: "2026-11-12" }), "2026-11-20");
    expect([span.startDate, span.endDate, span.placed]).toEqual(["2026-11-20", "2026-11-22", true]);

    let night = Shared.unplaced(event("n", { times: ["22:00", "06:30"] }));
    expect([night.placed, night.startDate, night.endDate]).toEqual([false, "", ""]);
    night = Shared.moved(night, "2026-11-30");
    expect([night.placed, night.startDate, night.endDate]).toEqual([true, "2026-11-30", "2026-12-01"]);

    const plain = Shared.moved(Shared.unplaced(event("p", { times: ["17:00", "21:00"] })), "2026-11-08");
    expect(plain.endDate).toBe("2026-11-08");
    expect(Shared.shiftEvent(Shared.unplaced(event("u"))).placed).toBe(false);
    expect(Shared.shiftEvent(Shared.unplaced(event("u"))).startDate).toBeUndefined();
  });

  test("onlyEventsMadeInTheCalendarCanBeDraggedMovedOrReturnedToUnplaced", async () => {
    const s = service();
    await s.start("me");
    const made = (await s.create(emptySpec))!;
    const backing = new RecordingEvents();
    const mine = Shared.newInCalendar("me", "2026-11-10");
    const theirs = event("you_x");
    const myCopy = event("me_y", { owner: "me" });
    backing.docs[made.calendar.id] = [mine, theirs, myCopy];
    const view = new SharedViewState(backing, s, new MemoryDefaults());
    await view.open(made.calendar);

    expect(view.canDrag(mine.id)).toBe(true);
    expect(view.canDrag(theirs.id)).toBe(false);
    expect(view.canDrag(myCopy.id)).toBe(false);

    expect(await view.place(mine.id, "2026-11-15")).toBe(true);
    expect(backing.saved.at(-1)?.startDate).toBe("2026-11-15");
    expect(await view.place(theirs.id, "2026-11-15")).toBe(false);
    expect(await view.place(myCopy.id, "2026-11-15")).toBe(false);
    expect(backing.saved.length).toBe(1);

    expect(await view.unplace(mine.id)).toBe(true);
    expect(backing.saved.at(-1)?.placed).toBe(false);
    expect(backing.saved.at(-1)?.startDate).toBe("");
    expect(view.newUnplacedEvent()?.placed).toBe(false);
  });
});

function plain(id: string, owner: string, key = "l:"): SharedEvent {
  return makeShared({ id, ownerUid: owner, sourceKey: key, title: id, startDate: "2026-11-10", endDate: "2026-11-10", allDay: true, name: "", color: "#bec1cc" });
}

describe("OverlayTests", () => {
  test("storeShowsOverlayEventsButNeverSavesOrFiltersThem", () => {
    const store = new Store(new MemoryDefaults());
    store.setOverlay([ev("x", "2026-11-10")]);
    expect(store.events).toEqual([]);
    expect(store.visibleEvents.map((e) => e.id)).toEqual(["x"]);
    expect(store.daySummary("2026-11-10").events.map((e) => e.event.id)).toEqual(["x"]);
    expect(store.isOverlay("x")).toBe(true);
    store.toggleLabelFilter("none-such");
    expect(store.visibleEvents.map((e) => e.id)).toEqual(["x"]);
  });

  test("overlayShowsOthersAndCalendarEventsButNotMyOwnCopies", async () => {
    const s = service();
    await s.start("me");
    const made = (await s.create(emptySpec))!;
    const backing = new ListeningEvents();
    const calendarOwned = Shared.newInCalendar("you", "2026-11-10");
    backing.docs[made.calendar.id] = [plain("me_a", "me"), plain("you_b", "you"), calendarOwned];
    const view = new SharedViewState(backing, s, new MemoryDefaults());
    const store = new Store(new MemoryDefaults());
    view.attach(store);
    view.setOverlay([made.calendar.id], true);
    await flush();
    expect(new Set(store.overlayEvents.map((e) => e.id))).toEqual(new Set(["you_b", calendarOwned.id]));
    expect(view.event("you_b")).not.toBeNull();
    expect(view.event("me_a")).toBeNull();
    view.setOverlay([made.calendar.id], false);
    expect(store.overlayEvents).toEqual([]);
  });

  test("overlayCanHideCalendarEventsOrMembers", async () => {
    const s = service();
    await s.start("me");
    const made = (await s.create(emptySpec))!;
    const cid = made.calendar.id;
    const backing = new ListeningEvents();
    const calendarOwned = Shared.newInCalendar("you", "2026-11-10");
    backing.docs[cid] = [plain("you_b", "you"), plain("him_c", "him"), calendarOwned];
    const defaults = new MemoryDefaults();
    const view = new SharedViewState(backing, s, defaults);
    const store = new Store(new MemoryDefaults());
    view.attach(store);
    view.setOverlay([cid], true);
    await flush();
    expect(view.overlayCounts[cid]).toEqual({ [calendarKey]: 1, you: 1, him: 1 });
    const keys = [calendarKey, "you", "him"];

    view.setOverlayItem("him", cid, false, keys);
    expect(new Set(store.overlayEvents.map((e) => e.id))).toEqual(new Set(["you_b", calendarOwned.id]));
    expect(view.isOverlayItemShown("him", cid)).toBe(false);
    const again = new SharedViewState(backing, s, defaults);
    expect(again.isOverlayItemShown("him", cid)).toBe(false);

    view.setOverlayItem(calendarKey, cid, false, keys);
    view.setOverlayItem("you", cid, false, keys);
    expect(view.isOverlaid(cid)).toBe(false);
    expect(store.overlayEvents).toEqual([]);
    view.setOverlay([cid], true);
    expect(view.isOverlayItemShown("him", cid)).toBe(true);
  });
});

describe("ProfileAndAvatarTests", () => {
  test("avatarIsSavedWhenCreatingAndJoiningACalendar", async () => {
    const backing = new FakeCalendars();
    const owner = service(backing);
    await owner.start("me");
    const made = (await owner.create({ ...emptySpec, avatar: "img:OWNER" }))!;
    expect(backing.membersByCalendar[made.calendar.id][0].avatar).toBe("img:OWNER");
    const guest = service(backing);
    await guest.start("you");
    await guest.join(made.invite, "あなた", [], "img:GUEST");
    expect(backing.membersByCalendar[made.calendar.id].find((m) => m.id === "you")?.avatar).toBe("img:GUEST");
  });
});

function item(id: string, owner: string, key: string, date: string, color: string): SharedEvent {
  return makeShared({ id, ownerUid: owner, sourceKey: key, title: id, startDate: date, endDate: date, allDay: true, name: "職場A", color });
}

async function openView(docs: SharedEvent[]) {
  const s = service();
  await s.start("me");
  const made = (await s.create(emptySpec))!;
  const backing = new RecordingEvents();
  backing.docs[made.calendar.id] = docs;
  const view = new SharedViewState(backing, s, new MemoryDefaults());
  await view.open(made.calendar);
  return view;
}

describe("MemberColorTests", () => {
  test("groupsEachMembersItemsAndRecolorsThemAtOnce", async () => {
    const view = await openView([
      item("you_1", "you", "w:a", "2026-11-10", "#111111"),
      item("you_2", "you", "w:a", "2026-11-12", "#111111"),
      item("you_3", "you", "l:b", "2026-11-11", "#222222"),
      Shared.newInCalendar("you", "2026-11-10"),
    ]);
    const groups = view.colorGroups("you");
    expect(groups.map((g) => g.key)).toEqual(["you|w:a", "you|l:b"]);
    expect(groups.map((g) => g.count)).toEqual([2, 1]);
    expect(groups[0].sample.id).toBe("you_2");
    expect(view.colorGroups(null).length).toBe(1);

    view.setGroupColor("#222222", groups);
    expect(view.overrides["you|*"]).toBe("#222222");
    expect(view.overrides["you|w:a"]).toBeUndefined();
    expect(view.store?.events.find((e) => e.id === "you_1")?.color).toBe("#222222");
    expect(view.color(view.colorGroups(null)[0].sample)).toBe(labelNoneColor);

    view.setGroupColor(null, groups);
    expect(view.overrides).toEqual({});
  });

  test("unifyingToTheSampleColorStillRecolorsEventsWithOtherColors", async () => {
    const view = await openView([
      item("you_1", "you", "w:a", "2026-11-10", "#111111"),
      item("you_2", "you", "w:a", "2026-11-12", "#222222"),
    ]);
    const groups = view.colorGroups("you");
    expect(groups[0].sample.color).toBe("#222222");
    expect(view.shownColors(groups[0])).toEqual(["#111111", "#222222"]);
    view.setGroupColor("#222222", groups);
    expect(view.store?.events.find((e) => e.id === "you_1")?.color).toBe("#222222");
    expect(view.store?.events.find((e) => e.id === "you_2")?.color).toBe("#222222");
    expect(view.shownColors(groups[0])).toEqual(["#222222"]);
  });

  test("unifiedColorAlsoAppliesToLaterSharedSources", async () => {
    const view = await openView([item("you_1", "you", "w:a", "2026-11-10", "#111111")]);
    view.setGroupColor("#333333", view.colorGroups("you"));
    const later = item("you_2", "you", "l:new", "2026-11-11", "#444444");
    const other = item("him_1", "him", "l:new", "2026-11-11", "#555555");
    expect(view.color(later)).toBe("#333333");
    expect(view.color(other)).toBe("#555555");
    const store = SharedViewState.makeStore([later, other], view.overrides);
    expect(store.events.find((e) => e.id === "you_2")?.color).toBe("#333333");

    view.setColor("#666666", view.colorGroups("you")[0].sample);
    expect(view.color(view.colorGroups("you")[0].sample)).toBe("#666666");
    view.setColor(null, view.colorGroups("you")[0].sample);
    expect(view.color(view.colorGroups("you")[0].sample)).toBe("#111111");

    view.setGroupColor(null, view.colorGroups("you"));
    expect(view.overrides).toEqual({});
  });

  test("myOwnSharedItemsCanBeRecoloredOnTheSharedCalendar", async () => {
    const view = await openView([item("me_1", "me", "w:cafe", "2026-11-10", "#111111"), item("you_1", "you", "w:a", "2026-11-10", "#222222")]);
    const mine = view.colorGroups("me");
    expect(mine.length).toBe(1);
    expect(mine[0].sample.name).toBe("職場A");
    view.setGroupColor("#333333", mine);
    expect(view.store?.events.find((e) => e.id === "me_1")?.color).toBe("#333333");
    expect(view.store?.events.find((e) => e.id === "you_1")?.color).toBe("#222222");
  });
});
