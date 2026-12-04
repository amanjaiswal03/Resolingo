import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { randomUUID } from "expo-crypto";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { languageById, type Lesson, type Phrase } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";
import { SkillsSkeleton } from "@/components/Skeleton";
import { PressableScale } from "@/components/PressableScale";
import { PlayGlyph } from "@/components/PlayGlyph";
import { Screen } from "@/components/Screen";
import { Body, Heading, Title } from "@/components/Typography";
import { HOW_WOULD_YOU_SAY_ENABLED } from "@/features";
import { languageFlag } from "@/languages/flags";
import { usePlayback } from "@/playback/PlaybackProvider";
import { subscribeCompletedLessons } from "@/services/lessons";
import { subscribePhrases } from "@/services/phrases";
import { useSession } from "@/session/SessionProvider";
import { levelColor, levelName } from "@/skills/levels";
import {
  buildSkills, languagePairKey, phraseFamilies, progressForCard, reviewDaysThisWeek, reviewIsDue, reviewQuestions, skillMastery,
  WEEKLY_GOAL_DAYS, type LanguagePair, type MasteryLevel, type ProgressByCard, type ReviewProgress, type SkillCard, type SkillGroup,
} from "@/skills/model";
import { subscribeSkillProgress } from "@/skills/progress";
import { SkillReviewContent, type SkillSession } from "@/skills/SkillReview";
import { AudioGlyph } from "@/skills/AudioGlyph";
import { useExampleAudio } from "@/skills/use-example-audio";
import { useTheme } from "@/theme/tokens";

const HISTORY_PAGE_SIZE = 40;
const PAGE_EXAMPLES = 8;
const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const views = [
  { id: "words", label: "Words" },
  { id: "grammar", label: "Grammar" },
  { id: "conversation", label: "Conversation" },
  { id: "phrases", label: "Saved" },
] as const;
type SkillView = (typeof views)[number]["id"];
type OpenSkill = { group: SkillGroup; kind: SkillView };
type SkillsSheet =
  | { kind: "topic"; topic: OpenSkill }
  | { kind: "progress" }
  | { kind: "review"; session: SkillSession; from?: OpenSkill };
const shownViews = views.filter((item) => HOW_WOULD_YOU_SAY_ENABLED || item.id !== "phrases");

export default function SkillsRoute() {
  const { profile, user, error, retry } = useSession();
  if (!profile && error) return <Screen><ErrorState onRetry={retry} /></Screen>;
  if (!profile || !user) return <SkillsSkeleton />;
  return <SkillsScreen key={`${user.uid}:${languagePairKey(profile)}`} uid={user.uid} nativeLanguage={profile.nativeLanguage} targetLanguage={profile.targetLanguage} />;
}

