import Capacitor
import Foundation

/// Hands the checked connections of PinnedLines to the page. What stands in the way comes back as a word, not as an error.
@objc(ProxmoxPlugin)
public class ProxmoxPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ProxmoxPlugin"
    public let jsName = "Proxmox"
    public let pluginMethods: [CAPPluginMethod] = ["look", "dial", "read", "write", "shut", "clear", "find"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    private let lines = PinnedLines()

    @objc func look(_ call: CAPPluginCall) { lines.look(call.getString("host") ?? "", call.getInt("port") ?? 0) { call.resolve($0.told) } }
    @objc func dial(_ call: CAPPluginCall) { lines.dial(call.getString("host") ?? "", call.getInt("port") ?? 0, pin: call.getString("pin")) { call.resolve($0.told) } }
    @objc func read(_ call: CAPPluginCall) {
        lines.read(call.getString("line") ?? "") {
            switch $0 {
            case .data(let b): call.resolve(["data": b.base64EncodedString()])
            case .end: call.resolve(["end": true])
            case .lost(let why): call.resolve(["trouble": "lost", "why": why])
            }
        }
    }
    @objc func write(_ call: CAPPluginCall) {
        guard let data = Data(base64Encoded: call.getString("data") ?? "") else { call.resolve(["trouble": "lost"]); return }
        lines.write(call.getString("line") ?? "", data) { why in call.resolve(why.map { ["trouble": "lost", "why": $0] } ?? [:]) }
    }
    @objc func shut(_ call: CAPPluginCall) { lines.shut(call.getString("line") ?? ""); call.resolve() }
    /// A page that starts anew knows nothing of the connections of the one before.
    @objc func clear(_ call: CAPPluginCall) { lines.shutAll(); call.resolve() }
    @objc func find(_ call: CAPPluginCall) { lines.find(call.getInt("port") ?? 8006) { call.resolve(["hosts": $0]) } }
}
