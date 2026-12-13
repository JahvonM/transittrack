import Capacitor
import UIKit

// The app's own plugins (the ones that live in this project, not in node_modules).
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(BusCountdownPlugin())
    }
}
