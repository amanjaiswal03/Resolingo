import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Pressable, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { germanAbilities, type CefrLevel } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ProgressRing } from "@/components/ProgressRing";
import { Body, Heading } from "@/components/Typography";
import { usePlayback } from "@/playback/PlaybackProvider";
import { advanceLearningLevel, claimLevelInvitation } from "@/services/curriculum-level";
import { report } from "@/services/telemetry";
import { useTheme } from "@/theme/tokens";
import type { CurriculumMilestone, curriculumProgress } from "./curriculum-progress";
import { levelJourney, milestonesByLevel, stepLabels, type JourneyAbility, type LevelStage } from "./level-journey";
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

  const journey = milestonePath ? levelJourney(milestonePath, currentLevel) : null;
  const historyCount = milestonePath?.milestones.length ?? 0;

  if (!journey) return (
    <Card>
      <Body style={styles.description}>{unavailable ? "Level progress is temporarily unavailable." : "Loading your progress…"}</Body>
    </Card>
  );

  return (
    <Card style={styles.path}>
      <View style={styles.intro}>
        <View style={styles.introRow}>
          <Body style={[styles.level, { color: theme.primary }]}>Level {journey.level}</Body>
          <Body muted style={styles.small}>{journey.unlocked} of {journey.total} unlocked</Body>
        </View>
        <Heading accessibilityRole="header" style={styles.headline}>{journey.destination.name}</Heading>
        <Body muted style={styles.description}>{journey.destination.summary}</Body>
      </View>

      <LevelLadder stages={journey.stages} />

      <View style={styles.abilities}>
        {journey.abilities.map((ability) => <AbilityRow key={ability.id} ability={ability} />)}
      </View>

      <View style={[styles.goal, { borderColor: theme.border }]}>
        <GoalGlyph color={journey.goal.kind === "ready" || journey.goal.kind === "top" ? theme.primary : theme.textMuted}
          filled={journey.goal.kind === "ready"} />
        <Body style={[styles.goalText, journey.goal.kind === "ready" ? { fontWeight: "700" } : { color: theme.textMuted }]}>
          {journey.goal.text}
        </Body>
      </View>
      {ready && nextLevel ? <Button label={`Move to ${nextLevel}`} loading={upgrading}
        onPress={() => void startLevel(nextLevel)} /> : null}
      {historyCount > 0 ? (
        <Pressable accessibilityRole="button" onPress={onOpenMilestones} style={styles.historyLink}>
          <Body style={[styles.link, { color: theme.primary }]}>Everything you’ve unlocked</Body>
        </Pressable>
      ) : null}
    </Card>
  );
}

function LevelLadder({ stages }: { stages: LevelStage[] }) {
  const theme = useTheme();
  const current = stages.find((stage) => stage.status === "current");
  const percent = Math.round((current?.fraction ?? 0) * 100);
  return (
    <View accessible accessibilityRole="progressbar"
      accessibilityLabel={`Level path, A1 to C1. ${current?.level ?? ""} is ${percent}% complete.`}
      accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.ladder}>
      {stages.map((stage) => {
        const isCurrent = stage.status === "current";
        return (
          <View key={stage.level} style={[styles.stage, { flex: isCurrent ? 2.6 : 1 }]}>
            <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
              {stage.fraction > 0 ? (
                <View style={[styles.fill, {
                  width: `${Math.max(stage.fraction * 100, isCurrent ? 6 : 0)}%`,
                  backgroundColor: stage.status === "past" ? theme.primary : theme.brand,
                  opacity: stage.status === "past" ? 0.55 : 1,
                }]} />
              ) : null}
            </View>
            <Body style={[styles.stageLabel, isCurrent ? { color: theme.text, fontWeight: "800" } : { color: theme.textMuted }]}>
              {stage.level}{isCurrent ? `  ${percent}%` : ""}
            </Body>
          </View>
        );
      })}
    </View>
  );
}

