import CryptoKit
import Capacitor
import UIKit
import WidgetKit

/// What the page cannot do in a WKWebView, called from apps/web/src/phone-app.ts:
/// haptics (feel/haptics.ts and the inspection calls), keeping the screen on, the
/// status bar and the ground following the theme, a file handed to the share sheet, the
/// copy of the history in Documents, what the Home Screen widgets show, and the account
/// (AccountBridge.swift).
@objc(CubehausPlugin)
public class CubehausPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CubehausPlugin"
    public let jsName = "Cubehaus"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "feedbackPolicy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "timing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appearance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reducedTransparency", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepProtectedCopy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepCopy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copySettled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "widgetSnapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openedRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "apiRequest", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInBrowser", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signOut", returnType: CAPPluginReturnPromise),
    ]

    /// UIKit's own feedback for one moment (apps/web/src/feel/haptics.ts), or a vibration
    /// pattern as the web writes it (on, off, on… in ms): one tap at the start of each "on"
    /// step, a light one for 15 ms or less, a firm one above. Each generator is kept and
    /// prepared again after it plays, so the next tap lands on the frame it is asked for.
    private var impacts: [UIImpactFeedbackGenerator.FeedbackStyle: UIImpactFeedbackGenerator] = [:]
    private lazy var selection = UISelectionFeedbackGenerator()
    private lazy var notification = UINotificationFeedbackGenerator()

    private func impact(_ style: UIImpactFeedbackGenerator.FeedbackStyle) {
        let generator = impacts[style] ?? UIImpactFeedbackGenerator(style: style)
        impacts[style] = generator
        generator.impactOccurred()
        generator.prepare()
    }

    private func play(_ style: String) {
        switch style {
        case "selection":
            selection.selectionChanged()
            selection.prepare()
        case "success":
            notification.notificationOccurred(.success)
            notification.prepare()
        case "warning":
            notification.notificationOccurred(.warning)
            notification.prepare()
        case "medium": impact(.medium)
        case "rigid": impact(.rigid)
        case "soft": impact(.soft)
        default: impact(.light)
        }
    }

    /// Wakes the engine for a feedback about to be played many times (a finger come down
    /// on the scramble), so the first one is on time. Plays nothing.
    private func prepare(_ style: String) {
        switch style {
        case "selection": selection.prepare()
        case "success", "warning": notification.prepare()
        default:
            let kind: UIImpactFeedbackGenerator.FeedbackStyle =
                style == "medium" ? .medium : style == "rigid" ? .rigid : style == "soft" ? .soft : .light
            let generator = impacts[kind] ?? UIImpactFeedbackGenerator(style: kind)
            impacts[kind] = generator
            generator.prepare()
        }
    }

    private var feedbackEnabled = true
    private var patternID = UUID()

    @objc func feedbackPolicy(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled")
        DispatchQueue.main.async {
            if let enabled { self.feedbackEnabled = enabled }
            self.patternID = UUID()
            call.resolve()
        }
    }

    @objc func haptic(_ call: CAPPluginCall) {
        if let style = call.getString("style") {
            let prepareOnly = call.getBool("prepare") ?? false
            DispatchQueue.main.async {
                guard self.feedbackEnabled else { call.resolve(); return }
                if prepareOnly {
                    self.prepare(style)
                } else {
                    self.play(style)
                }
                call.resolve()
            }
            return
        }
        let pattern = (call.getArray("pattern") as? [NSNumber] ?? []).map(\.doubleValue)
        DispatchQueue.main.async {
            guard self.feedbackEnabled else { call.resolve(); return }
            let id = UUID()
            self.patternID = id
            var at = 0.0
            for (index, ms) in pattern.enumerated() {
                if index % 2 == 0 {
                    let style: UIImpactFeedbackGenerator.FeedbackStyle = ms <= 15 ? .light : .medium
                    DispatchQueue.main.asyncAfter(deadline: .now() + at / 1000) {
                        guard self.feedbackEnabled, self.patternID == id,
                              UIApplication.shared.applicationState == .active else { return }
                        self.impact(style)
                    }
                }
                at += max(ms, 0)
            }
            call.resolve()
        }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    /// An attempt is under way, or over (`setTiming`).
    @objc func timing(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            if let controller = self.bridge?.viewController as? CubehausViewController {
                controller.setTiming(on)
            }
            call.resolve()
        }
    }

    /// The theme's ground (`theme-color`): light figures in the status bar over a dark
    /// ground, dark ones over a light ground, and the same ground behind the page.
    @objc func appearance(_ call: CAPPluginCall) {
        guard let ground = UIColor(hex: call.getString("ground") ?? "") else {
            call.reject("ground is not #rrggbb")
            return
        }
        DispatchQueue.main.async {
            if let controller = self.bridge?.viewController as? CubehausViewController {
                controller.setGround(ground)
            }
            call.resolve()
        }
    }

    /// Whether Reduce Transparency is on (Settings › Accessibility › Display & Text Size).
    /// The WKWebView never matches `prefers-reduced-transparency`, so the page asks here
    /// and marks itself (`data-reduced-transparency`); a change while the app is open is
    /// written to the page at once.
    @objc func reducedTransparency(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["on": UIAccessibility.isReduceTransparencyEnabled])
        }
    }

    @objc private func reducedTransparencyChanged() {
        let on = UIAccessibility.isReduceTransparencyEnabled
        bridge?.webView?.evaluateJavaScript(
            "document.documentElement.toggleAttribute('data-reduced-transparency', \(on))")
    }

    /// Writes the file to the app's temporary folder and opens the share sheet on it, so it
    /// can go to Files, AirDrop or a cloud drive. Resolves when the sheet closes, with
    /// `completed`: whether the sheet sent the file somewhere (false when it was closed),
    /// so the page says "Saved." only then.
    @objc func share(_ call: CAPPluginCall) {
        let name = (call.getString("name") ?? "cubehaus.json")
            .replacingOccurrences(of: "/", with: "-")
        let text = call.getString("text") ?? ""
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            if call.getBool("base64") == true {
                guard let data = Data(base64Encoded: text) else {
                    call.reject("could not decode the file")
                    return
                }
                try data.write(to: url, options: .atomic)
            } else {
                try text.write(to: url, atomically: true, encoding: .utf8)
            }
        } catch {
            call.reject("could not write the file")
            return
        }
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController else {
                call.reject("no view")
                return
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, completed, _, error in
                try? FileManager.default.removeItem(at: url)
                if let error {
                    call.reject("could not share the file", nil, error)
                    return
                }
                call.resolve(["completed": completed])
            }
            // On an iPad the sheet is a popover and needs a place to point at.
            if let popover = sheet.popoverPresentationController {
                popover.sourceView = controller.view
                popover.sourceRect = CGRect(
                    x: controller.view.bounds.midX, y: controller.view.bounds.midY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            controller.present(sheet, animated: true)
        }
    }

    /// Opens the share sheet on a line of text (a solve, an average, a reconstruction, a
    /// profile's link), so it goes straight to Messages, WhatsApp or Mail. Resolves when
    /// the sheet closes, with `completed` as for `share`.
    @objc func shareText(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController else {
                call.reject("no view")
                return
            }
            let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, completed, _, error in
                if let error {
                    call.reject("could not share the text", nil, error)
                    return
                }
                call.resolve(["completed": completed])
            }
            if let popover = sheet.popoverPresentationController {
                popover.sourceView = controller.view
                popover.sourceRect = CGRect(
                    x: controller.view.bounds.midX, y: controller.view.bounds.midY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            controller.present(sheet, animated: true)
        }
    }

    /// The copy of the history (a backup file, as Settings › Data saves it) in Documents:
    /// the phone's iCloud and computer backups keep it, which they do not do for the
    /// webview's storage, and Files shows it under On My iPhone › cubehaus.
    private static let copyName = "cubehaus-backup.json"
    private var copyURL: URL? {
        try? FileManager.default
            .url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent(Self.copyName)
    }

    /// Time asked of iOS when the app leaves the screen, so the page can export the
    /// history, write the copy and sync what waits before the app is suspended. It ends
    /// when the page says it is settled, or when iOS runs out of patience. Main thread only.
    private var leaving = UIBackgroundTaskIdentifier.invalid
    /// The page keeps a copy of the history, and says when it is settled.
    private var keepsCopy = false

    override public func load() {
        Self.live = self
        NotificationCenter.default.addObserver(
            self, selector: #selector(interruptFeedback),
            name: UIApplication.willResignActiveNotification, object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(didEnterBackground),
            name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(willEnterForeground),
            name: UIApplication.willEnterForegroundNotification, object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(reducedTransparencyChanged),
            name: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil)
    }

    @objc private func interruptFeedback() {
        patternID = UUID()
    }

    @objc private func willEnterForeground() {
        endLeaving()
    }

    @objc private func didEnterBackground() {
        patternID = UUID()
        guard keepsCopy, leaving == .invalid else { return }
        leaving = UIApplication.shared.beginBackgroundTask(withName: "cubehaus leaving") { [weak self] in
            self?.endLeaving()
        }
    }

    private func endLeaving() {
        guard leaving != .invalid else { return }
        UIApplication.shared.endBackgroundTask(leaving)
        leaving = .invalid
    }

    /// A distinct entry point prevents updated pages from calling an older
    /// shell's unprotected writer. Old pages still reach the protected path.
    @objc func keepProtectedCopy(_ call: CAPPluginCall) {
        keepCopy(call)
    }

    /// Writes the copy whole and then moves it into place.
    @objc func keepCopy(_ call: CAPPluginCall) {
        guard let text = call.getString("text"), let url = copyURL else {
            call.reject("no text")
            return
        }
        do {
            let marker = try FileManager.default.url(
                for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true
            ).appendingPathComponent("cubehaus-copy-marker")
            try HistoryCopy.save(Data(text.utf8), to: url, marker: marker)
            call.resolve()
        } catch {
            call.reject("could not write the copy")
        }
    }

    /// The page has done what it does on leaving: the app may be suspended. It says so
    /// once at its start too: a page that keeps no copy asks for no time in the background.
    @objc func copySettled(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.keepsCopy = true
            self.endLeaving()
            call.resolve()
        }
    }

    /// How many solves the copy holds (0 when there is no copy or it cannot be read).
    @objc func copyInfo(_ call: CAPPluginCall) {
        if let name = call.getString("recoveryFile") {
            guard let url = copyURL,
                  let text = try? HistoryCopy.recovery(name, live: url) else {
                call.reject("could not read the recovery file")
                return
            }
            call.resolve(["text": text])
            return
        }
        if call.getBool("metadataOnly") == true {
            // The writer puts exportedAt before tables. Read only the JSON envelope.
            guard let url = copyURL else { call.resolve(); return }
            let recovery = HistoryCopy.recoveryFiles(url)
            guard let file = try? FileHandle(forReadingFrom: url) else {
                call.resolve(["recovery": recovery])
                return
            }
            defer { try? file.close() }
            guard let prefix = try? file.read(upToCount: 512),
                  let end = prefix.range(of: Data(",\"tables\":".utf8)),
                  let envelope = try? JSONSerialization.jsonObject(
                      with: Data(prefix[..<end.lowerBound]) + Data("}".utf8)
                  ) as? [String: Any],
                  envelope["format"] as? String == "cubehaus",
                  let date = envelope["exportedAt"] as? NSNumber else {
                call.resolve(["recovery": recovery])
                return
            }
            call.resolve(["exportedAt": date.doubleValue, "recovery": recovery])
            return
        }
        guard let url = copyURL, let data = try? Data(contentsOf: url),
            let doc = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let tables = doc["tables"] as? [String: Any]
        else {
            call.resolve(["solves": 0])
            return
        }
        call.resolve(["solves": (tables["solve"] as? [Any])?.count ?? 0])
    }

    /// What the widgets show (apps/web/src/widget-snapshot.ts), as the page computed it:
    /// written whole into the App Group container, where the widget extension reads it,
    /// and the widgets are asked to draw again.
    @objc func widgetSnapshot(_ call: CAPPluginCall) {
        guard let json = call.getString("json"), let url = SnapshotFile.url else {
            call.reject("no snapshot, or no App Group container")
            return
        }
        do {
            let data = Data(json.utf8)
            let changes = WidgetChanges.kinds(try? Data(contentsOf: url), data)
            if !changes.isEmpty {
                try data.write(to: url, options: .atomic)
                for kind in changes { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
            }
            call.resolve()
        } catch {
            call.reject("could not write the snapshot")
        }
    }

    // MARK: Account

    /// A request to https://cubehaus.app/api, made here with the Keychain's token.
    @objc func apiRequest(_ call: CAPPluginCall) {
        var body: Data?
        if let text = call.getString("body") {
            guard let data = Data(base64Encoded: text) else {
                call.reject("body is not base64")
                return
            }
            body = data
        }
        AccountBridge.shared.request(
            method: call.getString("method") ?? "GET",
            path: call.getString("path") ?? "",
            body: body,
            type: call.getString("type"),
            encoding: call.getString("encoding")
        ) { result in
            switch result {
            case let .success(answer):
                call.resolve([
                    "status": answer.status,
                    "body": answer.body.base64EncodedString(),
                    "type": answer.type ?? "application/json",
                ])
            case .failure(.notAllowed):
                call.reject("not an account request")
            case .failure:
                call.reject("network")
            }
        }
    }

    @objc func signInBrowser(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            AccountBridge.shared.signInBrowser(
                provider: call.getString("provider") ?? "",
                link: call.getBool("link") ?? false,
                device: call.getString("device"),
                name: call.getString("name") ?? "iPhone",
                anchor: self.bridge?.viewController?.view.window
            ) { result in call.resolve(["result": result]) }
        }
    }

    @objc func signInApple(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            AccountBridge.shared.signInApple(
                link: call.getBool("link") ?? false,
                device: call.getString("device"),
                name: call.getString("name") ?? "iPhone",
                anchor: self.bridge?.viewController?.view.window
            ) { result in call.resolve(["result": result]) }
        }
    }

    @objc func signOut(_ call: CAPPluginCall) {
        AccountBridge.shared.signOut()
        call.resolve()
    }

    /// Pad, widget and capture links as routes in the bundled web app.
    static func route(of url: URL) -> String? {
        let webPad = url.scheme == "https" && url.host == "cubehaus.app" && url.path == "/pad"
        let nativePad = url.scheme == "cubehaus" && url.host == "pad" && url.path.isEmpty
        if (webPad || nativePad), let code = url.fragment,
           code.range(of: "^[A-HJ-NP-Z2-9]{6}$", options: .regularExpression) != nil {
            return "#/pad/" + code
        }
        guard url.scheme == "cubehaus" else { return nil }
        if url.host == "rooms", url.absoluteString == "cubehaus://rooms" + url.path,
           url.path.range(of: "^/[a-f0-9]{32}$", options: .regularExpression) != nil {
            return "#/rooms" + url.path
        }
        if url.host == "capture", url.path.isEmpty { return "#/capture" }
        guard url.host == "train", url.absoluteString == "cubehaus://train" + url.path else { return nil }
        let lesson = "^/f2l/learn/(?:v1/f2l(?:-back)?(?:-left)?-[0-9]{4}/[0-3]|scdb/(?:[1-9]|[1-3][0-9]|4[01])/(?:FR|FL|BR|BL))$"
        if url.path.range(of: lesson, options: .regularExpression) != nil {
            return "#/train" + url.path
        }
        let route = "#/train" + url.path
        return route.range(of: "^#/train/[a-z0-9-]+/drill$", options: .regularExpression) == nil
            ? nil : route
    }

    private static weak var live: CubehausPlugin?
    /// A route the app was opened with before the page asked for it. Main thread only.
    private static var waiting: String?
    private var pageAsked = false

    /// The app was opened by a deep link (SceneDelegate). A page already running
    /// goes there now; one still loading asks with `openedRoute`.
    static func open(route: String) {
        guard let plugin = live, plugin.pageAsked else {
            waiting = route
            return
        }
        // The route matched the pattern in `route(of:)`: no quote or backslash in it.
        plugin.bridge?.webView?.evaluateJavaScript("""
            if (window.dispatchEvent(new CustomEvent('cubehaus-open-route',
                { detail: '\(route)', cancelable: true }))) location.hash = '\(route)';
            """)
    }

    /// The route the app was opened with ("" when none); later ones set the hash.
    @objc func openedRoute(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.pageAsked = true
            call.resolve(["route": Self.waiting ?? ""])
            Self.waiting = nil
        }
    }
}

