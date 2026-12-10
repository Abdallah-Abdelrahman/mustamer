import ExpoModulesCore
import ExpoNotifications
import UserNotifications

// Registers the categories and the tap handler at launch, so taps are handled even when iOS
// starts the app in the background just for a notification button (spec D55, Risk 1).
public class ActionQueueAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let start = UNNotificationAction(identifier: "start", title: "Start", options: [], icon: UNNotificationActionIcon(systemImageName: "play.fill"))
    let snooze = UNNotificationAction(identifier: "snooze", title: "Snooze 10 min", options: [], icon: UNNotificationActionIcon(systemImageName: "timer"))
    let skip = UNNotificationAction(identifier: "skip", title: "Skip", options: [.destructive], icon: UNNotificationActionIcon(systemImageName: "xmark"))
    UNUserNotificationCenter.current().setNotificationCategories([
      UNNotificationCategory(identifier: "task", actions: [start, snooze, skip], intentIdentifiers: []),
      // after the 3rd snooze there is no Snooze button
      UNNotificationCategory(identifier: "task-final", actions: [start, skip], intentIdentifiers: []),
    ])
    NotificationCenterManager.shared.addDelegate(TaskActionHandler.shared)
    return true
  }
}

// Notification IDs are `{planItemId}:{kind}:{n}`; n counts the snoozes so far (spec module 4).
final class TaskActionHandler: NotificationDelegate {
  static let shared = TaskActionHandler()
  static let maxSnoozes = 3
  static let snoozeSeconds: TimeInterval = 10 * 60

  func didReceive(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) -> Bool {
    let action = response.actionIdentifier
    guard ["start", "snooze", "skip"].contains(action) else { return false }
    let request = response.notification.request
    let parts = request.identifier.split(separator: ":", omittingEmptySubsequences: false)
    guard parts.count == 3, let n = Int(parts[2]) else { return false }
    let item = String(parts[0])

    ActionQueueFile.append(["id": request.identifier, "action": action, "at": Date().timeIntervalSince1970 * 1000])

    // expo-notifications calls completionHandler right after we return; this keeps the process
    // alive until the nudge is cancelled and any snooze is scheduled.
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Mustamer notification action") { expired in
      if expired { return }
      let done = DispatchGroup()
      done.enter()
      let center = UNUserNotificationCenter.current()
      center.getPendingNotificationRequests { pending in
        // Any tap ends the current chain: cancel the pending nudge and snoozed alert.
        let followUps = pending.filter { $0.identifier.hasPrefix("\(item):nudge:") || $0.identifier.hasPrefix("\(item):snooze:") }
        center.removePendingNotificationRequests(withIdentifiers: followUps.map(\.identifier))
        if action == "snooze" && n < Self.maxSnoozes {
          let nudge = followUps.first { $0.identifier.hasPrefix("\(item):nudge:") }?.content ?? request.content
          Self.schedule(center, "\(item):snooze:\(n + 1)", request.content, after: Self.snoozeSeconds, snoozes: n + 1, done)
          Self.schedule(center, "\(item):nudge:\(n + 1)", nudge, after: 2 * Self.snoozeSeconds, snoozes: n + 1, done)
        }
        done.leave()
      }
      _ = done.wait(timeout: .now() + 20)
    }
    return true
  }

  private static func schedule(
    _ center: UNUserNotificationCenter, _ id: String, _ content: UNNotificationContent,
    after seconds: TimeInterval, snoozes: Int, _ done: DispatchGroup
  ) {
    guard let copy = content.mutableCopy() as? UNMutableNotificationContent else { return }
    copy.categoryIdentifier = snoozes >= maxSnoozes ? "task-final" : "task"
    let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
    done.enter()
    center.add(UNNotificationRequest(identifier: id, content: copy, trigger: trigger)) { _ in done.leave() }
  }
}
