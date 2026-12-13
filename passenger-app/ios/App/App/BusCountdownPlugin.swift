import ActivityKit
import Capacitor
import Foundation

// Starts, moves and ends the lock-screen countdown to the passenger's bus.
// JavaScript side: src/lib/busCountdown.js.
@objc(BusCountdownPlugin)
public class BusCountdownPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BusCountdownPlugin"
    public let jsName = "BusCountdown"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    // start({ bus, stop, arrivesAt }): arrivesAt is milliseconds since 1970.
    // Starts the countdown, or moves the one already showing for this bus and stop.
    @objc func start(_ call: CAPPluginCall) {
        guard let ms = call.getDouble("arrivesAt") else {
            call.reject("arrivesAt is required")
            return
        }
        let bus = call.getString("bus") ?? "Your bus"
        let stop = call.getString("stop") ?? "your stop"
        let arrives = Date(timeIntervalSince1970: ms / 1000)
        if #available(iOS 16.2, *) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else {
                call.resolve(["started": false])
                return
            }
            Task {
                let content = ActivityContent(
                    state: BusCountdownAttributes.ContentState(arrivesAt: arrives),
                    staleDate: arrives.addingTimeInterval(120)
                )
                if let current = Activity<BusCountdownAttributes>.activities.first(where: {
                    $0.attributes.bus == bus && $0.attributes.stop == stop
                }) {
                    await current.update(content)
                } else {
                    for other in Activity<BusCountdownAttributes>.activities {
                        await other.end(nil, dismissalPolicy: .immediate)
                    }
                    do {
                        _ = try Activity.request(
                            attributes: BusCountdownAttributes(bus: bus, stop: stop),
                            content: content,
                            pushType: nil
                        )
                    } catch {
                        call.reject(error.localizedDescription)
                        return
                    }
                }
                call.resolve(["started": true])
            }
        } else {
            call.resolve(["started": false])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        if #available(iOS 16.2, *) {
            Task {
                for activity in Activity<BusCountdownAttributes>.activities {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
                call.resolve()
            }
        } else {
            call.resolve()
        }
    }
}