function AbilityRow({ ability }: { ability: JourneyAbility }) {
  const theme = useTheme();
  const done = ability.state === "done";
  return (
    <View accessible accessibilityLabel={`${ability.label}. ${ability.hint}.${ability.upNext ? " Up next." : ""}`}
      style={[styles.ability, ability.upNext ? { backgroundColor: theme.primaryTint } : null]}>
      <AbilityGlyph ability={ability} />
      <View style={styles.abilityText}>
        {ability.upNext ? <Body style={[styles.upNext, { color: theme.primary }]}>Up next</Body> : null}
        <Body style={[styles.abilityLabel, done ? null : ability.state === "new" ? { color: theme.textMuted } : null]}>
          {ability.label}
        </Body>
        <Body muted style={styles.hint}>{ability.hint}</Body>
        {ability.upNext ? (
          <View style={styles.steps}>
            {ability.steps.map((step) => (
              <View key={step.kind} style={[styles.step, {
                borderColor: step.done ? theme.brand : theme.border,
                backgroundColor: step.done ? theme.brand : "transparent",
              }]}>
                {step.done ? <CheckMark color={theme.navy} size={9} /> : null}
                <Body style={[styles.stepLabel, { color: step.done ? theme.navy : theme.textMuted }]}>{stepLabels[step.kind]}</Body>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function AbilityGlyph({ ability }: { ability: JourneyAbility }) {
  const theme = useTheme();
  if (ability.state === "done") return (
    <View style={[styles.glyph, { backgroundColor: theme.brand, borderRadius: GLYPH / 2 }]}>
      <CheckMark color={theme.navy} size={12} />
    </View>
  );
  return (
    <View style={styles.glyph}>
      <ProgressRing size={GLYPH} stroke={2.5} progress={ability.fraction} color={theme.brand} track={theme.border} />
    </View>
  );
}

function CheckMark({ color, size }: { color: string; size: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size * 0.55, borderLeftWidth: 2.2, borderBottomWidth: 2.2, borderColor: color,
        transform: [{ translateY: -size * 0.12 }, { rotate: "-45deg" }] }} />
  );
}

/** A small pennant on a pole: the next level you're building toward. */
function GoalGlyph({ color, filled }: { color: string; filled: boolean }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.goalGlyph}>
      <View style={[styles.pole, { backgroundColor: color }]} />
      <View style={[styles.pennant, { borderColor: color, backgroundColor: filled ? color : "transparent" }]} />
    </View>
  );
}

export function MilestoneHistory({ milestones = [] }: { milestones?: readonly CurriculumMilestone[] }) {
  const theme = useTheme();
  const groups = milestonesByLevel(milestones);
  if (!groups.length) return <Body muted>What you can do will appear here after a review.</Body>;
  return (
    <View style={styles.history}>
      {groups.map((group) => (
        <View key={group.level} style={styles.historyGroup}>
          <View style={styles.introRow}>
            <Body style={[styles.level, { color: theme.primary }]}>Level {group.level}</Body>
            <Body muted style={styles.small}>{group.milestones.length} of {germanAbilities[group.level].length} unlocked</Body>
          </View>
          <Heading accessibilityRole="header" style={styles.groupTitle}>{group.destination.name}</Heading>
          <View style={styles.timeline}>
            {group.milestones.map((milestone, index) => (
              <View key={milestone.id} style={styles.timelineRow}>
                <View style={styles.rail}>
                  <View style={[styles.dot, { backgroundColor: theme.brand }]}>
                    <CheckMark color={theme.navy} size={8} />
                  </View>
                  {index < group.milestones.length - 1 ? <View style={[styles.railLine, { backgroundColor: theme.border }]} /> : null}
                </View>
                <View style={styles.timelineText}>
                  <Body style={styles.abilityLabel}>You can {lowercaseStart(milestone.label)}</Body>
                  <Body muted style={styles.hint}>
                    {new Date(milestone.reachedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
                  </Body>
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function lowercaseStart(label: string) {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

const GLYPH = 26;

const styles = StyleSheet.create({
  path: { gap: 16 },
  intro: { gap: 2 },
  introRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  level: { fontSize: 13, lineHeight: 19, fontWeight: "700" },
  headline: { fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  description: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 19 },
  ladder: { flexDirection: "row", gap: 4 },
  stage: { gap: 6 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
  stageLabel: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  abilities: { gap: 2, marginHorizontal: -10 },
  ability: { flexDirection: "row", gap: 12, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 16 },
  glyph: { width: GLYPH, height: GLYPH, alignItems: "center", justifyContent: "center", marginTop: 1 },
  abilityText: { flex: 1, gap: 1 },
  upNext: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  abilityLabel: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  hint: { fontSize: 13, lineHeight: 18 },
  steps: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  step: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  stepLabel: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  goal: { flexDirection: "row", gap: 12, alignItems: "flex-start", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14 },
  goalGlyph: { width: GLYPH, height: 20, alignItems: "center", flexDirection: "row", justifyContent: "center" },
  pole: { width: 2, height: 18, borderRadius: 1 },
  pennant: { width: 11, height: 8, borderWidth: 1.6, borderLeftWidth: 0, borderTopRightRadius: 2, borderBottomRightRadius: 2, alignSelf: "flex-start", marginTop: 1 },
  goalText: { flex: 1, fontSize: 14, lineHeight: 20 },
  historyLink: { minHeight: 44, justifyContent: "center", marginVertical: -10 },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  history: { gap: 28 },
  historyGroup: { gap: 2 },
  groupTitle: { fontSize: 20, lineHeight: 26, marginBottom: 12 },
  timeline: { gap: 0 },
  timelineRow: { flexDirection: "row", gap: 12 },
  rail: { width: 20, alignItems: "center" },
  dot: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", marginTop: 1 },
  railLine: { width: 2, flex: 1, marginVertical: 3, borderRadius: 1 },
  timelineText: { flex: 1, paddingBottom: 18, gap: 1 },
});
