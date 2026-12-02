import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Crypto from "expo-crypto";
import * as Haptics from "expo-haptics";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";
import { TodaySkeleton } from "@/components/Skeleton";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Body, Title } from "@/components/Typography";
import { countsTowardCap, isPreparingLesson, pickCardState } from "@/home/lesson-of-the-day";
import { TodayDeck } from "@/home/TodayDeck";
import { dailyCardId, newLessonsLeftLabel, pendingCardId, todayDeck, type DailyLessonType, type PendingTodayLesson } from "@/home/today-hero";
import { useLessonOfTheDay } from "@/home/use-lesson-of-the-day";
import { HOW_WOULD_YOU_SAY_ENABLED, showHowWouldYouSayLesson } from "@/features";
import { dailyCapBlocksStart, lessonsReadyToday } from "@/home/daily-quota";
import { greetingFor, hourInZone } from "@/home/greeting";
import { LessonRowDismiss, useLessonList } from "@/lessons/delete-lesson";
import { usePlayback } from "@/playback/PlaybackProvider";
import { api } from "@/services/api";
import { subscribeReadyCount } from "@/services/lessons";
import { listenForPushTokenChanges, registerForPush } from "@/services/notifications";
import { report, track } from "@/services/telemetry";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";

function dateInZone(zone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts();
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export default function HomeScreen() {
  const { user, profile, error: profileError, retry: retryProfile } = useSession();
  const { lessons, loading, error: lessonsError, retry: retryLessons, heldReadyDates, closeOpenRow } = useLessonList();
  const router = useRouter();
  const theme = useTheme();
  const { open, continueLesson } = usePlayback();
  const [starting, setStarting] = useState<DailyLessonType | null>(null);
  const [recordedReady, setRecordedReady] = useState(0);
  useEffect(() => {
    if (!profile?.reminderEnabled) return;
    void registerForPush();
    const subscription = listenForPushTokenChanges();
    return () => subscription.remove();
  }, [profile?.reminderEnabled]);
  const today = profile ? dateInZone(profile.timezone) : "";
  useEffect(() => {
    if (!user || !today) return;
    return subscribeReadyCount(user.uid, today, setRecordedReady);
  }, [today, user]);
  const used = useMemo(() => lessonsReadyToday(
    lessons.filter((lesson) => lesson.quotaDate === today && lesson.status === "ready" && countsTowardCap(lesson)).length,
    heldReadyDates.filter((date) => date === today).length,
    recordedReady,
  ), [heldReadyDates, lessons, recordedReady, today]);
  const unlimited = profile?.unlimitedLessons === true;
  const daily = useLessonOfTheDay(today, Boolean(profile?.onboardingComplete));
  const pick = daily.pick;
  const capReached = dailyCapBlocksStart(used, unlimited);
  const pickState = pick ? pickCardState({ pick, lessons, capReached }) : undefined;
  const visible = useMemo(() => lessons.filter((lesson) => showHowWouldYouSayLesson(lesson.type)), [lessons]);
  const active = visible.some((lesson) => isPreparingLesson(lesson.status));
  const [pending, setPending] = useState<PendingTodayLesson | null>(null);
  const [selection, setSelection] = useState<{ date: string; cardId: string } | null>(null);
  const [dismissedFailures, setDismissedFailures] = useState<ReadonlySet<string>>(() => new Set());
  const cards = useMemo(() => todayDeck({
    pick,
    pending,
    pickLoading: daily.loading,
    lessons: visible,
    today,
    targetLanguage: profile?.targetLanguage,
    capReached,
    dismissedFailures,
  }), [capReached, daily.loading, dismissedFailures, pending, pick, profile?.targetLanguage, today, visible]);
  const selectedId = selection?.date === today && cards.some((card) => card.id === selection.cardId)
    ? selection.cardId : cards[0]!.id;
  const selectCard = (cardId: string) => setSelection({ date: today, cardId });
  const [chooserOpen, setChooserOpen] = useState(false);
  const focused = useRef(true);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; };
  }, []));
  const pendingStatus = pending ? visible.find((lesson) => lesson.id === pending.lessonId)?.status : undefined;
  useEffect(() => {
    if (!pending || pending.date !== today || (pendingStatus !== "ready" && pendingStatus !== "failed")) return;
    if (pendingStatus === "ready" && focused.current && selectedId === pendingCardId(pending)) {
      open(pending.lessonId, { expand: true });
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the live lesson now owns this card
    setPending((current) => current?.lessonId === pending.lessonId ? null : current);
  }, [open, pending, pendingStatus, selectedId, today]);
  const [startingPick, setStartingPick] = useState(false);
  const requesting = startingPick || Boolean(starting);
  const startDisabled = requesting || active || capReached;
  const openPick = () => {
    if (!pick || !pickState || startingPick) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (pickState.kind === "ready" || pickState.kind === "done") {
      open(pickState.lesson.id, { expand: true });
      return;
    }
    if (pickState.kind !== "planned") return;
    if (active) {
      Alert.alert("One lesson at a time", "Another lesson is being written. Today's lesson can start as soon as it's ready.");
      return;
    }
    const lessonId = Crypto.randomUUID();
    setStartingPick(true);
    daily.markStarted(lessonId);
    selectCard(dailyCardId(today));
    setPending({ lessonId, type: pick.type, date: today, fromPick: true });
    void (async () => {
      try {
        const result = await api.createDailyLesson(pick.type, lessonId, { lessonOfTheDay: true });
        if (result.lessonId !== lessonId) {
          daily.markStarted(result.lessonId);
          setPending({ lessonId: result.lessonId, type: pick.type, date: today, fromPick: true });
        }
        if (profile?.telemetryConsent) await track("lesson_requested", { type: pick.type, source: pick.kind === "welcome" ? "welcome" : "lesson_of_the_day" });
      } catch (error) {
        report(error);
        setPending(null);
        void daily.refresh();
        Alert.alert("Couldn’t start today’s lesson", error instanceof Error ? error.message : "Please try again.");
      } finally { setStartingPick(false); }
    })();
  };
  const start = (type: DailyLessonType) => {
    if (startDisabled) return;
    const lessonId = Crypto.randomUUID();
    setStarting(type);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    selectCard(lessonId);
    setPending({ lessonId, type, date: today, fromPick: false });
    setChooserOpen(false);
    void (async () => {
      try {
        const result = await api.createDailyLesson(type, lessonId);
        if (result.lessonId !== lessonId) {
          setPending({ lessonId: result.lessonId, type, date: today, fromPick: false });
          setSelection((current) => current?.cardId === lessonId ? { date: today, cardId: result.lessonId } : current);
        }
        if (profile?.telemetryConsent) await track("lesson_requested", { type });
      } catch (error) {
        report(error);
        setPending(null);
        setSelection((current) => current?.cardId === lessonId ? { date: today, cardId: selectedId } : current);
        Alert.alert("Couldn’t start a lesson", error instanceof Error ? error.message : "Please try again.");
      } finally { setStarting(null); }
    })();
  };
  const retryLesson = (lessonId: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void api.retryFailedLesson(lessonId).catch((error: unknown) => {
      report(error);
      Alert.alert("Couldn’t try again", error instanceof Error ? error.message : "Please try again.");
    });
  };
  if (!profile && profileError) return <Screen><ErrorState onRetry={retryProfile} /></Screen>;
  if (loading || !profile) return <TodaySkeleton />;
  const greeting = greetingFor(hourInZone(profile.timezone));
  return (
    <Screen onScrollBeginDrag={closeOpenRow} style={styles.content}>
      <LessonRowDismiss />
      <View style={styles.header} onTouchStart={closeOpenRow}>
        <Title>{greeting}, {profile.nickname}</Title>
      </View>
      {lessonsError ? (
        <Card style={styles.above}>
          <Body muted>Your lessons couldn’t load. Check your connection and try again.</Body>
          <Button label="Try again" variant="secondary" onPress={retryLessons} />
        </Card>
      ) : null}
      <TodayDeck
        cards={cards}
        selectedId={selectedId}
        onSelect={selectCard}
        nativeLanguage={profile.nativeLanguage}
        targetLanguage={profile.targetLanguage}
        starting={requesting}
        busy={active}
        actions={{
          startPick: openPick,
          startNext: start,
          play: (lessonId) => {
            open(lessonId, { expand: true });
            continueLesson(lessonId);
          },
          retry: retryLesson,
          dismiss: (lessonId) => setDismissedFailures((current) => new Set([...current, lessonId])),
        }}
      />
      <LessonChooser
        open={chooserOpen}
        onToggle={() => setChooserOpen((value) => !value)}
        starting={starting}
        disabled={startDisabled}
        quotaLine={newLessonsLeftLabel(used, unlimited)}
        onStart={start}
        onPressIn={closeOpenRow}
      />
      {HOW_WOULD_YOU_SAY_ENABLED ? (
        <PressableScale onPressIn={closeOpenRow} onPress={() => router.push("/say")} accessibilityRole="button" accessibilityLabel="How would you say" style={styles.above}>
          <View style={[styles.sayCard, { backgroundColor: theme.coral }]}>
            <Text style={styles.sayMark}>🗣️</Text>
            <View style={styles.flex}>
              <Text style={styles.sayLabel}>How would you say…?</Text>
              <Text style={styles.sayLine}>Ask for a sentence, then practice it.</Text>
            </View>
          </View>
        </PressableScale>
      ) : null}
    </Screen>
  );
}

