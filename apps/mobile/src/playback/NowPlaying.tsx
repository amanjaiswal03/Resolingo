import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { Easing, ReduceMotion, runOnJS, runOnUI, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { Lesson } from "@resolingo/shared";
import { useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LessonPlayer } from "@/components/LessonPlayer";
import { SkeletonBlock, SkeletonPulse } from "@/components/Skeleton";
import { SkipIcon } from "@/components/SkipIcon";
import { Body } from "@/components/Typography";
import { markLessonCompleted, resolveAudioUrls, subscribeLesson } from "@/services/lessons";
import { report, track } from "@/services/telemetry";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";
import { LessonTranscript } from "./LessonTranscript";
import { useLessonProgress } from "./LessonProgressProvider";
import { MINI_PLAYER_HEIGHT, usePlayback } from "./PlaybackProvider";

export function NowPlaying() {
  const { lessonId } = usePlayback();
  if (!lessonId) return null;
  return <NowPlayingSession key={lessonId} lessonId={lessonId} />;
}

// Reanimated shared values are written in gesture worklets. The React compiler
// treats that write as a render mutation, so this player stays on the manual pattern.
/* eslint-disable react-hooks/immutability, react-hooks/refs */
function NowPlayingSession({ lessonId }: { lessonId: string }) {
  const { user, profile } = useSession();
  const { expanded, expand, collapse, close, dockBottom: collapsedOffset } = usePlayback();
  const { progress, save } = useLessonProgress();
  const saveProgress = useCallback((positionMs: number, totalMs: number, reason: "tick" | "pause" | "leave" | "reset") => {
    save(lessonId, positionMs, totalMs, reason);
  }, [lessonId, save]);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const { height: screenHeight } = useWindowDimensions();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [resolved, setResolved] = useState<Lesson | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<{ id: string; token: number } | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [presented, setPresented] = useState<"full" | "mini">(expanded ? "full" : "mini");
  const [transitioning, setTransitioning] = useState(false);
  const [dragging, setDragging] = useState(false);
  // A normalized position keeps the snap target valid even if the dock or window size changes.
  const progressToDock = useSharedValue(expanded ? 0 : 1);
  const destination = useSharedValue(expanded ? 0 : 1);
  const settling = useSharedValue(false);
  const activePan = useSharedValue(false);
  const geometry = useSharedValue({ height: screenHeight, dock: collapsedOffset });
  useLayoutEffect(() => {
    geometry.set({ height: screenHeight, dock: collapsedOffset });
  }, [collapsedOffset, geometry, screenHeight]);

  const requestExpanded = useCallback((open: boolean) => {
    if (open) expand();
    else collapse();
  }, [collapse, expand]);
  useEffect(() => {
    if (!expanded) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      requestExpanded(false);
      return true;
    });
    return () => subscription.remove();
  }, [expanded, requestExpanded]);

  const snapTo = useCallback((target: number) => {
    "worklet";
    if (destination.get() === target && (settling.get() || progressToDock.get() === target)) return;
    destination.set(target);
    settling.set(true);
    runOnJS(setTransitioning)(true);
    progressToDock.set(withTiming(target, {
      duration: target === 1 ? 250 : 285,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    }, (finished) => {
      if (!finished) return;
      settling.set(false);
      runOnJS(setTransitioning)(false);
    }));
  }, [destination, progressToDock, settling]);

  useLayoutEffect(() => {
    runOnUI(snapTo)(expanded ? 0 : 1);
  }, [expanded, snapTo]);

  // Change the presentation near the dock, without swapping the gesture host mid-drag.
  useAnimatedReaction(
    () => activePan.get() ? null : progressToDock.get() >= 0.84 ? "mini" : "full",
    (mode, previous) => {
      if (mode && mode !== previous) runOnJS(setPresented)(mode);
    },
  );

  const { headerPan, playerPan } = useMemo(() => {
    const buildPan = (end: 0 | 1) => Gesture.Pan()
      .activeOffsetY([-8, 8])
      .failOffsetX([-18, 18])
      .onTouchesDown((_event, manager) => {
        if (settling.get() || destination.get() !== end) manager.fail();
      })
      .onStart(() => {
        if (settling.get() || destination.get() !== end) return;
        activePan.set(true);
        runOnJS(setDragging)(true);
      })
      .onUpdate(({ translationY }) => {
        if (!activePan.get()) return;
        const { height, dock } = geometry.get();
        const travel = Math.max(1, height - dock - MINI_PLAYER_HEIGHT);
        progressToDock.set(Math.max(0, Math.min(1, end + translationY / travel)));
      })
      .onFinalize(({ velocityY }, completed) => {
        if (!activePan.get()) return;
        const { height, dock } = geometry.get();
        const travel = Math.max(1, height - dock - MINI_PLAYER_HEIGHT);
        const projected = progressToDock.get() + Math.max(-0.2, Math.min(0.2, velocityY * 0.14 / travel));
        const target = !completed ? end : end === 0 ? (projected >= 0.22 ? 1 : 0) : (projected <= 0.78 ? 0 : 1);
        activePan.set(false);
        snapTo(target);
        runOnJS(setDragging)(false);
        if (target !== end) runOnJS(requestExpanded)(target === 0);
      });
    return { headerPan: buildPan(0), playerPan: buildPan(1) };
  }, [activePan, destination, geometry, progressToDock, requestExpanded, settling, snapTo]);

  const sheetStyle = useAnimatedStyle(() => {
    const fraction = progressToDock.get();
    const { height, dock } = geometry.get();
    return {
      bottom: fraction * dock,
      height: height + (MINI_PLAYER_HEIGHT - height) * fraction,
    };
  });
  useEffect(() => {
    if (!user) close();
  }, [close, user]);
  useEffect(() => {
    if (!user) return;
    return subscribeLesson(user.uid, lessonId, (next) => {
      if (!next) {
        close();
        return;
      }
      setLesson(next);
    }, (error) => {
      // Without this the player would sit on its skeleton forever.
      report(error);
      Alert.alert("Couldn’t open this lesson", "Please check your connection and try again.");
      close();
    });
  }, [close, lessonId, user]);
  useEffect(() => {
    if (lesson?.status !== "ready") return;
    let cancelled = false;
    void resolveAudioUrls(lesson).then((next) => {
      if (!cancelled) setResolved(next);
    }).catch((error: unknown) => {
      if (cancelled) return;
      report(error);
      Alert.alert("Audio unavailable", "Please check your connection and try again.");
      close();
    });
    return () => { cancelled = true; };
  }, [close, lesson]);
  const complete = useCallback(async () => {
    if (!user || !lesson) return;
    await markLessonCompleted(user.uid, lessonId);
    if (profile?.telemetryConsent) await track("lesson_completed", { type: lesson.type });
  }, [lesson, lessonId, profile?.telemetryConsent, user]);
  const started = useCallback(() => {
    if (profile?.telemetryConsent && lesson) void track("playback_started", { type: lesson.type });
  }, [lesson, profile?.telemetryConsent]);
  // Only the docked bar receives touches when the player is minimized.
  const revealed = presented === "full" || expanded || transitioning || dragging;
  const interactive = expanded && !transitioning && presented === "full";
  const showTranscript = transcriptOpen && resolved != null;
  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <Animated.View
        pointerEvents={revealed ? "auto" : "box-none"}
        accessibilityViewIsModal={interactive}
        style={[styles.sheet, { backgroundColor: revealed ? theme.background : "transparent" }, sheetStyle]}
      >
        {revealed && presented === "full" ? (
          <GestureDetector gesture={headerPan}>
            <View
              pointerEvents={interactive ? "auto" : "none"}
              accessibilityElementsHidden={!interactive}
              importantForAccessibility={interactive ? "auto" : "no-hide-descendants"}
              style={[styles.navigation, { paddingTop: insets.top + 6 }]}
            >
              <View accessibilityElementsHidden style={[styles.grabber, { backgroundColor: theme.border }]} />
              <View style={styles.navigationRow}>
                <Pressable accessibilityRole="button" accessibilityLabel="Minimize player" onPress={() => requestExpanded(false)} style={[styles.roundButton, { backgroundColor: theme.surfaceMuted }]}>
                  <View accessibilityElementsHidden style={[styles.chevron, { borderColor: theme.text }]} />
                </Pressable>
                {showTranscript ? (
                  <>
                    <Body accessibilityRole="header" style={styles.navigationTitle}>Full transcript</Body>
                    <View style={styles.navigationSpacer} />
                  </>
                ) : (
                  <Pressable accessibilityRole="button" accessibilityLabel="Close player" onPress={close} style={[styles.roundButton, { backgroundColor: theme.surfaceMuted }]}>
                    <Body style={styles.closeIcon}>✕</Body>
                  </Pressable>
                )}
              </View>
            </View>
          </GestureDetector>
        ) : null}
        <GestureDetector gesture={playerPan}>
          <View pointerEvents={transitioning ? "none" : "auto"} style={styles.playerFrame}>
            {resolved ? (
              <LessonPlayer
                lesson={resolved}
                mode={presented}
                onOpen={() => requestExpanded(true)}
                onComplete={() => void complete()}
                onStart={started}
                onSegmentChange={setActiveSegmentId}
                onDone={close}
                jumpTo={jumpTo}
                allowAnswerChecks={segments[0] !== "say"}
                savedProgress={progress[lessonId]}
                onProgress={saveProgress}
                onToggleTranscript={() => setTranscriptOpen((open) => !open)}
                transcript={showTranscript ? (
                  <LessonTranscript
                    lesson={resolved}
                    activeSegmentId={activeSegmentId}
                    onJump={(id) => setJumpTo({ id, token: Date.now() })}
                  />
                ) : null}
              />
            ) : <PlayerLoading mode={presented} title={lesson?.title} />}
          </View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
}