function SkillsScreen({ uid, nativeLanguage, targetLanguage }: LanguagePair & { uid: string }) {
  const theme = useTheme();
  const router = useRouter();
  const { pause } = usePlayback();
  const audio = useExampleAudio();
  const stopAudio = audio.stop;
  const pair = useMemo(() => ({ nativeLanguage, targetLanguage }), [nativeLanguage, targetLanguage]);
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [olderLessons, setOlderLessons] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [phrases, setPhrases] = useState<Phrase[] | null>(null);
  const [progress, setProgress] = useState<ProgressByCard | null>(null);
  const [error, setError] = useState<{ history?: boolean; phrases?: boolean; reviews?: boolean }>({});
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<SkillView>("words");
  const [sheet, setSheet] = useState<SkillsSheet | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [now, setNow] = useState(Date.now);

  useFocusEffect(useCallback(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => { clearInterval(timer); stopAudio(); };
  }, [stopAudio]));

  useEffect(() => subscribeCompletedLessons(uid, historyLimit, (items, hasMore) => {
    setLessons(items);
    setOlderLessons(hasMore);
    setLoadingOlder(false);
    setError((previous) => previous.history ? { ...previous, history: false } : previous);
  }, () => {
    setError((previous) => ({ ...previous, history: true }));
    setLoadingOlder(false);
  }), [historyLimit, refresh, uid]);
  useEffect(() => subscribePhrases(uid, (items) => {
    setPhrases(items);
    setError((previous) => previous.phrases ? { ...previous, phrases: false } : previous);
  }, () => setError((previous) => ({ ...previous, phrases: true }))), [refresh, uid]);
  useEffect(() => subscribeSkillProgress(uid, pair, (items) => {
    setProgress(items);
    setError((previous) => previous.reviews ? { ...previous, reviews: false } : previous);
  }, () => setError((previous) => ({ ...previous, reviews: true }))), [pair, refresh, uid]);

  const skills = useMemo(
    () => buildSkills(lessons ?? [], HOW_WOULD_YOU_SAY_ENABLED ? (phrases ?? []) : [], pair),
    [lessons, pair, phrases],
  );
  const families = useMemo(() => phraseFamilies(skills.cards, pair), [pair, skills.cards]);
  const marked = useMemo(() => Object.fromEntries(skills.cards.flatMap((card) => {
    const result = progressForCard(card, progress ?? {});
    return result ? [[card.id, result] as const] : [];
  })), [progress, skills.cards]);
  const overall = useMemo(() => skillMastery(skills.cards, marked), [marked, skills.cards]);
  const week = useMemo(() => reviewDaysThisWeek(progress ?? {}, now), [now, progress]);
  const due = progress ? skills.cards.filter((card) => reviewIsDue(marked[card.id], now)).length : 0;

  const showSheet = (content: SkillsSheet) => {
    stopAudio();
    setSheet(content);
    setSheetVisible(true);
  };
  const closeSheet = () => {
    stopAudio();
    if (sheet?.kind === "review" && sheet.from) {
      setSheet({ kind: "topic", topic: sheet.from });
      return;
    }
    setSheetVisible(false);
  };
  const start = (title: string, pool: SkillCard[], from?: OpenSkill) => {
    const questions = reviewQuestions(pool, marked, pair, now, pool.some((card) => reviewIsDue(marked[card.id], now)), families);
    if (!questions.length) return;
    pause();
    showSheet({ kind: "review", session: { id: randomUUID(), title, questions, before: marked }, ...(from ? { from } : {}) });
  };

  const saved = (id: string, result: ReviewProgress) => {
    setProgress((previous) => {
      if ((previous?.[id]?.reviewedAt ?? 0) > result.reviewedAt) return previous;
      return { ...previous, [id]: result };
    });
    setNow(Date.now());
  };

  const retryAll = () => { setError({}); setRefresh((value) => value + 1); };
  if ((!lessons && !error.history) || (HOW_WOULD_YOU_SAY_ENABLED && !phrases && !error.phrases)) return <SkillsSkeleton />;
  if (!lessons && (!HOW_WOULD_YOU_SAY_ENABLED || !phrases)) {
    return <Screen><ErrorState title="Couldn’t load your skills" message="Check your connection and try again." onRetry={retryAll} /></Screen>;
  }

  const groups = view === "conversation" ? skills.conversations : view === "grammar" ? skills.grammar
    : view === "phrases" && skills.phrases.length ? [{ id: "say", title: "Saved in Say", cards: skills.phrases }] : [];
  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Title accessibilityRole="header">Skills</Title>
          <Body muted style={styles.languageLabel}>{languageFlag(targetLanguage)}  {languageById[targetLanguage].label}</Body>
        </View>
        {skills.cards.length ? (
          <PressableScale accessibilityRole="button" onPress={() => showSheet({ kind: "progress" })}
            style={[styles.progressButton, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Body style={[styles.actionText, { color: theme.primary }]}>Progress</Body>
          </PressableScale>
        ) : null}
      </View>

      <PracticeHero hasCards={skills.cards.length > 0} due={due}
        onStart={() => skills.cards.length
          ? start("Quick review", skills.cards)
          : router.navigate("/(tabs)")} />

      {error.history || (HOW_WOULD_YOU_SAY_ENABLED && error.phrases) || error.reviews ? (
        <Card>
          <Body muted>{error.reviews ? "Progress couldn’t sync. You can still practice." : "Some learning history couldn’t load."}</Body>
          <Button label="Try again" variant="secondary" onPress={retryAll} />
        </Card>
      ) : null}

      <View accessibilityRole="tablist" accessibilityLabel="Practice library" style={[styles.viewPicker, { borderColor: theme.border }]}>
        {shownViews.map(({ id, label }) => (
          <PressableScale scaleTo={0.98} key={id}
            accessibilityRole="tab" accessibilityState={{ selected: view === id }}
            onPress={() => { stopAudio(); setView(id); }}
            style={[styles.viewButton, { borderBottomColor: view === id ? theme.primary : "transparent" }]}>
            <Body muted={view !== id} style={[styles.viewLabel, view === id && { color: theme.primary }]}>{label}</Body>
          </PressableScale>
        ))}
      </View>

      {view === "words" ? (
        <VocabularyList groups={skills.wordGroups} progress={marked} now={now} audio={audio}
          onOpen={(group) => showSheet({ kind: "topic", topic: { group, kind: "words" } })}
          onPractice={(cards) => start("Word practice", cards)} />
      ) : groups.length ? (
        <View style={[styles.library, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {groups.map((group, index) => (
            <TopicRow key={group.id} group={group} kind={view} divided={index > 0}
              onOpen={() => showSheet({ kind: "topic", topic: { group, kind: view } })} />
          ))}
        </View>
      ) : view === "phrases" ? (
        <Button label="Look up a phrase in Say" variant="secondary" onPress={() => router.push("/say")} />
      ) : (
        <Card><Body muted>{view === "conversation"
          ? "Finish a conversation lesson to see situations you can practice here."
          : "Finish a grammar lesson to see patterns you can practice here."}</Body></Card>
      )}

      {olderLessons && view !== "phrases" ? (
        <Button label="Load earlier lessons" variant="ghost" loading={loadingOlder}
          onPress={() => { setLoadingOlder(true); setHistoryLimit((count) => count + HISTORY_PAGE_SIZE); }} />
      ) : null}

      <Modal visible={sheetVisible} animationType="slide" presentationStyle="pageSheet"
        backdropColor={theme.background} onRequestClose={closeSheet}>
        {sheet?.kind === "topic" ? (
          <SkillDetailContent key={`${sheet.topic.kind}:${sheet.topic.group.id}`} open={sheet.topic}
            progress={marked} now={progress ? now : null} families={families} audio={audio}
            onClose={closeSheet} onPractice={(group, cards) => start(group.title, cards, sheet.topic)}
            onSay={(phraseId) => { closeSheet(); router.push(`/say/${phraseId}`); }} />
        ) : sheet?.kind === "review" ? (
          <SkillReviewContent key={sheet.session.id} session={sheet.session} uid={uid} pair={pair} week={week}
            onClose={closeSheet} onSaved={saved} />
        ) : sheet?.kind === "progress" ? (
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <SheetHeader label="Progress" onClose={closeSheet} />
            <ScrollView contentContainerStyle={styles.sheetContent}>
              <ProgressSummary week={week} counts={overall.counts} />
            </ScrollView>
          </View>
        ) : null}
      </Modal>
    </Screen>
  );
}

function PracticeHero({ hasCards, due, onStart }: { hasCards: boolean; due: number; onStart: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.practiceCard, { backgroundColor: theme.navy }]}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.heroArt}>
        <View style={[styles.heroFlashcard, styles.heroFlashcardBack, { borderColor: theme.onDark }]} />
        <View style={[styles.heroFlashcard, styles.heroFlashcardFront, { borderColor: theme.onDark }]}>
          <View style={[styles.heroMark, { backgroundColor: theme.onDark }]} />
          <View style={[styles.heroMark, styles.heroMarkShort, { backgroundColor: theme.onDark }]} />
        </View>
      </View>
      <View style={styles.heroCopy}>
        <Heading accessibilityRole="header" style={styles.heroTitle}>{hasCards ? "Quick review" : "Your first skills"}</Heading>
        <Body style={styles.heroDescription}>{!hasCards ? "Finish a lesson to unlock practice."
          : due ? `${due} ${due === 1 ? "item" : "items"} ready to review`
          : "A short mix from your lessons"}</Body>
      </View>
      <PressableScale accessibilityRole="button" onPress={onStart}
        style={[styles.heroButton, { backgroundColor: theme.mint }]}>
        <PlayGlyph playing={false} color={theme.navy} size={16} />
        <Body style={[styles.heroButtonLabel, { color: theme.navy }]}>{hasCards ? "Start practice" : "Go to Today"}</Body>
      </PressableScale>
    </View>
  );
}

