import ExpoModulesCore

public class ActionQueueModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ActionQueue")

    Function("read") { ActionQueueFile.read() }

    Function("ack") { (count: Int) in ActionQueueFile.ack(count) }
  }
}
