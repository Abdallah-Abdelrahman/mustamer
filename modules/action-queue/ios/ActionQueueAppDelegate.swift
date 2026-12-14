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
    let done = UNNotificationAction(identifier: "done", title: "Done", options: [], icon: UNNotificationActionIcon(systemImageName: "checkmark"))
    let still = UNNotificationAction(identifier: "still", title: "Still going", options: [], icon: UNNotificationActionIcon(systemImageName: "alarm"))
    UNUserNotificationCenter.current().setNotificationCategories([
      UNNotificationCategory(identifier: "task", actions: [start, snooze, skip], intentIdentifiers: []),
      // after the 3rd snooze there is no Snooze button
      UNNotificationCategory(identifier: "task-final", actions: [start, skip], intentIdentifiers: []),
      // F65 end nudge: Done records the end without opening the app; Still going asks once more [D50]
      UNNotificationCategory(identifier: "task-end", actions: [done, still], intentIdentifiers: []),
      UNNotificationCategory(identifier: "task-end-final", actions: [done], intentIdentifiers: []),
      // a tap opens the Reflect flow; "Later" pushes tonight's reminder 30 min [D10]
      UNNotificationCategory(
        identifier: "reflect",
        actions: [UNNotificationAction(identifier: "later", title: "Later (30 min)", options: [], icon: UNNotificationActionIcon(systemImageName: "clock"))],
        intentIdentifiers: []
      ),
      // F76: the 00:30 "still open until Fajr" reminder; Open brings the app up on that day's Reflect [D54]
      UNNotificationCategory(
        identifier: "reflect-open",
        actions: [UNNotificationAction(identifier: "open", title: "Open", options: [.foreground])],
        intentIdentifiers: []
      ),
    ])
    NotificationCenterManager.shared.addDelegate(TaskActionHandler.shared)
    return true
  }
}

// Notification IDs are `{planItemId}:{kind}:{n}`; n counts the snoozes so far (spec module 4).
// Plan item IDs contain ':' themselves (`{date}:{entryId}`), so the ID is read from the end.
final class TaskActionHandler: NotificationDelegate {
  static let shared = TaskActionHandler()
  static let maxSnoozes = 3
  static let snoozeSeconds: TimeInterval = 10 * 60
  static let laterSeconds: TimeInterval = 30 * 60
  static let stillSeconds: TimeInterval = 15 * 60

  func didReceive(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) -> Bool {
    let action = response.actionIdentifier
    guard ["start", "snooze", "skip", "later", "done", "still"].contains(action) else { return false }
    let request = response.notification.request
    let parts = request.identifier.components(separatedBy: ":")
    guard parts.count >= 3, let n = Int(parts[parts.count - 1]) else { return false }
    let item = parts.dropLast(2).joined(separator: ":")

    ActionQueueFile.append(["id": request.identifier, "action": action, "at": Date().timeIntervalSince1970 * 1000])

    // expo-notifications calls completionHandler right after we return; this keeps the process
    // alive until the nudge is cancelled and any snooze is scheduled.
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Mustamer notification action") { expired in
      if expired { return }
      let done = DispatchGroup()
      done.enter()
      let center = UNUserNotificationCenter.current()
      if action == "later" {
        // Same ID, 30 min from now; the app sets tonight's Reflect time from the queue on next open.
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: Self.laterSeconds, repeats: false)
        center.add(UNNotificationRequest(identifier: request.identifier, content: request.content, trigger: trigger)) { _ in done.leave() }
        _ = done.wait(timeout: .now() + 20)
        return
      }
      center.getPendingNotificationRequests { pending in
        // Any tap ends the current chain: cancel the pending nudge, snoozed alert and end nudge.
        let followUps = pending.filter { r in ["nudge", "snooze", "end"].contains { r.identifier.hasPrefix("\(item):\($0):") } }
        center.removePendingNotificationRequests(withIdentifiers: followUps.map(\.identifier))
        // Start: one end nudge at start + planned length, with the task's soft chime [D50, F65].
        let info = request.content.userInfo
        if action == "start", let minutes = (info["endMin"] as? NSNumber)?.doubleValue, let title = info["endTitle"] as? String {
          let end = UNMutableNotificationContent()
          let clock = DateFormatter()
          clock.locale = Locale(identifier: "en_GB")
          clock.dateFormat = "HH:mm"
          end.title = title
          end.body = "Started \(clock.string(from: Date())). Tap Done when you finish."
          let sound = info["endSound"] as? String ?? "default"
          end.sound = sound == "default" ? UNNotificationSound.default : UNNotificationSound(named: UNNotificationSoundName(rawValue: sound))
          end.categoryIdentifier = "task-end"
          done.enter()
          let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, minutes * 60), repeats: false)
          center.add(UNNotificationRequest(identifier: "\(item):end:0", content: end, trigger: trigger)) { _ in done.leave() }
        }
        // Still going: the same nudge once more 15 min later, then Done only.
        if action == "still" && n == 0, let again = request.content.mutableCopy() as? UNMutableNotificationContent {
          again.categoryIdentifier = "task-end-final"
          done.enter()
          let trigger = UNTimeIntervalNotificationTrigger(timeInterval: Self.stillSeconds, repeats: false)
          center.add(UNNotificationRequest(identifier: "\(item):end:1", content: again, trigger: trigger)) { _ in done.leave() }
        }
        if action == "snooze" && n < Self.maxSnoozes {
          let nudge = followUps.first { $0.identifier.hasPrefix("\(item):nudge:") }?.content ?? request.content
          // The snoozed alert keeps the tapped text but takes the nudge's sound: a prayer's adhan plays only
          // at the prayer time, its snooze uses the task sound [D75]. Same sound as before for other tasks.
          let snoozed = request.content.mutableCopy() as? UNMutableNotificationContent
          snoozed?.sound = nudge.sound
          Self.schedule(center, "\(item):snooze:\(n + 1)", snoozed ?? request.content, after: Self.snoozeSeconds, snoozes: n + 1, done)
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
