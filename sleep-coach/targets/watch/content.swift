import SwiftUI

struct ContentView: View {
    @ObservedObject private var client = DiaryClient.shared
    @State private var diary = ""
    @Environment(\.scenePhase) private var scenePhase

    private var trimmed: String { diary.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let action = client.todayAction {
                    Text("Today").font(.caption2).foregroundColor(.secondary)
                    Text(action).font(.footnote)
                    Divider()
                }

                // Tapping opens the system dictation and scribble input, which returns finished text
                TextField("How was your day?", text: $diary)
                    .onChange(of: diary) { value in
                        if value.count > Config.maxDiaryChars {
                            diary = String(value.prefix(Config.maxDiaryChars))
                        }
                    }

                Button("Send") {
                    client.submit(diary)
                    diary = ""
                }
                .disabled(trimmed.isEmpty)

                if !client.status.isEmpty {
                    Text(client.status).font(.footnote).foregroundColor(.secondary)
                }
                if client.pending.count > 0 {
                    Text("\(client.pending.count) waiting to send").font(.caption2).foregroundColor(.secondary)
                }
            }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active { client.flush() }
        }
    }
}

struct ContentView_Previews: PreviewProvider {
    static var previews: some View {
        ContentView()
    }
}
