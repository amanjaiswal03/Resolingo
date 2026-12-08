import { useMemo, useState } from "react";
import { LayoutAnimation, Pressable, StyleSheet, View } from "react-native";
import type { CefrLevel, LanguageId } from "@resolingo/shared";
import { Card } from "@/components/Card";
import { ProgressRing } from "@/components/ProgressRing";
import { Body, Heading } from "@/components/Typography";
import { lightColors } from "@/theme/colors";
import { useTheme, type Theme } from "@/theme/tokens";
import { officialChecks } from "./CurriculumPath";
import type { curriculumProgress } from "./curriculum-progress";
import {
  bandName, grammarCoverage, levelJourney, levelReadiness, skillKindLabels, strengthBand,
  type GrammarTopicStrength, type LevelRequirement, type MilestoneStrength,
} from "./level-journey";
import type { MasteryLevel, ProgressByCard, Skills } from "./model";

type Path = ReturnType<typeof curriculumProgress>;

/**
 * The "Your progress" sheet. It reads top to bottom as three questions:
 * how far am I in this level, what does moving up take, and what should I work on.
 * Detail (an ability's breakdown, the full grammar list) stays folded until asked for.
 * Only the current level is ever shown.
 */
export function LevelProgress({ skills, progress, currentLevel, path, language }: {
  skills: Skills; progress: ProgressByCard; currentLevel: CefrLevel; path: Path | null; language: LanguageId;
}) {
  const journey = useMemo(() => levelJourney(currentLevel, skills, progress), [currentLevel, progress, skills]);
  const grammar = useMemo(() => grammarCoverage(currentLevel, language, skills, progress), [currentLevel, language, progress, skills]);
  const official = officialChecks(path);
  const readiness = levelReadiness(journey, grammar, official);
  const focus = journey.milestones.find((item) => item.upNext);
  const started = journey.milestones.some((item) => item.started);

  return (
    <View style={styles.page}>
      <LevelHero level={journey.level} name={journey.destination.name} summary={journey.destination.summary}
        fraction={journey.fraction} started={started} />
      {focus ? <FocusCard milestone={focus} /> : null}
      {journey.nextLevel ? (
        <MoveUpCard requirements={readiness.requirements} ready={readiness.ready} hasChecks={Boolean(official)} />
      ) : null}
      <AbilitiesSection milestones={journey.milestones} strong={journey.strong} />
      <GrammarSection level={journey.level} topics={grammar} />
    </View>
  );
}

const lightBackground = lightColors.background;

/** Fill color for a strength band: steps of the brand teal, empty for not started. */
export function bandColor(theme: Theme, band: MasteryLevel) {
  if (band === 0) return theme.surfaceMuted;
  const dark = theme.background !== lightBackground;
  if (band === 1) return dark ? "#2A5F5C" : "#B9E4DD";
  if (band === 2) return dark ? "#178676" : "#6CC7B8";
  if (band === 3) return dark ? "#3CCDB4" : theme.brand;
  return dark ? "#9AF2E2" : theme.primary;
}

function LevelHero({ level, name, summary, fraction, started }: {
  level: CefrLevel; name: string; summary: string; fraction: number; started: boolean;
}) {
  const theme = useTheme();
  const percent = Math.round(fraction * 100);
  const band = strengthBand(fraction, started);
  return (
    <View accessible accessibilityLabel={`Level ${level}, ${name}. ${percent}% of the level. ${bandName(band)} overall.`} style={styles.hero}>
      <ProgressRing size={92} stroke={9} progress={Math.max(fraction, started ? 0.02 : 0)} color={theme.brand} track={theme.surfaceMuted}>
        <Body style={styles.ringValue}>{percent}%</Body>
        <Body muted style={styles.ringLabel}>of {level}</Body>
      </ProgressRing>
      <View style={styles.heroText}>
        <Body style={[styles.eyebrow, { color: theme.primary }]}>Level {level}</Body>
        <Heading accessibilityRole="header" style={styles.heroTitle}>{name}</Heading>
        <Body muted style={styles.heroSummary}>{summary}</Body>
      </View>
    </View>
  );
}

