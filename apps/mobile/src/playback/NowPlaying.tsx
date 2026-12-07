/* @refresh reset */
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { cancelAnimation, Easing, Extrapolation, interpolate, ReduceMotion, runOnJS, runOnUI, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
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
import { useLessonProgress, type SaveReason } from "./LessonProgressProvider";
import { MINI_PLAYER_HEIGHT, usePlayback } from "./PlaybackProvider";

export function NowPlaying() {
  const { lessonId } = usePlayback();
  if (!lessonId) return null;
  return <NowPlayingSession key={lessonId} lessonId={lessonId} />;
}

function NowPlayingSession({ lessonId }: { lessonId: string }) {
  const { user, profile } = useSession();
  const { expanded, expand, collapse, close, dockBottom: collapsedOffset } = usePlayback();
  const { progress, save } = useLessonProgress();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const previouslyCompleted = lesson?.completed === true;
  const saveProgress = useCallback((positionMs: number, totalMs: number, reason: SaveReason, listenedMs: number) => {
    save(lessonId, positionMs, totalMs, reason, listenedMs, previouslyCompleted);
  }, [lessonId, previouslyCompleted, save]);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const { height: screenHeight } = useWindowDimensions();
  const [resolved, setResolved] = useState<Lesson | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<{ id: string; token: number } | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [settledEnd, setSettledEnd] = useState<0 | 1 | null>(expanded ? 0 : 1);
  // A normalized position keeps the snap target valid even if the dock or window size changes.
  const progressToDock = useSharedValue(expanded ? 0 : 1);
  const destination = useSharedValue(expanded ? 0 : 1);
  const settling = useSharedValue(false);
  const activePan = useSharedValue<0 | 1 | null>(null);
  const geometry = useSharedValue({ height: screenHeight, dock: collapsedOffset });
  useLayoutEffect(() => () => {
    runOnUI(() => {
      "worklet";
      activePan.set(null);
      cancelAnimation(progressToDock);
      settling.set(false);
    })();
  }, [activePan, progressToDock, settling]);
  useLayoutEffect(() => {
    geometry.set({ height: screenHeight, dock: collapsedOffset });
  }, [collapsedOffset, geometry, screenHeight]);

  const requestExpanded = useCallback((open: boolean) => {
    if (open) expand();
    else collapse();
  }, [collapse, expand]);
  const backFromFull = useCallback(() => {
    if (transcriptOpen) setTranscriptOpen(false);
    else requestExpanded(false);
  }, [requestExpanded, transcriptOpen]);
  useEffect(() => {
    if (!expanded) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      backFromFull();
      return true;
    });
    return () => subscription.remove();
  }, [backFromFull, expanded]);

  const snapTo = useCallback((target: 0 | 1) => {
    "worklet";
    if (destination.get() === target && (settling.get() || progressToDock.get() === target)) return;
    activePan.set(null);
    destination.set(target);
    settling.set(true);
    runOnJS(setSettledEnd)(null);
    progressToDock.set(withTiming(target, {
      duration: 155 + Math.round(130 * Math.abs(target - progressToDock.get())),
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    }, (finished) => {
      if (!finished) return;
      settling.set(false);
      runOnJS(setSettledEnd)(target);
    }));
  }, [activePan, destination, progressToDock, settling]);

  useLayoutEffect(() => {
    runOnUI(snapTo)(expanded ? 0 : 1);
  }, [expanded, snapTo]);

  const { headerPan, dockPan } = useMemo(() => {
    const buildPan = (end: 0 | 1) => Gesture.Pan()
      .activeOffsetY([-8, 8])
      .failOffsetX([-18, 18])
      .onTouchesDown((_event, manager) => {
        if (settling.get() || destination.get() !== end) manager.fail();
      })
      .onStart(() => {
        if (settling.get() || destination.get() !== end) return;
        activePan.set(end);
      })
      .onUpdate(({ translationY }) => {
        if (activePan.get() !== end) return;
        const { height, dock } = geometry.get();
        const travel = Math.max(1, height - dock - MINI_PLAYER_HEIGHT);
        progressToDock.set(Math.max(0, Math.min(1, end + translationY / travel)));
      })
      .onFinalize(({ velocityY }, completed) => {
        if (activePan.get() !== end) return;
        const { height, dock } = geometry.get();
        const travel = Math.max(1, height - dock - MINI_PLAYER_HEIGHT);
        const projected = progressToDock.get() + Math.max(-0.2, Math.min(0.2, velocityY * 0.14 / travel));
        const target = !completed ? end : end === 0 ? (projected >= 0.22 ? 1 : 0) : (projected <= 0.78 ? 0 : 1);
        activePan.set(null);
        snapTo(target);
        if (target !== end) runOnJS(requestExpanded)(target === 0);
      });
    return { headerPan: buildPan(0), dockPan: buildPan(1) };
  }, [activePan, destination, geometry, progressToDock, requestExpanded, settling, snapTo]);

  // Move the clipping edge up to reveal the tab bar as the fixed-height player slides down.
  const viewportStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -progressToDock.get() * geometry.get().dock }],
  }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: progressToDock.get() * (geometry.get().height - MINI_PLAYER_HEIGHT) }],
  }));
  const dockOpacity = useDerivedValue(() => interpolate(progressToDock.get(), [0.7, 0.96], [0, 1], Extrapolation.CLAMP));
  const fullStyle = useAnimatedStyle(() => ({ opacity: 1 - dockOpacity.get() }));
  const dockStyle = useAnimatedStyle(() => ({ opacity: dockOpacity.get() }));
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
  const fullInteractive = expanded && settledEnd === 0;
  const dockInteractive = !expanded && settledEnd === 1;
  const showTranscript = transcriptOpen && resolved != null;
  const renderPlayer = (full: ReactNode, mini: ReactNode) => (
    <View pointerEvents="box-none" style={styles.overlay}>
      <Animated.View pointerEvents="box-none" style={[styles.viewport, viewportStyle]}>
        <Animated.View pointerEvents={fullInteractive || dockInteractive ? "box-none" : "auto"}
          accessibilityViewIsModal={!dockInteractive}
          style={[styles.sheet, { backgroundColor: theme.background }, sheetStyle]}>
          <Animated.View
            pointerEvents={fullInteractive ? "auto" : "none"}
            accessibilityElementsHidden={!fullInteractive}
            importantForAccessibility={fullInteractive ? "auto" : "no-hide-descendants"}
            onAccessibilityEscape={fullInteractive ? backFromFull : undefined}
            style={[styles.full, fullStyle]}
          >
            <LinearGradient pointerEvents="none" colors={[theme.primaryTint, theme.background, theme.background]}
              locations={[0, 0.62, 1]} style={StyleSheet.absoluteFill} />
            <GestureDetector gesture={headerPan}>
              <View style={[styles.navigation, { paddingTop: insets.top + 6 }]}>
                <View accessibilityElementsHidden style={[styles.grabber, { backgroundColor: theme.border }]} />
                <View style={styles.navigationRow}>
                  <View style={styles.navigationSide}>
                    <Pressable accessibilityRole="button" accessibilityLabel={showTranscript ? "Back to player" : "Minimize player"}
                      accessibilityHint={showTranscript ? undefined : "Keeps the lesson playing in the mini player"}
                      onPress={backFromFull} style={({ pressed }) => [styles.roundButton, pressed && { backgroundColor: theme.surfaceMuted }]}>
                      <View accessibilityElementsHidden style={[styles.chevron, showTranscript && styles.backChevron, { borderColor: theme.text }]} />
                    </Pressable>
                  </View>
                  <Body accessibilityRole="header" style={styles.navigationTitle}>{showTranscript ? "Full transcript" : "Now playing"}</Body>
                  <View style={[styles.navigationSide, styles.navigationEnd]}>
                    {showTranscript ? null : (
                      <Pressable accessibilityRole="button" accessibilityLabel="Close player" accessibilityHint="Stops the lesson"
                        onPress={close} style={({ pressed }) => [styles.closeButton, pressed && { backgroundColor: theme.surfaceMuted }]}>
                        <Body muted maxFontSizeMultiplier={1.4} style={styles.closeLabel}>Close</Body>
                      </Pressable>
                    )}
                  </View>
                </View>
              </View>
            </GestureDetector>
            {full}
          </Animated.View>
          <GestureDetector gesture={dockPan}>
            <Animated.View
              pointerEvents={dockInteractive ? "auto" : "none"}
              accessibilityElementsHidden={!dockInteractive}
              importantForAccessibility={dockInteractive ? "auto" : "no-hide-descendants"}
              style={[styles.dock, dockStyle]}
            >
              {mini}
            </Animated.View>
          </GestureDetector>
        </Animated.View>
      </Animated.View>
    </View>
  );

  if (!resolved) {
    return renderPlayer(<PlayerLoading mode="full" title={lesson?.title} />, <PlayerLoading mode="mini" title={lesson?.title} />);
  }
  return (
    <LessonPlayer
      lesson={resolved}
      renderPlayer={renderPlayer}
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
          followPlayback={fullInteractive}
          onJump={(id) => setJumpTo({ id, token: Date.now() })}
        />
      ) : null}
    />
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
            <SkeletonBlock width={64} height={64} radius={16} />
            <View style={styles.loadingTitle}>
              <SkeletonBlock width={116} height={12} radius={6} />
              <SkeletonBlock width="92%" height={26} radius={8} />
            </View>
          </View>
        </SkeletonPulse>
      </View>
      <View style={[styles.loadingControls, { backgroundColor: theme.background, paddingBottom: Math.max(10, insets.bottom + 2) }]}>
        <View style={[styles.loadingTrack, { backgroundColor: theme.surfaceMuted }]} />
        <SkeletonPulse><View style={styles.loadingTimes}><SkeletonBlock width={32} height={12} /><SkeletonBlock width={32} height={12} /></View></SkeletonPulse>
        <View style={styles.loadingTransport}>
          <View style={styles.loadingSide} />
          <View style={styles.loadingSkip}><SkipIcon direction="back" color={theme.textMuted} /></View>
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading lesson audio" style={[styles.loadingPlay, { backgroundColor: theme.primaryFill }]}>
            <ActivityIndicator size="large" color={theme.onPrimary} />
          </View>
          <View style={styles.loadingSkip}><SkipIcon direction="forward" color={theme.textMuted} /></View>
          <View style={styles.loadingSide} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill },
  viewport: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  sheet: { ...StyleSheet.absoluteFill },
  full: { ...StyleSheet.absoluteFill },
  dock: { position: "absolute", top: 0, left: 0, right: 0, height: MINI_PLAYER_HEIGHT },
  navigation: { paddingHorizontal: 16, paddingBottom: 4, gap: 6 },
  navigationRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  navigationTitle: { flex: 1, textAlign: "center", fontSize: 16, lineHeight: 22, fontWeight: "700" },
  navigationSide: { width: 68, alignItems: "flex-start" },
  navigationEnd: { alignItems: "flex-end" },
  grabber: { alignSelf: "center", width: 36, height: 4, borderRadius: 2 },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  chevron: { width: 10, height: 10, borderRightWidth: 2.5, borderBottomWidth: 2.5, transform: [{ rotate: "45deg" }], marginTop: -4 },
  backChevron: { transform: [{ rotate: "135deg" }], marginTop: 0, marginLeft: 4 },
  closeButton: { minHeight: 44, paddingHorizontal: 8, justifyContent: "center", borderRadius: 16 },
  closeLabel: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  loading: { flex: 1, minHeight: 0 },
  loadingLesson: { flex: 1, paddingHorizontal: 24, paddingTop: 12 },
  loadingIdentity: { flexDirection: "row", alignItems: "center", gap: 14 },
  loadingTitle: { flex: 1, gap: 8 },
  loadingControls: { paddingHorizontal: 20, paddingTop: 12, gap: 8 },
  loadingTrack: { height: 5, borderRadius: 3 },
  loadingTimes: { flexDirection: "row", justifyContent: "space-between" },
  loadingTransport: { alignSelf: "center", width: "100%", maxWidth: 360, flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  loadingSide: { flex: 1, minWidth: 50 },
  loadingSkip: { flex: 1, minWidth: 44, height: 50, alignItems: "center", justifyContent: "center" },
  loadingPlay: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center" },
  waiting: { minHeight: MINI_PLAYER_HEIGHT, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 10, borderTopWidth: StyleSheet.hairlineWidth },
  waitingSpinner: { minWidth: 48, alignItems: "center" },
  waitingTitle: { flex: 1, fontWeight: "700" },
});
