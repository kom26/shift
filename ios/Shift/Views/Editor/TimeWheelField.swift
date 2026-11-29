import SwiftUI

/// 時刻(または「何時間何分前」)のチップ。チップをタップすると、予定の編集と同じく、ドラムロールが開いて数字キーボードでも打てる
/// (4 桁そろうと決まり、4 桁のあとの打鍵は次の打ち始め)。もう一度タップするか、キーボードを閉じると、ドラムロールも閉じる。
/// 分は 1 分ずつ。時と分のドラムロールは、端でつながってくり返す(23 の次が 0、59 の次が 0)
struct TimeWheelField: View {
    let label: String
    @Binding var minutes: Int
    /// true なら「◯時間◯◯分 前」、false なら「HH:MM」
    var isDuration = false
    var maxHour = 23
    @FocusState.Binding var typing: Bool
    @State private var typed = ""
    @State private var open = false

    var body: some View {
        Group {
            HStack(spacing: 6) {
                Text(label)
                Spacer(minLength: 0)
                Button {
                    if open {
                        open = false
                        typing = false
                    } else {
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                        open = true
                        typing = true
                    }
                } label: {
                    Text(chipText)
                        .font(.app(17).monospacedDigit())
                        .foregroundStyle(open ? Theme.accent : Color.primary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(open ? Theme.accent.opacity(0.14) : Color(.tertiarySystemFill),
                                    in: RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.borderless)
                .accessibilityHint("タップで数字を入力")
                if isDuration { Text("前").foregroundStyle(.secondary) }
            }
            .background(alignment: .leading) {
                TextField("", text: typedBinding)
                    .keyboardType(.numberPad)
                    .focused($typing)
                    .frame(width: 1, height: 1)
                    .opacity(0.02)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            if open { wheel }
        }
        .onChange(of: typing) { _, on in
            if !on {
                typed = ""
                open = false
            }
        }
    }

    /// チップの表示。数字キーボードで打っている途中なら、打った数字を時刻の形で見せる
    private var chipText: String {
        let h = minutes / 60, m = minutes % 60
        let partial = typing && !typed.isEmpty && typed.count < 4
        if !isDuration {
            guard partial else { return String(format: "%02d:%02d", h, m) }
            return typed.count <= 2 ? typed : String(typed.prefix(2)) + ":" + String(typed.dropFirst(2))
        }
        guard partial else { return String(format: "%d時間%02d分", h, m) }
        return typed.count <= 2 ? typed + "時間" : String(typed.prefix(2)) + "時間" + String(typed.dropFirst(2)) + "分"
    }

    private var wheel: some View {
        let hourBinding = Binding<Int>(get: { minutes / 60 }, set: { setTime(h: $0, m: minutes % 60) })
        let minuteBinding = Binding<Int>(get: { minutes % 60 }, set: { setTime(h: minutes / 60, m: $0) })
        return HStack(spacing: 0) {
            LoopingWheel(title: "時", values: Array(0...maxHour), selection: hourBinding) {
                Text(isDuration ? "\($0)" : String(format: "%02d", $0))
            }
            if isDuration {
                Text("時間").font(.app(14)).foregroundStyle(.secondary)
            } else {
                Text(":").font(.app(22, weight: .bold))
            }
            LoopingWheel(title: "分", values: Array(0..<60), selection: minuteBinding) {
                Text(String(format: "%02d", $0))
            }
            if isDuration { Text("分前").font(.app(14)).foregroundStyle(.secondary) }
        }
        .frame(height: 150)
        .compositingGroup()
        .clipped()
    }

    private func setTime(h: Int, m: Int) {
        let v = min(max(h, 0), maxHour) * 60 + min(max(m, 0), 59)
        minutes = v
        if typing { typed = String(format: "%02d%02d", v / 60, v % 60) }
    }

    private var typedBinding: Binding<String> {
        Binding(
            get: { typed },
            set: { input in
                var digits = String(input.filter { $0.isASCII && $0.isNumber })
                if digits.count > 4 { digits = String(digits.dropFirst(4).prefix(4)) }
                if digits.isEmpty {
                    setTime(h: 0, m: 0)
                    typed = ""
                } else if digits.count == 4 {
                    let v = Int(digits) ?? 0
                    let h = v / 100, m = v % 100
                    if h <= maxHour, m <= 59 {
                        setTime(h: h, m: m)
                        typed = digits
                    } else {
                        UINotificationFeedbackGenerator().notificationOccurred(.error)
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                    }
                } else {
                    typed = digits
                }
            })
    }
}