/**
 * Picking a lesson type yourself is a side door, not a second main action,
 * so it stays folded away until asked for. The daily limit is explained here,
 * next to the choice it affects.
 */
function LessonChooser({ open, onToggle, starting, disabled, quotaLine, onStart, onPressIn }: {
  open: boolean;
  onToggle: () => void;
  starting: DailyLessonType | null;
  disabled: boolean;
  quotaLine: string | null;
  onStart: (type: DailyLessonType) => void;
  onPressIn: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.chooser, { borderColor: theme.border, backgroundColor: open ? theme.surface : "transparent" }]}>
      <Pressable onPress={onToggle} onPressIn={onPressIn} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel="Choose a different lesson" style={styles.chooserToggle} hitSlop={6}>
        <Text style={[styles.chooserTitle, { color: theme.text }]} maxFontSizeMultiplier={1.5}>Choose a different lesson</Text>
        <Text style={[styles.chevron, { color: theme.textMuted, transform: [{ rotate: open ? "180deg" : "0deg" }] }]}>⌄</Text>
      </Pressable>
      {open ? (
        <View style={styles.chooserBody}>
          <ChoiceRow
            color={theme.amber}
            mark="💬"
            label="Conversation"
            line={starting === "conversation" ? "Starting…" : "Two people talk through an everyday scene"}
            disabled={disabled}
            onPress={() => onStart("conversation")}
          />
          <ChoiceRow
            color={theme.mint}
            mark="🧩"
            label="Grammar"
            line={starting === "grammar" ? "Starting…" : "One useful pattern, explained clearly"}
            disabled={disabled}
            onPress={() => onStart("grammar")}
          />
          {quotaLine ? <Body muted style={styles.quotaLine}>{quotaLine}</Body> : null}
        </View>
      ) : null}
    </View>
  );
}

