import Capacitor

// Capacitor 7 only auto-registers plugins it discovers from CocoaPods.
// This local StoreKit plugin is registered on the bridge from the storyboard controller.
class FleetBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        if #available(iOS 15.0, *) {
            bridge?.registerPluginInstance(FleetBillingPlugin())
        }
    }
}
