import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { languageById, type LanguageId, type LessonType } from "@resolingo/shared";
import { LessonArtwork } from "@/components/LessonArtwork";
import { PressableScale } from "@/components/PressableScale";
import { generationSteps } from "@/lesson/lesson-flow";
import { percentWidth } from "@/lesson/navigation";
import { progressRatio, remainingLabel } from "@/playback/lesson-progress";
import { useLessonProgress } from "@/playback/LessonProgressProvider";
import { useTheme } from "@/theme/tokens";
import { pickDateLabel, typeLabel } from "./lesson-of-the-day";
import { preparingLine, type TodayHero as HeroState } from "./today-hero";

const INK = "#08152F";
const WHITE = "#FFFFFF";
const SOFT = "rgba(255,255,255,0.8)";
const FAINT = "rgba(255,255,255,0.18)";
const MINT = "#66E0C2";

/** Every gradient starts from deep navy so the card sits well on both the light and the dark background. */
const GRADIENT = {
  conversation: ["#08152F", "#133A62", "#0B7A6B"],
  grammar: ["#08152F", "#1B2F63", "#3E4FA8"],
  welcome: ["#0B7A6B", "#0B4F5C", "#08152F"],
  calm: ["#08152F", "#0F2A4A", "#0B5C55"],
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
  startFresh: (type: Exclude<LessonType, "phrase">) => void;
  play: (lessonId: string) => void;
  retry: () => void;
  dismiss: () => void;
  chooseAnother: () => void;
};

/**
 * The single card at the top of Today. It always shows one clear next step:
 * start today's lesson, watch it being prepared, play it, or come back tomorrow.
 */
export function TodayHero({ hero, nativeLanguage, targetLanguage, starting, actions }: {
  hero: Exclude<HeroState, { kind: "loading" }>;
  nativeLanguage: LanguageId;
  targetLanguage: LanguageId;
  starting: boolean;
  actions: HeroActions;
}) {
  switch (hero.kind) {
    case "pick": {
      const { pick } = hero;
      const welcome = pick.kind === "welcome";
      return (
        <Shell colors={welcome ? GRADIENT.welcome : GRADIENT[pick.type]} accent={welcome ? MINT : undefined} art={pick.type}>
          <Eyebrow label={welcome ? "Your first lesson" : "Today’s lesson"} side={welcome ? undefined : pickDateLabel(pick.date)} />
          {welcome ? (
            <View style={styles.chips} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Chip label={languageName(nativeLanguage)} ghost />
              <Text style={styles.arrow}>→</Text>
              <Chip label={languageName(targetLanguage)} color={MINT} />
            </View>
          ) : (
            <View style={styles.chips}>
              <Chip label={typeLabel[pick.type]} type={pick.type} />
              <Chip label={pick.level} ghost />
            </View>
          )}
          <View style={styles.copy}>
            <Text style={styles.title} maxFontSizeMultiplier={1.4} numberOfLines={3}>{pick.title}</Text>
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
          <PrimaryButton
            label={hero.retry ? "Try again" : starting ? "Starting…" : welcome ? "Start my first lesson" : "Start lesson"}
            disabled={starting}
            onPress={actions.startPick}
            accessibilityLabel={`${hero.retry ? "Try again" : "Start lesson"}: ${pick.title}`}
          />
          <Text style={styles.footnote} maxFontSizeMultiplier={1.5}>
            {hero.retry ? "The last try didn’t finish. It didn’t use one of today’s lessons." : "We’ll prepare it for you in about a minute. Then you listen and answer out loud for 5 to 8 minutes."}
          </Text>
        </Shell>
      );
    }
    case "fresh":
      return (
        <Shell colors={GRADIENT.conversation} art="conversation">
          <Eyebrow label="Today’s lesson" />
          <View style={styles.copy}>
            <Text style={styles.title} maxFontSizeMultiplier={1.4}>A fresh everyday conversation</Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.5}>Two people talk through a real situation at your level.</Text>
          </View>
          <PrimaryButton label={starting ? "Starting…" : "Start lesson"} disabled={starting} onPress={() => actions.startFresh("conversation")} />
          <Text style={styles.footnote} maxFontSizeMultiplier={1.5}>We’ll prepare it for you in about a minute. Then you listen and answer out loud for 5 to 8 minutes.</Text>
        </Shell>
      );
    case "preparing":
      return <Preparing hero={hero} />;
    case "failed":
      return (
        <Shell colors={GRADIENT.calm} art="preparing">
          <Eyebrow label="Lesson didn’t finish" />
          <View style={styles.copy}>
            <Text style={styles.title} maxFontSizeMultiplier={1.4}>Something went wrong while making your lesson</Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.5}>It didn’t use one of today’s lessons. Try again and we’ll start it over.</Text>
          </View>
          <PrimaryButton label="Try again" onPress={actions.retry} />
          <QuietButton label="Not now" onPress={actions.dismiss} />
        </Shell>
      );
    case "ready":
      return <Ready hero={hero} onPlay={() => actions.play(hero.lesson.id)} />;
    case "done":
      return (
        <Shell colors={GRADIENT.calm} art="rest">
          <Eyebrow label="Done for today" tick />
          <View style={styles.copyRow}>
            <View style={[styles.copy, styles.flex]}>
              <Text style={styles.title} maxFontSizeMultiplier={1.4}>Nice work. Today’s lesson is done.</Text>
              <Text style={styles.body} maxFontSizeMultiplier={1.5} numberOfLines={2}>{hero.lesson.title}</Text>
            </View>
            {hero.lesson.artworkPath ? <LessonArtwork lesson={hero.lesson} size={72} radius={16} /> : null}
          </View>
          <PrimaryButton label="Start another lesson" onPress={actions.chooseAnother} />
          <QuietButton label="Play it again" onPress={() => actions.play(hero.lesson.id)} />
        </Shell>
      );
    case "capped":
      return (
        <Shell colors={GRADIENT.calm} art="rest">
          <Eyebrow label="See you tomorrow" tick />
          <View style={styles.copy}>
            <Text style={styles.title} maxFontSizeMultiplier={1.4}>That’s all for new lessons today</Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.5}>A fresh lesson will be waiting tomorrow. Replaying is a great way to lock in what you learned.</Text>
          </View>
          {hero.lastLesson ? <PrimaryButton label="Replay your last lesson" onPress={() => hero.lastLesson && actions.play(hero.lastLesson.id)} accessibilityLabel={`Replay ${hero.lastLesson.title}`} /> : null}
        </Shell>
      );
  }
}

