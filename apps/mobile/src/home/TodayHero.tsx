import { ActivityIndicator, Alert, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { languageById, type LanguageId, type Lesson, type LessonType } from "@resolingo/shared";
import { LessonArtwork } from "@/components/LessonArtwork";
import { PressableScale } from "@/components/PressableScale";
import { generationSteps } from "@/lesson/lesson-flow";
import { percentWidth } from "@/lesson/navigation";
import { lessonDurationLabel, progressRatio, remainingLabel } from "@/playback/lesson-progress";
import { useLessonProgress } from "@/playback/LessonProgressProvider";
import { usePlayback } from "@/playback/PlaybackProvider";
import { darkColors } from "@/theme/colors";
import { useTheme } from "@/theme/tokens";
import { DAILY_LESSON_CAP } from "./daily-quota";
import { typeLabel } from "./lesson-of-the-day";
import type { TodayCardBackground } from "./today-card-background";
import { preparingLine, todayPlaybackLabel, type TodayHero as HeroState } from "./today-hero";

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
  openSkills: () => void;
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
  const theme = useTheme();
  switch (hero.kind) {
    case "pick": {
      const { pick } = hero;
      const welcome = pick.kind === "welcome";
      const label = hero.blocked ? "Daily limit reached"
        : starting ? "Starting…"
        : busy ? "Another lesson is preparing"
        : hero.retry ? "Try again"
        : welcome ? "Start my first lesson"
        : "Create lesson";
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
              palette={background}
              label={label}
              icon={label === "Create lesson" ? "+" : undefined}
              disabled={hero.blocked || starting || busy}
              onPress={actions.startPick}
              accessibilityLabel={`${label}: ${pick.title}`}
            />
          }
        >
          <CardHeader
            label={welcome ? "Your first lesson" : "Lesson of the day"}
            type={pick.type}
            level={welcome ? undefined : pick.level}
          />
          {welcome ? (
            <View style={styles.chips} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Chip label={languageName(nativeLanguage)} />
              <Text style={[styles.arrow, { color: theme.textMuted }]}>→</Text>
              <Chip label={languageName(targetLanguage)} color={theme.primaryTint} />
            </View>
          ) : null}
          <View style={styles.copy}>
            <CardTitle>{pick.title}</CardTitle>
            <Text style={[styles.body, { color: theme.textMuted }]} maxFontSizeMultiplier={1.5}>{pick.why}</Text>
          </View>
          {welcome ? (
            <View style={styles.points}>
              {WELCOME_POINTS.map((point) => (
                <View key={point} style={styles.point}>
                  <View style={[styles.pointDot, { backgroundColor: theme.primary }]} />
                  <Text style={[styles.pointText, { color: theme.text }]} maxFontSizeMultiplier={1.5}>{point}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Shell>
      );
    }
    case "review":
      return (
        <Shell background={background}
          hint={hero.hasCompletedLesson ? "Pick a topic or try a quick mix in Skills." : "Open Skills to see how practice works."}
          action={<PrimaryButton palette={background} label="Start review" icon="↻" onPress={actions.openSkills} />}>
          <CardHeader label="Review" />
          <View style={styles.copy}>
            <CardTitle>Practice what you learned</CardTitle>
            <Text style={[styles.body, { color: theme.textMuted }]} maxFontSizeMultiplier={1.5}>
              {hero.hasCompletedLesson
                ? "Recall words, grammar patterns, and phrases from your lessons."
                : "Once you finish a lesson, you can review its words and phrases in Skills."}
            </Text>
          </View>
        </Shell>
      );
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
              palette={background}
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
            <Text style={[styles.body, { color: theme.textMuted }]} maxFontSizeMultiplier={1.5}>{description}</Text>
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
              <PrimaryButton palette={background} label="Try again" disabled={starting || busy} onPress={() => actions.retry(hero.lesson.id)} />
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
          action={<PrimaryButton palette={background} label="Replay your last lesson" onPress={() => actions.play(hero.lastLesson.id)} accessibilityLabel={`Replay ${hero.lastLesson.title}`} />}
        >
          <CardHeader label="See you tomorrow" type={hero.lastLesson.type} tick />
          <View style={styles.copy}>
            <CardTitle>That’s all for new lessons today</CardTitle>
            <Text style={[styles.body, { color: theme.textMuted }]} maxFontSizeMultiplier={1.5}>A fresh lesson will be waiting tomorrow.</Text>
          </View>
        </Shell>
      );
  }
}

function Preparing({ hero, background }: { hero: Extract<HeroState, { kind: "preparing" }>; background: TodayCardBackground }) {
  const theme = useTheme();
  const steps = generationSteps(hero.status);
  return (
    <Shell background={background} hint="You can come back when the lesson is ready." busyLabel={`${lessonTypeName(hero.type)}. ${hero.title}, ${hero.progress}% prepared. ${preparingLine(hero.status)}.`}>
      <CardHeader label={hero.welcome ? "Preparing your first lesson" : hero.fromPick ? "Lesson of the day" : "Preparing your lesson"} side={`${hero.progress}% done`} type={hero.type} />
      <CardTitle>{hero.title}</CardTitle>
      <View style={[styles.track, { backgroundColor: theme.border }]}><View style={[styles.fill, { backgroundColor: theme.primary, width: percentWidth(Math.max(4, hero.progress)) }]} /></View>
      <View style={styles.steps} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {steps.map((step) => (
          <View key={step.label} style={styles.step}>
            <View style={[styles.stepMark, {
              borderColor: step.state === "todo" ? theme.border : theme.primary,
              backgroundColor: step.state === "done" ? theme.primaryFill : "transparent",
            }]}>
              {step.state === "done" ? <Text style={[styles.stepTick, { color: theme.onPrimary }]}>✓</Text> : null}
              {step.state === "active" ? <View style={[styles.stepDot, { backgroundColor: theme.primary }]} /> : null}
            </View>
            <Text style={[styles.stepText, { color: step.state === "active" ? theme.text : theme.textMuted }, step.state === "active" && styles.stepTextActive]} maxFontSizeMultiplier={1.5}>{step.label}</Text>
          </View>
        ))}
      </View>
    </Shell>
  );
}

function lessonTypeName(type: LessonType): string {
  return type === "phrase" ? "Phrase practice" : typeLabel[type];
}

function LessonCardCopy({ lesson, subtitle, background, hasArtwork }: {
  lesson: Lesson;
  subtitle?: string | undefined;
  background: TodayCardBackground;
  hasArtwork: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={styles.copyRow}>
      <View style={[styles.copy, styles.copyColumn]}>
        <CardTitle>{lesson.title}</CardTitle>
        {subtitle ? <Text style={[styles.body, { color: theme.textMuted }]} maxFontSizeMultiplier={1.5}>{subtitle}</Text> : null}
      </View>
      {hasArtwork ? (
        <View style={styles.artworkGroup} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <CardArt {...background} placement="artwork" />
          <View style={[styles.artworkFrame, { borderColor: mixColor(theme.border, background.accent, 0.45) }]}>
            <LessonArtwork lesson={lesson} size={100} radius={17} />
          </View>
        </View>
      ) : null}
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
  const theme = useTheme();
  const { progress } = useLessonProgress();
  const { lessonId, playbackState } = usePlayback();
  const done = hero.kind === "done";
  const hasArtwork = Boolean(hero.lesson.artworkPath || hero.lesson.artworkUrl);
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
      hasArtwork={hasArtwork}
      hint={hint}
      action={
        <PrimaryButton
          palette={background}
          label={label}
          icon="▶"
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
        <LessonCardCopy lesson={hero.lesson} subtitle={duration} background={background} hasArtwork={hasArtwork} />
      </View>
      <View style={[styles.track, { backgroundColor: theme.border }, ratio == null && styles.hiddenTrack]}>
        {ratio != null ? <View style={[styles.fill, { backgroundColor: theme.primary, width: percentWidth(Math.round(ratio * 100)) }]} /> : null}
      </View>
    </Shell>
  );
}

function mixColor(baseColor: string, tintColor: string, amount: number): string {
  const channels = [1, 3, 5].map((start) => {
    const base = Number.parseInt(baseColor.slice(start, start + 2), 16);
    const tint = Number.parseInt(tintColor.slice(start, start + 2), 16);
    return Math.round(base + (tint - base) * amount);
  });
  return `rgb(${channels.join(",")})`;
}

function bannerColors(page: string, { colors }: TodayCardBackground): readonly [string, string, string, string, string] {
  const strength = page === darkColors.background ? 0.72 : 1;
  return [
    page,
    mixColor(page, colors[0], 0.17 * strength),
    mixColor(page, colors[1], 0.26 * strength),
    mixColor(page, colors[2], 0.15 * strength),
    page,
  ];
}

/** Shown while today's lesson loads, at about the same height so the page does not jump. */
export function TodayHeroPlaceholder({ background }: { background: TodayCardBackground }) {
  const theme = useTheme();
  return (
    <LinearGradient colors={bannerColors(theme.background, background)} locations={background.stops} style={[styles.card, styles.placeholder]} accessibilityLabel="Loading today’s lesson">
      <View style={[styles.bar, { backgroundColor: theme.border, width: "42%" }]} />
      <View style={[styles.bar, styles.barTall, { backgroundColor: theme.border, width: "82%" }]} />
      <View style={[styles.bar, { backgroundColor: theme.border, width: "60%" }]} />
      <View style={[styles.bar, styles.barButton, { backgroundColor: theme.border }]} />
    </LinearGradient>
  );
}

/** Keep the abstract motif in the top-right artwork band. */
function CardArt({ art, accent, colors, placement = "banner" }: TodayCardBackground & { placement?: "banner" | "artwork" }) {
  const theme = useTheme();
  const line = accent;
  const highlight = colors[2];
  const artStyle = [styles.art, placement === "artwork" && styles.artBehindArtwork];
  if (art === "arches") {
    return (
      <View style={artStyle} pointerEvents="none">
        {[42, 64, 86, 108, 130].map((size) => (
          <View key={size} style={[styles.ring, {
            width: size, height: 134, borderTopLeftRadius: size / 2, borderTopRightRadius: size / 2,
            top: 72 - size / 2, right: 68 - size / 2, borderColor: accent, borderBottomWidth: 0,
          }]} />
        ))}
        <View style={[styles.disc, { width: 23, height: 23, borderRadius: 12, right: 58, top: 59, backgroundColor: highlight }]} />
      </View>
    );
  }
  if (art === "waves") {
    return (
      <View style={artStyle} pointerEvents="none">
        {[0, 1, 2, 3, 4].map((row) => (
          <View key={row} style={[styles.ring, {
            width: 191, height: 34, right: -15 + row * 5, top: 17 + row * 17,
            borderRadius: 38, borderTopColor: "transparent", borderRightColor: "transparent",
            borderBottomColor: row % 2 ? highlight : accent, borderLeftColor: row % 2 ? highlight : accent,
            transform: [{ rotate: "-23deg" }],
          }]} />
        ))}
      </View>
    );
  }
  if (art === "orbits") {
    return (
      <View style={artStyle} pointerEvents="none">
        {[-38, 12, 62].map((angle) => (
          <View key={angle} style={[styles.ring, {
            width: 150, height: 57, right: -2, top: 43, borderRadius: 40, borderColor: accent,
            transform: [{ rotate: `${angle}deg` }],
          }]} />
        ))}
        {[{ right: 62, top: 62, size: 15 }, { right: 132, top: 59, size: 9 }, { right: 19, top: 29, size: 11 }].map(({ right, top, size }) => (
          <View key={right} style={[styles.disc, { right, top, width: size, height: size, borderRadius: size / 2, backgroundColor: highlight }]} />
        ))}
      </View>
    );
  }
  if (art === "mosaic") {
    return (
      <View style={artStyle} pointerEvents="none">
        {Array.from({ length: 16 }, (_, tile) => {
          const column = tile % 4;
          const row = Math.floor(tile / 4);
          const size = tile % 3 === 0 ? 21 : 13;
          return <View key={tile} style={[styles.disc, {
            right: 13 + column * 27, top: 12 + row * 25, width: size, height: size,
            borderRadius: tile % 2 ? size / 2 : 4, backgroundColor: tile % 3 === 0 ? accent : highlight,
            opacity: 1 - row * 0.15,
          }]} />;
        })}
      </View>
    );
  }
  if (art === "lattice") {
    return (
      <View style={artStyle} pointerEvents="none">
        {Array.from({ length: 12 }, (_, tile) => (
          <View key={tile} style={[styles.ring, {
            right: 10 + (tile % 4) * 28, top: 9 + Math.floor(tile / 4) * 29,
            width: 24, height: 24, borderRadius: 6, borderColor: accent,
            backgroundColor: tile % 4 === 1 ? highlight : "transparent",
            transform: [{ rotate: "45deg" }],
          }]} />
        ))}
      </View>
    );
  }
  if (art === "petals") {
    return (
      <View style={artStyle} pointerEvents="none">
        {[0, 45, 90, 135].map((angle, index) => (
          <View key={angle} style={[styles.ring, {
            width: 128, height: 37, borderRadius: 23, right: 1, top: 46,
            borderColor: accent, backgroundColor: index % 2 ? "transparent" : highlight,
            transform: [{ rotate: `${angle}deg` }],
          }]} />
        ))}
      </View>
    );
  }
  if (art === "voices") {
    return (
      <View style={artStyle} pointerEvents="none">
        {[150, 210, 270].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: -size / 2 + 40, top: -size / 2 + 40, borderColor: line }]} />)}
        <View style={[styles.disc, { width: 64, height: 64, borderRadius: 32, right: 34, top: 18, backgroundColor: accent, opacity: 0.9 }]} />
        <View style={[styles.disc, { width: 44, height: 44, borderRadius: 22, right: 6, top: 44, backgroundColor: theme.mint, opacity: 0.75 }]} />
      </View>
    );
  }
  if (art === "blocks") {
    const blocks: [number, number, number][] = [[0, 0, 0.9], [1, 0, 0.35], [1, 1, 0.6], [2, 1, 0.25], [2, 2, 0.45]];
    return (
      <View style={artStyle} pointerEvents="none">
        {[180, 250].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: 40, right: -size / 2 + 30, top: -size / 2 + 30, borderColor: line, transform: [{ rotate: "12deg" }] }]} />)}
        {blocks.map(([x, y, opacity]) => (
          <View key={`${x}${y}`} style={[styles.disc, { width: 24, height: 24, borderRadius: 7, right: 18 + x * 29, top: 12 + y * 29, backgroundColor: x === 0 ? accent : theme.textMuted, opacity }]} />
        ))}
      </View>
    );
  }
  if (art === "ripples") {
    return (
      <View style={artStyle} pointerEvents="none">
        {[70, 130, 190, 250].map((size, index) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: -size / 2 + 36, top: -size / 2 + 36, borderColor: index === 0 ? accent : line, borderWidth: index === 0 ? 2 : 1.5 }]} />)}
        <View style={[styles.disc, { width: 14, height: 14, borderRadius: 7, right: 29, top: 29, backgroundColor: accent }]} />
      </View>
    );
  }
  return (
    <View style={artStyle} pointerEvents="none">
      {[0, 1].map((index) => <View key={index} style={[styles.hline, { right: 0, top: 80 + index * 10, width: 150 - index * 40, backgroundColor: line }]} />)}
      {[120, 170].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: 10 - (size - 90) / 2, top: 75 - size / 2, borderColor: line }]} />)}
      <View style={[styles.disc, { width: 90, height: 45, borderTopLeftRadius: 45, borderTopRightRadius: 45, right: 10, top: 30, backgroundColor: accent, opacity: 0.9 }]} />
    </View>
  );
}

