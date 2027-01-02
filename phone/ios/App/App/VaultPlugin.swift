import Capacitor
import LocalAuthentication
import Security
import UIKit

/// The private vault on an iPhone or iPad. Its key may lie in the keychain behind a face or a finger of today: the code of
/// the device does not open it, and the keychain lets it go by itself when a face or a finger is added. While the vault is
/// open, a plain page lies over the app before the system takes its picture for the list of open apps.
@objc(VaultPlugin)
public class VaultPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VaultPlugin"
    public let jsName = "Vault"
    public let pluginMethods: [CAPPluginMethod] = ["about", "keep", "open", "drop", "cover", "seen"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private let queue = DispatchQueue(label: "material-storage.vault")

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(leaving), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(active), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    /// What this device has, and an empty word where no face or finger can be asked.
    @objc func about(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let context = LAContext()
            let can = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
            call.resolve(["way": can ? (context.biometryType == .touchID ? "touch-id" : "face-id") : ""])
        }
    }

    // MARK: The key

    private func query(_ call: CAPPluginCall) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "material-storage.vault", kSecAttrAccount as String: call.getString("id") ?? "vault"]
    }

    private func read(_ call: CAPPluginCall, _ context: LAContext) -> (OSStatus, Data?) {
        var found: AnyObject?
        let state = SecItemCopyMatching(query(call).merging([kSecReturnData as String: true, kSecUseAuthenticationContext as String: context]) { $1 } as CFDictionary, &found)
        return (state, found as? Data)
    }

    private func ask(_ call: CAPPluginCall, _ then: @escaping (LAContext) -> Void) {
        DispatchQueue.main.async {
            let context = LAContext()
            // No button for the code of the device: it is not a way in here.
            context.localizedFallbackTitle = ""
            self.asking = true
            context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: call.getString("why") ?? "Material Storage") { yes, error in
                DispatchQueue.main.async { self.asking = false }
                if yes { return self.queue.async { then(context) } }
                let why: String
                switch (error as? LAError)?.code {
                case .userCancel, .appCancel, .systemCancel, .userFallback: why = "cancel"
                case .biometryLockout: why = "many"
                case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet: why = "none"
                default: why = "no"
                }
                // The number only helps to read a log.
                call.resolve(["yes": false, "why": why, "code": (error as NSError?)?.code ?? 0])
            }
        }
    }

    /// Asks once, keeps the key, and reads it back with that same yes. What does not come back the same is not kept.
    @objc func keep(_ call: CAPPluginCall) {
        let text = Data((call.getString("text") ?? "").utf8)
        ask(call) { context in
            let query = self.query(call)
            SecItemDelete(query as CFDictionary)
            guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil),
                  SecItemAdd(query.merging([kSecValueData as String: text, kSecAttrAccessControl as String: access]) { $1 } as CFDictionary, nil) == errSecSuccess,
                  self.read(call, context).1 == text
            else {
                SecItemDelete(query as CFDictionary)
                return call.resolve(["yes": false, "why": "none"])
            }
            call.resolve(["yes": true, "box": "keychain"])
        }
    }

    @objc func open(_ call: CAPPluginCall) {
        queue.async {
            // Without a question first: a key that is gone asks nobody in vain.
            let quiet = LAContext()
            quiet.interactionNotAllowed = true
            if self.read(call, quiet).0 == errSecItemNotFound { return call.resolve(["yes": false, "why": "new"]) }
            self.ask(call) { context in
                let (state, data) = self.read(call, context)
                guard let data else { return call.resolve(["yes": false, "why": state == errSecItemNotFound ? "new" : "no"]) }
                call.resolve(["yes": true, "text": String(decoding: data, as: UTF8.self)])
            }
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        queue.async {
            SecItemDelete(self.query(call) as CFDictionary)
            call.resolve()
        }
    }

    // MARK: The list of open apps

    private var asking = false, wentAway = false, on = false
    private var covering: [UIView] = []

    /// On while the vault is open.
    @objc func cover(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.on = call.getBool("on") == true
            call.resolve()
        }
    }

    /// The page says that it may be looked at again: what had to close is closed.
    @objc func seen(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if UIApplication.shared.applicationState != .background { self.uncover() }
            call.resolve()
        }
    }

    /// The window that asks for a face makes the app inactive as well. Nobody left then.
    @objc private func leaving() { if !asking { putCover() } }
    @objc private func left() { wentAway = true; putCover() }
    @objc private func active() {
        guard wentAway else { return uncover() }
        wentAway = false
        // Should the page never answer, the app does not stay hidden.
        let now = covering.first
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { if let now, now === self.covering.first { self.uncover() } }
    }

    private func uncover() { for v in covering { v.removeFromSuperview() }; covering = [] }

    private func putCover() {
        guard covering.isEmpty, on else { return }
        // Every window, and not only the one of the page: a picture that is shown over it takes the page out of its window.
        covering = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.filter { !$0.isHidden }.map { lid($0) }
    }

    private func lid(_ window: UIWindow) -> UIView {
        let view = UIView(frame: window.bounds), sign = UIImageView(image: UIImage(systemName: "lock.fill")), name = UILabel(), stack = UIStackView(arrangedSubviews: [sign, name])
        view.backgroundColor = .systemBackground
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        sign.tintColor = .secondaryLabel
        sign.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 44, weight: .regular)
        name.text = "Material Storage"
        name.font = .preferredFont(forTextStyle: .headline)
        name.textColor = .secondaryLabel
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: view.centerXAnchor), stack.centerYAnchor.constraint(equalTo: view.centerYAnchor)])
        window.addSubview(view)
        return view
    }
}
