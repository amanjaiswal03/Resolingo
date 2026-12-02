import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Lesson, LessonStatus } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Screen } from "@/components/Screen";
import { Body, Title } from "@/components/Typography";
import { HOW_WOULD_YOU_SAY_ENABLED } from "@/features";
import { generationSteps } from "@/lesson/lesson-flow";
import { firstRouteParam, lessonExit, percentWidth } from "@/lesson/navigation";
import { usePlayback } from "@/playback/PlaybackProvider";
import { api } from "@/services/api";
import { subscribeLesson } from "@/services/lessons";
import { report } from "@/services/telemetry";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";

export default function LessonScreen() {
  const id = firstRouteParam(useLocalSearchParams<{ id?: string | string[] }>().id);
  const { user } = useSession();
  const { open } = usePlayback();
  const router = useRouter();
  const theme = useTheme();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [removedFor, setRemovedFor] = useState<string | null>(null);
  const loadedId = useRef<string | null>(null);
  const handedOff = useRef(false);
  const leave = () => {
    if (lessonExit(router.canGoBack()) === "home") router.dismissTo("/(tabs)");
    else router.replace("/(tabs)");
  };
  useEffect(() => {
    if (!user || !id) return;
    let active = true;
    const unsubscribe = subscribeLesson(user.uid, id, (next) => {
      if (!active) return;
      if (next) {
        loadedId.current = id;
        setRemovedFor(null);
        setLesson(next);
        return;
      }
      setLesson(null);
      if (loadedId.current === id) setRemovedFor(id);
    }, (error) => {
      if (!active) return;
      report(error);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user, id]);
  useEffect(() => {
    if (HOW_WOULD_YOU_SAY_ENABLED || lesson?.type !== "phrase" || handedOff.current) return;
    handedOff.current = true;
    if (lessonExit(router.canGoBack()) === "home") router.dismissTo("/(tabs)");
    else router.replace("/(tabs)");
  }, [lesson?.type, router]);
  useEffect(() => {
    if (lesson?.status !== "ready" || !id || handedOff.current) return;
    if (!HOW_WOULD_YOU_SAY_ENABLED && lesson.type === "phrase") return;
    handedOff.current = true;
    open(id, { expand: true });
    if (lessonExit(router.canGoBack()) === "home") router.dismissTo("/(tabs)");
    else router.replace("/(tabs)");
  }, [id, lesson?.status, open, router]);
  if (id && removedFor === id) {
    return (
      <Screen style={styles.center}>
        <Title style={styles.centerText}>This lesson was deleted</Title>
        <Body muted style={styles.centerText}>It’s no longer in your list.</Body>
        <Button label="Back to today" variant="secondary" onPress={leave} />
      </Screen>
    );
  }
  if (!user || (lesson?.status === "ready") || (lesson && !HOW_WOULD_YOU_SAY_ENABLED && lesson.type === "phrase")) return <LoadingScreen />;
  if (!lesson) {
    return (
      <Screen style={styles.center}>
        <View style={[styles.orb, { backgroundColor: theme.primaryFill }]}><Body style={styles.orbText}>✦</Body></View>
        <Title style={styles.centerText}>Starting your lesson</Title>
        <Body muted style={styles.centerText}>Your lesson is safely queued.</Body>
        <View style={[styles.progress, { backgroundColor: theme.border }]}><View style={[styles.progressFill, { backgroundColor: theme.brand, width: percentWidth(5) }]} /></View>
        <GenerationSteps status={null} />
        <HowItWorks />
        <Body muted>You can leave this screen. We’ll keep writing.</Body>
        <Button label="Back to today" variant="secondary" onPress={leave} />
      </Screen>
    );
  }
  const retry = async () => {
    if (!id) return;
    setRetrying(true);
    try { await api.retryFailedLesson(id); } catch (error) { Alert.alert("Couldn’t retry", String(error)); } finally { setRetrying(false); }
  };
  return (
    <Screen style={styles.center}>
      <View style={[styles.orb, { backgroundColor: lesson.status === "failed" ? theme.danger : theme.primaryFill }]}><Body style={styles.orbText}>{lesson.status === "failed" ? "!" : "✦"}</Body></View>
      <Title style={styles.centerText}>{lesson.status === "failed" ? "This lesson hit a snag" : lesson.title}</Title>
      <Body muted style={styles.centerText}>{lesson.status === "queued" ? "Your lesson is safely queued." : lesson.status === "generating_content" ? "Choosing a fresh topic and writing your script." : lesson.status === "synthesizing_audio" ? "Giving every part a natural voice." : "No daily quota was used. You can try again."}</Body>
      {lesson.status !== "failed" ? <View style={[styles.progress, { backgroundColor: theme.border }]}><View style={[styles.progressFill, { backgroundColor: theme.brand, width: percentWidth(lesson.progress) }]} /></View> : null}
      {lesson.status !== "failed" ? <GenerationSteps status={lesson.status} /> : null}
      {lesson.status !== "failed" ? <HowItWorks /> : null}
      <Body muted>{lesson.status === "failed" ? lesson.failureCode : `${lesson.progress}% complete · You can leave this screen`}</Body>
      {lesson.status === "failed" ? <Button label="Try again" loading={retrying} onPress={() => void retry()} /> : null}
      <Button label="Back to today" variant="secondary" onPress={leave} />
    </Screen>
  );
}

/** The stages of writing a lesson, so the wait reads as progress instead of a bare bar. */
function GenerationSteps({ status }: { status: LessonStatus | null }) {
  const theme = useTheme();
  return (
    <View accessibilityRole="list" style={styles.steps}>
      {generationSteps(status).map((step) => (
        <View key={step.label} accessible accessibilityLabel={`${step.label}, ${step.state === "done" ? "done" : step.state === "active" ? "in progress" : "next"}`} style={styles.step}>
          <View style={[styles.stepMark, {
            backgroundColor: step.state === "done" ? theme.brand : "transparent",
            borderColor: step.state === "todo" ? theme.border : theme.brand,
          }]}>
            {step.state === "done" ? <Body style={[styles.stepTick, { color: theme.onPrimary }]}>✓</Body> : null}
            {step.state === "active" ? <View style={[styles.stepDot, { backgroundColor: theme.brand }]} /> : null}
          </View>
          <Body style={step.state === "todo" ? { color: theme.textMuted } : step.state === "active" ? styles.stepActive : null}>{step.label}</Body>
        </View>
      ))}
    </View>
  );
}

/** Sets expectations for an audio lesson while it is written: listen, answer at the tone, compare. */
function HowItWorks() {
  const theme = useTheme();
  return (
    <View style={[styles.how, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Body style={styles.howTitle}>How your lesson works</Body>
      <Body muted style={styles.howLine}>🎧  Listen to a short scene or pattern.</Body>
      <Body muted style={styles.howLine}>🔔  At the tone, say the answer out loud.</Body>
      <Body muted style={styles.howLine}>✅  Hear the model and check how close you were.</Body>
    </View>
  );
}

const styles = StyleSheet.create({
  steps: { alignSelf: "stretch", gap: 10 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepMark: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  stepTick: { fontSize: 12, lineHeight: 14, fontWeight: "800" },
  stepDot: { width: 8, height: 8, borderRadius: 4 },
  stepActive: { fontWeight: "700" },
  how: { alignSelf: "stretch", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 4 },
  howTitle: { fontWeight: "700" },
  howLine: { fontSize: 14, lineHeight: 21 },
  center: { alignItems: "center", justifyContent: "center", gap: 18 },
  centerText: { textAlign: "center" },
  orb: { width: 82, height: 82, borderRadius: 41, alignItems: "center", justifyContent: "center" },
  orbText: { color: "#FFFFFF", fontSize: 32, fontWeight: "800" },
  progress: { width: "100%", height: 10, borderRadius: 5, overflow: "hidden" },
  progressFill: { height: 10, borderRadius: 5 },
});
