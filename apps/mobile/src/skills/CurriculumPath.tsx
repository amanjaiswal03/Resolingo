import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Pressable, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import type { CefrLevel } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Body, Heading } from "@/components/Typography";
import { usePlayback } from "@/playback/PlaybackProvider";
import { advanceLearningLevel, claimLevelInvitation } from "@/services/curriculum-level";
import { report } from "@/services/telemetry";
import { useTheme } from "@/theme/tokens";
import type { CurriculumMilestone, curriculumProgress } from "./curriculum-progress";
import type { LanguagePair } from "./model";

type Path = ReturnType<typeof curriculumProgress>;

export function CurriculumPath({ uid, pair, currentLevel, path, unavailable, canInvite, onOpenMilestones }: {
  uid: string;
  pair: LanguagePair;
  currentLevel: CefrLevel;
  path: Path | null;
  unavailable: boolean;
  canInvite: boolean;
  onOpenMilestones: () => void;
}) {
  const theme = useTheme();
  const focused = useIsFocused();
  const { expanded, playbackState } = usePlayback();
  const [upgrading, setUpgrading] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  const invitationClaims = useRef(new Map<CefrLevel, Promise<boolean>>());
  const shownInvitations = useRef(new Set<CefrLevel>());
  const nativeLanguage = pair.nativeLanguage;
  // Fast Refresh may briefly preserve a progress result from before milestones were added.
  const milestonePath = path && Array.isArray(path.currentMilestones) && Array.isArray(path.milestones) ? path : null;

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setAppActive(state === "active"));
    return () => subscription.remove();
  }, []);

  const nextLevel = milestonePath?.nextLevel;
  const ready = milestonePath?.ready === true;

  const startLevel = useCallback(async (target: CefrLevel) => {
    setUpgrading(true);
    try {
      await advanceLearningLevel({ uid, nativeLanguage, level: currentLevel }, target);
    } catch (failure) {
      report(failure);
      Alert.alert("Couldn’t change your level", "Check your learning preferences and try again.");
    } finally {
      setUpgrading(false);
    }
  }, [currentLevel, nativeLanguage, uid]);

  useEffect(() => {
    if (!ready || !nextLevel || !focused || !appActive || !canInvite || expanded || playbackState === "playing" || upgrading) return;
    if (shownInvitations.current.has(currentLevel)) return;
    let active = true;
    let pending = invitationClaims.current.get(currentLevel);
    if (!pending) {
      pending = claimLevelInvitation({ uid, nativeLanguage, level: currentLevel });
      invitationClaims.current.set(currentLevel, pending);
    }
    void pending.then((claimed) => {
      if (!active || !claimed || shownInvitations.current.has(currentLevel)) return;
      shownInvitations.current.add(currentLevel);
      Alert.alert(`Ready to try ${nextLevel}?`,
        `You’ve demonstrated the core listening and speaking skills at ${currentLevel}. You can move up now or keep practising here.`,
        [
          { text: "Keep practising", style: "cancel" },
          { text: `Start ${nextLevel}`, onPress: () => { void startLevel(nextLevel); } },
        ],
        { cancelable: true });
    }).catch((failure) => {
      if (invitationClaims.current.get(currentLevel) !== pending) return;
      invitationClaims.current.delete(currentLevel);
      report(failure);
    });
    return () => { active = false; };
  }, [appActive, canInvite, currentLevel, expanded, focused, nativeLanguage, nextLevel, playbackState, ready, startLevel, uid, upgrading]);

  const summary = milestonePath ? milestoneSummary(milestonePath, currentLevel) : null;
  const currentCount = milestonePath?.currentMilestones.length ?? 0;
  const historyCount = milestonePath?.milestones.length ?? 0;
  const hasHistory = historyCount > (summary?.earned ? 1 : 0);

  return (
    <Card style={[styles.path, { backgroundColor: theme.primaryTint }]}>
      <Body style={[styles.level, { color: theme.primary }]}>
        Level {currentLevel}{summary?.earned ? "  ·  Latest milestone" : summary?.listening ? "  ·  Listening practice" : ""}
      </Body>
      {summary ? (
        <>
          <Heading accessibilityRole="header" style={styles.headline}>{summary.title}</Heading>
          {summary.listening ? <ListeningPractice progress={summary.listening} /> : null}
          {summary.body ? <Body style={styles.description}>{summary.body}</Body> : null}
          {ready && nextLevel ? <Button label={`Move to ${nextLevel}`} variant="secondary" loading={upgrading}
            onPress={() => void startLevel(nextLevel)} /> : null}
          {currentCount > 0 || hasHistory ? (
            <View style={[styles.footer, { borderColor: theme.border }]}>
              {currentCount > 0 ? <Body muted style={styles.small}>{currentCount} {currentCount === 1 ? "milestone" : "milestones"} reached</Body> : null}
              {hasHistory ? (
                <Pressable accessibilityRole="button" onPress={onOpenMilestones} style={styles.historyLink}>
                  <Body style={[styles.link, { color: theme.primary }]}>Milestone history</Body>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </>
      ) : <Body style={styles.description}>{unavailable ? "Level progress is temporarily unavailable." : "Loading your progress…"}</Body>}
    </Card>
  );
}

function lowercaseStart(label: string) {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

type ListeningProgress = { fraction: number; finished: boolean };

function ListeningPractice({ progress }: { progress: ListeningProgress }) {
  const theme = useTheme();
  if (progress.finished) return <Body style={styles.level}>Practised in a lesson</Body>;
  const percent = Math.max(1, Math.min(99, Math.round(progress.fraction * 100)));
  const label = `${percent}% listened`;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent, text: label }} style={styles.listeningProgress}>
      <Body style={styles.level}>{label}</Body>
      <View style={[styles.progressTrack, { backgroundColor: theme.surface }]}>
        <View style={[styles.progressFill, { width: `${percent}%`, backgroundColor: theme.primary }]} />
      </View>
    </View>
  );
}

function milestoneSummary(path: Path, level: CefrLevel): { title: string; body?: string; earned?: boolean; listening?: ListeningProgress } {
  if (path.ready && path.nextLevel) return {
    title: `You’re ready for ${path.nextLevel}`,
    body: `You’ve used what you learned at ${level} in different situations. Move up when you feel ready.`,
  };
  if (path.currentMilestones.length === path.abilities.length) return path.retained ? {
    title: `You’ve reached your ${level} milestones`,
    body: "An occasional review will help keep what you learned fresh.",
  } : {
    title: "Give it time to stick",
    body: path.checks.length > 0 ? "Try another review to check what you still remember."
      : "Come back for a later review and see what you remember in a different situation.",
  };
  const latest = path.currentMilestones[0];
  const practice = path.listeningPractice;
  if (practice && (!latest || practice.listening.updatedAt >= latest.reachedAt)) return {
    title: practice.label,
    listening: practice.listening,
    body: path.nextMilestone === practice.label ? "Try this in a short review when you’re ready."
      : practice.listening.finished ? "Keep practising this in future reviews."
      : "Keep listening to build toward this milestone.",
  };
  if (latest) return {
    title: `You can ${lowercaseStart(latest.label)}`,
    ...(path.nextMilestone ? { body: `In your next review, practise how to ${lowercaseStart(path.nextMilestone)}.` } : {}),
    earned: true,
  };
  if (path.nextMilestone) return {
    title: path.nextMilestone,
    body: "Try this in your next review as you work toward your first milestone.",
  };
  if (path.abilities.some((ability) => ability.practised)) return {
    title: "You’re building your first milestone",
    body: "Each review gives you a chance to use what you’ve learned on your own.",
  };
  return {
    title: "Your first milestone",
    body: "After a lesson, try a short review. Your first milestone will show what you can do in German.",
  };
}

export function MilestoneHistory({ milestones = [] }: { milestones?: readonly CurriculumMilestone[] }) {
  const theme = useTheme();
  const [index, setIndex] = useState(0);
  const position = Math.min(index, milestones.length - 1);
  const milestone = milestones[position];
  if (!milestone) return <Body muted>Your milestones will appear here after a review.</Body>;
  return (
    <View style={styles.history}>
      <Card style={{ backgroundColor: theme.primaryTint }}>
        <Body style={[styles.level, { color: theme.primary }]}>Level {milestone.level}</Body>
        <Heading accessibilityRole="header" style={styles.headline}>You can {lowercaseStart(milestone.label)}</Heading>
        <Body muted style={styles.small}>
          Reached {new Date(milestone.reachedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
        </Body>
      </Card>
      {milestones.length > 1 ? (
        <View style={styles.historyNavigation}>
          <Button label="Older" accessibilityLabel="Older milestone" variant="secondary" disabled={position >= milestones.length - 1}
            onPress={() => setIndex(position + 1)} />
          <Button label="Newer" accessibilityLabel="Newer milestone" variant="secondary" disabled={position <= 0}
            onPress={() => setIndex(position - 1)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  path: { gap: 8 },
  level: { fontSize: 13, lineHeight: 19, fontWeight: "700" },
  headline: { fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  description: { fontSize: 15, lineHeight: 22 },
  listeningProgress: { gap: 5 },
  progressTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 3 },
  small: { fontSize: 13, lineHeight: 19 },
  footer: { flexDirection: "row", flexWrap: "wrap", columnGap: 10, alignItems: "center", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 4 },
  historyLink: { minHeight: 44, justifyContent: "center", marginVertical: -8 },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  history: { gap: 16 },
  historyNavigation: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
});