function Shell({ background, hint, busyLabel, action, children, hasArtwork }: {
  background: TodayCardBackground;
  hint?: string;
  busyLabel?: string;
  hasArtwork?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const hintHeight = 2 * HINT_LINE_HEIGHT * Math.min(fontScale, HINT_FONT_SCALE_LIMIT);
  const busy = busyLabel !== undefined ? true : undefined;
  return (
    <View accessible={busy} accessibilityLabel={busyLabel} accessibilityHint={busy ? hint : undefined} accessibilityState={busy ? { busy } : undefined} accessibilityLiveRegion={busy ? "polite" : undefined} style={styles.press}>
      <LinearGradient colors={bannerColors(theme.background, background)} locations={background.stops} style={styles.card}>
        {hasArtwork ? null : <CardArt {...background} />}
        <View style={styles.heroContent}>{children}</View>
        <View style={styles.footer}>
          {action}
          <View style={{ minHeight: hintHeight }}>
            {hint ? <Text style={[styles.footnote, { color: theme.textMuted }]} maxFontSizeMultiplier={HINT_FONT_SCALE_LIMIT}>{hint}</Text> : null}
          </View>
        </View>
      </LinearGradient>
    </View>
  );
}

function CardTitle({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <Text style={[styles.title, { color: theme.text }]} maxFontSizeMultiplier={TITLE_FONT_SCALE_LIMIT} numberOfLines={TITLE_LINES} ellipsizeMode="tail" accessibilityLabel={children}>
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
      <Text style={[styles.eyebrow, { color: theme.primary }]} maxFontSizeMultiplier={1.4}>{tick ? "✓ " : ""}{label}</Text>
      {side ? <Text style={[styles.side, { color: theme.textMuted }]} maxFontSizeMultiplier={1.4}>{side}</Text> : null}
      {type ? (
        <View style={[styles.chips, styles.typeRow]}>
          <View style={styles.typeLabel}>
            <View style={[styles.typeDot, { backgroundColor: typeColor }]} />
            <Text style={[styles.typeText, { color: theme.text }]} maxFontSizeMultiplier={1.4}>{lessonTypeName(type)}</Text>
          </View>
          {level ? <Chip label={level} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Chip({ label, color }: { label: string; color?: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: color ?? theme.surfaceMuted }]}>
      <Text style={[styles.chipText, { color: color ? theme.primary : theme.text }]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </View>
  );
}

function PrimaryButton({ palette, label, icon, onPress, disabled, loading, playing, accessibilityLabel }: {
  palette: TodayCardBackground;
  label: string;
  icon?: string | undefined;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  playing?: boolean;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const inactive = Boolean(disabled || loading);
  const dark = theme.background === darkColors.background;
  const fillStrength = playing ? (dark ? 0.32 : 0.55) : (dark ? 0.22 : 0.38);
  const labelColor = mixColor(theme.text, palette.accent, dark ? 0.15 : 0.27);
  return (
    <PressableScale onPress={onPress} disabled={inactive} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      style={[styles.primary, {
        backgroundColor: mixColor(theme.surface, palette.colors[1], fillStrength),
        borderColor: mixColor(theme.border, palette.accent, playing ? 0.72 : 0.47),
      }, inactive && styles.primaryDisabled]}>
      {loading ? <ActivityIndicator color={labelColor} /> : playing ? (
        <View style={styles.playingIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[7, 13, 9].map((height) => (
            <View key={height} style={[styles.playingBar, { height, backgroundColor: labelColor }]} />
          ))}
        </View>
      ) : icon ? (
        <Text accessible={false} style={[styles.primaryIcon, { color: labelColor }]}>{icon}</Text>
      ) : null}
      <Text style={[styles.primaryText, { color: labelColor }]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </PressableScale>
  );
}

function QuietButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.quiet} hitSlop={8}>
      <Text style={[styles.quietText, { color: theme.primary }]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  press: { flexGrow: 1, zIndex: 2 },
  card: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 18, gap: 11, overflow: "hidden" },
  heroContent: { flexGrow: 1, justifyContent: "center", gap: 11 },
  art: { position: "absolute", top: "16%", right: 0, width: 198, height: 176, opacity: 0.34 },
  artBehindArtwork: { top: -25, right: -37, opacity: 0.38, transform: [{ scale: 0.85 }] },
  artworkGroup: { width: 116, minHeight: 118, alignItems: "flex-end", justifyContent: "center" },
  artworkFrame: { borderWidth: 1, borderRadius: 18, overflow: "hidden" },
  ring: { position: "absolute", borderWidth: 1.5 },
  disc: { position: "absolute" },
  hline: { position: "absolute", height: 1.5, borderRadius: 1 },
  topRow: { maxWidth: "79%", gap: 2 },
  eyebrow: { fontSize: 14, lineHeight: 18, fontWeight: "800" },
  side: { fontSize: 13, lineHeight: 16, fontWeight: "700" },
  chips: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  typeRow: { marginTop: 4 },
  typeLabel: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  typeDot: { width: 7, height: 7, borderRadius: 4 },
  typeText: { fontSize: 13, lineHeight: 18, fontWeight: "700", flexShrink: 1 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: 13, lineHeight: 17, fontWeight: "800" },
  arrow: { fontSize: 16, fontWeight: "800" },
  copy: { gap: 6 },
  copyRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  copyColumn: { flex: 1, minWidth: 0 },
  title: { fontSize: 28, lineHeight: TITLE_LINE_HEIGHT, fontWeight: "800", letterSpacing: -0.4, includeFontPadding: false },
  body: { fontSize: 16, lineHeight: 22 },
  points: { gap: 7 },
  point: { flexDirection: "row", alignItems: "center", gap: 10 },
  pointDot: { width: 7, height: 7, borderRadius: 4 },
  pointText: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  primary: { alignSelf: "center", maxWidth: "100%", minHeight: 44, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 14, paddingVertical: 6 },
  primaryDisabled: { opacity: 0.7 },
  primaryText: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  primaryIcon: { fontSize: 12, lineHeight: 18 },
  playingIcon: { width: 14, height: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  playingBar: { width: 2.5, borderRadius: 2 },
  quiet: { alignSelf: "center", paddingVertical: 4 },
  quietText: { fontSize: 15, lineHeight: 20, fontWeight: "700", textDecorationLine: "underline" },
  footer: { marginTop: "auto", marginBottom: 12, gap: 8 },
  footnote: { textAlign: "center", fontSize: 13, lineHeight: HINT_LINE_HEIGHT },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  hiddenTrack: { opacity: 0 },
  fill: { height: 6, borderRadius: 3 },
  steps: { gap: 6 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepMark: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 1.5 },
  stepTick: { fontSize: 12, lineHeight: 14, fontWeight: "900" },
  stepDot: { width: 8, height: 8, borderRadius: 4 },
  stepText: { fontSize: 16, lineHeight: 21 },
  stepTextActive: { fontWeight: "700" },
  placeholder: { minHeight: 340, justifyContent: "center", gap: 14 },
  bar: { height: 12, borderRadius: 6 },
  barTall: { height: 28, borderRadius: 8 },
  barButton: { height: 56, borderRadius: 18, marginTop: 8 },
});