extension UIColor {
    /// `#rrggbb`, or nil.
    convenience init?(hex: String) {
        guard hex.count == 7, hex.first == "#", let value = UInt32(hex.dropFirst(), radix: 16) else {
            return nil
        }
        self.init(
            red: CGFloat((value >> 16) & 0xff) / 255,
            green: CGFloat((value >> 8) & 0xff) / 255,
            blue: CGFloat(value & 0xff) / 255,
            alpha: 1)
    }

    /// Relative luminance (WCAG), 0 for black to 1 for white.
    var luminance: CGFloat {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        func linear(_ c: CGFloat) -> CGFloat {
            c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
    }
}

/// Only this installation's last verified file can be replaced in place. The
/// marker lives outside Documents and does not migrate with a device backup.
enum HistoryCopy {
    private static let lock = NSLock()
    private enum Failure: Error { case invalid, verification }
    private static func slots(_ live: URL) -> [URL] {
        (1...3).map {
            live.deletingLastPathComponent().appendingPathComponent("cubehaus-recovery-\($0).json")
        }
    }

    static func recoveryFiles(_ live: URL) -> [String] {
        slots(live).filter { FileManager.default.fileExists(atPath: $0.path) }.map(\.lastPathComponent)
    }

    static func recovery(_ name: String, live: URL) throws -> String {
        guard let file = slots(live).first(where: { $0.lastPathComponent == name }),
              try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true
        else { throw Failure.invalid }
        return try String(contentsOf: file, encoding: .utf8)
    }

