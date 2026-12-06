import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type FlatList } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import type { Lesson } from "@resolingo/shared";
import { useRouter } from "expo-router";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { LessonRow } from "@/components/LessonRow";
import { ErrorState } from "@/components/ErrorState";
import { LessonsSkeleton } from "@/components/Skeleton";
import { PressableScale } from "@/components/PressableScale";
import { Body, Heading } from "@/components/Typography";
import { NewLessonSheet } from "@/home/NewLessonSheet";
import { useLessonCreation } from "@/home/LessonCreationProvider";
import { todayPreparation } from "@/home/today-hero";
import { useLessonList } from "@/lessons/delete-lesson";
import { showHowWouldYouSayLesson } from "@/features";
import { groupLessonsByDate } from "@/lessons/group-by-date";
import { LessonPreparationCard } from "@/lessons/LessonPreparationCard";
import { lessonMatchesSearch } from "@/lessons/search-lessons";
import { progressRatio } from "@/playback/lesson-progress";
import { useLessonProgress } from "@/playback/LessonProgressProvider";
import { usePlayback } from "@/playback/PlaybackProvider";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";

const filters = [
  { id: "all", label: "All lessons" },
  { id: "inProgress", label: "In progress" },
  { id: "completed", label: "Completed" },
] as const;
type LessonFilter = (typeof filters)[number]["id"];
type LibraryRow = { kind: "date"; key: string; label: string } | { kind: "lesson"; key: string; lesson: Lesson };

const TITLE_HEIGHT = 68;
const COMPACT_TITLE_HEIGHT = 56;
type ToolbarPanel = "search" | "filter";

