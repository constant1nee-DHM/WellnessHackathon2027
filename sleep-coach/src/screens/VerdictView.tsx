import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import type { ReportLine, Section } from "../core/assemble";
import type { Verdict } from "../core/verdict";

const OUTCOME_LABEL: Record<string, string> = {
  body_clock: "Late body clock",
  insomnia: "Insomnia pattern",
  healthy: "Healthy sleep",
  refer: "Check with a professional",
};

function lines(report: ReportLine[], ...sections: Section[]) {
  return report.filter((r) => sections.includes(r.section));
}

/** Hardcoded: shown for any crisis signal, instead of a plan. Not built from the library. */
function SupportScreen() {
  const call = (n: string) => Linking.openURL(`tel:${n}`);
  return (
    <View>
      <Text style={styles.kicker}>Support</Text>
      <Text style={styles.title}>{"You don't have to deal with this alone"}</Text>
      <Text style={styles.body}>
        It sounds like things have been really hard. Talking to someone can help, today.
      </Text>
      <Contact label="Samaritans" detail="Free, any time, day or night" number="116 123" onPress={() => call("116123")} />
      <Contact label="NHS 111" detail="Urgent help that isn't an emergency" number="111" onPress={() => call("111")} />
      <Contact label="Emergency" detail="If you are in immediate danger" number="999" onPress={() => call("999")} urgent />
      <Text style={styles.note}>{"Your sleep plan is paused for now. It will be here when you're ready."}</Text>
    </View>
  );
}

function Contact(props: { label: string; detail: string; number: string; onPress: () => void; urgent?: boolean }) {
  return (
    <Pressable onPress={props.onPress} style={[styles.contact, props.urgent && styles.contactUrgent]} accessibilityRole="button">
      <View style={{ flex: 1 }}>
        <Text style={styles.contactLabel}>{props.label}</Text>
        <Text style={styles.contactDetail}>{props.detail}</Text>
      </View>
      <Text style={[styles.contactNumber, props.urgent && { color: "#b42318" }]}>{props.number}</Text>
    </Pressable>
  );
}

export function VerdictView({ verdict }: { verdict: Verdict }) {
  if (verdict.screen === "support") return <SupportScreen />;

  if (verdict.screen === "waiting") {
    return (
      <View>
        <Text style={styles.kicker}>Baseline week</Text>
        <Text style={styles.title}>
          {verdict.nightsWithData} of {verdict.nightsNeeded} nights so far
        </Text>
        <Text style={styles.body}>Keep wearing your watch to bed. Your first verdict comes after the baseline week.</Text>
      </View>
    );
  }

  const r = verdict.report;
  const headline = lines(r, "headline")[0];
  return (
    <View>
      <Text style={styles.kicker}>Verdict</Text>
      <Text style={styles.title}>{verdict.outcomes.map((o) => OUTCOME_LABEL[o] ?? o).join(" + ")}</Text>

      {verdict.screen === "gp" && (
        <>
          {lines(r, "safety").map((l) => (
            <Text key={l.id} style={styles.body}>{l.text}</Text>
          ))}
        </>
      )}

      {headline && <Text style={styles.lead}>{headline.text}</Text>}

      {lines(r, "finding").length > 0 && <Text style={styles.h2}>What we found</Text>}
      {lines(r, "finding").map((l) => (
        <Text key={l.id} style={styles.bullet}>• {l.text}</Text>
      ))}

      {lines(r, "action").length > 0 && <Text style={styles.h2}>Your plan</Text>}
      {lines(r, "action").map((l, i) => (
        <View key={l.id} style={styles.action}>
          <Text style={styles.actionNum}>{i + 1}</Text>
          <Text style={[styles.body, { flex: 1, marginBottom: 0 }]}>{l.text}</Text>
        </View>
      ))}

      {lines(r, "habit").length > 0 && <Text style={styles.h2}>Habits</Text>}
      {lines(r, "habit").map((l) => (
        <Text key={l.id} style={styles.bullet}>• {l.text}</Text>
      ))}

      {lines(r, "meta").map((l) => (
        <Text key={l.id} style={styles.note}>{l.text}</Text>
      ))}
      <Text style={styles.note}>
        Rules {verdict.thresholdsVersion} · library v{verdict.libraryVersion} · blocks {r.map((l) => l.id).join(", ")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  kicker: { fontSize: 13, fontWeight: "600", color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.5 },
  title: { fontSize: 26, fontWeight: "700", color: "#111827", marginTop: 4, marginBottom: 12 },
  lead: { fontSize: 17, lineHeight: 24, color: "#111827", marginBottom: 8 },
  h2: { fontSize: 18, fontWeight: "700", color: "#111827", marginTop: 20, marginBottom: 8 },
  body: { fontSize: 16, lineHeight: 22, color: "#1f2937", marginBottom: 8 },
  bullet: { fontSize: 15, lineHeight: 21, color: "#374151", marginBottom: 6 },
  note: { fontSize: 13, color: "#6b7280", marginTop: 12 },
  action: { flexDirection: "row", gap: 12, backgroundColor: "#eef4ff", borderRadius: 12, padding: 12, marginBottom: 8 },
  actionNum: { fontSize: 16, fontWeight: "700", color: "#1d4ed8", width: 18 },
  contact: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#d1d5db", borderRadius: 12, padding: 14, marginTop: 10 },
  contactUrgent: { borderColor: "#fda29b", backgroundColor: "#fef3f2" },
  contactLabel: { fontSize: 17, fontWeight: "600", color: "#111827" },
  contactDetail: { fontSize: 14, color: "#4b5563", marginTop: 2 },
  contactNumber: { fontSize: 20, fontWeight: "700", color: "#1d4ed8" },
});
