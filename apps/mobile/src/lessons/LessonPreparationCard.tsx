import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from "react-native-reanimated";
import { PressableScale } from "@/components/PressableScale";
import { Body, Heading } from "@/components/Typography";
import { preparingLine, type PreparingLesson } from "@/home/today-hero";
import { useTheme } from "@/theme/tokens";

const typeNames = { conversation: "Conversation", grammar: "Grammar", phrase: "Phrase practice" } as const;
const wave = [8, 15, 23, 15, 8] as const;

export function LessonPreparationCard({ lesson, onPress }: { lesson: PreparingLesson; onPress: () => void }) {
  const theme = useTheme();
  const type = typeNames[lesson.type];
  const stage = preparingLine(lesson.status);
  const progress = Number.isFinite(lesson.progress) ? Math.min(100, Math.max(0, Math.round(lesson.progress))) : 0;
  const animatedProgress = useDerivedValue(() => withTiming(progress, { duration: 280 }));
  const fill = useAnimatedStyle(() => ({ width: `${animatedProgress.get()}%` as const }));

  return (
    <PressableScale
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${type}, ${lesson.title}. ${stage}. ${progress}% prepared.`}
      accessibilityHint="Opens this lesson’s progress on Today."
      onPress={onPress}
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
    >
      <View style={styles.top}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[styles.icon, { backgroundColor: theme.primaryTint }]}>
          {wave.map((height, index) => <View key={index} style={[styles.waveBar, { height, backgroundColor: theme.primary }]} />)}
        </View>
        <View style={styles.copy}>
          <Body style={[styles.label, { color: theme.primary }]}>{type} · Preparing</Body>
          <Heading numberOfLines={2} style={styles.title}>{lesson.title}</Heading>
        </View>
        <Text accessible={false} style={[styles.percent, { color: theme.primary }]}>{progress}%</Text>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
        <Animated.View style={[styles.fill, { backgroundColor: theme.primary }, fill]} />
      </View>
      <View style={styles.footer}>
        <Body muted style={styles.detail}>{stage}</Body>
        <Body style={[styles.link, { color: theme.primary }]}>View on Today →</Body>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 19 },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 42, height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 },
  waveBar: { width: 2, borderRadius: 1 },
  copy: { flex: 1, minWidth: 0 },
  label: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  title: { fontSize: 17, lineHeight: 22 },
  percent: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  track: { height: 5, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: 10, rowGap: 2 },
  detail: { fontSize: 13, lineHeight: 18 },
  link: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
});
