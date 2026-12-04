import { useRef } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { runOnJS, useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { lessonCanBeDeleted, type Lesson } from "@resolingo/shared";
import { useLessonDelete } from "@/lessons/delete-lesson";
import { lessonDurationLabel, progressRatio, remainingLabel } from "@/playback/lesson-progress";
import { useLessonProgress } from "@/playback/LessonProgressProvider";
import { usePlayback } from "@/playback/PlaybackProvider";
import { percentWidth } from "@/lesson/navigation";
import { lessonAccent } from "@/theme/colors";
import { useTheme } from "@/theme/tokens";
import { LessonArtwork } from "./LessonArtwork";
import { PlayGlyph } from "./PlayGlyph";
import { PressableScale } from "./PressableScale";
import { Body, Heading } from "./Typography";

const kindLabel = { conversation: "Conversation", grammar: "Grammar", phrase: "Phrase" } as const;
const ACTION_WIDTH = 96;
const FULL_SWIPE = -160;

const statusLabel: Record<Lesson["status"], string> = {
  queued: "Queued", generating_content: "Writing lesson", synthesizing_audio: "Creating audio", ready: "Ready", failed: "Needs attention",
};

function DeleteAction({ translation, onArmed, onPress }: { translation: SharedValue<number>; onArmed: () => void; onPress: () => void }) {
  useAnimatedReaction(
    () => translation.value < FULL_SWIPE,
    (armed, previous) => {
      if (armed && !previous) runOnJS(onArmed)();
    },
  );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Delete lesson" onPress={onPress} style={[styles.action, { width: ACTION_WIDTH }]}>
      <View style={styles.trash} accessibilityElementsHidden>
        <View style={styles.trashHandle} />
        <View style={styles.trashLid} />
        <View style={styles.trashBin} />
      </View>
      <Body style={styles.actionLabel}>Delete</Body>
    </Pressable>
  );
}