    private static func read(_ url: URL) throws -> Data? {
        do { return try Data(contentsOf: url) }
        catch CocoaError.fileReadNoSuchFile { return nil }
    }

    // A retry after interruption reuses the same bytes. New files are published only
    // after verification. The slots hold the copies in the order they were made (by place,
    // not by file date, which would need a reason in the privacy manifest). With all taken
    // the oldest gives way, but never the fullest: after a phone is restored that one may
    // be the whole history.
    private static func protect(_ old: Data, live: URL) throws {
        let all = slots(live)
        var kept: [(slot: URL, size: Int)] = []
        for slot in all {
            guard let data = try read(slot) else { continue }
            if data == old { return }
            kept.append((slot, data.count))
        }
        let temp = live.deletingLastPathComponent().appendingPathComponent(".\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: temp) }
        try old.write(to: temp, options: .withoutOverwriting)
        guard try read(temp) == old else { throw Failure.verification }
        if kept.count == all.count {
            let fullest = kept.map(\.size).max() ?? 0
            let given = kept.firstIndex { $0.size < fullest } ?? 0
            try FileManager.default.removeItem(at: kept[given].slot)
            kept.remove(at: given)
        }
        // A copy deleted in Files leaves a gap: the later ones move up, and stay in order.
        for (place, copy) in kept.enumerated() where copy.slot != all[place] {
            try FileManager.default.moveItem(at: copy.slot, to: all[place])
        }
        let target = all[kept.count]
        try FileManager.default.moveItem(at: temp, to: target)
        guard try read(target) == old else { throw Failure.verification }
    }

    static func save(_ data: Data, to live: URL, marker: URL) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let document = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              document["format"] as? String == "cubehaus",
              let tables = document["tables"] as? [String: Any],
              let rows = tables["solve"] as? [[String: Any]],
              let anchor = rows.first?["id"] as? String, !anchor.isEmpty
        else { throw Failure.invalid }
        if let old = try read(live), old != data {
            let previous = try read(marker)
            let digest = Data(SHA256.hash(data: old))
            let id = previous.flatMap { String(data: $0.dropFirst(digest.count), encoding: .utf8) }
            if previous?.prefix(digest.count) != digest || id == nil ||
                !rows.contains(where: { $0["id"] as? String == id }) {
                try protect(old, live: live)
            }
        }
        try data.write(to: live, options: .atomic)
        guard try read(live) == data else { throw Failure.verification }
        try (Data(SHA256.hash(data: data)) + Data(anchor.utf8)).write(to: marker, options: .atomic)
    }
}

enum WidgetChanges {
    static func kinds(_ previous: Data?, _ current: Data) -> [String] {
        let all = ["TimesWidget", "TrainerWidget"]
        guard let previous else { return all }
        if previous == current { return [] }
        guard let old = try? JSONSerialization.jsonObject(with: previous) as? [String: NSObject],
              let new = try? JSONSerialization.jsonObject(with: current) as? [String: NSObject],
              old["language"] == new["language"], old["version"] == new["version"]
        else { return all }
        var changes: [String] = []
        if old["times"] != new["times"] { changes.append("TimesWidget") }
        if old["trainer"] != new["trainer"] { changes.append("TrainerWidget") }
        return changes
    }
}