function ProgressSummary({ week, counts }: { week: boolean[]; counts: readonly number[] }) {
  const theme = useTheme();
  const done = week.filter(Boolean).length;
  return (
    <>
      <Body muted>Reviewed on {done} {done === 1 ? "day" : "days"} this week · {WEEKLY_GOAL_DAYS} day goal</Body>
      <View style={styles.days}>
        {DAY_LETTERS.map((letter, index) => (
          <View key={DAY_NAMES[index]} accessible
            accessibilityLabel={`${DAY_NAMES[index]}, ${week[index] ? "reviewed" : "no review"}`} style={styles.day}>
            <View style={[styles.dayDot, { backgroundColor: week[index] ? theme.primaryTint : theme.surfaceMuted }]}>
              <Text style={{ color: theme.primary }}>{week[index] ? "✓" : "·"}</Text>
            </View>
            <Body muted style={styles.tiny}>{letter}</Body>
          </View>
        ))}
      </View>
      <StrengthCard counts={counts} />
    </>
  );
}

function StrengthCard({ counts }: { counts: readonly number[] }) {
  const theme = useTheme();
  const total = counts.reduce((sum, count) => sum + count, 0) || 1;
  const strong = (counts[3] ?? 0) + (counts[4] ?? 0);
  return (
    <View style={styles.strength}>
      <View style={styles.strengthTop}>
        <Heading style={styles.cardHeading}>Recall strength</Heading>
        <Body muted style={styles.small}>{strong} Strong or better</Body>
      </View>
      <View style={styles.stack} accessibilityElementsHidden>
        {counts.map((count, level) => count ? (
          <View key={level} style={{ flex: count / total, backgroundColor: levelColor(theme, level as MasteryLevel) }} />
        ) : null)}
      </View>
      <View style={styles.legend}>
        {counts.map((count, level) => (
          <View key={level} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: levelColor(theme, level as MasteryLevel) }]} />
            <Body style={styles.small}>{levelName(level as MasteryLevel)} {count}</Body>
          </View>
        ))}
      </View>
    </View>
  );
}

