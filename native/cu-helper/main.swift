// Clippy's computer-use helper (Stage 25): mouse, keyboard and window
// information for the agent's computer-use tools. It does one thing per run:
// read a JSON request from its first argument, do it, print JSON.
// Posting events needs Accessibility permission for Clippy.

import AppKit
import CoreGraphics
import Foundation

func reply(_ obj: [String: Any]) -> Never {
    let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
    FileHandle.standardOutput.write(data)
    exit(0)
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data(message.utf8))
    exit(1)
}

func app(pid: pid_t?) -> [String: Any] {
    guard let pid = pid, let a = NSRunningApplication(processIdentifier: pid) else {
        return ["bundleId": NSNull(), "name": "Desktop", "pid": NSNull()]
    }
    return ["bundleId": a.bundleIdentifier ?? NSNull(), "name": a.localizedName ?? NSNull(), "pid": Int(pid)]
}

func appAt(_ p: CGPoint) -> [String: Any] {
    let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let list = (CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]]) ?? []
    for w in list {
        if let alpha = w[kCGWindowAlpha as String] as? Double, alpha == 0 { continue }
        guard let b = w[kCGWindowBounds as String] as? [String: Any], let rect = CGRect(dictionaryRepresentation: b as CFDictionary) else { continue }
        if rect.contains(p), let pid = w[kCGWindowOwnerPID as String] as? Int { return app(pid: pid_t(pid)) }
    }
    return app(pid: nil)
}

func post(_ e: CGEvent?) { e?.post(tap: .cghidEventTap) }
func pause(_ ms: UInt32) { usleep(ms * 1000) }

func mouse(_ type: CGEventType, _ p: CGPoint, _ button: CGMouseButton) -> CGEvent? {
    CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: button)
}

func click(_ p: CGPoint, right: Bool, count: Int) {
    let (down, up, button): (CGEventType, CGEventType, CGMouseButton) = right ? (.rightMouseDown, .rightMouseUp, .right) : (.leftMouseDown, .leftMouseUp, .left)
    post(mouse(.mouseMoved, p, button))
    pause(30)
    for i in 1...max(1, min(count, 3)) {
        let d = mouse(down, p, button); d?.setIntegerValueField(.mouseEventClickState, value: Int64(i)); post(d)
        let u = mouse(up, p, button); u?.setIntegerValueField(.mouseEventClickState, value: Int64(i)); post(u)
        pause(40)
    }
}

func drag(_ from: CGPoint, _ to: CGPoint) {
    post(mouse(.mouseMoved, from, .left)); pause(30)
    post(mouse(.leftMouseDown, from, .left)); pause(60)
    let steps = 12
    for i in 1...steps {
        let t = CGFloat(i) / CGFloat(steps)
        post(mouse(.leftMouseDragged, CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t), .left))
        pause(15)
    }
    post(mouse(.leftMouseUp, to, .left))
}

func key(_ code: CGKeyCode, flags: UInt64) {
    for down in [true, false] {
        let e = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
        e?.flags = CGEventFlags(rawValue: flags)
        post(e)
    }
}

func typeText(_ text: String) {
    // Return and Tab are sent as keys; everything else as Unicode text, in small pieces.
    var pending: [UniChar] = []
    func flush() {
        var i = 0
        while i < pending.count {
            var chunk = Array(pending[i..<min(i + 16, pending.count)])
            for down in [true, false] {
                let e = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
                e?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)
                post(e)
            }
            pause(15)
            i += 16
        }
        pending = []
    }
    for ch in text {
        if ch == "\n" || ch == "\r\n" { flush(); key(36, flags: 0); pause(15) }
        else if ch == "\t" { flush(); key(48, flags: 0); pause(15) }
        else { pending.append(contentsOf: Array(String(ch).utf16)) }
    }
    flush()
}

guard CommandLine.arguments.count > 1,
      let data = CommandLine.arguments[1].data(using: .utf8),
      let req = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let op = req["op"] as? String else { fail("Give one JSON request.") }

func num(_ k: String) -> CGFloat { CGFloat((req[k] as? NSNumber)?.doubleValue ?? 0) }

switch op {
case "frontmost":
    reply(app(pid: NSWorkspace.shared.frontmostApplication?.processIdentifier))
case "activate":
    // Bring an app forward again (approving in Clippy brings Clippy forward).
    guard let pid = req["pid"] as? Int, let a = NSRunningApplication(processIdentifier: pid_t(pid)) else { fail("No such app.") }
    a.activate(options: [.activateIgnoringOtherApps])
    for _ in 0..<20 {
        if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid) { break }
        pause(25)
    }
    reply(app(pid: NSWorkspace.shared.frontmostApplication?.processIdentifier))
case "appAt":
    reply(appAt(CGPoint(x: num("x"), y: num("y"))))
case "click":
    click(CGPoint(x: num("x"), y: num("y")), right: (req["button"] as? String) == "right", count: (req["count"] as? Int) ?? 1)
case "move":
    post(mouse(.mouseMoved, CGPoint(x: num("x"), y: num("y")), .left))
case "drag":
    drag(CGPoint(x: num("x"), y: num("y")), CGPoint(x: num("toX"), y: num("toY")))
case "scroll":
    post(mouse(.mouseMoved, CGPoint(x: num("x"), y: num("y")), .left)); pause(30)
    post(CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 2, wheel1: Int32(num("dy")), wheel2: Int32(num("dx")), wheel3: 0))
case "type":
    typeText((req["text"] as? String) ?? "")
case "key":
    key(CGKeyCode((req["code"] as? Int) ?? 0), flags: UInt64((req["flags"] as? Int) ?? 0))
default:
    fail("Unknown request: \(op)")
}
reply(["ok": true])
