import Foundation
import Network
import WatchConnectivity

/// One diary entry waiting to be sent to the backend.
struct PendingEntry: Codable, Identifiable {
    let id: UUID
    let date: String // YYYY-MM-DD: the evening the entry describes
    let text: String
}

/// Sends diary text to POST /diary, queues entries made offline, and forwards
/// the returned features to the iPhone over WatchConnectivity.
///
/// Note: an App Group can't carry data from the watch to the iPhone (they are
/// separate devices), so WatchConnectivity's transferUserInfo does that job. It is
/// queued by the system and delivered even if the iPhone app isn't running.
final class DiaryClient: NSObject, ObservableObject, WCSessionDelegate {
    static let shared = DiaryClient()

    @Published private(set) var status = ""
    @Published private(set) var pending: [PendingEntry] = []
    @Published private(set) var todayAction: String?

    private enum Keys {
        static let pending = "diary.pending"
        static let phoneOutbox = "diary.phoneOutbox"
        static let features = "diary.features" // date -> features, last 30 days
        static let deviceId = "diary.deviceId"
        static let todayAction = "diary.todayAction"
    }

    private let defaults = UserDefaults.standard
    private let monitor = NWPathMonitor()
    private var sending = false

    private override init() {
        super.init()
        pending = loadPending()
        todayAction = defaults.string(forKey: Keys.todayAction)
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
        // Retry the queue whenever the watch gets a network connection back
        monitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            DispatchQueue.main.async { self?.flush() }
        }
        monitor.start(queue: DispatchQueue(label: "diary.network"))
    }

    // MARK: Diary

    /// Queues the entry for its evening and tries to send it.
    func submit(_ raw: String) {
        let text = String(raw.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Config.maxDiaryChars))
        guard !text.isEmpty else { return }
        let entry = PendingEntry(id: UUID(), date: Self.diaryDate(), text: text)
        pending.removeAll { $0.date == entry.date } // one entry per evening: the newest wins
        pending.append(entry)
        savePending()
        status = "Saved"
        flush()
    }

    /// Sends queued entries oldest first; stops at the first one that can't be sent yet.
    func flush() {
        guard !sending, let next = pending.first else { return }
        sending = true
        Task {
            let result = await send(next)
            DispatchQueue.main.async {
                self.sending = false
                switch result {
                case .sent(let features):
                    self.pending.removeAll { $0.id == next.id }
                    self.savePending()
                    self.keepFeatures(features, for: next.date)
                    self.forwardToPhone(date: next.date, features: features)
                    self.status = "Saved"
                    self.flush()
                case .retryLater:
                    self.status = "Saved. It will send when you're online."
                case .rejected:
                    // The server can't read this entry (empty or too long): drop it so it can't block the queue
                    self.pending.removeAll { $0.id == next.id }
                    self.savePending()
                    self.status = "That entry couldn't be read. Please try again."
                    self.flush()
                case .unauthorized:
                    self.status = "Can't send: app token not set."
                }
            }
        }
    }

    private enum SendResult {
        case sent([String: Any])
        case retryLater
        case rejected
        case unauthorized
    }

    private func send(_ entry: PendingEntry) async -> SendResult {
        var req = URLRequest(url: Config.baseURL.appendingPathComponent("diary"))
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(Config.appToken, forHTTPHeaderField: "x-app-token")
        req.setValue(deviceId, forHTTPHeaderField: "x-device-id")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["text": entry.text])
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
            case 200:
                guard let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let features = body["features"] as? [String: Any]
                else { return .retryLater }
                return .sent(features)
            case 401:
                return .unauthorized
            case 400, 413:
                return .rejected
            default:
                return .retryLater // 429 rate limited, 5xx
            }
        } catch {
            return .retryLater // offline or timed out
        }
    }

    // MARK: iPhone link

    private func forwardToPhone(date: String, features: [String: Any]) {
        var outbox = defaults.array(forKey: Keys.phoneOutbox) as? [[String: Any]] ?? []
        outbox.append(["type": "diary", "date": date, "schema_version": 1, "features": features])
        defaults.set(outbox, forKey: Keys.phoneOutbox)
        drainPhoneOutbox()
    }

    /// transferUserInfo needs an activated session; anything sent before that waits here.
    private func drainPhoneOutbox() {
        guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
        let outbox = defaults.array(forKey: Keys.phoneOutbox) as? [[String: Any]] ?? []
        for item in outbox {
            WCSession.default.transferUserInfo(item)
        }
        defaults.removeObject(forKey: Keys.phoneOutbox)
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        DispatchQueue.main.async { self.drainPhoneOutbox() }
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        guard let action = applicationContext["todayAction"] as? String else { return }
        DispatchQueue.main.async {
            self.todayAction = action
            self.defaults.set(action, forKey: Keys.todayAction)
        }
    }

    // MARK: Storage

    private var deviceId: String {
        if let id = defaults.string(forKey: Keys.deviceId) { return id }
        let id = UUID().uuidString
        defaults.set(id, forKey: Keys.deviceId)
        return id
    }

    private func keepFeatures(_ features: [String: Any], for date: String) {
        var all = defaults.dictionary(forKey: Keys.features) ?? [:]
        all[date] = features
        for key in all.keys.sorted().dropLast(30) { all.removeValue(forKey: key) }
        defaults.set(all, forKey: Keys.features)
    }

    private func loadPending() -> [PendingEntry] {
        guard let data = defaults.data(forKey: Keys.pending) else { return [] }
        return (try? JSONDecoder().decode([PendingEntry].self, from: data)) ?? []
    }

    private func savePending() {
        defaults.set(try? JSONEncoder().encode(pending), forKey: Keys.pending)
    }

    /// The evening an entry describes. Entries made before 4am count for the previous evening.
    static func diaryDate(now: Date = Date()) -> String {
        let cal = Calendar.current
        let day = cal.component(.hour, from: now) < 4 ? cal.date(byAdding: .day, value: -1, to: now)! : now
        let f = DateFormatter()
        f.calendar = cal
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: day)
    }
}