function PlayerLoading({ mode, title }: { mode: "full" | "mini"; title: string | undefined }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  if (mode === "mini") {
    return (
      <View style={[styles.waiting, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <Body style={styles.waitingTitle} numberOfLines={1}>{title ?? "Opening lesson"}</Body>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading lesson audio" style={styles.waitingSpinner}>
          <ActivityIndicator color={theme.primary} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.loading}>
      <View style={styles.loadingLesson}>
        <SkeletonPulse>
          <View style={styles.loadingIdentity}>
            <SkeletonBlock width={72} height={72} radius={18} />
            <View style={styles.loadingTitle}>
              <SkeletonBlock width={116} height={12} radius={6} />
              <SkeletonBlock width="92%" height={26} radius={8} />
            </View>
          </View>
        </SkeletonPulse>
      </View>
      <View style={[styles.loadingControls, { backgroundColor: theme.surface, borderColor: theme.border, paddingBottom: Math.max(12, insets.bottom + 4) }]}>
        <View style={[styles.loadingTrack, { backgroundColor: theme.surfaceMuted }]} />
        <SkeletonPulse><View style={styles.loadingTimes}><SkeletonBlock width={32} height={12} /><SkeletonBlock width={32} height={12} /></View></SkeletonPulse>
        <View style={styles.loadingTransport}>
          <View style={styles.loadingSkip}><SkipIcon direction="back" color={theme.textMuted} /></View>
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading lesson audio" style={[styles.loadingPlay, { backgroundColor: theme.primaryFill }]}>
            <ActivityIndicator size="large" color={theme.onPrimary} />
          </View>
          <View style={styles.loadingSkip}><SkipIcon direction="forward" color={theme.textMuted} /></View>
        </View>
        <View style={styles.loadingTools} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill },
  sheet: { position: "absolute", left: 0, right: 0, overflow: "hidden" },
  navigation: { paddingHorizontal: 20, paddingBottom: 8, gap: 6 },
  navigationRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  navigationTitle: { flex: 1, textAlign: "center", fontSize: 17, lineHeight: 23, fontWeight: "700" },
  grabber: { alignSelf: "center", width: 36, height: 4, borderRadius: 2 },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  chevron: { width: 10, height: 10, borderRightWidth: 2.5, borderBottomWidth: 2.5, transform: [{ rotate: "45deg" }], marginTop: -4 },
  closeIcon: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  navigationSpacer: { width: 44 },
  playerFrame: { flex: 1, minHeight: 0, justifyContent: "flex-end" },
  loading: { flex: 1, minHeight: 0 },
  loadingLesson: { flex: 1, paddingHorizontal: 24, paddingTop: 16 },
  loadingIdentity: { flexDirection: "row", alignItems: "center", gap: 14 },
  loadingTitle: { flex: 1, gap: 8 },
  loadingControls: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 24, paddingTop: 18, gap: 10 },
  loadingTrack: { height: 5, borderRadius: 3 },
  loadingTimes: { flexDirection: "row", justifyContent: "space-between" },
  loadingTransport: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 24 },
  loadingSkip: { width: 50, height: 50, alignItems: "center", justifyContent: "center" },
  loadingPlay: { width: 66, height: 66, borderRadius: 33, alignItems: "center", justifyContent: "center" },
  loadingTools: { height: 44 },
  waiting: { minHeight: MINI_PLAYER_HEIGHT, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 10, borderTopWidth: StyleSheet.hairlineWidth },
  waitingSpinner: { minWidth: 48, alignItems: "center" },
  waitingTitle: { flex: 1, fontWeight: "700" },
});
