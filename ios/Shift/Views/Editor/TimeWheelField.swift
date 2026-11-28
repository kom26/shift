import SwiftUI

/// 時刻(または「何時間何分前」)のチップと、出したままのドラムロール。チップをタップすると数字キーボードで打てる
/// (予定の編集と同じ打ち方: 4 桁そろうと決まり、4 桁のあとの打鍵は次の打ち始め)。分は 1 分ずつ
struct TimeWheelField: View {
    let label: String
    @Binding var minutes: Int
    /// true なら「◯時間◯◯分 前」、false なら「HH:MM」
    var isDuration = false
    var maxHour = 23
    @FocusState.Binding var typing: Bool
    @State private var typed = ""

    var body: some View {
        Group {
            HStack(spacing: 6) {
                Text(label)
                Spacer(minLength: 0)
                Button {
                    if typing {
                        typing = false
                    } else {
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                        typing = true
                    }
                } label: {
                    Text(chipText)
                        .font(.app(17).monospacedDigit())
                        .foregroundStyle(typing ? Theme.accent : Color.primary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(typing ? Theme.accent.opacity(0.14) : Color(.tertiarySystemFill),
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
            wheel
        }
        .onChange(of: typing) { _, on in
            if !on { typed = "" }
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
            Picker("時", selection: hourBinding) {
                ForEach(0...maxHour, id: \.self) { Text(isDuration ? "\($0)" : String(format: "%02d", $0)).tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            if isDuration {
                Text("時間").font(.app(14)).foregroundStyle(.secondary)
            } else {
                Text(":").font(.app(22, weight: .bold))
            }
            Picker("分", selection: minuteBinding) {
                ForEach(0..<60, id: \.self) { Text(String(format: "%02d", $0)).tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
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
