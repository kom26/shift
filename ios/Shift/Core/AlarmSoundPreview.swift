import AVFoundation
import AudioToolbox
import Observation

/// 音の一覧の試聴。同梱した音を最後まで流す(短い音は、くり返して 30 秒くらい)。バイブだけは、標準の振動を 1 秒おきに 30 秒くり返す。
/// マナーモードでも聞こえるよう、再生のあいだだけ .playback にする(アラームはマナーモードでも鳴るため)
@MainActor
@Observable
final class AlarmSoundPreview: NSObject, AVAudioPlayerDelegate {
    private(set) var playing: AlarmSound?
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var vibrateTimer: Timer?
    @ObservationIgnored private var vibrateCount = 0

    func play(_ sound: AlarmSound, volume: Float) {
        stop()
        if sound == .vibrate {
            playing = .vibrate
            vibrateCount = 0
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            vibrateTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.vibrateTick() }
            }
            return
        }
        guard let name = sound.fileName,
              let url = Bundle.main.url(forResource: name, withExtension: nil),
              let p = try? AVAudioPlayer(contentsOf: url) else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        p.volume = volume
        // 短い音(数秒の 1 回り)は、アラームと同じようにくり返して、30 秒くらい流す
        if p.duration > 0 { p.numberOfLoops = max(0, Int((30 / p.duration).rounded(.up)) - 1) }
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
        if playing != nil {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        playing = nil
    }

    private func vibrateTick() {
        vibrateCount += 1
        guard vibrateCount < 30 else { return stop() }
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.stop() }
    }
}
