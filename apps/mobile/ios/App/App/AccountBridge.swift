import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

/// The account's native half (apps/web/src/account/transport.ts). The page runs on the
/// app's own origin, not on cubehaus.app, so it never talks to /api itself: requests go
/// through here with the session's bearer token, which lives in the Keychain and never
/// reaches the page. A new token in an answer is taken out and kept before the page sees
/// the answer. No cookie is stored or sent (an ephemeral URLSession).
///
/// Providers sign in through ASWebAuthenticationSession (the system browser's sheet, never
/// a web view of ours): the app sends the hash of a secret it keeps, the sheet comes back
/// to `cubehaus://auth` with a one-time code, and only that secret turns the code into a
/// session. Sign in with Apple is the system's own sheet (AuthenticationServices); its
/// identity token, for this app's bundle ID, is checked by the server.
final class AccountBridge: NSObject {
    static let shared = AccountBridge()

    private static let site = URL(string: "https://cubehaus.app")!
    private static let pathPattern =
        "^/api/(auth/[a-z]+(/[a-z]+)?|sync/(push|pull(\\?cursor=[0-9]+)?)|wca/records|usage|rooms"
        + "|social/([a-z]+|user\\?h=[a-z0-9_]{3,20}|photo/[0-9a-f]{32}|myphoto\\?id=[0-9a-f]{32}))$"
    /// The anonymous usage counts (apps/web/server/usage.ts): sent without the token.
    private static let usagePath = "/api/usage"
    /// Answers that carry a new session token.
    private static let tokenPaths: Set<String> = [
        "/api/auth/login", "/api/auth/handoff", "/api/auth/apple/native",
    ]
    /// Answers after which the session is gone.
    private static let endPaths: Set<String> = ["/api/auth/logout", "/api/auth/delete"]
    /// Requests that may name a provider waiting to be linked.
    private static let pendingPaths: Set<String> = [
        "/api/auth/login", "/api/auth/pending", "/api/auth/handoff", "/api/auth/apple/native",
    ]

