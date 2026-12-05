import SwiftUI

// Replace <your-subdomain> with the one `npx wrangler deploy` prints.
private let pingURL = URL(string: "https://sleep-api.insomnicoach.workers.dev/ping")!

struct ContentView: View {
    @State private var status = "test"

    var body: some View {
        VStack(spacing: 12) {
            Text(status)
            Button("Click") { Task { await ping() } }
        }
    }

    func ping() async {
        var req = URLRequest(url: pingURL)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = #"{"event":"click"}"#.data(using: .utf8)
        do { _ = try await URLSession.shared.data(for: req); status = "sent" }
        catch { status = "error" }
    }
}

struct ContentView_Previews: PreviewProvider {
    static var previews: some View {
        ContentView()
    }
}