export default function HistoryScreen() {
  const { profile } = useSession();
  const { today, busy, capReached, availability, pending, start } = useLessonCreation();
  const { lessons, loading, error, retry, closeOpenRow } = useLessonList();
  const { progress } = useLessonProgress();
  const { contentInset } = usePlayback();
  const { fontScale } = useWindowDimensions();
  const titleScale = Math.min(fontScale, 1.5);
  const expandedHeight = TITLE_HEIGHT * titleScale;
  const compactHeight = COMPACT_TITLE_HEIGHT * titleScale;
  const collapseDistance = expandedHeight - compactHeight;
  const toolbarHeight = Math.max(48, Math.ceil(22 * titleScale + 20)) + 8;
  const list = useRef<FlatList<LibraryRow>>(null);
  const searchInput = useRef<TextInput>(null);
  const [panel, setPanel] = useState<ToolbarPanel | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [filterHeight, setFilterHeight] = useState(0);
  const panelHeight = useDerivedValue(() => withTiming(
    panel === "filter" ? filterHeight : 0,
    { duration: 210 },
  ));
  const panelStyle = useAnimatedStyle(() => ({ height: panelHeight.value }));
  const filterPanelStyle = useAnimatedStyle(() => ({
    opacity: withTiming(panel === "filter" ? 1 : 0, { duration: 150 }),
  }));
  useEffect(() => {
    if (panel !== "search") return;
    const frame = requestAnimationFrame(() => searchInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [panel]);
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler(({ contentOffset }) => {
    scrollY.value = contentOffset.y;
  });
  // The list keeps its expanded top inset while the overlay shrinks with the scroll offset.
  const titleStyle = useAnimatedStyle(() => {
    const offset = Math.min(Math.max(scrollY.value, 0), collapseDistance);
    return { height: expandedHeight - offset };
  });
  const titleTextStyle = useAnimatedStyle(() => {
    const offset = Math.min(Math.max(scrollY.value, 0), collapseDistance);
    return { transform: [{ scale: interpolate(offset, [0, collapseDistance], [1, 0.78]) }] };
  });
  const dividerStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(scrollY.value, 0) / collapseDistance, 1),
  }));
  const router = useRouter();
  const theme = useTheme();
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [filter, setFilter] = useState<LessonFilter>("all");
  const filterLabel = filters.find((item) => item.id === filter)?.label ?? "All lessons";
  const eligible = useMemo(() => lessons.filter((lesson) => showHowWouldYouSayLesson(lesson.type)), [lessons]);
  const preparation = todayPreparation(eligible, today, pending);
  const ready = useMemo(
    () => eligible.filter((lesson) => lesson.status === "ready"),
    [eligible],
  );
  const matching = useMemo(() => ready.filter((lesson) => lessonMatchesSearch(lesson, search)), [ready, search]);
  const visible = useMemo(() => matching.filter((lesson) => {
    if (filter === "inProgress") return !lesson.completed && progressRatio(progress[lesson.id]) !== null;
    if (filter === "completed") return lesson.completed;
    return true;
  }), [filter, matching, progress]);
  const groups = useMemo(() => groupLessonsByDate(visible, today), [visible, today]);
  const rows = useMemo(() => groups.flatMap<LibraryRow>((group) => [
    { kind: "date", key: `date:${group.date}`, label: group.label },
    ...group.lessons.map((lesson): LibraryRow => ({ kind: "lesson", key: `lesson:${lesson.id}`, lesson })),
  ]), [groups]);
  const resetScroll = () => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    scrollY.set(0);
  };
  const changeSearch = (value: string) => {
    setSearch(value);
    resetScroll();
  };
  const togglePanel = (next: ToolbarPanel) => {
    closeOpenRow();
    searchInput.current?.blur();
    setPanel((current) => current === next ? null : next);
  };
  const selectFilter = (value: LessonFilter) => {
    closeOpenRow();
    setPanel(null);
    if (value === filter) return;
    setFilter(value);
    resetScroll();
  };
  const openChooser = () => {
    closeOpenRow();
    searchInput.current?.blur();
    setPanel(null);
    setChooserOpen(true);
  };
  if (loading) return <LessonsSkeleton />;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={["top", "left", "right"]}>
      <View style={styles.screen}>
        <View style={[styles.header, { backgroundColor: theme.background }]} onTouchStart={closeOpenRow}>
          <Animated.View style={[styles.title, titleStyle]}>
            <Animated.Text accessibilityRole="header" maxFontSizeMultiplier={1.5} numberOfLines={1}
              style={[styles.titleText, { color: theme.text }, titleTextStyle]}>Your lessons</Animated.Text>
            <PressableScale accessibilityRole="button" accessibilityLabel="New lesson"
              accessibilityState={{ expanded: chooserOpen }} onPress={openChooser}
              style={[styles.newLesson, { backgroundColor: theme.primaryTint }]}>
              <Text accessible={false} style={[styles.newLessonIcon, { color: theme.primary }]}>+</Text>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.2}
                style={[styles.newLessonLabel, { color: theme.primary }]}>New lesson</Text>
            </PressableScale>
          </Animated.View>
          {ready.length ? (
            <View style={[styles.libraryToolbar, { height: toolbarHeight }]}>
              {panel === "search" ? (
                <View style={[styles.searchBox, {
                  backgroundColor: theme.surface, borderColor: searchFocused ? theme.primary : theme.border,
                }]}>
                  <SearchGlyph color={searchFocused ? theme.primary : theme.textMuted} />
                  <TextInput ref={searchInput} value={search} onChangeText={changeSearch}
                    onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
                    placeholder="Search title, word, or phrase" placeholderTextColor={theme.textMuted}
                    autoCorrect={false} autoCapitalize="none" returnKeyType="search"
                    accessibilityLabel="Search lessons"
                    accessibilityHint="Search lesson titles and phrases in your native or target language."
                    style={[styles.searchInput, { color: theme.text }]} />
                  <Pressable accessibilityRole="button" accessibilityLabel={search ? "Clear search" : "Close search"}
                    onPress={() => search ? changeSearch("") : togglePanel("search")} hitSlop={5} style={styles.clearSearch}>
                    <Text style={[styles.clearSearchGlyph, { color: theme.textMuted }]}>×</Text>
                  </Pressable>
                </View>
              ) : (
                <PressableScale accessibilityRole="button" accessibilityLabel={search ? `Edit search, ${search}` : "Search lessons"}
                  onPress={() => togglePanel("search")}
                  style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: search ? theme.primary : theme.border }]}>
                  <SearchGlyph color={search ? theme.primary : theme.textMuted} />
                  <Text numberOfLines={1} style={[styles.searchPreview, { color: search ? theme.text : theme.textMuted }]}>
                    {search || "Search title, word, or phrase"}
                  </Text>
                </PressableScale>
              )}
              <PressableScale accessibilityRole="button" accessibilityLabel={`Filter lessons, ${filterLabel}`}
                accessibilityState={{ expanded: panel === "filter" }} onPress={() => togglePanel("filter")}
                style={[styles.filterButton, {
                  backgroundColor: filter !== "all" || panel === "filter" ? theme.primaryTint : theme.surface,
                  borderColor: filter !== "all" || panel === "filter" ? theme.primary : theme.border,
                }]}>
                <FilterGlyph color={filter !== "all" || panel === "filter" ? theme.primary : theme.textMuted} />
                {panel === "search" ? null : (
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.filterButtonLabel, {
                    color: filter !== "all" || panel === "filter" ? theme.primary : theme.text,
                  }]}>{filter === "all" ? "Filter" : filterLabel}</Text>
                )}
              </PressableScale>
            </View>
          ) : null}
          {ready.length ? (
            <Animated.View style={[styles.panels, panelStyle]}>
              <Animated.View onLayout={(event) => setFilterHeight(event.nativeEvent.layout.height)}
                style={[styles.panel, filterPanelStyle]}
                pointerEvents={panel === "filter" ? "auto" : "none"}
                accessibilityElementsHidden={panel !== "filter"}
                importantForAccessibility={panel === "filter" ? "auto" : "no-hide-descendants"}>
                <View accessibilityRole="tablist" accessibilityLabel="Filter lessons" style={[styles.filterRow, { backgroundColor: theme.surfaceMuted }]}>
                  {filters.map(({ id, label }) => {
                    const selected = filter === id;
                    return (
                      <PressableScale
                        key={id}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        onPress={() => selectFilter(id)}
                        scaleTo={0.98}
                        style={[styles.filterSegment, {
                          backgroundColor: selected ? theme.primaryTint : "transparent",
                          borderColor: selected ? theme.primary : "transparent",
                        }]}
                      >
                        <Text style={[styles.filterLabel, { color: selected ? theme.primary : theme.textMuted }]}>{label}</Text>
                      </PressableScale>
                    );
                  })}
                </View>
              </Animated.View>
            </Animated.View>
          ) : null}
          <Animated.View pointerEvents="none" style={[styles.headerDivider, { backgroundColor: theme.border }, dividerStyle]} />
        </View>
        <Animated.FlatList
          ref={list}
          data={rows}
          keyExtractor={(item) => item.key}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onScrollBeginDrag={closeOpenRow}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustContentInsets={false}
          contentContainerStyle={[styles.list, { paddingTop: expandedHeight + (ready.length ? toolbarHeight : 0) + 10, paddingBottom: 16 + contentInset }]}
          ItemSeparatorComponent={LibrarySeparator}
          renderItem={({ item, index }) => item.kind === "lesson" ? <LessonRow lesson={item.lesson} /> : (
            <View style={[styles.groupHeading, index > 0 && styles.laterGroup]}>
              <Text accessibilityRole="header" style={[styles.date, { color: theme.text }]}>{item.label}</Text>
            </View>
          )}
          ListHeaderComponent={(
            <>
              <Animated.View pointerEvents="none" style={ready.length ? panelStyle : undefined} />
              {preparation ? (
                <View style={styles.preparation}>
                  <LessonPreparationCard key={preparation.id} lesson={preparation.hero} onPress={() => {
                    closeOpenRow();
                    router.navigate({ pathname: "/(tabs)", params: { lessonId: preparation.id } });
                  }} />
                </View>
              ) : null}
              {rows.length > 0 && (error || search.trim() || filter !== "all") ? (
                <View style={styles.listIntro}>
                  {error ? (
                    <Card style={styles.above}>
                      <Body muted>Some lessons couldn’t load.</Body>
                      <Button label="Try again" variant="secondary" onPress={retry} />
                    </Card>
                  ) : null}
                  {search.trim() || filter !== "all" ? (
                    <Body muted style={styles.resultCount} accessibilityLiveRegion="polite">
                      {visible.length} {visible.length === 1 ? "lesson" : "lessons"}{search.trim() ? " found" : ""}
                    </Body>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
          ListEmptyComponent={error && !ready.length ? (
            <ErrorState title="Couldn’t load your lessons" message="Check your connection and try again." onRetry={retry} style={styles.above} />
          ) : preparation && !ready.length ? null : !ready.length ? (
            <View style={styles.empty}>
              <View style={[styles.emptyMark, { backgroundColor: theme.primaryTint }]}><Text style={styles.emptyEmoji}>🎧</Text></View>
              <Heading style={styles.centered}>No lessons yet</Heading>
              <Body muted style={styles.centered}>Every lesson you make lands here, ready for another listen.</Body>
              <Button label="Make your first lesson" onPress={openChooser} />
            </View>
          ) : matching.length === 0 ? (
            <View style={styles.noMatches}>
              <View style={[styles.emptyMark, { backgroundColor: theme.primaryTint }]}><Text style={styles.emptySearchIcon}>⌕</Text></View>
              <Heading style={styles.centered}>No matching lessons</Heading>
              <Body muted style={styles.centered}>Try another title, word, or phrase.</Body>
              <Button label="Clear search" variant="secondary" onPress={() => changeSearch("")} />
            </View>
          ) : (
            <View style={styles.noMatches}>
              <View style={[styles.emptyMark, { backgroundColor: theme.primaryTint }]}><Text style={styles.emptyEmoji}>🎧</Text></View>
              <Heading style={styles.centered}>{filter === "inProgress" ? "Nothing to pick up yet" : "No completed lessons yet"}</Heading>
              <Body muted style={styles.centered}>{filter === "inProgress" ? "Lessons you’ve started will appear here." : "Finish a lesson and it will be easy to find here."}</Body>
              <Button label="Show all lessons" variant="secondary" onPress={() => selectFilter("all")} />
            </View>
          )}
        />
        <NewLessonSheet visible={chooserOpen} onClose={() => setChooserOpen(false)}
          availability={availability} disabled={!profile || busy || capReached}
          onStart={(type) => {
            if (!start(type)) return;
            setChooserOpen(false);
            resetScroll();
          }} />
      </View>
    </SafeAreaView>
  );
}

function LibrarySeparator() {
  return <View style={styles.separator} />;
}

function SearchGlyph({ color }: { color: string }) {
  return (
    <View style={styles.searchIcon} accessibilityElementsHidden>
      <View style={[styles.searchLens, { borderColor: color }]} />
      <View style={[styles.searchHandle, { backgroundColor: color }]} />
    </View>
  );
}

function FilterGlyph({ color }: { color: string }) {
  return (
    <View accessibilityElementsHidden style={styles.filterIcon}>
      {[18, 12, 6].map((width) => (
        <View key={width} style={{ width, height: 2, borderRadius: 1, backgroundColor: color }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 3, paddingHorizontal: 20 },
  title: { flexDirection: "row", alignItems: "center", gap: 8 },
  titleText: { flex: 1, fontSize: 27, fontWeight: "800", letterSpacing: -0.4, transformOrigin: "left center" },
  newLesson: { minHeight: 44, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 14 },
  newLessonIcon: { fontSize: 20, lineHeight: 23, fontWeight: "600" },
  newLessonLabel: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  libraryToolbar: { flexDirection: "row", alignItems: "stretch", gap: 8, paddingBottom: 8 },
  filterButton: { maxWidth: "42%", minWidth: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  filterButtonLabel: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  filterIcon: { alignItems: "center", gap: 3 },
  panels: { overflow: "hidden" },
  panel: { position: "absolute", top: 0, left: 0, right: 0, paddingTop: 4, paddingBottom: 8 },
  headerDivider: { position: "absolute", bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  list: { flexGrow: 1, paddingHorizontal: 20 },
  listIntro: { gap: 8, paddingBottom: 10 },
  preparation: { paddingBottom: 14 },
  separator: { height: 10 },
  searchBox: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 14, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 7 },
  searchPreview: { flex: 1, fontSize: 14 },
  searchIcon: { width: 20, height: 20, justifyContent: "center" },
  searchLens: { width: 14, height: 14, borderWidth: 2, borderRadius: 7 },
  searchHandle: { position: "absolute", width: 7, height: 2, borderRadius: 1, left: 13, top: 15, transform: [{ rotate: "45deg" }] },
  searchInput: { flex: 1, minWidth: 0, height: "100%", paddingVertical: 0, fontSize: 14, textAlignVertical: "center" },
  clearSearch: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  clearSearchGlyph: { fontSize: 23, lineHeight: 26, fontWeight: "400", marginTop: -2 },
  filterRow: { flexDirection: "row", alignItems: "stretch", gap: 3, padding: 4, borderRadius: 16, zIndex: 2 },
  filterSegment: { flex: 1, minWidth: 0, minHeight: 44, padding: 4, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: 1 },
  filterLabel: { textAlign: "center", fontSize: 13, fontWeight: "700" },
  resultCount: { fontSize: 13, lineHeight: 18 },
  empty: { alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 28 },
  emptyMark: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyEmoji: { fontSize: 28, lineHeight: 36 },
  emptySearchIcon: { fontSize: 42, lineHeight: 50, color: "#0F9D8A", marginTop: -4 },
  centered: { textAlign: "center" },
  noMatches: { alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 28, zIndex: 2 },
  groupHeading: { paddingHorizontal: 2, paddingBottom: 1 },
  laterGroup: { marginTop: 9 },
  above: { zIndex: 2 },
  date: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
});