/** The one ability to work on now, with what it's made of. */
function FocusCard({ milestone }: { milestone: MilestoneStrength }) {
  const theme = useTheme();
  return (
    <View style={[styles.focus, { backgroundColor: theme.primaryTint }]}>
      <View style={styles.rowBetween}>
        <Body style={[styles.eyebrow, { color: theme.primary }]}>Work on next</Body>
        <BandTag band={milestone.band} />
      </View>
      <Heading style={styles.focusTitle}>{milestone.label}</Heading>
      <Body muted style={styles.focusHint}>{sentence(milestone.hint)}</Body>
      <Parts milestone={milestone} track={theme.surface} />
    </View>
  );
}

/** Words, grammar and conversation side by side: the range behind an ability's strength. */
function Parts({ milestone, track }: { milestone: MilestoneStrength; track?: string }) {
  return (
    <View style={styles.parts}>
      {milestone.parts.map((part) => {
        const band = strengthBand(part.strength, part.items > 0);
        return (
          <View key={part.kind} accessible accessibilityLabel={`${skillKindLabels[part.kind]}: ${bandName(band)}`} style={styles.part}>
            <Body style={styles.partLabel}>{skillKindLabels[part.kind]}</Body>
            <Meter strength={part.strength} height={6} track={track} />
            <Body muted style={styles.partBand}>{bandName(band)}</Body>
          </View>
        );
      })}
    </View>
  );
}

function MoveUpCard({ requirements, ready, hasChecks }: { requirements: LevelRequirement[]; ready: boolean; hasChecks: boolean }) {
  const theme = useTheme();
  const done = requirements.filter((item) => item.done).length;
  return (
    <Card style={styles.card}>
      <View style={styles.rowBetween}>
        <Body style={styles.sectionTitle}>To move up a level</Body>
        <Body muted style={styles.count}>{done} of {requirements.length} done</Body>
      </View>
      <View style={styles.steps}>
        {requirements.map((item) => (
          <View key={item.id} accessible accessibilityLabel={`${item.label}. ${item.done ? "Done" : item.detail ?? "Not yet"}.`} style={styles.step}>
            <StepMark done={item.done} fraction={item.fraction} />
            <Body style={[styles.stepLabel, item.done ? { color: theme.textMuted } : null]}>{item.short}</Body>
            {item.done ? <Body style={[styles.stepCount, { color: theme.primary }]}>Done</Body>
              : item.detail ? <Body muted style={styles.stepCount}>{item.detail}</Body> : null}
          </View>
        ))}
      </View>
      <Body muted style={styles.note}>
        {ready ? "You’re ready. You can move up from the Skills tab."
          : hasChecks ? "We’ll suggest moving up once all of these are done."
            : "Level checks aren’t ready for this language yet, so change your level in settings when you feel ready."}
      </Body>
    </Card>
  );
}

/** A small ring that fills as a step gets done, and turns into a tick when it is. */
function StepMark({ done, fraction }: { done: boolean; fraction: number }) {
  const theme = useTheme();
  if (done) {
    return (
      <View style={[styles.stepDone, { backgroundColor: theme.brand }]}>
        <Tick color={theme.navy} />
      </View>
    );
  }
  return <ProgressRing size={22} stroke={3} progress={fraction} color={theme.brand} track={theme.surfaceMuted} />;
}

function Tick({ color }: { color: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: 10, height: 5.5, borderLeftWidth: 2, borderBottomWidth: 2, borderColor: color,
        transform: [{ translateY: -1.2 }, { rotate: "-45deg" }] }} />
  );
}

