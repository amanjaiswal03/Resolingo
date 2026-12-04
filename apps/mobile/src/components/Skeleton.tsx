import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { Screen } from "./Screen";
import { useTheme } from "@/theme/tokens";

const Pulse = createContext<Animated.Value | null>(null);

/** One shared, gentle pulse for every block on a skeleton page. Holds still when Reduce Motion is on. */
export function SkeletonPulse({ children }: PropsWithChildren) {
  const [value] = useState(() => new Animated.Value(0.55));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (cancelled || reduced) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(value, { toValue: 0.55, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => { cancelled = true; loop?.stop(); };
  }, [value]);
  return <Pulse.Provider value={value}>{children}</Pulse.Provider>;
}

/** A grey stand-in for a piece of content that is still loading. */
export function SkeletonBlock({ width = "100%", height = 14, radius = 8, style }: {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const opacity = useContext(Pulse) ?? 1;
  return <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: theme.surfaceMuted, opacity }, style]} />;
}

/** A lesson row placeholder that matches LessonRow's shape. */
export function SkeletonLessonRow() {
  const theme = useTheme();
  return (
    <View style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <SkeletonBlock width={58} height={58} radius={12} />
      <View style={styles.rowCopy}>
        <SkeletonBlock width="75%" height={16} />
        <SkeletonBlock width="48%" height={11} />
      </View>
      <SkeletonBlock width={42} height={42} radius={21} />
    </View>
  );
}

/** A full page skeleton, wrapped in the same Screen as real content so nothing jumps when it arrives. */
export function SkeletonScreen({ children, label = "Loading" }: PropsWithChildren<{ label?: string }>) {
  return (
    <Screen>
      <SkeletonPulse>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={styles.page}>
          {children}
        </View>
      </SkeletonPulse>
    </Screen>
  );
}

/** Today: date, greeting and lesson carousel. */
export function TodaySkeleton() {
  return (
    <SkeletonScreen label="Loading today">
      <View style={styles.header}>
        <SkeletonBlock width="36%" height={14} />
        <SkeletonBlock width="70%" height={32} radius={10} />
      </View>
      <SkeletonBlock height={340} radius={24} />
      <SkeletonBlock width={44} height={7} style={styles.centered} />
    </SkeletonScreen>
  );
}

/** Lessons: title, creation and search controls, then date groups. */
export function LessonsSkeleton() {
  return (
    <SkeletonScreen label="Loading your lessons">
      <View style={styles.lessonHeaderRow}>
        <SkeletonBlock width="60%" height={32} radius={10} />
        <SkeletonBlock width={98} height={44} radius={14} />
      </View>
      <View style={styles.lessonHeaderRow}>
        <SkeletonBlock height={48} radius={14} style={styles.tile} />
        <SkeletonBlock width={76} height={48} radius={14} />
      </View>
      {[3, 2].map((rows, group) => (
        <View key={group} style={styles.group}>
          <SkeletonBlock width="25%" height={12} />
          {Array.from({ length: rows }, (_, index) => <SkeletonLessonRow key={index} />)}
        </View>
      ))}
    </SkeletonScreen>
  );
}

/** Skills: title, quick review, the view picker and a topic list. */
export function SkillsSkeleton() {
  return (
    <SkeletonScreen label="Loading your skills">
      <View style={styles.header}>
        <SkeletonBlock width="40%" height={32} radius={10} />
        <SkeletonBlock width="30%" height={14} />
      </View>
      <SkeletonBlock height={142} radius={24} />
      <SkeletonBlock height={44} radius={12} />
      <SkeletonBlock height={48} radius={14} />
      <View style={styles.group}>
        {Array.from({ length: 3 }, (_, index) => <SkeletonBlock key={index} height={76} radius={16} />)}
      </View>
    </SkeletonScreen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 20 },
  header: { gap: 10 },
  centered: { alignSelf: "center" },
  tiles: { flexDirection: "row", gap: 12 },
  tile: { flex: 1 },
  group: { gap: 10 },
  lessonHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  row: { minHeight: 88, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  rowCopy: { flex: 1, gap: 6 },
});
