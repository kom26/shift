import AVFoundation
import AudioToolbox
import CoreHaptics
import Observation

/// 音の一覧の試聴。同梱した音を最後まで流す。バイブだけは、iPhone のアラームの振動に近づけて、
/// 1 秒振動して 1 秒止まるのを 30 秒くり返す(振動の長さを決められる Core Haptics を使う。使えない iPhone では、
/// 標準の短い振動を 2 秒おきに)。マナーモードでも聞こえるよう、再生のあいだだけ .playback にする(アラームはマナーモードでも鳴るため)
@MainActor
@Observable
final class AlarmSoundPreview: NSObject, AVAudioPlayerDelegate {
    private(set) var playing: AlarmSound?
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var vibrateTimer: Timer?
    @ObservationIgnored private var vibrateCount = 0
    @ObservationIgnored private var hapticEngine: CHHapticEngine?
    @ObservationIgnored private var hapticPlayer: CHHapticPatternPlayer?
    @ObservationIgnored private var hapticStop: Task<Void, Never>?

    /// バイブの試聴の長さと、1 回の振動・休みの秒数
    static let vibrateSeconds = 30
    static let vibrateOn: TimeInterval = 1
    static let vibrateOff: TimeInterval = 1

    func play(_ sound: AlarmSound, volume: Float) {
        stop()
        if sound == .vibrate {
            playing = .vibrate
            if !playVibratePattern() { playSystemVibrate() }
            return
        }
        guard let name = sound.fileName,
              let url = Bundle.main.url(forResource: name, withExtension: nil),
              let p = try? AVAudioPlayer(contentsOf: url) else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        p.volume = volume
        p.delegate = self
        p.play()
        player = p
        playing = sound
    }

    func setVolume(_ v: Float) { player?.volume = v }

    func stop() {
        player?.stop()
        player = nil
        vibrateTimer?.invalidate()
        vibrateTimer = nil
        hapticStop?.cancel()
        hapticStop = nil
        try? hapticPlayer?.stop(atTime: CHHapticTimeImmediate)
        hapticPlayer = nil
        hapticEngine?.stop()
        hapticEngine = nil
        if playing != nil && playing != .vibrate {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        playing = nil
    }

    /// 1 秒振動して 1 秒止まるのを、30 秒くり返す。Core Haptics が使えなければ false
    private func playVibratePattern() -> Bool {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return false }
        do {
            let engine = try CHHapticEngine()
            try engine.start()
            let period = Self.vibrateOn + Self.vibrateOff
            let count = Int(TimeInterval(Self.vibrateSeconds) / period)
            let events = (0..<count).map { k in
                CHHapticEvent(eventType: .hapticContinuous,
                              parameters: [CHHapticEventParameter(parameterID: .hapticIntensity, value: 1.0),
                                           CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.4)],
                              relativeTime: TimeInterval(k) * period, duration: Self.vibrateOn)
            }
            let pattern = try CHHapticPattern(events: events, parameters: [])
            let p = try engine.makePlayer(with: pattern)
            try p.start(atTime: CHHapticTimeImmediate)
            hapticEngine = engine
            hapticPlayer = p
            hapticStop = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(Self.vibrateSeconds))
                guard !Task.isCancelled else { return }
                self?.stop()
            }
            return true
        } catch {
            return false
        }
    }

    /// Core Haptics が使えない iPhone 用。標準の短い振動を、2 秒おきに 30 秒
    private func playSystemVibrate() {
        vibrateCount = 0
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        vibrateTimer = Timer.scheduledTimer(withTimeInterval: Self.vibrateOn + Self.vibrateOff, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.vibrateTick() }
        }
    }

    private func vibrateTick() {
        vibrateCount += 1
        guard vibrateCount < Int(TimeInterval(Self.vibrateSeconds) / (Self.vibrateOn + Self.vibrateOff)) else { return stop() }
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.stop() }
    }
}
