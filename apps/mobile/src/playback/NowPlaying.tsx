import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import type { Lesson } from "@resolingo/shared";
import { useSegments } from "expo-router";
import * as Haptics from "expo-haptics";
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
import { MINI_PLAYER_HEIGHT, TAB_BAR_HEIGHT, usePlayback } from "./PlaybackProvider";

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
  const { expanded, expand, collapse, close } = usePlayback();
  const { progress, save } = useLessonProgress();
  const saveProgress = useCallback((positionMs: number, totalMs: number, reason: "tick" | "pause" | "leave" | "reset") => {
    save(lessonId, positionMs, totalMs, reason);
  }, [lessonId, save]);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const { height: screenHeight } = useWindowDimensions();
  const collapsedOffset = segments[0] === "(tabs)" ? TAB_BAR_HEIGHT : insets.bottom;
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [resolved, setResolved] = useState<Lesson | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<{ id: string; token: number } | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [presented, setPresented] = useState<"full" | "mini">(expanded ? "full" : "mini");
  const [interactive, setInteractive] = useState(expanded);
  // True while a finger drags the sheet up from the docked bar, so the story shows as it rises.
  const [dragging, setDragging] = useState(false);
  const closed = Math.max(0, screenHeight - collapsedOffset - MINI_PLAYER_HEIGHT);
  const y = useSharedValue(expanded ? 0 : closed);
  const closedY = useSharedValue(closed);
  const dragStart = useSharedValue(closed);
  const floor = useSharedValue(expanded ? 300 : MINI_PLAYER_HEIGHT);
  useEffect(() => {
    const docked = y.value >= closedY.value - 1;
    closedY.value = closed;
    if (docked) y.value = closed;
  }, [closed, closedY, y]);
  const settle = useCallback((open: boolean) => {
    setPresented(open ? "full" : "mini");
    setInteractive(open);
    setDragging(false);
    if (open) expand();
    else collapse();
  }, [collapse, expand]);
  const nudge = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);
  const settleRef = useRef(settle);
  const nudgeRef = useRef(nudge);
  settleRef.current = settle;
  nudgeRef.current = nudge;
  const settleFromUI = useCallback((open: boolean) => settleRef.current(open), []);
  const nudgeFromUI = useCallback(() => nudgeRef.current(), []);
  const showFull = useCallback(() => {
    floor.value = 300;
    setPresented("full");
    setInteractive(true);
  }, [floor]);
  const showMini = useCallback(() => {
    floor.value = MINI_PLAYER_HEIGHT;
    setPresented("mini");
  }, [floor]);
  const glideTo = useCallback((open: boolean, velocity = 0) => {
    if (open) {
      showFull();
      nudge();
    } else showMini();
    y.value = withSpring(open ? 0 : closedY.value, {
      velocity,
      damping: open ? 32 : 26,
      stiffness: open ? 140 : 190,
      mass: open ? 0.72 : 0.5,
      overshootClamping: true,
    }, (finished) => {
      if (finished) runOnJS(settleFromUI)(open);
    });
  }, [closedY, nudge, settleFromUI, showFull, showMini, y]);
  const buildPan = () => Gesture.Pan()
    .activeOffsetY([-8, 8])
    .onStart(() => {
      dragStart.value = y.value;
      runOnJS(setDragging)(true);
    })
    .onUpdate((event) => {
      const next = dragStart.value + event.translationY;
      y.value = Math.min(closedY.value, Math.max(0, next));
    })
    .onEnd((event) => {
      const projected = y.value + event.velocityY * 0.3;
      const open = projected < closedY.value * 0.42;
      if (open) {
        runOnJS(showFull)();
        runOnJS(nudgeFromUI)();
      } else runOnJS(showMini)();
      y.value = withSpring(open ? 0 : closedY.value, {
        velocity: event.velocityY,
        damping: open ? 32 : 26,
        stiffness: open ? 140 : 190,
        mass: open ? 0.72 : 0.5,
        overshootClamping: true,
      }, (finished) => {
        if (finished) runOnJS(settleFromUI)(open);
      });
    });
  const headerPan = useRef(buildPan()).current;
  const playerPan = useRef(buildPan()).current;
  const noPlayerPan = useMemo(() => Gesture.Pan().enabled(false), []);
  const wasExpanded = useRef(expanded);
  useEffect(() => {
    if (expanded && !wasExpanded.current && y.value > 1) glideTo(true);
    wasExpanded.current = expanded;
  }, [expanded, glideTo, y]);
  const dockGap = useSharedValue(collapsedOffset);
  const screenH = useSharedValue(screenHeight);
  useEffect(() => {
    dockGap.value = collapsedOffset;
    screenH.value = screenHeight;
  }, [collapsedOffset, dockGap, screenH, screenHeight]);
  const sheetStyle = useAnimatedStyle(() => {
    const span = Math.max(closedY.value, 1);
    const bottom = interpolate(y.value, [0, span], [0, dockGap.value]);
    return { bottom, height: Math.max(floor.value, screenH.value - bottom - y.value) };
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
  const revealed = interactive || dragging;
  const showTranscript = transcriptOpen && resolved != null;
  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <Animated.View
        pointerEvents={revealed ? "auto" : "box-none"}
        accessibilityViewIsModal={interactive}
        style={[styles.sheet, { backgroundColor: revealed ? theme.background : "transparent" }, sheetStyle]}
      >
        {revealed ? (
          <GestureDetector gesture={headerPan}>
            <View
              pointerEvents={interactive ? "auto" : "none"}
              accessibilityElementsHidden={!interactive}
              importantForAccessibility={interactive ? "auto" : "no-hide-descendants"}
              style={[styles.navigation, { paddingTop: insets.top + 6 }, presented === "mini" ? styles.navigationPreview : null]}
            >
              <View accessibilityElementsHidden style={[styles.grabber, { backgroundColor: theme.border }]} />
              <View style={styles.navigationRow}>
                <Pressable accessibilityRole="button" accessibilityLabel="Minimize player" onPress={() => glideTo(false)} style={[styles.roundButton, { backgroundColor: theme.surfaceMuted }]}>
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
        <GestureDetector gesture={presented === "mini" ? playerPan : noPlayerPan}>
          <View style={styles.playerFrame}>
            {resolved ? (
              <LessonPlayer
                lesson={resolved}
                mode={presented}
                onOpen={() => glideTo(true)}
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
  navigationPreview: { position: "absolute", top: 0, left: 0, right: 0 },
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