function AbilitiesSection({ milestones, strong }: { milestones: MilestoneStrength[]; strong: number }) {
  const theme = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={styles.section}>
      <View style={styles.rowBetween}>
        <Body accessibilityRole="header" style={styles.sectionTitle}>What you can do</Body>
        <Body muted style={styles.count}>{strong} of {milestones.length} strong</Body>
      </View>
      <View style={[styles.list, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {milestones.map((milestone, index) => {
          const expanded = open === milestone.id;
          return (
            <Pressable key={milestone.id} accessibilityRole="button" accessibilityState={{ expanded }}
              accessibilityLabel={`${milestone.label}. ${bandName(milestone.band)}.`}
              accessibilityHint="Shows words, grammar and conversation"
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setOpen(expanded ? null : milestone.id);
              }}
              style={({ pressed }) => [styles.ability, index > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border } : null,
                pressed ? { backgroundColor: theme.surfaceMuted } : null]}>
              <View style={styles.rowBetween}>
                <Body numberOfLines={2} style={[styles.abilityLabel, milestone.started ? null : { color: theme.textMuted }]}>{milestone.label}</Body>
                <BandTag band={milestone.band} />
                <Chevron open={expanded} color={theme.textMuted} />
              </View>
              <Meter strength={milestone.strength} range={milestone.range} />
              {expanded ? (
                <View style={styles.abilityDetail}>
                  <Body muted style={styles.focusHint}>{sentence(milestone.hint)}</Body>
                  <Parts milestone={milestone} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function GrammarSection({ level, topics }: { level: CefrLevel; topics: GrammarTopicStrength[] }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => [...topics].sort((a, b) => b.strength - a.strength || b.examples - a.examples), [topics]);
  const strong = topics.filter((topic) => topic.band >= 3).length;
  const counts = ([3, 2, 1, 0] as const).map((band) => ({
    band, count: topics.filter((topic) => (band === 3 ? topic.band >= 3 : topic.band === band)).length,
  })).filter((item) => item.count > 0);
  if (!topics.length) return null;
  return (
    <View style={styles.section}>
      <View style={styles.rowBetween}>
        <Body accessibilityRole="header" style={styles.sectionTitle}>{level} grammar</Body>
        <Body muted style={styles.count}>{strong} of {topics.length} strong</Body>
      </View>
      <Card style={styles.card}>
        <View accessible accessibilityLabel={counts.map((item) => `${item.count} ${bandName(item.band)}`).join(", ")} style={styles.strip}>
          {sorted.map((topic) => (
            <View key={topic.id} style={[styles.chip, { backgroundColor: bandColor(theme, topic.band) }]} />
          ))}
        </View>
        <View style={styles.legend}>
          {counts.map((item) => (
            <View key={item.band} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: bandColor(theme, item.band) },
                item.band === 0 ? { borderWidth: 1, borderColor: theme.border } : null]} />
              <Body muted style={styles.legendText}>{item.count} {bandName(item.band).toLowerCase()}</Body>
            </View>
          ))}
        </View>
        {open ? (
          <View style={styles.topics}>
            {sorted.map((topic) => (
              <View key={topic.id} accessible accessibilityLabel={`${topic.title}. ${bandName(topic.band)}.`} style={styles.topic}>
                <View style={[styles.topicDot, { backgroundColor: bandColor(theme, topic.band) },
                  topic.band === 0 ? { borderWidth: 1, borderColor: theme.border } : null]} />
                <Body style={[styles.topicLabel, topic.examples ? null : { color: theme.textMuted }]}>{topic.title}</Body>
                <Body style={[styles.topicBand, { color: topic.band >= 3 ? theme.primary : theme.textMuted }]}>{bandName(topic.band)}</Body>
              </View>
            ))}
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8}
          onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setOpen(!open); }}
          style={styles.toggle}>
          <Body style={[styles.link, { color: theme.primary }]}>{open ? "Hide topics" : `See all ${topics.length} topics`}</Body>
        </Pressable>
      </Card>
    </View>
  );
}

function BandTag({ band }: { band: MasteryLevel }) {
  const theme = useTheme();
  const strong = band >= 3;
  return (
    <View style={[styles.tag, { backgroundColor: strong ? theme.brand : theme.surfaceMuted }]}>
      <Body style={[styles.tagText, { color: strong ? theme.navy : theme.textMuted }]}>{bandName(band)}</Body>
    </View>
  );
}

function Chevron({ open, color }: { open: boolean; color: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.chevronBox}>
      <View style={{ width: 7, height: 7, borderRightWidth: 1.8, borderBottomWidth: 1.8, borderColor: color,
        transform: [{ translateY: open ? 1.5 : -1.5 }, { rotate: open ? "225deg" : "45deg" }] }} />
    </View>
  );
}

