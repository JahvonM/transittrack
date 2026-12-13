import ActivityKit
import SwiftUI
import WidgetKit

@main
struct BusCountdownBundle: WidgetBundle {
    var body: some Widget {
        BusCountdownLiveActivity()
    }
}

// "Bus 12 · to Harbour Road" with the minutes left, on the lock screen and in
// the Dynamic Island. Text(timerInterval:) counts down on its own.
struct BusCountdownLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: BusCountdownAttributes.self) { context in
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.attributes.bus)
                        .font(.headline)
                    Text("to \(context.attributes.stop)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer()
                CountdownText(arrivesAt: context.state.arrivesAt)
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                    .frame(maxWidth: 120, alignment: .trailing)
            }
            .padding()
            .activityBackgroundTint(Color(.systemBackground).opacity(0.9))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(context.attributes.bus).font(.headline)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    CountdownText(arrivesAt: context.state.arrivesAt)
                        .font(.title2.bold())
                        .frame(maxWidth: 90, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text("to \(context.attributes.stop)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            } compactLeading: {
                Image(systemName: "bus.fill")
            } compactTrailing: {
                CountdownText(arrivesAt: context.state.arrivesAt)
                    .frame(maxWidth: 52)
            } minimal: {
                Image(systemName: "bus.fill")
            }
        }
    }
}

private struct CountdownText: View {
    let arrivesAt: Date

    var body: some View {
        let start = Date.now
        // A range must not run backwards: once the time has passed, show 0:00.
        let end = max(arrivesAt, start)
        Text(timerInterval: start...end, countsDown: true)
            .monospacedDigit()
            .multilineTextAlignment(.trailing)
    }
}
