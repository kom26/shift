import SwiftUI

/// 端でつながってくり返すドラムロール(23 の次が 0、59 の次が 0)。
/// 同じ並びを何周分も並べて、真ん中の周から始める。止まったところが端に近ければ、同じ値の真ん中の周へ戻す
struct LoopingWheel<Label: View>: View {
    let title: String
    let values: [Int]
    @Binding var selection: Int
    @ViewBuilder var label: (Int) -> Label
    @State private var index: Int?

    /// 並べる周の数(奇数。真ん中の周から始める)
    private static var cycles: Int { 21 }

    var body: some View {
        if values.count <= 1 {
            Picker(title, selection: $selection) {
                ForEach(values, id: \.self) { label($0).tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
        } else {
            Picker(title, selection: indexBinding) {
                ForEach(0..<(values.count * Self.cycles), id: \.self) { i in
                    label(values[i % values.count]).tag(i)
                }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
        }
    }

    private var indexBinding: Binding<Int> {
        Binding(
            get: {
                let n = values.count
                if let i = index, i < n * Self.cycles, values[i % n] == selection { return i }
                return Self.center(of: selection, in: values)
            },
            set: { i in
                let n = values.count
                let v = values[i % n]
                // 端から 3 周以内で止まったら、同じ値の真ん中の周へ(続けて回せるように)
                let cycle = i / n
                index = (cycle < 3 || cycle >= Self.cycles - 3) ? Self.center(of: v, in: values) : i
                selection = v
            })
    }

    /// 真ん中の周での、その値の位置
    static func center(of value: Int, in values: [Int]) -> Int {
        let n = values.count
        let pos = values.firstIndex(of: value) ?? 0
        return (cycles / 2) * n + pos
    }
}
