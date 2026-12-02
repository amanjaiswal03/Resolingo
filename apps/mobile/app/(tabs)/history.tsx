import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { FadeIn } from "@/components/FadeIn";
import { LessonRow } from "@/components/LessonRow";
import { ErrorState } from "@/components/ErrorState";
import { LessonsSkeleton } from "@/components/Skeleton";
import { Screen } from "@/components/Screen";
import { Body, Heading, Title } from "@/components/Typography";
import { LessonRowDismiss, useLessonList } from "@/lessons/delete-lesson";
import { showHowWouldYouSayLesson } from "@/features";
import { calendarDateInZone, groupLessonsByDate } from "@/lessons/group-by-date";
import { lessonMatchesSearch } from "@/lessons/search-lessons";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";

export default function HistoryScreen() {
  const { profile } = useSession();
  const { lessons, loading, error, retry, closeOpenRow } = useLessonList();
  const router = useRouter();
  const theme = useTheme();
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const today = calendarDateInZone(profile?.timezone ?? "UTC");
  const ready = useMemo(
    () => lessons.filter((lesson) => lesson.status === "ready" && showHowWouldYouSayLesson(lesson.type)),
    [lessons],
  );
  const matching = useMemo(() => ready.filter((lesson) => lessonMatchesSearch(lesson, search)), [ready, search]);
  const groups = useMemo(() => groupLessonsByDate(matching, today), [matching, today]);
  const done = matching.filter((lesson) => lesson.completed).length;
  if (loading) return <LessonsSkeleton />;
  return (
    <Screen onScrollBeginDrag={closeOpenRow} style={styles.content}>
      <LessonRowDismiss />
      <View style={styles.header} onTouchStart={closeOpenRow}>
        <Title>Your lessons</Title>
        {ready.length ? (
          <Body muted style={styles.summary}>
            {search.trim()
              ? `${matching.length} ${matching.length === 1 ? "match" : "matches"} · ${done} finished · Swipe left to delete`
              : `${ready.length} ${ready.length === 1 ? "lesson" : "lessons"} · ${done} finished · Swipe left to delete`}
          </Body>
        ) : null}
      </View>
      {ready.length ? (
        <View style={[styles.searchBox, {
          backgroundColor: theme.surface,
          borderColor: searchFocused ? theme.primary : theme.border,
          borderWidth: searchFocused ? 1.5 : 1,
        }]}>
          <View style={styles.searchIcon} accessibilityElementsHidden>
            <View style={[styles.searchLens, { borderColor: searchFocused ? theme.primary : theme.textMuted }]} />
            <View style={[styles.searchHandle, { backgroundColor: searchFocused ? theme.primary : theme.textMuted }]} />
          </View>
          <TextInput
            value={search}
            onChangeText={setSearch}
            onFocus={() => { setSearchFocused(true); closeOpenRow(); }}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search title, word, or phrase"
            placeholderTextColor={theme.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel="Search lessons"
            accessibilityHint="Search lesson titles and phrases in your native or target language."
            style={[styles.searchInput, { color: theme.text }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            accessibilityElementsHidden={!search}
            importantForAccessibility={search ? "auto" : "no-hide-descendants"}
            pointerEvents={search ? "auto" : "none"}
            onPress={() => setSearch("")}
            style={[styles.clearSearch, { backgroundColor: theme.surfaceMuted, opacity: search ? 1 : 0 }]}
          >
            <Text style={[styles.clearSearchGlyph, { color: theme.textMuted }]}>×</Text>
          </Pressable>
        </View>
      ) : null}
      {error && !ready.length ? (
        <ErrorState title="Couldn’t load your lessons" message="Check your connection and try again." onRetry={retry} style={styles.above} />
      ) : !ready.length ? (
        <View style={styles.empty}>
          <View style={[styles.emptyMark, { backgroundColor: theme.primaryTint }]}><Text style={styles.emptyEmoji}>🎧</Text></View>
          <Heading style={styles.centered}>No lessons yet</Heading>
          <Body muted style={styles.centered}>Every lesson you make lands here, ready for another listen.</Body>
          <Button label="Make your first lesson" onPress={() => router.navigate("/(tabs)")} />
        </View>
      ) : matching.length === 0 ? (
        <View style={styles.noMatches}>
          <Heading style={styles.centered}>No matching lessons</Heading>
          <Body muted style={styles.centered}>Try another title or phrase in your native or target language.</Body>
          <Button label="Clear search" variant="secondary" onPress={() => setSearch("")} />
        </View>
      ) : (
        <>
          {error ? (
            <Card style={styles.above}>
              <Body muted>Some lessons couldn’t load.</Body>
              <Button label="Try again" variant="secondary" onPress={retry} />
            </Card>
          ) : null}
          {groups.map((group, groupIndex) => (
            <FadeIn key={group.date} index={groupIndex} style={styles.group}>
              <Text accessibilityRole="header" style={[styles.date, { color: theme.textMuted }]}>{group.label.toUpperCase()}</Text>
              {group.lessons.map((lesson) => <LessonRow key={lesson.id} lesson={lesson} />)}
            </FadeIn>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 22 },
  header: { gap: 6, zIndex: 2 },
  summary: { fontSize: 14, lineHeight: 20 },
  searchBox: { height: 56, borderRadius: 16, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 11, zIndex: 2 },
  searchIcon: { width: 20, height: 20, justifyContent: "center" },
  searchLens: { width: 14, height: 14, borderWidth: 2, borderRadius: 7 },
  searchHandle: { position: "absolute", width: 7, height: 2, borderRadius: 1, left: 13, top: 15, transform: [{ rotate: "45deg" }] },
  searchInput: { flex: 1, minWidth: 0, height: 52, paddingVertical: 0, fontSize: 14, lineHeight: 20 },
  clearSearch: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  clearSearchGlyph: { fontSize: 23, lineHeight: 26, fontWeight: "400", marginTop: -2 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 12, zIndex: 2 },
  emptyMark: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyEmoji: { fontSize: 32, lineHeight: 40 },
  centered: { textAlign: "center" },
  noMatches: { alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 32, zIndex: 2 },
  group: { gap: 10, zIndex: 2 },
  above: { zIndex: 2 },
  date: { fontSize: 12, lineHeight: 16, fontWeight: "800", letterSpacing: 1.2 },
});