export function LessonRow({ lesson }: { lesson: Lesson }) {
  const router = useRouter();
  const theme = useTheme();
  const { requestDelete, registerOpenRow, releaseOpenRow, closeOpenRow, openRowId } = useLessonDelete();
  const { lessonId, playbackState, open } = usePlayback();
  const playing = lessonId === lesson.id && playbackState === "playing";
  const loading = lessonId === lesson.id && playbackState === "loading";
  const ready = lesson.status === "ready";
  const completed = ready && lesson.completed;
  const saved = useLessonProgress().progress[lesson.id];
  const heard = ready && !completed ? progressRatio(saved) : null;
  const duration = ready ? lessonDurationLabel(lesson, saved?.durationMs) : undefined;
  const time = heard !== null && saved ? remainingLabel(saved) : duration;
  const status = playing ? "Playing now" : loading ? "Loading" : completed ? "Completed" : !ready ? statusLabel[lesson.status] : undefined;
  const kind = kindLabel[lesson.type];
  const row = useRef<SwipeableMethods>(null);
  const armed = useRef(false);
  const deletable = lessonCanBeDeleted(lesson.status);
  const remove = () => {
    requestDelete(lesson);
  };
  const confirm = () => {
    if (!deletable) {
      Alert.alert("Still being created", "You can delete this lesson once it’s ready.");
      return;
    }
    Alert.alert("Delete this lesson?", "You can undo it for a few seconds.", [
      { text: "Cancel", style: "cancel", onPress: () => row.current?.close() },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);
  };
  return (
    <ReanimatedSwipeable
      ref={row}
      enabled={deletable}
      friction={1}
      overshootFriction={1}
      rightThreshold={48}
      {...(deletable ? { renderRightActions: (_progress: SharedValue<number>, translation: SharedValue<number>) => (
        <DeleteAction translation={translation} onArmed={() => { armed.current = true; }} onPress={confirm} />
      ) } : {})}
      onSwipeableWillOpen={() => {
        if (row.current) registerOpenRow(lesson.id, row.current);
      }}
      onSwipeableOpen={() => {
        if (!armed.current) return;
        armed.current = false;
        confirm();
      }}
      onSwipeableClose={() => {
        armed.current = false;
        releaseOpenRow(lesson.id);
      }}
      containerStyle={[styles.swipe, styles.aboveDismiss]}
    >
      {/* Stays full size while the card sinks, so the delete action underneath never peeks out on a tap. */}
      <View style={[styles.cover, { backgroundColor: theme.surface }]}>
        <PressableScale scaleTo={0.98}
          accessibilityRole="button"
          accessibilityLabel={[lesson.title, kind, time, status].filter(Boolean).join(", ")}
          accessibilityHint={deletable ? "Swipe left to delete, or long press for a delete menu." : "This lesson is still being created."}
          accessibilityActions={deletable ? [{ name: "delete", label: "Delete lesson" }] : undefined}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "delete") confirm();
          }}
          onPress={() => {
            if (openRowId) {
              closeOpenRow();
              return;
            }
            if (lesson.status === "ready") open(lesson.id, { expand: true });
            else if (lesson.status === "failed") router.push(`/lesson/${lesson.id}`);
            // A lesson being made shows its progress on Today's main card.
            else router.navigate("/(tabs)");
          }}
          onLongPress={confirm}
        >
          <View style={[styles.card, {
            backgroundColor: playing ? theme.primaryTint : theme.surface,
            borderColor: playing ? theme.primary : theme.border,
          }]}>
            <LessonArtwork lesson={lesson} size={58} radius={12} />
            <View style={styles.copy}>
              <Heading numberOfLines={2} style={styles.title}>{lesson.title}</Heading>
              <View style={styles.typeRow}>
                <View style={[styles.typeDot, { backgroundColor: lessonAccent(theme, lesson.type) }]} />
                <Body muted style={styles.meta}>{kind}{time ? ` · ${time}` : ""}</Body>
              </View>
              {status ? (
                <Body style={[styles.status, { color: playing ? theme.primary : completed && !loading ? theme.success : theme.textMuted }]}>
                  {completed && !playing && !loading ? "✓ " : ""}{status}
                </Body>
              ) : null}
              {heard !== null ? (
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                  style={[styles.heardTrack, { backgroundColor: theme.surfaceMuted }]}>
                  <View style={[styles.heardFill, { backgroundColor: theme.primary, width: percentWidth(heard * 100) }]} />
                </View>
              ) : null}
            </View>
            {ready ? (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                style={[styles.play, { backgroundColor: playing ? theme.primaryFill : theme.surfaceMuted }]}>
                {loading ? <ActivityIndicator size="small" color={theme.primary} /> : playing ? (
                  <View style={styles.playingBars}>
                    {[8, 15, 11].map((height) => (
                      <View key={height} style={[styles.playingBar, { height, backgroundColor: theme.onPrimary }]} />
                    ))}
                  </View>
                ) : <PlayGlyph playing={false} color={theme.primary} size={16} />}
              </View>
            ) : <Body muted>›</Body>}
          </View>
        </PressableScale>
      </View>
    </ReanimatedSwipeable>
  );
}

const styles = StyleSheet.create({
  swipe: { borderRadius: 22 },
  cover: { borderRadius: 22, overflow: "hidden" },
  aboveDismiss: { zIndex: 2 },
  action: { height: "100%", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: "#BA1A1A" },
  actionLabel: { color: "#FFFFFF", fontSize: 13, lineHeight: 16, fontWeight: "700" },
  trash: { width: 22, height: 22, alignItems: "center" },
  trashHandle: { width: 8, height: 2, backgroundColor: "#FFFFFF", borderRadius: 1 },
  trashLid: { width: 18, height: 2, backgroundColor: "#FFFFFF", borderRadius: 1, marginTop: 2, marginBottom: 2 },
  trashBin: { width: 14, height: 12, borderWidth: 2, borderTopWidth: 0, borderColor: "#FFFFFF", borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  card: { minHeight: 88, flexDirection: "row", alignItems: "center", borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 12 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  typeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  typeDot: { width: 7, height: 7, borderRadius: 4 },
  title: { fontSize: 17, lineHeight: 22 },
  meta: { flexShrink: 1, fontSize: 13, lineHeight: 18 },
  status: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  heardTrack: { height: 4, borderRadius: 2, overflow: "hidden", marginTop: 3 },
  heardFill: { height: "100%", borderRadius: 2 },
  play: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  playingBars: { flexDirection: "row", alignItems: "center", gap: 3 },
  playingBar: { width: 3, borderRadius: 2 },
});
