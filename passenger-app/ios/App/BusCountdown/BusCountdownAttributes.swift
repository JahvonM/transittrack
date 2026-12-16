import ActivityKit
import Foundation

// The lock-screen countdown to the passenger's bus. Shared by the app (which
// starts it) and the BusCountdown extension (which draws it).
@available(iOS 16.1, *)
struct BusCountdownAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        // When the bus is expected at the passenger's stop. The lock screen
        // counts down to this by itself, so the app doesn't have to keep running.
        var arrivesAt: Date
    }

    var bus: String
    var stop: String
}