function ChoiceRow({ color, mark, label, line, disabled, onPress }: {
  color: string;
  mark: string;
  label: string;
  line: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <PressableScale haptic="none" disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Start a ${label.toLowerCase()} lesson`} accessibilityState={{ disabled }} style={[styles.choice, { backgroundColor: theme.background, opacity: disabled ? 0.5 : 1 }]}>
      <View style={[styles.choiceBadge, { backgroundColor: color }]}><Text style={styles.choiceMark}>{mark}</Text></View>
      <View style={styles.flex}>
        <Text style={[styles.choiceLabel, { color: theme.text }]} maxFontSizeMultiplier={1.4}>{label}</Text>
        <Text style={[styles.choiceLine, { color: theme.textMuted }]} maxFontSizeMultiplier={1.5}>{line}</Text>
      </View>
      <Text style={[styles.choiceGo, { color: theme.primary }]} maxFontSizeMultiplier={1.4}>Start</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: { gap: 20 },
  header: { gap: 6, zIndex: 2, paddingTop: 4 },
  above: { zIndex: 2 },
  flex: { flex: 1 },
  chooser: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, zIndex: 2, overflow: "hidden" },
  chooserToggle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, minHeight: 56 },
  chooserTitle: { fontSize: 16, lineHeight: 21, fontWeight: "700" },
  chevron: { fontSize: 22, lineHeight: 22, fontWeight: "700" },
  chooserBody: { paddingHorizontal: 12, paddingBottom: 14, gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, padding: 12 },
  choiceBadge: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  choiceMark: { fontSize: 20, lineHeight: 26 },
  choiceLabel: { fontSize: 16, lineHeight: 21, fontWeight: "800" },
  choiceLine: { fontSize: 14, lineHeight: 19 },
  choiceGo: { fontSize: 15, fontWeight: "800" },
  quotaLine: { fontSize: 14, lineHeight: 19, paddingHorizontal: 6, paddingTop: 2 },
  sayCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 22, padding: 16 },
  sayMark: { fontSize: 20, lineHeight: 26 },
  sayLabel: { color: "#08152F", fontSize: 17, lineHeight: 22, fontWeight: "800" },
  sayLine: { color: "#293652", fontSize: 14, lineHeight: 19 },
});
