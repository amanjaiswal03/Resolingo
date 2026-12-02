import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { languageById, type LanguageId, type Lesson, type LessonType } from "@resolingo/shared";
import { LessonArtwork } from "@/components/LessonArtwork";
import { PressableScale } from "@/components/PressableScale";
import { generationSteps } from "@/lesson/lesson-flow";
import { percentWidth } from "@/lesson/navigation";
import { lessonDurationLabel, progressRatio, remainingLabel } from "@/playback/lesson-progress";
import { useLessonProgress } from "@/playback/LessonProgressProvider";
import { usePlayback } from "@/playback/PlaybackProvider";
import { useTheme } from "@/theme/tokens";
import { DAILY_LESSON_CAP } from "./daily-quota";
import { pickDateLabel, typeLabel } from "./lesson-of-the-day";
import type { TodayCardBackground } from "./today-card-background";
import { preparingLine, todayPlaybackLabel, type TodayHero as HeroState } from "./today-hero";

const INK = "#08152F";
const WHITE = "#FFFFFF";
const SOFT = "rgba(255,255,255,0.8)";
const FAINT = "rgba(255,255,255,0.18)";
const MINT = "#66E0C2";
const TITLE_LINES = 3;
const TITLE_LINE_HEIGHT = 33;
const TITLE_FONT_SCALE_LIMIT = 1.4;
const HINT_LINE_HEIGHT = 18;
const HINT_FONT_SCALE_LIMIT = 1.5;

const LISTENING_HINTS = {
  conversation: [
    "Try answering at the pause before you hear the model.",
    "Listen for a phrase you could use in a real conversation.",
    "Notice how the speakers take turns.",
    "Try matching the rhythm of a line you hear.",
  ],
  grammar: [
    "Listen for what stays the same across the examples.",
    "Use the pattern to make a sentence of your own.",
    "Think of the next word before the model says it.",
    "Try changing one word in an example sentence.",
  ],
  phrase: [
    "Say the phrase with the speaker, then from memory.",
    "Picture a situation where you’d use this phrase.",
    "Listen for which words the speaker stresses.",
    "Say the phrase at a comfortable pace.",
  ],
} as const satisfies Record<LessonType, readonly [string, ...string[]]>;

const SAVED_HINTS = [
  "Your place is saved. Try recalling the last line.",
  "Before you play, recall one thing you picked up.",
  "Think of a phrase you heard before you continue.",
  "Try remembering the last example before you listen.",
] as const;

const REPLAY_HINTS = [
  "Replay and answer before you hear the model.",
  "Try saying one line from memory before you replay.",
  "On your next listen, focus on a line you found tricky.",
  "Choose one phrase you’d like to use this week.",
] as const;

const ACTIVE_HINTS = {
  "Loading lesson…": "You can keep browsing while the audio loads.",
  Playing: "Open the player for the transcript and controls.",
  "Resume lesson": "Recall the last line you heard before you resume.",
} as const;

const RETRY_HINT = "Failed attempts don’t count toward your daily limit.";

const NEXT_LESSON_COPY = {
  conversation: {
    title: "Practice an everyday conversation",
    description: "Listen to a short scene and practice what you’d say in reply.",
  },
  grammar: {
    title: "Put a grammar pattern to work",
    description: "Learn one useful pattern and try it in sentences of your own.",
  },
} as const;

const WELCOME_POINTS = [
  "Short audio lessons, 5 to 8 minutes",
  "Answer out loud at every pause",
  "Each lesson builds on the last one",
] as const;

function languageName(id: LanguageId): string {
  return languageById[id]?.label.replace(/\s*\(.*\)$/u, "") ?? id;
}

export type HeroActions = {
  startPick: () => void;
  startNext: (type: Exclude<LessonType, "phrase">) => void;
  play: (lessonId: string) => void;
  retry: (lessonId: string) => void;
  dismiss: (lessonId: string) => void;
};

