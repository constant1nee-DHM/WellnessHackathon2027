import Foundation

enum Config {
    static let baseURL = URL(string: "https://sleep-api.insomnicoach.workers.dev")!

    /// The shared app token for the MVP: the same value you set with
    /// `npx wrangler secret put APP_TOKEN`. It ships inside the app, so it only keeps
    /// casual traffic off the Worker; the per-device rate limit and the Console
    /// spending limit are the real protection. Sign in with Apple replaces it later.
    static let appToken = "enfnwnfnwenifw"

    static let maxDiaryChars = 1000
}
