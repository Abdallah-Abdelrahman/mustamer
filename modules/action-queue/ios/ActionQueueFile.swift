import Foundation

// Append-only JSON Lines file of notification button taps. JS reads it, saves the entries, then acks them.
enum ActionQueueFile {
  private static let lock = NSLock()

  private static var url: URL {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("action-queue.jsonl")
  }

  static func append(_ entry: [String: Any]) {
    guard var line = try? JSONSerialization.data(withJSONObject: entry) else { return }
    line.append(0x0A)
    lock.lock()
    defer { lock.unlock() }
    if let handle = try? FileHandle(forWritingTo: url) {
      defer { try? handle.close() }
      _ = try? handle.seekToEnd()
      try? handle.write(contentsOf: line)
    } else {
      try? line.write(to: url)
    }
  }

  // nil for a line that isn't a JSON object (a torn write).
  private static func entries() -> [[String: Any]?] {
    guard let data = try? Data(contentsOf: url) else { return [] }
    return data.split(separator: 0x0A).map { (try? JSONSerialization.jsonObject(with: Data($0))) as? [String: Any] }
  }

  static func read() -> [[String: Any]] {
    lock.lock()
    defer { lock.unlock() }
    return entries().compactMap { $0 }
  }

  // Drops the first `count` valid entries (and any broken lines among them).
  static func ack(_ count: Int) {
    lock.lock()
    defer { lock.unlock() }
    var left = count
    let kept = entries().drop { entry in
      if left == 0 { return false }
      if entry != nil { left -= 1 }
      return true
    }
    var data = Data()
    for case let entry? in kept {
      if let json = try? JSONSerialization.data(withJSONObject: entry) { data.append(json); data.append(0x0A) }
    }
    try? data.write(to: url, options: .atomic)
  }
}