export type PlayableSection = "header" | "title";

type PlayableAlignment = {
  extraSpace: number;
  measure: (section: PlayableSection, height: number) => void;
};

export function TodayHero({ hero, background, hintIndex, nativeLanguage, targetLanguage, starting, busy, actions, playableAlignment }: {
  hero: Exclude<HeroState, { kind: "loading" }>;
  background: TodayCardBackground;
  hintIndex: number;
  nativeLanguage: LanguageId;
  targetLanguage: LanguageId;
  starting: boolean;
  busy: boolean;
  actions: HeroActions;
  playableAlignment: PlayableAlignment;
}) {
  switch (hero.kind) {
    case "pick": {
      const { pick } = hero;
      const welcome = pick.kind === "welcome";
      const hint = hero.blocked ? "New lessons are available again tomorrow."
        : hero.retry ? RETRY_HINT
        : welcome ? "Set aside a few minutes to focus on the audio."
        : "It usually takes about a minute to prepare.";
      return (
        <Shell
          background={background}
          hint={hint}
          action={
            <PrimaryButton
              label={hero.blocked ? "Daily limit reached" : starting ? "Starting…" : busy ? "Another lesson is preparing" : hero.retry ? "Try again" : welcome ? "Start my first lesson" : "Start lesson"}
              disabled={hero.blocked || starting || busy}
              onPress={actions.startPick}
              accessibilityLabel={hero.blocked ? `Daily limit reached. ${pick.title}` : `${hero.retry ? "Try again" : "Start lesson"}: ${pick.title}`}
            />
          }
        >
          <CardHeader
            label={welcome ? "Your first lesson" : "Lesson of the day"}
            side={welcome ? undefined : pickDateLabel(pick.date)}
            type={pick.type}
            level={welcome ? undefined : pick.level}
          />
          {welcome ? (
            <View style={styles.chips} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Chip label={languageName(nativeLanguage)} />
              <Text style={styles.arrow}>→</Text>
              <Chip label={languageName(targetLanguage)} color={MINT} />
            </View>
          ) : null}
          <View style={styles.copy}>
            <CardTitle>{pick.title}</CardTitle>
            <Text style={styles.body} maxFontSizeMultiplier={1.5}>{pick.why}</Text>
          </View>
          {welcome ? (
            <View style={styles.points}>
              {WELCOME_POINTS.map((point) => (
                <View key={point} style={styles.point}>
                  <View style={styles.pointDot} />
                  <Text style={styles.pointText} maxFontSizeMultiplier={1.5}>{point}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Shell>
      );
    }
    case "next": {
      const { title, description } = NEXT_LESSON_COPY[hero.type];
      const creating = !hero.blocked && (busy || starting);
      const label = creating ? "Another lesson is preparing" : "Create lesson";
      const hint = hero.blocked ? "You can make another new lesson tomorrow."
        : creating ? "You can create this lesson when the current one is ready."
        : "It usually takes about a minute to prepare.";
      const onCreate = () => {
        if (hero.blocked) {
          Alert.alert("You’re out of lessons for today", `You’ve reached your limit of ${DAILY_LESSON_CAP} new lessons. Come back tomorrow to create another.`);
          return;
        }
        actions.startNext(hero.type);
      };
      return (
        <Shell
          background={background}
          hint={hint}
          action={
            <PrimaryButton
              label={label}
              icon={hero.blocked ? "🔒" : creating ? undefined : "+"}
              disabled={creating}
              onPress={onCreate}
              accessibilityLabel={hero.blocked ? "Create lesson locked. Daily limit reached." : label}
            />
          }
        >
          <CardHeader label="Next lesson" type={hero.type} />
          <View style={styles.copy}>
            <CardTitle>{title}</CardTitle>
            <Text style={styles.body} maxFontSizeMultiplier={1.5}>{description}</Text>
          </View>
        </Shell>
      );
    }
    case "preparing":
      return <Preparing hero={hero} background={background} />;
    case "failed":
      return (
        <Shell
          background={background}
          hint={RETRY_HINT}
          action={
            <>
              <PrimaryButton label="Try again" disabled={starting || busy} onPress={() => actions.retry(hero.lesson.id)} />
              <QuietButton label="Not now" onPress={() => actions.dismiss(hero.lesson.id)} />
            </>
          }
        >
          <CardHeader label="Lesson didn’t finish" type={hero.lesson.type} />
          <CardTitle>{hero.lesson.title === "Preparing your lesson" ? "Your lesson" : hero.lesson.title}</CardTitle>
        </Shell>
      );
    case "ready":
    case "done":
      return <Playable hero={hero} background={background} hintIndex={hintIndex} alignment={playableAlignment} onPlay={() => actions.play(hero.lesson.id)} />;
    case "capped":
      return (
        <Shell
          background={background}
          hint="Replay and try saying the answers from memory."
          action={<PrimaryButton label="Replay your last lesson" onPress={() => actions.play(hero.lastLesson.id)} accessibilityLabel={`Replay ${hero.lastLesson.title}`} />}
        >
          <CardHeader label="See you tomorrow" type={hero.lastLesson.type} tick />
          <View style={styles.copy}>
            <CardTitle>That’s all for new lessons today</CardTitle>
            <Text style={styles.body} maxFontSizeMultiplier={1.5}>A fresh lesson will be waiting tomorrow.</Text>
          </View>
        </Shell>
      );
  }
}

function Preparing({ hero, background }: { hero: Extract<HeroState, { kind: "preparing" }>; background: TodayCardBackground }) {
  const steps = generationSteps(hero.status);
  return (
    <Shell background={background} hint="You can come back when the lesson is ready." busyLabel={`${lessonTypeName(hero.type)}. ${hero.title}, ${hero.progress}% prepared. ${preparingLine(hero.status)}.`}>
      <CardHeader label={hero.welcome ? "Preparing your first lesson" : hero.fromPick ? "Lesson of the day" : "Preparing your lesson"} side={`${hero.progress}% done`} type={hero.type} />
      <CardTitle>{hero.title}</CardTitle>
      <View style={styles.track}><View style={[styles.fill, { width: percentWidth(Math.max(4, hero.progress)) }]} /></View>
      <View style={styles.steps} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {steps.map((step) => (
          <View key={step.label} style={styles.step}>
            <View style={[styles.stepMark, step.state === "done" ? styles.stepDone : step.state === "active" ? styles.stepActive : styles.stepTodo]}>
              {step.state === "done" ? <Text style={styles.stepTick}>✓</Text> : null}
              {step.state === "active" ? <View style={styles.stepDot} /> : null}
            </View>
            <Text style={[styles.stepText, step.state === "todo" ? styles.stepTextTodo : step.state === "active" ? styles.stepTextActive : null]} maxFontSizeMultiplier={1.5}>{step.label}</Text>
          </View>
        ))}
      </View>
    </Shell>
  );
}

function lessonTypeName(type: LessonType): string {
  return type === "phrase" ? "Phrase practice" : typeLabel[type];
}

function LessonCardCopy({ lesson, subtitle }: { lesson: Lesson; subtitle?: string | undefined }) {
  return (
    <View style={styles.copyRow}>
      <View style={[styles.copy, styles.flex]}>
        <CardTitle>{lesson.title}</CardTitle>
        {subtitle ? <Text style={styles.body} maxFontSizeMultiplier={1.5}>{subtitle}</Text> : null}
      </View>
      {lesson.artworkPath || lesson.artworkUrl ? <LessonArtwork lesson={lesson} size={68} radius={16} /> : null}
    </View>
  );
}

function Playable({ hero, background, hintIndex, alignment, onPlay }: {
  hero: Extract<HeroState, { kind: "ready" | "done" }>;
  background: TodayCardBackground;
  hintIndex: number;
  alignment: PlayableAlignment;
  onPlay: () => void;
}) {
  const { progress } = useLessonProgress();
  const { lessonId, playbackState } = usePlayback();
  const done = hero.kind === "done";
  const saved = progress[hero.lesson.id];
  const ratio = done ? null : progressRatio(saved);
  const positioned = saved && ratio != null;
  const duration = positioned ? remainingLabel(saved) : lessonDurationLabel(hero.lesson, saved?.durationMs);
  const label = todayPlaybackLabel(hero.lesson.id, lessonId, playbackState);
  const playing = label === "Playing";
  const loading = label === "Loading lesson…";
  const hints = done ? REPLAY_HINTS : positioned ? SAVED_HINTS : LISTENING_HINTS[hero.lesson.type];
  const hint = label === "Play lesson" ? hints[hintIndex % hints.length] ?? hints[0] : ACTIVE_HINTS[label];
  return (
    <Shell
      background={background}
      hint={hint}
      action={
        <PrimaryButton
          label={label}
          icon={playing ? undefined : "▶"}
          loading={loading}
          playing={playing}
          onPress={onPlay}
          accessibilityLabel={playing ? `Playing ${hero.lesson.title}. Open player` : `${label}: ${hero.lesson.title}`}
        />
      }
    >
      <View onLayout={(event) => alignment.measure("header", event.nativeEvent.layout.height)}>
        <CardHeader label={hero.fromPick ? "Lesson of the day" : done ? "Completed today" : "Today’s lesson"} side={hero.fromPick && done ? "Completed" : undefined} type={hero.lesson.type} tick={done} />
      </View>
      <View
        onLayout={(event) => alignment.measure("title", event.nativeEvent.layout.height)}
        style={{ marginTop: alignment.extraSpace }}
      >
        <LessonCardCopy lesson={hero.lesson} subtitle={duration} />
      </View>
      <View style={[styles.track, ratio == null ? styles.hiddenTrack : null]}>
        {ratio != null ? <View style={[styles.fill, { width: percentWidth(Math.round(ratio * 100)) }]} /> : null}
      </View>
    </Shell>
  );
}

/** Shown while today's lesson loads, at about the same height so the page does not jump. */
export function TodayHeroPlaceholder() {
  const theme = useTheme();
  return (
    <View style={[styles.card, styles.placeholder, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel="Loading today’s lesson">
      <View style={[styles.bar, { width: "42%", backgroundColor: theme.border }]} />
      <View style={[styles.bar, styles.barTall, { width: "82%", backgroundColor: theme.border }]} />
      <View style={[styles.bar, { width: "60%", backgroundColor: theme.border }]} />
      <View style={[styles.bar, styles.barButton, { backgroundColor: theme.border }]} />
    </View>
  );
}

/** Keep the abstract motif in the top-right artwork band. */
function CardArt({ art, accent }: TodayCardBackground) {
  const line = "rgba(255,255,255,0.14)";
  if (art === "voices") {
    return (
      <View style={styles.art} pointerEvents="none">
        {[150, 210, 270].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: -size / 2 + 40, top: -size / 2 + 40, borderColor: line }]} />)}
        <View style={[styles.disc, { width: 64, height: 64, borderRadius: 32, right: 34, top: 18, backgroundColor: accent, opacity: 0.9 }]} />
        <View style={[styles.disc, { width: 44, height: 44, borderRadius: 22, right: 6, top: 44, backgroundColor: MINT, opacity: 0.75 }]} />
      </View>
    );
  }
  if (art === "blocks") {
    const blocks: [number, number, number][] = [[0, 0, 0.9], [1, 0, 0.35], [1, 1, 0.6], [2, 1, 0.25], [2, 2, 0.45]];
    return (
      <View style={styles.art} pointerEvents="none">
        {[180, 250].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: 40, right: -size / 2 + 30, top: -size / 2 + 30, borderColor: line, transform: [{ rotate: "12deg" }] }]} />)}
        {blocks.map(([x, y, opacity]) => (
          <View key={`${x}${y}`} style={[styles.disc, { width: 24, height: 24, borderRadius: 7, right: 18 + x * 29, top: 12 + y * 29, backgroundColor: x === 0 ? accent : WHITE, opacity }]} />
        ))}
      </View>
    );
  }
  if (art === "ripples") {
    return (
      <View style={styles.art} pointerEvents="none">
        {[70, 130, 190, 250].map((size, index) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: -size / 2 + 36, top: -size / 2 + 36, borderColor: index === 0 ? accent : line, borderWidth: index === 0 ? 2 : 1.5 }]} />)}
        <View style={[styles.disc, { width: 14, height: 14, borderRadius: 7, right: 29, top: 29, backgroundColor: accent }]} />
      </View>
    );
  }
  return (
    <View style={styles.art} pointerEvents="none">
      {[0, 1].map((index) => <View key={index} style={[styles.hline, { right: 0, top: 80 + index * 10, width: 150 - index * 40, backgroundColor: line }]} />)}
      {[120, 170].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: 10 - (size - 90) / 2, top: 75 - size / 2, borderColor: line }]} />)}
      <View style={[styles.disc, { width: 90, height: 45, borderTopLeftRadius: 45, borderTopRightRadius: 45, right: 10, top: 30, backgroundColor: accent, opacity: 0.9 }]} />
    </View>
  );
}