    private let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        configuration.timeoutIntervalForRequest = 30
        configuration.timeoutIntervalForResource = 120
        return URLSession(configuration: configuration)
    }()

    /// The secret of a sign-in whose provider waits to be linked (15 minutes). Main thread.
    private var pending: (secret: String, until: Date)?
    /// The browser sheet or Apple's sheet under way; one at a time. Main thread.
    private var sheet: ASWebAuthenticationSession?
    private var apple: AppleSheet?

    // MARK: Requests

    struct Answer {
        let status: Int
        let body: Data
        let type: String?
    }

    enum Failure: Error { case notAllowed, network }

    func request(
        method: String, path: String, body: Data?, type: String?, encoding: String?,
        completion: @escaping (Result<Answer, Failure>) -> Void
    ) {
        guard ["GET", "POST"].contains(method),
              path != "/api/rooms" || method == "POST",
              path.range(of: Self.pathPattern, options: .regularExpression) != nil,
              let url = URL(string: path, relativeTo: Self.site)?.absoluteURL
        else {
            completion(.failure(.notAllowed))
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        request.httpShouldHandleCookies = false
        if let type { request.setValue(type, forHTTPHeaderField: "Content-Type") }
        if let encoding { request.setValue(encoding, forHTTPHeaderField: "Content-Encoding") }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        // The usage counts are anonymous: they never carry the account's token.
        if url.path != Self.usagePath, let token = Keychain.read() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let route = url.path
        DispatchQueue.main.async {
            if Self.pendingPaths.contains(route), let held = self.pending, held.until > Date() {
                request.setValue(held.secret, forHTTPHeaderField: "X-Cubehaus-Pending")
            }
            self.session.dataTask(with: request) { data, response, error in
                guard error == nil, let http = response as? HTTPURLResponse else {
                    completion(.failure(.network))
                    return
                }
                var body = data ?? Data()
                if (200..<300).contains(http.statusCode) {
                    if Self.tokenPaths.contains(route) { body = self.keepToken(from: body) }
                    if Self.endPaths.contains(route) { Keychain.delete() }
                }
                completion(.success(Answer(
                    status: http.statusCode, body: body, type: http.mimeType)))
            }.resume()
        }
    }

    /// Keeps a token the answer carries and hands the page the answer without it.
    private func keepToken(from body: Data) -> Data {
        guard var object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
              let token = object["token"] as? String,
              token.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil
        else { return body }
        Keychain.write(token)
        object.removeValue(forKey: "token")
        DispatchQueue.main.async { self.pending = nil }
        return (try? JSONSerialization.data(withJSONObject: object)) ?? Data("{}".utf8)
    }

    private func postJSON(
        _ path: String, _ value: [String: Any],
        completion: @escaping (Int, [String: Any]) -> Void
    ) {
        let body = try? JSONSerialization.data(withJSONObject: value)
        request(method: "POST", path: path, body: body, type: "application/json", encoding: nil) {
            result in
            guard case let .success(answer) = result else {
                completion(0, [:])
                return
            }
            let object = (try? JSONSerialization.jsonObject(with: answer.body)) as? [String: Any]
            completion(answer.status, object ?? [:])
        }
    }

    func signOut() {
        Keychain.delete()
        DispatchQueue.main.async { self.pending = nil }
    }

    // MARK: Secrets

    static func secret() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    static func sha256(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: The system browser

    /// A provider (or a passkey on cubehaus.app) in the system browser's sheet.
    func signInBrowser(
        provider: String, link: Bool, device: String?, name: String, anchor: UIWindow?,
        completion: @escaping (String) -> Void
    ) {
        let verifier = Self.secret()
        var start: [String: Any] = [
            "provider": provider, "challenge": Self.sha256(verifier), "name": name,
        ]
        if link { start["link"] = true } else if let device { start["device"] = device }
        postJSON("/api/auth/native", start) { status, object in
            guard status == 200, let address = object["url"] as? String,
                  let url = URL(string: address), url.scheme == "https"
            else {
                completion(status == 503 ? "unavailable" : "failed")
                return
            }
            DispatchQueue.main.async {
                self.open(url, verifier: verifier, anchor: anchor, completion: completion)
            }
        }
    }

    private func open(
        _ url: URL, verifier: String, anchor: UIWindow?, completion: @escaping (String) -> Void
    ) {
        let context = Anchor(window: anchor)
        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "cubehaus") {
            [weak self] callback, error in
            DispatchQueue.main.async {
                self?.sheet = nil
                _ = context
                guard let self else { return }
                if let error = error as? ASWebAuthenticationSessionError,
                   error.code == .canceledLogin {
                    completion("cancelled")
                    return
                }
                guard let callback, callback.host == "auth",
                      let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?
                          .queryItems
                else {
                    completion("failed")
                    return
                }
                let result = items.first { $0.name == "result" }?.value ?? "failed"
                let code = items.first { $0.name == "code" }?.value
                if result == "confirm" {
                    self.pending = (verifier, Date().addingTimeInterval(15 * 60))
                }
                guard result == "ok", let code else {
                    completion(result)
                    return
                }
                self.postJSON("/api/auth/handoff", ["code": code, "verifier": verifier]) {
                    status, object in
                    let linked = object["linked"] is String
                    completion(status == 200 ? (linked ? "linked" : "ok") : "failed")
                }
            }
        }
        session.presentationContextProvider = context
        // The browser's own cookies and passkeys are welcome here: nothing of ours is in it.
        session.prefersEphemeralWebBrowserSession = false
        sheet?.cancel()
        sheet = session
        if !session.start() {
            sheet = nil
            completion("failed")
        }
    }

    // MARK: Sign in with Apple

    func signInApple(
        link: Bool, device: String?, name: String, anchor: UIWindow?,
        completion: @escaping (String) -> Void
    ) {
        DispatchQueue.main.async { [self] in
            let nonce = Data((0..<32).map { _ in UInt8.random(in: 0...255) })
                .base64EncodedString()
                .replacingOccurrences(of: "+", with: "-")
                .replacingOccurrences(of: "/", with: "_")
                .replacingOccurrences(of: "=", with: "")
            let verifier = Self.secret()
            let sheet = AppleSheet(window: anchor) { [weak self] credential, cancelled in
                guard let self else { return }
                self.apple = nil
                guard let credential, let data = credential.identityToken,
                      let token = String(data: data, encoding: .utf8)
                else {
                    completion(cancelled ? "cancelled" : "failed")
                    return
                }
                var body: [String: Any] = [
                    "token": token, "nonce": nonce, "name": name, "verifier": verifier,
                ]
                // The server trades the one-time code for the token it revokes on deletion.
                if let code = credential.authorizationCode,
                   let text = String(data: code, encoding: .utf8) {
                    body["code"] = text
                }
                if link { body["link"] = true } else if let device { body["device"] = device }
                if let given = credential.fullName {
                    body["fullName"] = [
                        "givenName": given.givenName ?? "", "familyName": given.familyName ?? "",
                    ]
                }
                self.postJSON("/api/auth/apple/native", body) { status, object in
                    let result = status == 200 ? (object["result"] as? String ?? "failed") : "failed"
                    if result == "confirm" {
                        DispatchQueue.main.async {
                            self.pending = (verifier, Date().addingTimeInterval(15 * 60))
                        }
                    }
                    completion(result)
                }
            }
            self.apple = sheet
            sheet.start(nonce: Self.sha256(nonce))
        }
    }
}

/// Where a sheet is shown: the app's window.
private final class Anchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    let window: UIWindow?
    init(window: UIWindow?) { self.window = window }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window ?? ASPresentationAnchor()
    }
}

/// The system's Sign in with Apple sheet, asked for the name and email once.
private final class AppleSheet: NSObject, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding
{
    private let window: UIWindow?
    private let done: (ASAuthorizationAppleIDCredential?, Bool) -> Void
    private var controller: ASAuthorizationController?

    init(window: UIWindow?, done: @escaping (ASAuthorizationAppleIDCredential?, Bool) -> Void) {
        self.window = window
        self.done = done
    }

    func start(nonce: String) {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = nonce
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.controller = controller
        controller.performRequests()
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        window ?? ASPresentationAnchor()
    }

    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        done(authorization.credential as? ASAuthorizationAppleIDCredential, false)
    }

    func authorizationController(
        controller: ASAuthorizationController, didCompleteWithError error: Error
    ) {
        done(nil, (error as? ASAuthorizationError)?.code == .canceled)
    }
}

/// The session token in the Keychain: this device only, readable after the first unlock
/// (so a sync can finish in the background), never in a backup that moves to another phone.
enum Keychain {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "app.cubehaus.session",
        kSecAttrAccount as String: "cubehaus.app",
    ]

    static func read() -> String? {
        var item: CFTypeRef?
        var search = query
        search[kSecReturnData as String] = true
        search[kSecMatchLimit as String] = kSecMatchLimitOne
        guard SecItemCopyMatching(search as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data
        else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ token: String) {
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = Data(token.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func delete() {
        SecItemDelete(query as CFDictionary)
    }
}