function Preparing({ hero }: { hero: Extract<HeroState, { kind: "preparing" }> }) {
  const steps = generationSteps(hero.status);
  return (
    <View accessible accessibilityLabel={`Preparing your lesson, ${hero.progress}%. ${preparingLine(hero.status)}. It will start playing when it’s ready.`} accessibilityState={{ busy: true }} accessibilityLiveRegion="polite" style={styles.press}>
      <LinearGradient colors={hero.welcome ? GRADIENT.welcome : GRADIENT.calm} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <CardArt kind="preparing" accent={MINT} />
        <Eyebrow label={hero.welcome ? "Preparing your first lesson" : "Preparing your lesson"} side={`${hero.progress}% done`} />
        <Text style={styles.title} maxFontSizeMultiplier={1.4} numberOfLines={3}>{hero.title}</Text>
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
        <View style={styles.note}>
          <Text style={styles.noteText} maxFontSizeMultiplier={1.5}>Usually about a minute. It starts playing as soon as it’s ready. If you leave, it will be waiting right here.</Text>
        </View>
      </LinearGradient>
    </View>
  );
}

function Ready({ hero, onPlay }: { hero: Extract<HeroState, { kind: "ready" }>; onPlay: () => void }) {
  const { progress } = useLessonProgress();
  const saved = progress[hero.lesson.id];
  const resumable = progressRatio(saved) != null ? saved : undefined;
  const type = hero.lesson.type === "grammar" ? "grammar" : "conversation";
  return (
    <Shell colors={GRADIENT[type]} art={type}>
      <Eyebrow label={resumable ? "Pick up where you stopped" : "Ready to play"} />
      <View style={styles.copyRow}>
        <View style={[styles.copy, styles.flex]}>
          <Text style={styles.title} maxFontSizeMultiplier={1.4} numberOfLines={3}>{hero.lesson.title}</Text>
          <Text style={styles.body} maxFontSizeMultiplier={1.5}>{resumable ? remainingLabel(resumable) : `${typeLabel[type]} lesson, about 6 minutes`}</Text>
        </View>
        {hero.lesson.artworkPath ? <LessonArtwork lesson={hero.lesson} size={84} radius={18} /> : null}
      </View>
      {resumable ? <View style={styles.track}><View style={[styles.fill, { width: percentWidth(Math.round((progressRatio(resumable) ?? 0) * 100)) }]} /></View> : null}
      <PrimaryButton label={resumable ? "Resume lesson" : "Play lesson"} icon="▶" onPress={onPlay} accessibilityLabel={`${resumable ? "Resume" : "Play"} ${hero.lesson.title}`} />
      {resumable ? null : <Text style={styles.footnote} maxFontSizeMultiplier={1.5}>Put your headphones in. At each pause, say the answer out loud.</Text>}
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

type ArtKind = "conversation" | "grammar" | "preparing" | "rest";

/**
 * Quiet line artwork behind the card, drawn with plain views so it needs no
 * images or native modules. Each state has its own motif, kept to the top right
 * so the text stays easy to read:
 * conversation is two overlapping voices with sound rings, grammar is stacked
 * building blocks, preparing is ripples, and a finished day is a rising sun.
 */
function CardArt({ kind, accent }: { kind: ArtKind; accent: string }) {
  const line = "rgba(255,255,255,0.14)";
  if (kind === "conversation") {
    return (
      <View style={styles.art} pointerEvents="none">
        {[150, 210, 270].map((size) => <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2, right: -size / 2 + 40, top: -size / 2 + 40, borderColor: line }]} />)}
        <View style={[styles.disc, { width: 64, height: 64, borderRadius: 32, right: 34, top: 18, backgroundColor: accent, opacity: 0.9 }]} />
        <View style={[styles.disc, { width: 44, height: 44, borderRadius: 22, right: 6, top: 44, backgroundColor: MINT, opacity: 0.75 }]} />
      </View>
    );
  }
  if (kind === "grammar") {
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
  if (kind === "preparing") {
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

function Shell({ colors, art, accent, children }: { colors: readonly [string, string, ...string[]]; art: ArtKind; accent?: string | undefined; children: React.ReactNode }) {
  const theme = useTheme();
  const tone = accent ?? (art === "grammar" ? theme.mint : art === "conversation" ? theme.amber : art === "rest" ? theme.amber : MINT);
  return (
    <View style={styles.press}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <CardArt kind={art} accent={tone} />
        {children}
      </LinearGradient>
    </View>
  );
}

/** The label sits in the artwork band at the top left, so the motif on the right never covers text. */
function Eyebrow({ label, side, tick }: { label: string; side?: string | undefined; tick?: boolean }) {
  return (
    <View style={styles.topRow}>
      <Text style={styles.eyebrow} maxFontSizeMultiplier={1.4}>{tick ? "✓ " : ""}{label}</Text>
      {side ? <Text style={styles.side} maxFontSizeMultiplier={1.4}>{side}</Text> : null}
    </View>
  );
}

function Chip({ label, type, color, ghost }: { label: string; type?: "conversation" | "grammar"; color?: string; ghost?: boolean }) {
  const theme = useTheme();
  const background = ghost ? FAINT : color ?? (type === "grammar" ? theme.mint : theme.amber);
  return (
    <View style={[styles.chip, { backgroundColor: background }]}>
      <Text style={[styles.chipText, { color: ghost ? WHITE : INK }]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </View>
  );
}

function PrimaryButton({ label, icon, onPress, disabled, accessibilityLabel }: { label: string; icon?: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ disabled: Boolean(disabled) }} style={[styles.primary, disabled ? styles.primaryDisabled : null]}>
      {icon ? <Text style={styles.primaryIcon}>{icon}</Text> : null}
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
  press: { borderRadius: 28, zIndex: 2 },
  card: { borderRadius: 28, padding: 22, gap: 16, overflow: "hidden" },
  art: { position: "absolute", top: 0, right: 0, width: 220, height: 200 },
  ring: { position: "absolute", borderWidth: 1.5 },
  disc: { position: "absolute" },
  hline: { position: "absolute", height: 1.5, borderRadius: 1 },
  flex: { flex: 1 },
  topRow: { minHeight: 58, maxWidth: "60%", gap: 2 },
  eyebrow: { color: MINT, fontSize: 14, lineHeight: 18, fontWeight: "800" },
  side: { color: SOFT, fontSize: 13, lineHeight: 16, fontWeight: "700" },
  chips: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: 13, lineHeight: 17, fontWeight: "800" },
  arrow: { color: SOFT, fontSize: 16, fontWeight: "800" },
  copy: { gap: 6 },
  copyRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  title: { color: WHITE, fontSize: 28, lineHeight: 33, fontWeight: "800", letterSpacing: -0.4 },
  body: { color: SOFT, fontSize: 16, lineHeight: 22 },
  points: { gap: 7 },
  point: { flexDirection: "row", alignItems: "center", gap: 10 },
  pointDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: MINT },
  pointText: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  primary: { minHeight: 56, borderRadius: 18, backgroundColor: WHITE, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 20 },
  primaryDisabled: { opacity: 0.7 },
  primaryText: { color: INK, fontSize: 17, lineHeight: 22, fontWeight: "800" },
  primaryIcon: { color: INK, fontSize: 14, lineHeight: 22 },
  quiet: { alignSelf: "center", paddingVertical: 4, marginTop: -6 },
  quietText: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: "700", textDecorationLine: "underline" },
  footnote: { color: SOFT, fontSize: 13, lineHeight: 18, marginTop: -4 },
  track: { height: 6, borderRadius: 3, backgroundColor: FAINT, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: MINT },
  steps: { gap: 10 },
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
  note: { borderRadius: 14, backgroundColor: "rgba(255,255,255,0.1)", padding: 12 },
  placeholder: { minHeight: 280, justifyContent: "center", gap: 14 },
  bar: { height: 12, borderRadius: 6 },
  barTall: { height: 28, borderRadius: 8 },
  barButton: { height: 56, borderRadius: 18, marginTop: 8 },
  noteText: { color: WHITE, fontSize: 14, lineHeight: 20 },
});