function Shell({ background, hint, busyLabel, action, children }: {
  background: TodayCardBackground;
  hint: string;
  busyLabel?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const busy = busyLabel !== undefined ? true : undefined;
  return (
    <View accessible={busy} accessibilityLabel={busyLabel} accessibilityHint={busy ? hint : undefined} accessibilityState={busy ? { busy } : undefined} accessibilityLiveRegion={busy ? "polite" : undefined} style={styles.press}>
      <LinearGradient colors={background.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <CardArt {...background} />
        {children}
        <View style={styles.footer}>
          {action}
          <Text style={styles.footnote} maxFontSizeMultiplier={HINT_FONT_SCALE_LIMIT}>{hint}</Text>
        </View>
      </LinearGradient>
    </View>
  );
}

function CardTitle({ children }: { children: string }) {
  return (
    <Text style={styles.title} maxFontSizeMultiplier={TITLE_FONT_SCALE_LIMIT} numberOfLines={TITLE_LINES} ellipsizeMode="tail" accessibilityLabel={children}>
      {children}
    </Text>
  );
}

/** Keep the status and lesson type together in the top-left artwork band. */
function CardHeader({ label, side, type, level, tick }: {
  label: string;
  side?: string | undefined;
  type?: LessonType | undefined;
  level?: string | undefined;
  tick?: boolean;
}) {
  const theme = useTheme();
  const typeColor = type === "grammar" ? theme.mint : type === "phrase" ? theme.sky : theme.amber;
  return (
    <View style={styles.topRow}>
      <Text style={styles.eyebrow} maxFontSizeMultiplier={1.4}>{tick ? "✓ " : ""}{label}</Text>
      {side ? <Text style={styles.side} maxFontSizeMultiplier={1.4}>{side}</Text> : null}
      {type ? (
        <View style={[styles.chips, styles.typeRow]}>
          <Chip label={lessonTypeName(type)} color={typeColor} />
          {level ? <Chip label={level} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Chip({ label, color }: { label: string; color?: string }) {
  return (
    <View style={[styles.chip, { backgroundColor: color ?? FAINT }]}>
      <Text style={[styles.chipText, { color: color ? INK : WHITE }]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </View>
  );
}

function PrimaryButton({ label, icon, onPress, disabled, loading, playing, accessibilityLabel }: {
  label: string;
  icon?: string | undefined;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  playing?: boolean;
  accessibilityLabel?: string;
}) {
  const inactive = Boolean(disabled || loading);
  return (
    <PressableScale onPress={onPress} disabled={inactive} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ disabled: inactive, busy: Boolean(loading) }} style={[styles.primary, playing ? styles.primaryPlaying : null, inactive ? styles.primaryDisabled : null]}>
      {loading ? <ActivityIndicator color={INK} /> : icon ? <Text style={styles.primaryIcon}>{icon}</Text> : null}
      <Text style={styles.primaryText} maxFontSizeMultiplier={1.4}>{label}</Text>
    </PressableScale>
  );
}

function QuietButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale haptic="none" onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.quiet} hitSlop={8}>
      <Text style={styles.quietText} maxFontSizeMultiplier={1.4}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  press: { flexGrow: 1, borderRadius: 28, zIndex: 2 },
  card: { flexGrow: 1, borderRadius: 28, paddingHorizontal: 20, paddingVertical: 18, gap: 12, overflow: "hidden" },
  art: { position: "absolute", top: 0, right: 0, width: 220, height: 200 },
  ring: { position: "absolute", borderWidth: 1.5 },
  disc: { position: "absolute" },
  hline: { position: "absolute", height: 1.5, borderRadius: 1 },
  flex: { flex: 1 },
  topRow: { maxWidth: "60%", gap: 2 },
  eyebrow: { color: MINT, fontSize: 14, lineHeight: 18, fontWeight: "800" },
  side: { color: SOFT, fontSize: 13, lineHeight: 16, fontWeight: "700" },
  chips: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  typeRow: { marginTop: 4 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: 13, lineHeight: 17, fontWeight: "800" },
  arrow: { color: SOFT, fontSize: 16, fontWeight: "800" },
  copy: { gap: 6 },
  copyRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  title: { color: WHITE, fontSize: 28, lineHeight: TITLE_LINE_HEIGHT, fontWeight: "800", letterSpacing: -0.4, includeFontPadding: false },
  body: { color: SOFT, fontSize: 16, lineHeight: 22 },
  points: { gap: 7 },
  point: { flexDirection: "row", alignItems: "center", gap: 10 },
  pointDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: MINT },
  pointText: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  primary: { minHeight: 50, borderRadius: 16, backgroundColor: WHITE, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 20 },
  primaryPlaying: { backgroundColor: MINT },
  primaryDisabled: { opacity: 0.7 },
  primaryText: { color: INK, fontSize: 17, lineHeight: 22, fontWeight: "800" },
  primaryIcon: { color: INK, fontSize: 14, lineHeight: 22 },
  quiet: { alignSelf: "center", paddingVertical: 4 },
  quietText: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: "700", textDecorationLine: "underline" },
  footer: { gap: 8 },
  footnote: { color: SOFT, fontSize: 13, lineHeight: HINT_LINE_HEIGHT },
  track: { height: 6, borderRadius: 3, backgroundColor: FAINT, overflow: "hidden" },
  hiddenTrack: { opacity: 0 },
  fill: { height: 6, borderRadius: 3, backgroundColor: MINT },
  steps: { gap: 6 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepMark: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 1.5 },
  stepDone: { backgroundColor: MINT, borderColor: MINT },
  stepActive: { borderColor: WHITE },
  stepTodo: { borderColor: "rgba(255,255,255,0.35)" },
  stepTick: { color: INK, fontSize: 12, lineHeight: 14, fontWeight: "900" },
  stepDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: WHITE },
  stepText: { color: SOFT, fontSize: 16, lineHeight: 21 },
  stepTextActive: { color: WHITE, fontWeight: "700" },
  stepTextTodo: { color: "rgba(255,255,255,0.5)" },
  placeholder: { minHeight: 280, justifyContent: "center", gap: 14 },
  bar: { height: 12, borderRadius: 6 },
  barTall: { height: 28, borderRadius: 8 },
  barButton: { height: 56, borderRadius: 18, marginTop: 8 },
});
