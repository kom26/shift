import Foundation
import Testing
@testable import Shift

struct AlarmSoundTests {
    private func defaults() -> UserDefaults {
        UserDefaults(suiteName: UUID().uuidString)!
    }

    @Test func fileNames() {
        #expect(AlarmSound.system.fileName == nil)
        #expect(AlarmSound.bell.fileName == "bell.caf")
        #expect(AlarmSound.vibrate.fileName == "vibrate.caf")
        #expect(AlarmSound.allCases.count == 12)
    }

    @Test func currentFallsBackToSystem() {
        let d = defaults()
        #expect(AlarmSound.current(d) == .system)
        d.set("bird", forKey: AlarmSound.settingKey)
        #expect(AlarmSound.current(d) == .bird)
        d.set("unknown", forKey: AlarmSound.settingKey)
        #expect(AlarmSound.current(d) == .system)
    }

    @Test func resolveUsesEntryThenSetting() {
        let d = defaults()
        d.set("bell", forKey: AlarmSound.settingKey)
        #expect(AlarmSound.resolve(nil, defaults: d) == .bell)
        #expect(AlarmSound.resolve(.strong, defaults: d) == .strong)
    }

    @Test func oldEntryWithoutSoundDecodes() throws {
        let json = #"{"id":"a","kind":"clock","minutes":390,"date":"2026-12-01","fireTime":2000000000}"#
        let e = try JSONDecoder().decode(AlarmEntry.self, from: Data(json.utf8))
        #expect(e.soundId == nil)
        #expect(e.sound == nil)
    }

    @Test func unknownSoundIdMeansSetting() throws {
        let json = #"{"id":"a","kind":"clock","minutes":390,"date":"2026-12-01","fireTime":2000000000,"soundId":"future"}"#
        let e = try JSONDecoder().decode(AlarmEntry.self, from: Data(json.utf8))
        #expect(e.sound == nil)
    }

    @Test func testAlarmIsKeptUntilShortlyAfterFiring() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        let tests = ["t": now.addingTimeInterval(10)]
        #expect(AlarmService.keepsScheduled(id: "a", entryIds: ["a"], testAlarms: [:], now: now))
        #expect(!AlarmService.keepsScheduled(id: "x", entryIds: ["a"], testAlarms: [:], now: now))
        #expect(AlarmService.keepsScheduled(id: "t", entryIds: [], testAlarms: tests, now: now))
        // 鳴ってから 5 分たったら、テストのアラームも片づける
        #expect(!AlarmService.keepsScheduled(id: "t", entryIds: [], testAlarms: tests, now: now.addingTimeInterval(10 + 301)))
    }

    @Test func soundIsSyncedPref() {
        #expect(SyncedPrefs.keys.contains(AlarmSound.settingKey))
        #expect(!SyncedPrefs.keys.contains(AlarmSound.previewVolumeKey))
    }
}

@MainActor
struct AlarmSoundStoreTests {
    @Test func updateScheduledKeepsSoundChoice() {
        let name = UUID().uuidString
        let store = Store(fileURL: FileManager.default.temporaryDirectory.appending(path: "\(name).json"),
                          defaults: UserDefaults(suiteName: name)!)
        store.addAlarmEntry(AlarmEntry(id: "a", kind: .clock, minutes: 390, date: "2026-12-01",
                                       fireTime: 2_000_000_000, soundId: "bell", appliedSoundId: "bell"))
        store.updateAlarmScheduled(id: "a", fireTime: 2_000_000_060, title: "アラーム 6:31", appliedSoundId: "strong")
        let e = store.alarmEntries[0]
        #expect(e.fireTime == 2_000_000_060)
        #expect(e.title == "アラーム 6:31")
        #expect(e.appliedSoundId == "strong")
        #expect(e.soundId == "bell")
    }
}