/**
 * A strength bar on the skill scale. The solid fill is overall strength; when a range
 * is given, a lighter span reaches the strongest of words, grammar and conversation.
 */
function Meter({ strength, range, height = 8, track }: { strength: number; range?: [number, number]; height?: number; track?: string | undefined }) {
  const theme = useTheme();
  const radius = height / 2;
  return (
    <View style={[styles.meter, { height, borderRadius: radius, backgroundColor: track ?? theme.surfaceMuted }]}>
      {range && range[1] > strength ? (
        <View style={[styles.meterFill, { width: `${range[1] * 100}%`, backgroundColor: `${theme.brand}40`, borderRadius: radius }]} />
      ) : null}
      {strength > 0 ? (
        <View style={[styles.meterFill, { width: `${Math.max(strength * 100, 3)}%`, backgroundColor: theme.brand, borderRadius: radius }]} />
      ) : null}
    </View>
  );
}

function sentence(text: string) {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

const styles = StyleSheet.create({
  page: { gap: 22 },
  hero: { flexDirection: "row", alignItems: "center", gap: 18, paddingTop: 4 },
  heroText: { flex: 1, gap: 2 },
  heroTitle: { fontSize: 24, lineHeight: 29, letterSpacing: -0.3 },
  heroSummary: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  ringValue: { fontSize: 22, lineHeight: 26, fontWeight: "800", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  ringLabel: { fontSize: 11, lineHeight: 14, fontWeight: "600" },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  focus: { borderRadius: 22, padding: 18, gap: 6 },
  focusTitle: { fontSize: 20, lineHeight: 25 },
  focusHint: { fontSize: 14, lineHeight: 20 },
  parts: { gap: 8, marginTop: 8 },
  part: { flexDirection: "row", alignItems: "center", gap: 10 },
  partLabel: { width: 96, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  partBand: { width: 78, textAlign: "right", fontSize: 12, lineHeight: 16, fontWeight: "600" },
  card: { gap: 14 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  count: { fontSize: 13, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] },
  steps: { gap: 12 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepDone: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  stepLabel: { flex: 1, fontSize: 15, lineHeight: 20 },
  stepCount: { fontSize: 13, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] },
  note: { fontSize: 12, lineHeight: 17 },
  list: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  ability: { paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  abilityLabel: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  abilityDetail: { gap: 2, paddingTop: 2 },
  tag: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  tagText: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  chevronBox: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  meter: { overflow: "hidden", position: "relative", flex: 1, minHeight: 4 },
  meterFill: { position: "absolute", top: 0, bottom: 0, left: 0 },
  strip: { flexDirection: "row", gap: 3 },
  chip: { flex: 1, height: 12, borderRadius: 3 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendText: { fontSize: 13, lineHeight: 18 },
  topics: { gap: 12, paddingTop: 4 },
  topic: { flexDirection: "row", alignItems: "center", gap: 10 },
  topicDot: { width: 10, height: 10, borderRadius: 5 },
  topicLabel: { flex: 1, fontSize: 14, lineHeight: 19 },
  topicBand: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  toggle: { minHeight: 28, justifyContent: "center" },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
});