const wordSymbols: Record<string, string> = {
  people: "👋", food: "🍵", travel: "🧭", shopping: "🛍️", home: "🏠", work: "📚",
  health: "🩹", time: "🕒", actions: "⚡", descriptions: "🎨", conversation: "💬", other: "🔤",
};

function TopicRow({ group, kind, divided, onOpen }: {
  group: SkillGroup;
  kind: SkillView;
  divided: boolean;
  onOpen: () => void;
}) {
  const theme = useTheme();
  const count = (group.reviewCards ?? group.cards).length;
  const countLabel = kind === "words" ? (count === 1 ? "entry" : "entries") : (count === 1 ? "example" : "examples");
  const sample = kind === "grammar" ? group.patterns?.[0]?.title
    : group.cards.slice(0, 3).map((card) => card.target).join(" · ");
  const symbol = kind === "words" ? wordSymbols[group.id] ?? "🔤" : kind === "grammar" ? "Aa" : kind === "conversation" ? "💬" : "★";
  return (
    <PressableScale accessibilityRole="button"
      accessibilityLabel={`${group.title}, ${count} ${countLabel}${sample ? `, ${sample}` : ""}`}
      onPress={onOpen} scaleTo={0.985}
      style={[styles.topicRow, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.topicIcon, { backgroundColor: kind === "grammar" ? theme.surfaceMuted : theme.primaryTint }]}>
        <Text style={[styles.topicSymbol, { color: theme.primary }]}>{symbol}</Text>
      </View>
      <View style={styles.topicCopy}>
        <Heading style={styles.topicTitle}>{group.title}</Heading>
        {sample && sample !== group.title ? <Body muted numberOfLines={1} style={styles.small}>{sample}</Body> : null}
        <Body muted style={styles.tiny}>{count} {countLabel}</Body>
      </View>
      <Text accessibilityElementsHidden style={[styles.chevron, { color: theme.textMuted }]}>›</Text>
    </PressableScale>
  );
}

