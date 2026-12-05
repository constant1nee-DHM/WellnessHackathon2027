import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { WatchDiary, type WatchDiaryEntry } from "./modules/watch-diary";
import { buildVerdict } from "./src/core/verdict";
import { LIBRARY, SCENARIOS } from "./src/data/scenarios";
import { VerdictView } from "./src/screens/VerdictView";

const LABELS: Record<string, string> = { normal: "Healthy", body_clock: "Body clock", insomnia: "Insomnia" };

export default function App() {
  const [scenarioIndex, setScenarioIndex] = useState(1);
  const [crisisEntry, setCrisisEntry] = useState(false);
  const [watchEntries, setWatchEntries] = useState<WatchDiaryEntry[]>(() => WatchDiary.getEntries());

  useEffect(() => {
    const sub = WatchDiary.addListener(() => setWatchEntries(WatchDiary.getEntries()));
    return () => sub.remove();
  }, []);

  const scenario = SCENARIOS[scenarioIndex];
  const verdict = useMemo(() => {
    // Proof of concept: the scenario files stand in for HealthKit and the watch diary
    const diary = scenario.diary.map((d, i) =>
      crisisEntry && i === scenario.diary.length - 1 ? { ...d, crisis_flag: true } : d,
    );
    return buildVerdict(scenario.nights, diary, scenario.goals, LIBRARY);
  }, [scenario, crisisEntry]);

  // The watch shows today's top action only
  useEffect(() => {
    WatchDiary.sendTodayAction(verdict.topAction ?? "");
  }, [verdict.topAction]);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.small}>Proof of concept: scripted week</Text>
        <View style={styles.tabs}>
          {SCENARIOS.map((s, i) => (
            <Pressable
              key={s.scenario}
              onPress={() => setScenarioIndex(i)}
              style={[styles.tab, i === scenarioIndex && styles.tabActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: i === scenarioIndex }}
            >
              <Text style={[styles.tabText, i === scenarioIndex && styles.tabTextActive]}>
                {LABELS[s.scenario] ?? s.scenario}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          <Text style={styles.small}>Add a crisis diary entry on the last day</Text>
          <Switch value={crisisEntry} onValueChange={setCrisisEntry} />
        </View>

        <View style={styles.card}>
          <VerdictView verdict={verdict} />
        </View>

        <Text style={styles.h2}>Diary from your watch</Text>
        {!WatchDiary.available && <Text style={styles.small}>Watch link not available in this build.</Text>}
        {WatchDiary.available && watchEntries.length === 0 && (
          <Text style={styles.small}>No entries yet. Dictate one on the watch.</Text>
        )}
        {[...watchEntries].reverse().map((e) => (
          <View key={e.date} style={styles.entry}>
            <Text style={styles.entryDate}>{e.date}</Text>
            <Text style={styles.small}>{describe(e)}</Text>
          </View>
        ))}
      </ScrollView>
      <StatusBar style="dark" />
    </View>
  );
}

function describe(e: WatchDiaryEntry): string {
  const f = e.features;
  const levels = `stress ${f.stress}, mood ${f.low_mood}, pain ${f.pain}`;
  const flags = (["late_caffeine", "alcohol", "nap", "reflux", "hot_flush", "crisis_flag"] as const)
    .filter((k) => f[k])
    .map((k) => k.replace("_", " "));
  return flags.length ? `${levels} · ${flags.join(", ")}` : levels;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f6f7f9" },
  content: { padding: 16, paddingTop: 64, paddingBottom: 48 },
  tabs: { flexDirection: "row", gap: 8, marginTop: 8 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: "#e5e7eb", alignItems: "center" },
  tabActive: { backgroundColor: "#1d4ed8" },
  tabText: { fontSize: 15, fontWeight: "600", color: "#374151" },
  tabTextActive: { color: "#fff" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  card: { backgroundColor: "#fff", borderRadius: 16, padding: 20, marginTop: 16 },
  h2: { fontSize: 18, fontWeight: "700", color: "#111827", marginTop: 28, marginBottom: 8 },
  small: { fontSize: 14, color: "#4b5563" },
  entry: { backgroundColor: "#fff", borderRadius: 12, padding: 12, marginBottom: 8 },
  entryDate: { fontSize: 15, fontWeight: "600", color: "#111827", marginBottom: 2 },
});
