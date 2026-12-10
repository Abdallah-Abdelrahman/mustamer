import ExpoModulesCore

public class ActionQueueModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ActionQueue")

    Function("read") { ActionQueueFile.read() }

    Function("ack") { (count: Int) in ActionQueueFile.ack(count) }

    // iOS plays notification sounds only from the app bundle or Library/Sounds (spec D46).
    Function("installSound") { (from: URL, name: String) throws in
      let fm = FileManager.default
      let dir = fm.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Sounds")
      try fm.createDirectory(at: dir, withIntermediateDirectories: true)
      let dest = dir.appendingPathComponent(name)
      try? fm.removeItem(at: dest)
      try fm.copyItem(at: from, to: dest)
    }
  }
}
