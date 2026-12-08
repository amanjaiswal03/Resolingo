import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import type { curriculumProgress } from "./curriculum-progress";
import { bandName, grammarCoverage, levelJourney, levelReadiness, strengthBand } from "./level-journey";
import type { LanguagePair, ProgressByCard, Skills } from "./model";

type Path = ReturnType<typeof curriculumProgress>;

export function CurriculumPath({ uid, pair, currentLevel, path, skills, progress, unavailable, canInvite, onOpenLevels }: {
  uid: string;
  pair: LanguagePair;
  currentLevel: CefrLevel;
  /** The level review path. It only decides when to offer the next level. */
  path: Path | null;
  /** Null while lessons and reviews load. */
  skills: Skills | null;
  progress: ProgressByCard;
  unavailable: boolean;
  canInvite: boolean;
  onOpenLevels: () => void;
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
  const journey = useMemo(() => skills ? levelJourney(currentLevel, skills, progress) : null, [currentLevel, progress, skills]);
  // Only suggest moving up once both the official checks and skill strength say so.
  const grammar = useMemo(() => skills ? grammarCoverage(currentLevel, pair.targetLanguage, skills, progress) : [],
    [currentLevel, pair.targetLanguage, progress, skills]);
  const ready = Boolean(journey && levelReadiness(journey, grammar, officialChecks(milestonePath)).ready);

  const startLevel = useCallback(async (target: CefrLevel) => {
    setUpgrading(true);
    try {
      await advanceLearningLevel({ uid, nativeLanguage, targetLanguage: pair.targetLanguage, level: currentLevel }, target);
    } catch (failure) {
      report(failure);
      Alert.alert("Couldn’t change your level", "Check your learning preferences and try again.");
    } finally {
      setUpgrading(false);
    }
  }, [currentLevel, nativeLanguage, pair.targetLanguage, uid]);

  useEffect(() => {
    if (!ready || !nextLevel || !focused || !appActive || !canInvite || expanded || playbackState === "playing" || upgrading) return;
    if (shownInvitations.current.has(currentLevel)) return;
    let active = true;
    let pending = invitationClaims.current.get(currentLevel);
    if (!pending) {
      pending = claimLevelInvitation({ uid, nativeLanguage, targetLanguage: pair.targetLanguage, level: currentLevel });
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
  }, [appActive, canInvite, currentLevel, expanded, focused, nativeLanguage, nextLevel, pair.targetLanguage, playbackState, ready, startLevel, uid, upgrading]);

  if (!journey) return (
    <Card>
      <Body style={styles.description}>{unavailable ? "Level progress is temporarily unavailable." : "Loading your progress…"}</Body>
    </Card>
  );
  const overall = strengthBand(journey.fraction, journey.milestones.some((item) => item.started));

  return (
    <Card style={styles.path}>
      <View style={styles.intro}>
        <Body style={[styles.level, { color: theme.primary }]}>Level {journey.level}</Body>
        <Heading accessibilityRole="header" style={styles.headline}>{journey.destination.name}</Heading>
      </View>
      <LevelBar level={journey.level} fraction={journey.fraction} />
      {ready && nextLevel ? (
        <>
          <Body style={styles.description}>You’re ready for {nextLevel}. Move up when you feel ready.</Body>
          <Button label={`Move to ${nextLevel}`} loading={upgrading} onPress={() => void startLevel(nextLevel)} />
        </>
      ) : (
        <Body muted style={styles.description}>
          {overall === 0 ? "Finish a lesson to start building this level."
            : `${bandName(overall)} overall. ${journey.strong} of ${journey.total} abilities strong.`}
        </Body>
      )}
      <Pressable accessibilityRole="button" onPress={onOpenLevels} style={styles.historyLink}>
        <Body style={[styles.link, { color: theme.primary }]}>See your progress</Body>
      </Pressable>
    </Card>
  );
}

function LevelBar({ level, fraction }: { level: CefrLevel; fraction: number }) {
  const theme = useTheme();
  const percent = Math.round(fraction * 100);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`${level} progress`}
      accessibilityValue={{ min: 0, max: 100, now: percent, text: `${percent}%` }} style={styles.levelBar}>
      <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
        {fraction > 0 ? <View style={[styles.fill, { width: `${Math.max(percent, 3)}%`, backgroundColor: theme.brand }]} /> : null}
      </View>
      <Body style={styles.stageLabel}>{percent}% of {level}</Body>
    </View>
  );
}

export function officialChecks(path: Path | null) {
  if (!path || !Array.isArray(path.abilities)) return null;
  return { demonstrated: path.abilities.filter((ability) => ability.demonstrated).length, total: path.abilities.length, retained: path.retained, ready: path.ready };
}

const styles = StyleSheet.create({
  path: { gap: 16 },
  intro: { gap: 2 },
  level: { fontSize: 13, lineHeight: 19, fontWeight: "700" },
  headline: { fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  description: { fontSize: 15, lineHeight: 21 },
  levelBar: { gap: 6 },
  track: { height: 10, borderRadius: 5, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 5 },
  stageLabel: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  historyLink: { minHeight: 44, justifyContent: "center", marginVertical: -10 },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  history: { gap: 32 },
});
