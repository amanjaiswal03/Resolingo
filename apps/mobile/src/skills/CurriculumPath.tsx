import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, LayoutAnimation, Pressable, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import type { CefrLevel, LanguageId } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Body, Heading } from "@/components/Typography";
import { usePlayback } from "@/playback/PlaybackProvider";
import { advanceLearningLevel, claimLevelInvitation } from "@/services/curriculum-level";
import { report } from "@/services/telemetry";
import { useTheme } from "@/theme/tokens";
import type { curriculumProgress } from "./curriculum-progress";
import { allLevels, bandName, grammarCoverage, levelJourney, levelReadiness, skillKindLabels, strengthBand, type LevelStage, type MilestoneStrength } from "./level-journey";
import type { LanguagePair, ProgressByCard, Skills } from "./model";

type Path = ReturnType<typeof curriculumProgress>;

export function CurriculumPath({ uid, pair, currentLevel, path, skills, progress, unavailable, canInvite, onOpenLevels }: {
  uid: string;
  pair: LanguagePair;
  currentLevel: CefrLevel;
  /** The German review path. It only decides when to offer the next level. */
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
      <LevelLadder stages={journey.stages} />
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

function LevelLadder({ stages }: { stages: LevelStage[] }) {
  const theme = useTheme();
  const current = stages.find((stage) => stage.status === "current");
  const percent = Math.round((current?.fraction ?? 0) * 100);
  return (
    <View accessible accessibilityRole="progressbar"
      accessibilityLabel={`Level path, A1 to C1. ${current?.level ?? ""} is ${percent}% of the way.`}
      accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.ladder}>
      {stages.map((stage) => {
        const isCurrent = stage.status === "current";
        return (
          <View key={stage.level} style={[styles.stage, { flex: isCurrent ? 2.6 : 1 }]}>
            <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
              {stage.fraction > 0 ? (
                <View style={[styles.fill, {
                  width: `${Math.max(stage.fraction * 100, isCurrent ? 4 : 0)}%`,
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

/**
 * Strength on the same four steps as a skill: Learning, Familiar, Strong, Mastered.
 * The pale span runs from the weakest to the strongest part, the solid fill is the overall strength.
 */
function StrengthMeter({ strength, range, height = 8 }: { strength: number; range?: [number, number]; height?: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.meter, { height, borderRadius: height / 2, backgroundColor: theme.surfaceMuted }]}>
      {range && range[1] > strength ? (
        <View style={[styles.meterSpan, {
          left: `${range[0] * 100}%`, width: `${(range[1] - range[0]) * 100}%`, backgroundColor: theme.brand, opacity: 0.28, borderRadius: height / 2,
        }]} />
      ) : null}
      {strength > 0 ? (
        <View style={[styles.meterFill, { width: `${Math.max(strength * 100, 3)}%`, backgroundColor: theme.brand, borderRadius: height / 2 }]} />
      ) : null}
      {[0.25, 0.5, 0.75].map((tick) => (
        <View key={tick} style={[styles.tick, { left: `${tick * 100}%`, backgroundColor: theme.surface }]} />
      ))}
    </View>
  );
}

function MilestoneRow({ milestone, expanded, onToggle }: { milestone: MilestoneStrength; expanded: boolean; onToggle: () => void }) {
  const theme = useTheme();
  const name = bandName(milestone.band);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={`${milestone.label}. ${name}, ${Math.round(milestone.strength * 100)}%. ${milestone.hint}.`}
      onPress={onToggle}
      style={[styles.milestone, milestone.upNext ? { backgroundColor: theme.primaryTint } : null]}>
      {milestone.upNext ? <Body style={[styles.upNext, { color: theme.primary }]}>Up next</Body> : null}
      <View style={styles.milestoneHead}>
        <Body style={[styles.milestoneLabel, milestone.started ? null : { color: theme.textMuted }]}>{milestone.label}</Body>
        <Body style={[styles.band, { color: milestone.band >= 3 ? theme.primary : theme.textMuted }]}>{name}</Body>
      </View>
      <StrengthMeter strength={milestone.strength} range={milestone.range} />
      <Body muted style={styles.hint}>{milestone.hint}</Body>
      {expanded ? (
        <View style={styles.parts}>
          {milestone.parts.map((part) => (
            <View key={part.kind} style={styles.part}>
              <Body style={styles.partLabel}>{skillKindLabels[part.kind]}</Body>
              <View style={styles.partMeter}><StrengthMeter strength={part.strength} height={5} /></View>
              <Body muted style={styles.partCount}>{part.items}</Body>
            </View>
          ))}
          <Body muted style={styles.partNote}>The solid bar is overall strength and the lighter part reaches your strongest area. Numbers are items learned so far.</Body>
        </View>
      ) : null}
    </Pressable>
  );
}

function officialChecks(path: Path | null) {
  if (!path || !Array.isArray(path.abilities)) return null;
  return { demonstrated: path.abilities.filter((ability) => ability.demonstrated).length, total: path.abilities.length, retained: path.retained, ready: path.ready };
}

function CheckMark({ color, size }: { color: string; size: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size * 0.55, borderLeftWidth: 2, borderBottomWidth: 2, borderColor: color,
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

/** The detail sheet: this level's abilities with their strength, then the rest of the path. */
export function LevelProgress({ skills, progress, currentLevel, path, language }: {
  skills: Skills; progress: ProgressByCard; currentLevel: CefrLevel; path: Path | null; language: LanguageId;
}) {
  const theme = useTheme();
  const journey = useMemo(() => levelJourney(currentLevel, skills, progress), [currentLevel, progress, skills]);
  const levels = useMemo(() => allLevels(skills, progress).filter((group) => group.level !== currentLevel), [currentLevel, progress, skills]);
  const [open, setOpen] = useState<string | null>(null);
  const shown = open ?? journey.milestones.find((item) => item.upNext)?.id;
  const grammar = useMemo(() => grammarCoverage(currentLevel, language, skills, progress), [currentLevel, language, progress, skills]);
  const official = officialChecks(path);
  const readiness = levelReadiness(journey, grammar, official);
  const [grammarOpen, setGrammarOpen] = useState(false);
  return (
    <View style={styles.history}>
      <View style={styles.path}>
        <View style={styles.intro}>
          <Body style={[styles.level, { color: theme.primary }]}>Level {journey.level}</Body>
          <Heading accessibilityRole="header" style={styles.headline}>{journey.destination.name}</Heading>
          <Body muted style={styles.description}>{journey.destination.summary}</Body>
        </View>
        {journey.nextLevel ? (
          <View style={[styles.requirements, { borderColor: theme.border }]}>
            <View style={styles.goalHead}>
              <GoalGlyph color={readiness.ready ? theme.primary : theme.textMuted} filled={readiness.ready} />
              <Body style={styles.requirementsTitle}>To move up to {journey.nextLevel}</Body>
            </View>
            {readiness.requirements.map((item) => (
              <View key={item.id} accessible accessibilityLabel={`${item.label}. ${item.done ? "Done" : item.detail ?? "Not yet"}.`} style={styles.requirement}>
                <View style={[styles.box, { borderColor: item.done ? theme.brand : theme.border, backgroundColor: item.done ? theme.brand : "transparent" }]}>
                  {item.done ? <CheckMark color={theme.navy} size={9} /> : null}
                </View>
                <Body style={[styles.requirementText, item.done ? null : { color: theme.textMuted }]}>{item.label}</Body>
                {item.detail && !item.done ? <Body muted style={styles.requirementCount}>{item.detail}</Body> : null}
              </View>
            ))}
            <Body muted style={styles.partNote}>
              {!official
                ? "Level checks aren’t available for this language yet, so we won’t suggest moving up on our own. You can change your level in settings."
                : "We’ll suggest moving up only when all of these are done."}
            </Body>
          </View>
        ) : null}
        <View style={styles.milestones}>
          {journey.milestones.map((milestone) => (
            <MilestoneRow key={milestone.id} milestone={milestone} expanded={shown === milestone.id}
              onToggle={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setOpen(shown === milestone.id ? "" : milestone.id);
              }} />
          ))}
        </View>
        <View style={[styles.grammar, { borderColor: theme.border }]}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: grammarOpen }}
            onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setGrammarOpen(!grammarOpen); }}
            style={styles.grammarHead}>
            <Body style={styles.requirementsTitle}>{journey.level} grammar</Body>
            <Body style={[styles.link, { color: theme.primary }]}>
              {grammar.filter((topic) => topic.band >= 3).length} of {grammar.length} strong  {grammarOpen ? "Hide" : "Show"}
            </Body>
          </Pressable>
          {grammarOpen ? grammar.map((topic) => (
            <View key={topic.id} accessible accessibilityLabel={`${topic.title}. ${bandName(topic.band)}.`} style={styles.levelRow}>
              <View style={styles.milestoneHead}>
                <Body style={[styles.topicLabel, topic.examples ? null : { color: theme.textMuted }]}>{topic.title}</Body>
                <Body style={[styles.band, { color: topic.band >= 3 ? theme.primary : theme.textMuted }]}>{bandName(topic.band)}</Body>
              </View>
              <StrengthMeter strength={topic.strength} height={5} />
            </View>
          )) : null}
        </View>
      </View>
      {levels.map((group) => (
        <View key={group.level} style={styles.historyGroup}>
          <Body style={[styles.level, { color: theme.primary }]}>Level {group.level}</Body>
          <Heading accessibilityRole="header" style={styles.groupTitle}>{group.destination.name}</Heading>
          <View style={styles.levelRows}>
            {group.milestones.map((milestone) => (
              <View key={milestone.id} accessible
                accessibilityLabel={`${milestone.label}. ${bandName(milestone.band)}, ${Math.round(milestone.strength * 100)}%.`}
                style={styles.levelRow}>
                <View style={styles.milestoneHead}>
                  <Body style={[styles.levelRowLabel, milestone.started ? null : { color: theme.textMuted }]}>{milestone.label}</Body>
                  <Body style={[styles.band, { color: milestone.band >= 3 ? theme.primary : theme.textMuted }]}>{bandName(milestone.band)}</Body>
                </View>
                <StrengthMeter strength={milestone.strength} range={milestone.range} height={6} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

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
  milestones: { gap: 2, marginHorizontal: -10 },
  milestone: { paddingHorizontal: 10, paddingVertical: 10, borderRadius: 16, gap: 6 },
  milestoneHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 10 },
  upNext: { fontSize: 12, lineHeight: 16, fontWeight: "700", marginBottom: -4 },
  milestoneLabel: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  band: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  hint: { fontSize: 13, lineHeight: 18 },
  meter: { overflow: "hidden", position: "relative" },
  meterSpan: { position: "absolute", top: 0, bottom: 0 },
  meterFill: { position: "absolute", top: 0, bottom: 0, left: 0 },
  tick: { position: "absolute", top: 0, bottom: 0, width: 2, marginLeft: -1 },
  parts: { gap: 7, marginTop: 4 },
  part: { flexDirection: "row", alignItems: "center", gap: 10 },
  partLabel: { width: 96, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  partMeter: { flex: 1 },
  partCount: { width: 26, textAlign: "right", fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  partNote: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  grammar: { gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14 },
  grammarHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 32, gap: 10 },
  topicLabel: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  requirements: { gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 14 },
  goalHead: { flexDirection: "row", gap: 10, alignItems: "center" },
  requirementsTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  requirement: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center", marginTop: 0 },
  requirementCount: { fontSize: 13, lineHeight: 20, fontVariant: ["tabular-nums"] },
  requirementText: { flex: 1, fontSize: 14, lineHeight: 20 },
  goal: { flexDirection: "row", gap: 12, alignItems: "flex-start", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14 },
  goalGlyph: { width: 20, height: 20, alignItems: "center", flexDirection: "row", justifyContent: "center" },
  pole: { width: 2, height: 18, borderRadius: 1 },
  pennant: { width: 11, height: 8, borderWidth: 1.6, borderLeftWidth: 0, borderTopRightRadius: 2, borderBottomRightRadius: 2, alignSelf: "flex-start", marginTop: 1 },
  goalText: { flex: 1, fontSize: 14, lineHeight: 20 },
  historyLink: { minHeight: 44, justifyContent: "center", marginVertical: -10 },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  history: { gap: 32 },
  historyGroup: { gap: 2 },
  groupTitle: { fontSize: 20, lineHeight: 26, marginBottom: 10 },
  levelRows: { gap: 14 },
  levelRow: { gap: 6 },
  levelRowLabel: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: "600" },
});
