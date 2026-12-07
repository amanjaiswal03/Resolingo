import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { languageLabel, languageFlag } from "@/languages/flags";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";
import { TodaySkeleton } from "@/components/Skeleton";
import { Screen } from "@/components/Screen";
import { Body, Heading } from "@/components/Typography";
import { TodayDeck } from "@/home/TodayDeck";
import { useLessonCreation } from "@/home/LessonCreationProvider";
import { todayDeck } from "@/home/today-hero";
import { HOW_WOULD_YOU_SAY_ENABLED, showHowWouldYouSayLesson } from "@/features";
import { greetingFor, hourInZone } from "@/home/greeting";
import { firstRouteParam } from "@/lesson/navigation";
import { LessonRowDismiss, useLessonList } from "@/lessons/delete-lesson";
import { usePlayback } from "@/playback/PlaybackProvider";
import { api } from "@/services/api";
import { listenForPushTokenChanges, registerForPush } from "@/services/notifications";
import { report } from "@/services/telemetry";
import { useSession } from "@/session/SessionProvider";
import { TodayReview } from "@/skills/TodayReview";
import { languagePairKey } from "@/skills/model";
import { useTheme } from "@/theme/tokens";

export default function HomeScreen() {
  const { user, profile, error: profileError, retry: retryProfile } = useSession();
  const { lessons, loading, error: lessonsError, retry: retryLessons, closeOpenRow } = useLessonList();
  const router = useRouter();
  const linkedLessonId = firstRouteParam(useLocalSearchParams<{ lessonId?: string | string[] }>().lessonId);
  const theme = useTheme();
  const { open, continueLesson, pause } = usePlayback();
  const { today, capReached, busy, pending, start } = useLessonCreation();
  useEffect(() => {
    if (!profile?.reminderEnabled) return;
    void registerForPush();
    const subscription = listenForPushTokenChanges();
    return () => subscription.remove();
  }, [profile?.reminderEnabled]);
  const visible = useMemo(() => lessons.filter((lesson) => showHowWouldYouSayLesson(lesson.type)), [lessons]);
  const hasCompletedLesson = visible.some((lesson) => lesson.status === "ready" && lesson.completed
    && (!lesson.targetLanguage || lesson.targetLanguage === profile?.targetLanguage)
    && (!lesson.nativeLanguage || lesson.nativeLanguage === profile?.nativeLanguage));
  const [reviewOpen, setReviewOpen] = useState(false);
  const openReview = () => {
    if (!user) return;
    pause();
    setReviewOpen(true);
  };
  const [selection, setSelection] = useState<{ date: string; cardId: string } | null>(null);
  const [previousPending, setPreviousPending] = useState<typeof pending>(null);
  const [dismissedFailures, setDismissedFailures] = useState<ReadonlySet<string>>(() => new Set());
  const cards = useMemo(() => todayDeck({
    pending,
    lessons: visible,
    today,
    capReached,
    dismissedFailures,
    hasCompletedLesson,
  }), [capReached, dismissedFailures, hasCompletedLesson, pending, today, visible]);
  // Select new requests from either tab and keep that selection when generation finishes.
  if (pending !== previousPending) {
    setPreviousPending(pending);
    if (pending && (pending.requestId !== previousPending?.requestId || selection?.cardId === previousPending.lessonId)) {
      setSelection({ date: pending.date, cardId: pending.lessonId });
    }
  }
  const hasLinkedCard = linkedLessonId !== undefined && cards.some((card) => card.id === linkedLessonId);
  const selectedId = hasLinkedCard ? linkedLessonId
    : selection?.date === today && cards.some((card) => card.id === selection.cardId) ? selection.cardId
    : cards[0]!.id;
  const selectCard = useCallback((cardId: string) => setSelection({ date: today, cardId }), [today]);
  useFocusEffect(useCallback(() => {
    if (!linkedLessonId || loading) return;
    if (hasLinkedCard) selectCard(linkedLessonId);
    router.setParams({ lessonId: undefined });
  }, [hasLinkedCard, linkedLessonId, loading, router, selectCard]));
  const focused = useRef(true);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; };
  }, []));
  const pendingStatus = pending ? visible.find((lesson) => lesson.id === pending.lessonId)?.status : undefined;
  useEffect(() => {
    if (pendingStatus === "ready" && pending && selectedId === pending.lessonId && focused.current) {
      open(pending.lessonId, { expand: true });
    }
  }, [open, pending, pendingStatus, selectedId]);
  const retryLesson = (lessonId: string) => {
    void api.retryFailedLesson(lessonId).catch((error: unknown) => {
      report(error);
      Alert.alert("Couldn’t try again", error instanceof Error ? error.message : "Please try again.");
    });
  };
  if (!profile && profileError) return <Screen><ErrorState onRetry={retryProfile} /></Screen>;
  if (loading || !profile) return <TodaySkeleton />;
  const greeting = greetingFor(hourInZone(profile.timezone));
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long", month: "short", day: "numeric", timeZone: profile.timezone,
  }).format();
  return (
    <Screen onScrollBeginDrag={closeOpenRow} style={styles.content}>
      <LessonRowDismiss />
      <View style={styles.header} onTouchStart={closeOpenRow}>
        <View style={styles.headerMeta}>
          <Body muted style={styles.dateLabel}>{dateLabel}</Body>
          <View style={[styles.languageBadge, { backgroundColor: theme.surfaceMuted }]}>
            <Text accessible={false}>{languageFlag(profile.targetLanguage)}</Text>
            <Body style={styles.languageText}>{languageLabel(profile.targetLanguage)}</Body>
          </View>
        </View>
        <Heading accessibilityRole="header" style={styles.greeting}>{greeting}, {profile.nickname}</Heading>
      </View>
      <TodayDeck
        cards={cards}
        selectedId={selectedId}
        onSelect={selectCard}
        busy={busy}
        actions={{
          openReview,
          create: start,
          play: (lessonId) => {
            open(lessonId, { expand: true });
            continueLesson(lessonId);
          },
          retry: retryLesson,
          dismiss: (lessonId) => setDismissedFailures((current) => new Set([...current, lessonId])),
        }}
      />
      {lessonsError ? (
        <Card style={styles.above}>
          <Body muted>Your lessons couldn’t load. Check your connection and try again.</Body>
          <Button label="Try again" variant="secondary" onPress={retryLessons} />
        </Card>
      ) : null}
      {HOW_WOULD_YOU_SAY_ENABLED ? (
        <Button label="How would you say…?" variant="ghost" onPress={() => router.push("/say")} />
      ) : null}
      {user ? (
        <TodayReview key={`${user.uid}:${languagePairKey(profile)}`}
          uid={user.uid} pair={profile} level={profile.level} visible={reviewOpen} onClose={() => setReviewOpen(false)} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 0, flexGrow: 1, gap: 0, paddingTop: 0 },
  header: { gap: 7, zIndex: 2, paddingTop: 12, paddingBottom: 16 },
  headerMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 },
  dateLabel: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  languageBadge: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, maxWidth: "100%" },
  languageText: { flexShrink: 1, fontSize: 12, lineHeight: 17, fontWeight: "600" },
  greeting: { fontSize: 23, lineHeight: 29, letterSpacing: -0.3 },
  above: { zIndex: 2, marginTop: 14 },
});
