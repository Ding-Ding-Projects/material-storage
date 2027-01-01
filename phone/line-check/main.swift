import Foundation

// Runs the connection of the iPhone app on a Mac, for core/test/proxmox.test.mjs: one line of JSON in, one out.
let lines = PinnedLines(), out = DispatchQueue(label: "out")
func say(_ n: Any, _ o: [String: Any]) { out.async { var o = o; o["n"] = n; let d = try! JSONSerialization.data(withJSONObject: o); FileHandle.standardOutput.write(d + Data("\n".utf8)) } }
DispatchQueue.global().async {
    while let l = readLine() {
        guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any], let n = o["n"] else { continue }
        let host = o["host"] as? String ?? "", port = o["port"] as? Int ?? 0, line = o["line"] as? String ?? ""
        switch o["op"] as? String {
        case "pve.look": lines.look(host, port) { say(n, $0.told) }
        case "pve.dial": lines.dial(host, port, pin: o["pin"] as? String) { say(n, $0.told) }
        case "pve.read": lines.read(line) { switch $0 { case .data(let b): say(n, ["data": b.base64EncodedString()]); case .end: say(n, ["end": true]); case .lost(let why): say(n, ["trouble": "lost", "why": why]) } }
        case "pve.write": lines.write(line, Data(base64Encoded: o["data"] as? String ?? "") ?? Data()) { say(n, $0.map { ["trouble": "lost", "why": $0] } ?? [:]) }
        case "pve.find": lines.find(port) { say(n, ["hosts": $0]) }
        case "pve.plain": lines.plain(host, port) { say(n, $0.told) }
        case "pve.door": lines.door(host, port) { say(n, $0.told) }
        case "pve.came": lines.came(line) { say(n, $0.map { ["line": $0] } ?? [:]) }
        case "pve.finish": lines.finish(line); say(n, [:])
        case "pve.clear": lines.shutAll(); say(n, [:])
        default: lines.shut(line); say(n, [:])
        }
    }
    exit(0)
}
dispatchMain()
