import ExpoModulesCore
import WatchConnectivity

/// Receives the diary features the watch sends with transferUserInfo, and keeps
/// them on the phone (one entry per date) until the app reads them.
final class WatchDiaryStore: NSObject, WCSessionDelegate {
  static let shared = WatchDiaryStore()

  private let key = "watchDiary.entries"
  private let maxEntries = 60
  var onEntry: (([String: Any]) -> Void)?

  func activate() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil { session.delegate = self }
    if session.activationState != .activated { session.activate() }
  }

  func entries() -> [[String: Any]] {
    UserDefaults.standard.array(forKey: key) as? [[String: Any]] ?? []
  }

  var isWatchAppInstalled: Bool {
    WCSession.isSupported() && WCSession.default.isPaired && WCSession.default.isWatchAppInstalled
  }

  /// Shown on the watch as "today's action". Only the latest value is kept, so it replaces any older one.
  func sendTodayAction(_ text: String) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
    try? WCSession.default.updateApplicationContext([
      "todayAction": text,
      "updatedAt": Date().timeIntervalSince1970,
    ])
  }

  private func save(_ entry: [String: Any]) {
    var all = entries()
    if let date = entry["date"] as? String {
      all.removeAll { ($0["date"] as? String) == date } // a later entry for the same evening replaces the earlier one
    }
    all.append(entry)
    all.sort { (($0["date"] as? String) ?? "") < (($1["date"] as? String) ?? "") }
    UserDefaults.standard.set(Array(all.suffix(maxEntries)), forKey: key)
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    guard userInfo["type"] as? String == "diary" else { return }
    DispatchQueue.main.async {
      self.save(userInfo)
      self.onEntry?(userInfo)
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {}
  func sessionDidBecomeInactive(_ session: WCSession) {}
  func sessionDidDeactivate(_ session: WCSession) {
    session.activate() // the user switched watches: reactivate for the new one
  }
}

public final class WatchDiaryModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchDiary")

    Events("onEntry")

    OnCreate {
      WatchDiaryStore.shared.onEntry = { [weak self] entry in
        self?.sendEvent("onEntry", entry.mapValues { $0 as Any? })
      }
      WatchDiaryStore.shared.activate()
    }

    Function("getEntries") { () -> [[String: Any]] in
      WatchDiaryStore.shared.entries()
    }

    Function("isWatchAppInstalled") { () -> Bool in
      WatchDiaryStore.shared.isWatchAppInstalled
    }

    Function("sendTodayAction") { (text: String) in
      WatchDiaryStore.shared.sendTodayAction(text)
    }
  }
}
