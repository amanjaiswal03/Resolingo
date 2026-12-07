import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { languageById, type CefrLevel } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";
import { FlashcardGlyph } from "@/components/FlashcardGlyph";
import { SkillsSkeleton } from "@/components/Skeleton";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Body, Heading, Title } from "@/components/Typography";
import { HOW_WOULD_YOU_SAY_ENABLED } from "@/features";
import { languageFlag } from "@/languages/flags";
import { usePlayback } from "@/playback/PlaybackProvider";
import { useSession } from "@/session/SessionProvider";
import {
  languagePairKey, masteryLevel, reviewIsDue, type LanguagePair, type ProgressByCard, type ReviewProgress, type SkillCard, type SkillGroup,
} from "@/skills/model";
import { createSkillSession, SkillReviewContent, type SkillSession } from "@/skills/SkillReview";
import { AudioGlyph } from "@/skills/AudioGlyph";
import { CurriculumPath, MilestoneHistory } from "@/skills/CurriculumPath";
import type { CurriculumMilestone } from "@/skills/curriculum-progress";
import { useExampleAudio } from "@/skills/use-example-audio";
import { useSkillsLibrary } from "@/skills/use-skills-library";
import { useTheme } from "@/theme/tokens";

const PAGE_EXAMPLES = 8;
const views = [
  { id: "words", label: "Words" },
  { id: "grammar", label: "Grammar" },
  { id: "conversation", label: "Conversation" },
  { id: "phrases", label: "Saved" },
] as const;
type SkillView = (typeof views)[number]["id"];
type OpenSkill = { group: SkillGroup; kind: SkillView };
type LibrarySheet = { kind: "library"; view: SkillView } | { kind: "topic"; topic: OpenSkill };
type SkillsSheet = LibrarySheet | { kind: "review"; session: SkillSession; from?: LibrarySheet }
  | { kind: "milestones"; milestones: CurriculumMilestone[] };
const shownViews = views.filter((item) => HOW_WOULD_YOU_SAY_ENABLED || item.id !== "phrases");
const libraryTitles: Record<SkillView, string> = { words: "Words", grammar: "Grammar", conversation: "Conversation", phrases: "Saved phrases" };

