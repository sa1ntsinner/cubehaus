import Capacitor
import UIKit

/// The one screen: the web app full screen in Capacitor's WKWebView, laid out under the
/// notch and the home indicator (the page keeps its own safe-area margins), with the
/// app's native plugin registered.
class CubehausViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CubehausPlugin())
        // Until the page says otherwise, the ground follows the system, as the page's
        // own first paint does.
        let ground = UIColor { $0.userInterfaceStyle == .dark ? .black : .white }
        view.backgroundColor = ground
        webView?.isOpaque = false
        webView?.backgroundColor = ground
        webView?.scrollView.backgroundColor = ground
    }

    private var timing = false

    /// While an attempt is timed a hand that slides up from the bottom edge does not leave
    /// the app at once: the system waits for a second swipe, and dims its indicator.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge {
        timing ? .all : []
    }

    func setTiming(_ on: Bool) {
        guard timing != on else { return }
        timing = on
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
    }

    /// The theme's ground behind the page, and status-bar figures that read on it.
    func setGround(_ ground: UIColor) {
        view.backgroundColor = ground
        webView?.backgroundColor = ground
        webView?.scrollView.backgroundColor = ground
        let luminance = ground.luminance
        let whiteContrast = 1.05 / (luminance + 0.05)
        let blackContrast = (luminance + 0.05) / 0.05
        setStatusBarStyle(whiteContrast > blackContrast ? .lightContent : .darkContent)
    }
}