function VocabularyList({ groups, progress, now, audio, onOpen, onPractice }: {
  groups: SkillGroup[];
  progress: ProgressByCard;
  now: number;
  audio: ReturnType<typeof useExampleAudio>;
  onOpen: (group: SkillGroup) => void;
  onPractice: (cards: SkillCard[]) => void;
}) {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [limit, setLimit] = useState(PAGE_EXAMPLES);
  const cards = useMemo(() => groups.flatMap((group) => group.cards), [groups]);
  const searching = Boolean(query.trim());
  const matching = useMemo(() => {
    if (!searching) return [];
    const fold = (text: string) => text.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "");
    const needle = fold(query.trim());
    return groups.flatMap((group) => group.cards
      .filter((card) => [group.title, card.target, card.meaning, ...(card.otherMeanings ?? [])]
        .some((value) => fold(value).includes(needle)))
      .map((card) => ({ card, topic: group.title })));
  }, [groups, query, searching]);
  if (!cards.length) return <Card><Body muted>Words and short expressions appear here as you finish lessons.</Body></Card>;
  return (
    <View style={styles.grid}>
      <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: searchFocused ? theme.primary : theme.border }]}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.searchIcon}>
          <View style={[styles.searchLens, { borderColor: theme.textMuted }]} />
          <View style={[styles.searchHandle, { backgroundColor: theme.textMuted }]} />
        </View>
        <TextInput value={query} onChangeText={(text) => { setQuery(text); setLimit(PAGE_EXAMPLES); }}
          onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
          accessibilityLabel="Search words, translations, or topics" placeholder="Search words or translations"
          placeholderTextColor={theme.textMuted} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing"
          returnKeyType="search" style={[styles.wordSearch, { color: theme.text }]} />
      </View>
      {searching ? (
        matching.length ? (
          <>
            <Heading accessibilityRole="header" style={styles.cardHeading}>Results</Heading>
            <View style={[styles.library, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {matching.slice(0, limit).map(({ card, topic }, index) => (
                <PhraseRow key={card.id} card={card} kind="words" progress={progress[card.id]} now={now}
                  audio={audio} topic={topic} divided={index > 0} onPractice={() => onPractice([card])} />
              ))}
            </View>
            {matching.length > limit ? <Button label="Show more results" variant="ghost" onPress={() => setLimit((value) => value + PAGE_EXAMPLES)} /> : null}
          </>
        ) : <Body muted>No matches. Try a word in either language.</Body>
      ) : (
        <>
          <View style={styles.sectionHeading}>
            <Heading accessibilityRole="header" style={styles.cardHeading}>Vocabulary topics</Heading>
            <PressableScale accessibilityRole="button" onPress={() => onPractice(cards)} style={styles.sectionAction}>
              <Body style={[styles.actionText, { color: theme.primary }]}>Practice words</Body>
            </PressableScale>
          </View>
          <View style={[styles.library, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {groups.map((group, index) => (
              <TopicRow key={group.id} group={group} kind="words" divided={index > 0} onOpen={() => onOpen(group)} />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

function SheetHeader({ label, onClose }: { label: string; onClose: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.sheetHeader, { borderColor: theme.border }]}>
      <Body muted style={styles.small}>{label}</Body>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.headerClose}>
        <Body style={[styles.actionText, { color: theme.primary }]}>Close</Body>
      </Pressable>
    </View>
  );
}

function SkillDetailContent({ open, progress, now, families, audio, onClose, onPractice, onSay }: {
  open: OpenSkill;
  progress: ProgressByCard;
  now: number | null;
  families: ReadonlyMap<string, string>;
  audio: ReturnType<typeof useExampleAudio>;
  onClose: () => void;
  onPractice: (group: SkillGroup, cards: SkillCard[]) => void;
  onSay: (phraseId: string) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { group, kind } = open;
  const pool = group.reviewCards ?? group.cards;
  const due = now === null ? 0 : pool.filter((card) => reviewIsDue(progress[card.id], now)).length;
  const wordTopic = kind === "words";
  const label = wordTopic ? "Vocabulary topic" : kind === "grammar" ? "Grammar" : kind === "conversation" ? "Conversation" : "Saved phrases";
  const [visible, setVisible] = useState(PAGE_EXAMPLES);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Group variations under the first phrase of their family, keeping lesson order.
  const rows = useMemo(() => {
    const byFamily = new Map<string, SkillCard[]>();
    for (const card of group.cards) {
      const family = wordTopic ? card.id : families.get(card.id) ?? card.id;
      byFamily.set(family, [...(byFamily.get(family) ?? []), card]);
    }
    return [...byFamily.entries()].map(([id, cards]) => ({ id, lead: cards[0]!, variations: cards.slice(1) }));
  }, [families, group.cards, wordTopic]);

  return (
    <View style={[styles.sheet, { backgroundColor: theme.background }]}>
      <SheetHeader label={label} onClose={onClose} />
      <ScrollView keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.sheetContent, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
        <View style={styles.detailCopy}>
          <Title accessibilityRole="header" style={styles.detailTitle}>{group.title}</Title>
          {pool.length ? (
            <Body muted>{pool.length} {wordTopic ? (pool.length === 1 ? "entry" : "entries") : (pool.length === 1 ? "example" : "examples")}
              {due ? ` · ${due} ready to review` : ""}</Body>
          ) : null}
        </View>
        {pool.length ? <Button label={wordTopic ? "Practice this topic" : "Practice this skill"} onPress={() => onPractice(group, pool)} /> : null}
        {group.patterns?.map((pattern) => (
          <Card key={pattern.id} style={styles.pattern}>
            <Heading style={styles.cardHeading}>{pattern.title}</Heading>
            {pattern.description ? <Body muted style={styles.small}>{pattern.description}</Body> : null}
          </Card>
        ))}
        {rows.length ? (
          <>
            <Heading accessibilityRole="header" style={styles.cardHeading}>{wordTopic ? "Words and meanings" : "Examples"}</Heading>
            <View style={[styles.library, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {rows.slice(0, visible).map((row, index) => (
                <View key={row.id}>
                  <PhraseRow card={row.lead} progress={progress[row.lead.id]} now={now} audio={audio} kind={kind}
                    divided={index > 0} onSay={onSay} onPractice={() => onPractice(group, [row.lead])} />
                  {row.variations.length ? (
                    <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === row.id }}
                      onPress={() => setExpanded((current) => current === row.id ? null : row.id)} style={styles.variationToggle}>
                      <Body style={[styles.small, { color: theme.primary }]}>
                        {expanded === row.id ? "Hide variations" : `Show ${row.variations.length} ${row.variations.length === 1 ? "variation" : "variations"}`}
                      </Body>
                    </Pressable>
                  ) : null}
                  {expanded === row.id ? row.variations.map((card) => (
                    <View key={card.id} style={[styles.variation, { borderColor: theme.border }]}>
                      <PhraseRow card={card} progress={progress[card.id]} now={now} audio={audio} kind={kind} onSay={onSay}
                        onPractice={() => onPractice(group, [card])} />
                    </View>
                  )) : null}
                </View>
              ))}
            </View>
          </>
        ) : null}
        {rows.length > visible ? (
          <Button label={wordTopic ? "Show more words" : "Show more examples"} variant="ghost"
            onPress={() => setVisible((count) => count + PAGE_EXAMPLES)} />
        ) : null}
      </ScrollView>
    </View>
  );
}

function PhraseRow({ card, progress, now, audio, kind, divided, topic, onSay, onPractice }: {
  card: SkillCard;
  progress: ReviewProgress | undefined;
  now: number | null;
  audio: ReturnType<typeof useExampleAudio>;
  kind: SkillView;
  divided?: boolean;
  topic?: string;
  onSay?: (phraseId: string) => void;
  onPractice: () => void;
}) {
  const theme = useTheme();
  const due = now !== null && progress !== undefined && reviewIsDue(progress, now);
  const path = card.audioPath;
  return (
    <View style={[styles.phrase, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
      <View style={styles.phraseCopy}>
        <Body style={styles.phraseTarget}>{card.target}</Body>
        <Body muted style={styles.small}>{[card.meaning, ...(card.otherMeanings ?? [])].join(" · ")}</Body>
        {topic ? <Body muted style={styles.tiny}>{topic}</Body> : null}
        {due ? <Body style={[styles.tiny, { color: theme.primary }]}>Ready to review</Body> : null}
        {kind === "phrases" && card.phraseId ? (
          <Pressable accessibilityRole="button" style={styles.inlineButton} onPress={() => card.phraseId && onSay?.(card.phraseId)}>
            <Body style={[styles.small, { color: theme.primary }]}>Open in Say</Body>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.wordActions}>
        {path ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${audio.label(path)}: ${card.target}`}
            accessibilityState={{ busy: audio.state(path) === "loading" }}
            onPress={() => void audio.play(path)}
            style={[styles.play, { backgroundColor: theme.primaryTint }]}>
            <AudioGlyph state={audio.state(path)} color={theme.primary} style={styles.playGlyph} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={`Practice ${card.target}`} style={styles.inlineButton} onPress={onPractice}>
          <Body style={[styles.actionText, { color: theme.primary }]}>Practice</Body>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  headerCopy: { flex: 1, gap: 2 },
  languageLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  progressButton: { minHeight: 44, paddingHorizontal: 13, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, justifyContent: "center" },
  actionText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  small: { fontSize: 13, lineHeight: 19 },
  tiny: { fontSize: 12, lineHeight: 16 },
  practiceCard: { borderRadius: 24, overflow: "hidden", padding: 18, gap: 14 },
  heroCopy: { paddingRight: 76, gap: 3 },
  heroTitle: { color: "#FFFFFF", fontSize: 23, lineHeight: 29 },
  heroDescription: { color: "#D2DEED", fontSize: 14, lineHeight: 20 },
  heroButton: { flexDirection: "row", gap: 9, alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  heroButtonLabel: { fontSize: 16, lineHeight: 22, fontWeight: "800" },
  heroArt: { position: "absolute", right: 20, top: 16, width: 66, height: 48, opacity: 0.62 },
  heroFlashcard: { position: "absolute", width: 44, height: 30, borderWidth: 1, borderRadius: 7 },
  heroFlashcardBack: { right: 3, top: 1, transform: [{ rotate: "17deg" }] },
  heroFlashcardFront: { left: 3, bottom: 1, justifyContent: "center", gap: 4, paddingLeft: 8, backgroundColor: "#142442", transform: [{ rotate: "-12deg" }] },
  heroMark: { width: 19, height: 2, borderRadius: 1 },
  heroMarkShort: { width: 11 },
  viewPicker: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  viewButton: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 3, paddingVertical: 5, borderBottomWidth: 2 },
  viewLabel: { fontSize: 14, lineHeight: 19, fontWeight: "700", textAlign: "center" },
  grid: { gap: 10 },
  library: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, overflow: "hidden" },
  sectionHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 },
  sectionAction: { paddingHorizontal: 4, minHeight: 44, justifyContent: "center" },
  topicRow: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 13, paddingVertical: 10 },
  topicIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  topicSymbol: { fontSize: 17, fontWeight: "700" },
  topicCopy: { flex: 1, gap: 1 },
  topicTitle: { fontSize: 16, lineHeight: 21 },
  chevron: { fontSize: 24 },
  searchBox: { minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 9 },
  searchIcon: { width: 18, height: 18, justifyContent: "center" },
  searchLens: { width: 12, height: 12, borderWidth: 2, borderRadius: 6 },
  searchHandle: { position: "absolute", top: 13, left: 10, width: 6, height: 2, borderRadius: 1, transform: [{ rotate: "45deg" }] },
  wordSearch: { flex: 1, minWidth: 0, minHeight: 46, paddingVertical: 8, fontSize: 15 },
  sheet: { flex: 1 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingVertical: 4 },
  headerClose: { minHeight: 44, justifyContent: "center", paddingLeft: 16 },
  sheetContent: { padding: 20, gap: 16 },
  detailCopy: { gap: 5 },
  detailTitle: { fontSize: 28, lineHeight: 34 },
  pattern: { gap: 4 },
  phrase: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 13 },
  phraseCopy: { flex: 1, minWidth: 0, gap: 2 },
  phraseTarget: { fontSize: 16, lineHeight: 21, fontWeight: "700" },
  wordActions: { flexDirection: "row", alignItems: "center", gap: 5 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  playGlyph: { fontSize: 14, lineHeight: 18 },
  inlineButton: { minHeight: 44, paddingHorizontal: 4, justifyContent: "center" },
  variationToggle: { minHeight: 44, justifyContent: "center", paddingLeft: 14 },
  variation: { marginLeft: 14, borderLeftWidth: 2 },
  days: { flexDirection: "row", justifyContent: "space-between" },
  day: { alignItems: "center", gap: 4, flex: 1 },
  dayDot: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  strength: { gap: 11 },
  strengthTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
  cardHeading: { fontSize: 17, lineHeight: 23 },
  stack: { flexDirection: "row", height: 12, borderRadius: 6, overflow: "hidden", gap: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