function itemCount(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function SkillsRoute() {
  const { profile, user, error, retry } = useSession();
  if (!profile && error) return <Screen><ErrorState onRetry={retry} /></Screen>;
  if (!profile || !user) return <SkillsSkeleton />;
  return <SkillsScreen key={`${user.uid}:${languagePairKey(profile)}`} uid={user.uid} nativeLanguage={profile.nativeLanguage}
    targetLanguage={profile.targetLanguage} level={profile.level} />;
}

function SkillsScreen({ uid, nativeLanguage, targetLanguage, level }: LanguagePair & { uid: string; level: CefrLevel }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { pause } = usePlayback();
  const audio = useExampleAudio();
  const stopAudio = audio.stop;
  const {
    pair, skills, families, marked, week, now, progress, curriculum, error, loadingHistory, historyUnavailable,
    olderLessons, loadingOlder, loadEarlier, saved, retry,
  } = useSkillsLibrary(uid, { nativeLanguage, targetLanguage }, level);
  const [sheet, setSheet] = useState<SkillsSheet | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const hasPath = targetLanguage === "de-DE";
  const checks = curriculum?.checks ?? [];
  const hasReview = skills.cards.length > 0 || checks.length > 0;
  const hasScheduledChecks = Boolean(curriculum?.scheduledChecks);
  const reviewMetrics = useMemo(() => {
    if (!progress || loadingHistory || historyUnavailable) return null;
    const due = skills.cards.filter((card) => reviewIsDue(marked[card.id], now)).length + (curriculum?.dueChecks ?? 0);
    const remembered = skills.cards.filter((card) => {
      const result = marked[card.id];
      return result?.lastMode === "recall" && masteryLevel(result) >= 3;
    }).length;
    return { due, remembered };
  }, [curriculum?.dueChecks, historyUnavailable, loadingHistory, marked, now, progress, skills.cards]);
  useFocusEffect(useCallback(() => stopAudio, [stopAudio]));

  const showSheet = (content: SkillsSheet) => {
    stopAudio();
    setSheet(content);
    setSheetVisible(true);
  };
  const dismissSheet = () => {
    stopAudio();
    setSheetVisible(false);
  };
  const closeSheet = () => {
    if (sheet?.kind === "topic") {
      showSheet({ kind: "library", view: sheet.topic.kind });
    } else if (sheet?.kind === "review" && sheet.from) {
      showSheet(sheet.from);
    } else {
      dismissSheet();
    }
  };
  const start = (title: string, pool: SkillCard[], from?: LibrarySheet, includeChecks = false) => {
    const session = createSkillSession(title, pool, { ...progress, ...marked }, pair, now, families, includeChecks ? checks : []);
    if (!session) return;
    pause();
    showSheet({ kind: "review", session, ...(from ? { from } : {}) });
  };

  if (loadingHistory && !hasPath) return <SkillsSkeleton />;
  if (historyUnavailable && !hasPath) return <Screen><ErrorState title="Couldn’t load your skills" onRetry={retry} /></Screen>;

  const view = sheet?.kind === "library" ? sheet.view : null;
  const groups = view === "conversation" ? skills.conversations : view === "grammar" ? skills.grammar
    : view === "phrases" && skills.phrases.length ? [{ id: "say", title: "Saved in Say", cards: skills.phrases }] : [];
  const libraryCounts: Record<SkillView, string> = {
    words: itemCount(skills.wordGroups.reduce((count, group) => count + group.cards.length, 0), "word"),
    grammar: itemCount(skills.grammar.length, "topic"),
    conversation: itemCount(skills.conversations.length, "situation"),
    phrases: itemCount(skills.phrases.length, "phrase"),
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Title accessibilityRole="header">Skills</Title>
        <Body muted style={styles.languageLabel}>
          {languageFlag(targetLanguage)}  {languageById[targetLanguage].label}{hasPath ? "" : ` · Level ${level}`}
        </Body>
      </View>

      {hasPath ? (
        <CurriculumPath uid={uid} pair={pair} currentLevel={level} path={progress || curriculum?.listeningPractice ? curriculum : null}
          unavailable={Boolean(error.curriculum || error.reviews)} canInvite={!sheetVisible}
          onOpenMilestones={() => {
            if (curriculum?.milestones?.length) showSheet({ kind: "milestones", milestones: curriculum.milestones });
          }} />
      ) : null}

      <Card style={styles.reviewCard}>
        <Heading accessibilityRole="header" style={styles.cardHeading}>Review</Heading>
        {(hasReview || hasScheduledChecks) && reviewMetrics ? (
          <Body muted style={styles.small}>
            {reviewMetrics.due > 0 ? `${itemCount(reviewMetrics.due, "item")} ready to review` : "You’re caught up"}
            {reviewMetrics.remembered > 0 ? ` · ${reviewMetrics.remembered} recalled over time` : ""}
          </Body>
        ) : null}
        {hasReview ? (
          <PressableScale accessibilityRole="button" scaleTo={0.98}
            onPress={() => start("Review", skills.cards, undefined, true)} style={[styles.reviewButton, { backgroundColor: theme.primaryFill }]}>
            <FlashcardGlyph color={theme.onPrimary} backgroundColor={theme.primaryFill} />
            <Body style={[styles.reviewLabel, { color: theme.onPrimary }]}>Start review</Body>
          </PressableScale>
        ) : (
          <Body muted style={styles.small}>{hasScheduledChecks ? (reviewMetrics ? "Come back when your next review is ready." : "You’re caught up for now.")
            : loadingHistory ? "Loading your review material…"
            : historyUnavailable || error.curriculum ? "Your review material is temporarily unavailable."
            : "Finish a lesson to add words and examples to your review."}</Body>
        )}
      </Card>

      <View style={styles.practice}>
        <Heading accessibilityRole="header" style={styles.cardHeading}>Practice library</Heading>
        <View style={[styles.library, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {shownViews.map(({ id }, index) => (
            <PracticeRow key={id} label={libraryTitles[id]} divided={index > 0}
              detail={loadingHistory || historyUnavailable ? undefined : libraryCounts[id]}
              onPress={() => showSheet({ kind: "library", view: id })} />
          ))}
        </View>
      </View>

      {error.history || error.curriculum || (HOW_WOULD_YOU_SAY_ENABLED && error.phrases) || error.reviews ? (
        <Card>
          <Body muted>{error.reviews ? "Review progress couldn’t sync." : "Some learning history couldn’t load."}</Body>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </Card>
      ) : null}

      <Modal visible={sheetVisible} animationType="slide" presentationStyle="pageSheet"
        backdropColor={theme.background} onRequestClose={closeSheet}>
        {sheet?.kind === "milestones" ? (
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <SheetHeader label="Milestone history" onClose={closeSheet} />
            <ScrollView contentContainerStyle={[styles.sheetContent, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
              <MilestoneHistory milestones={sheet.milestones} />
            </ScrollView>
          </View>
        ) : sheet?.kind === "topic" ? (
          <SkillDetailContent key={`${sheet.topic.kind}:${sheet.topic.group.id}`} open={sheet.topic}
            progress={marked} now={progress ? now : null} families={families} audio={audio}
            onClose={closeSheet} onPractice={(group, cards) => start(group.title, cards, sheet)}
            onSay={(phraseId) => { dismissSheet(); router.push(`/say/${phraseId}`); }} />
        ) : sheet?.kind === "review" ? (
          <SkillReviewContent key={sheet.session.id} session={sheet.session} uid={uid} pair={pair} week={week}
            onClose={closeSheet} onSaved={saved} />
        ) : view ? (
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <SheetHeader label={libraryTitles[view]} onClose={closeSheet} />
            <ScrollView key={view} keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.sheetContent, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
              {loadingHistory ? <Body muted>Loading your practice library…</Body> : view === "words" ? (
                <VocabularyList groups={skills.wordGroups} progress={marked} now={now} audio={audio}
                  onOpen={(group) => showSheet({ kind: "topic", topic: { group, kind: view } })}
                  onPractice={(cards) => start("Word practice", cards, { kind: "library", view })} />
              ) : groups.length ? (
                <View style={[styles.library, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  {groups.map((group, index) => (
                    <TopicRow key={group.id} group={group} kind={view} divided={index > 0}
                      onOpen={() => showSheet({ kind: "topic", topic: { group, kind: view } })} />
                  ))}
                </View>
              ) : view === "phrases" ? (
                <Button label="Look up a phrase in Say" variant="secondary" onPress={() => { dismissSheet(); router.push("/say"); }} />
              ) : (
                <Card><Body muted>{view === "conversation"
                  ? "Finish a conversation lesson to practice situations here."
                  : "Finish a grammar lesson to practice patterns here."}</Body></Card>
              )}
              {olderLessons && view !== "phrases" ? (
                <Button label="Load earlier lessons" variant="ghost" loading={loadingOlder} onPress={loadEarlier} />
              ) : null}
            </ScrollView>
          </View>
        ) : null}
      </Modal>
    </Screen>
  );
}

function PracticeRow({ label, detail, divided, onPress }: {
  label: string;
  detail?: string | undefined;
  divided?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} scaleTo={0.99}
      style={[styles.practiceRow, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
      <Body style={styles.practiceLabel}>{label}</Body>
      {detail ? <Body muted style={styles.small}>{detail}</Body> : null}
      <Text accessibilityElementsHidden style={[styles.chevron, { color: theme.textMuted }]}>›</Text>
    </PressableScale>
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
  const countLabel = kind === "words" ? (count === 1 ? "word" : "words") : (count === 1 ? "example" : "examples");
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
  if (!cards.length) return <Card><Body muted>Individual words appear here as you finish lessons.</Body></Card>;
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

function SheetHeader({ label, onClose, back = false }: { label: string; onClose: () => void; back?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.sheetHeader, { borderColor: theme.border }]}>
      <Body muted style={styles.small}>{label}</Body>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.headerClose}>
        <Body style={[styles.actionText, { color: theme.primary }]}>{back ? "Back" : "Close"}</Body>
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
      <SheetHeader label={label} onClose={onClose} back />
      <ScrollView keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.sheetContent, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
        <View style={styles.detailCopy}>
          <Title accessibilityRole="header" style={styles.detailTitle}>{group.title}</Title>
          {pool.length ? (
            <Body muted>{pool.length} {wordTopic ? (pool.length === 1 ? "word" : "words") : (pool.length === 1 ? "example" : "examples")}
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
  header: { gap: 2 },
  languageLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  actionText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  small: { fontSize: 13, lineHeight: 19 },
  tiny: { fontSize: 12, lineHeight: 16 },
  reviewCard: { gap: 12 },
  reviewButton: { minHeight: 48, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  reviewLabel: { fontWeight: "700" },
  practice: { gap: 8 },
  practiceRow: { minHeight: 51, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, paddingVertical: 8 },
  practiceLabel: { flex: 1, fontSize: 16, fontWeight: "700" },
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
  cardHeading: { fontSize: 17, lineHeight: 23 },
});
