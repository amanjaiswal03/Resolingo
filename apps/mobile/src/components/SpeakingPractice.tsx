import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { answerModels, type AnswerPlan, type PracticePrompt } from "@/lesson/answer-windows";
import { newlyGraded, turnHeadline } from "@/lesson/lesson-flow";
import { phraseMatch, wordMatches, type PhraseMatch, type VoiceResult } from "@/lesson/phrase-match";
import { useSpeakAlong } from "@/lesson/use-speak-along";
import { useTheme } from "@/theme/tokens";
import { Card } from "./Card";
import { Body, Heading, Title } from "./Typography";

type PracticeRow = PracticePrompt & PhraseMatch;
const feedback = {
  retry: { label: "Try again", color: "coral", order: 0, tip: "Listen to the model slowly, then say it in short pieces." },
  close: { label: "Close match", color: "amber", order: 1, tip: "Compare the two lines and try the full phrase once more." },
  unclear: { label: "Couldn’t check", color: "surfaceMuted", order: 2, tip: "Try saying the phrase again somewhere quieter." },
  skipped: { label: "Skipped", color: "surfaceMuted", order: 3, tip: "" },
  matched: { label: "Matched", color: "successFill", order: 4, tip: "" },
  checking: { label: "Checking…", color: "surfaceMuted", order: 5, tip: "" },
} as const;

type Props = {
  plan: AnswerPlan;
  state: "off" | "starting" | "on";
  available: boolean;
  recording: boolean;
  results: Record<string, VoiceResult>;
  onToggle: () => void;
  /** Turns checking on without the explainer alert. */
  onEnable: () => void;
  /** Opens the recap each time this number changes, for the end-of-lesson card. */
  recapToken?: number;
  onPauseLesson: () => void;
  onPlayInLesson: (segmentId: string) => void;
  onRetry: (segmentId: string, onReady: () => void) => void;
};

export function SpeakingPractice({ plan, state, available, recording, results, onToggle, onEnable, recapToken = 0, onPauseLesson, onPlayInLesson, onRetry }: Props) {
  const theme = useTheme();
  const [showRecap, setShowRecap] = useState(false);
  const speakAlong = useSpeakAlong();
  const autoArmed = useRef(false);
  const seenRecap = useRef(recapToken);
  useEffect(() => {
    if (recapToken === seenRecap.current) return;
    seenRecap.current = recapToken;
    setShowRecap(true);
  }, [recapToken]);
  // Someone who chose to speak along gets the microphone ready as each lesson opens.
  useEffect(() => {
    if (autoArmed.current || !available || state !== "off" || speakAlong.choice !== "on") return;
    autoArmed.current = true;
    onEnable();
  }, [available, onEnable, speakAlong.choice, state]);
  const rows = useMemo(() => plan.windows.flatMap((prompt) => {
    const result = results[prompt.id];
    return result ? [{ ...prompt, ...phraseMatch(answerModels(prompt), result, plan.language) }] : [];
  }).sort((left, right) => feedback[left.level].order - feedback[right.level].order), [plan, results]);
  const enabled = state === "on";
  const starting = state === "starting";
  const close = () => setShowRecap(false);
  const toggle = () => {
    if (enabled) {
      speakAlong.remember("off");
      onToggle();
      return;
    }
    speakAlong.remember("on");
    onEnable();
  };
  const askFirst = available && state === "off" && speakAlong.loaded && speakAlong.choice === null && Object.keys(results).length === 0;

  if (askFirst) {
    return (
      <View style={[styles.askCard, { backgroundColor: theme.primaryTint }]}>
        <View style={styles.askHeader}>
          <LineMic color={theme.primary} />
          <View style={styles.askCopy}>
            <Body style={styles.controlLabel}>Speak along in this lesson?</Body>
            <Body muted style={styles.small}>After each tone, say the line out loud. We’ll tell you how close you were. Speech stays on this iPhone.</Body>
          </View>
        </View>
        <View style={styles.askActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Turns on the microphone for speaking turns"
            onPress={() => { speakAlong.remember("on"); onEnable(); }}
            style={({ pressed }) => [styles.askPrimary, { backgroundColor: pressed ? theme.primaryPressed : theme.primaryFill }]}
          >
            <Body style={[styles.controlLabel, { color: theme.onPrimary }]}>Turn on mic</Body>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityHint="Keeps listening without the microphone" onPress={() => speakAlong.remember("off")} style={styles.askSecondary}>
            <Body style={[styles.controlLabel, { color: theme.primary }]}>Just listen</Body>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.practiceBar, { backgroundColor: theme.surfaceMuted }]}>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Speak along"
        accessibilityState={{ checked: enabled, disabled: starting || !available, busy: starting }}
        disabled={starting || !available}
        onPress={toggle}
        style={styles.practiceToggle}
      >
        <LineMic color={recording ? theme.coral : enabled ? theme.primary : theme.textMuted} />
        <View style={styles.practiceText}>
          <Body style={styles.controlLabel}>Speak along</Body>
          <Body muted style={styles.small}>
            {recording ? "Listening now" : enabled ? "On · Speak at the tone" : starting ? "Setting up speech…" : "Off · Tap to get feedback on your speaking"}
          </Body>
        </View>
      </Pressable>
      {rows.length ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Review ${rows.length} speaking prompts`} onPress={() => setShowRecap(true)} style={styles.reviewButton}>
          <Body style={[styles.controlLabel, { color: theme.primary }]}>Review</Body>
        </Pressable>
      ) : null}
      <Modal visible={showRecap} animationType="slide" presentationStyle="pageSheet" backdropColor={theme.background} onRequestClose={close}>
        {/* Modal keeps its children mounted until the iOS dismissal animation ends. */}
        <SpeakingRecap
          rows={rows}
          onClose={close}
          onPauseLesson={onPauseLesson}
          onPlayInLesson={(id) => { close(); onPlayInLesson(id); }}
          onRetry={available && !starting ? onRetry : undefined}
        />
      </Modal>
    </View>
  );
}

function SpeakingRecap({ rows, onClose, onPauseLesson, onPlayInLesson, onRetry }: {
  rows: PracticeRow[];
  onClose: () => void;
  onPauseLesson: () => void;
  onPlayInLesson: (id: string) => void;
  onRetry: Props["onRetry"] | undefined;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const preview = useAudioPlayer(null, { keepAudioSessionActive: true });
  const status = useAudioPlayerStatus(preview);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const matched = rows.filter((row) => row.level === "matched").length;
  const toPractice = rows.filter((row) => row.level === "close" || row.level === "retry").length;
  const skipped = rows.filter((row) => row.level === "skipped").length;
  const unclear = rows.filter((row) => row.level === "unclear").length;
  const stats = [
    { label: "Matched", count: matched },
    { label: "To practice", count: toPractice },
    { label: "Unclear", count: unclear },
    { label: "Skipped", count: skipped },
  ];

  const listen = (row: PracticeRow) => {
    if (!row.modelAudioUrl) {
      preview.pause();
      onPlayInLesson(row.answerId);
      return;
    }
    if (status.playing && previewId === row.id) {
      preview.pause();
      return;
    }
    onPauseLesson();
    setPreviewId(row.id);
    preview.replace({ uri: row.modelAudioUrl });
    preview.setPlaybackRate(0.8);
    preview.play();
  };
  const close = () => {
    preview.pause();
    onClose();
  };

  return (
    <View style={[styles.sheet, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Title accessibilityRole="header" style={styles.sheetTitle}>Speaking recap</Title>
        <Pressable accessibilityRole="button" onPress={close} style={styles.done}>
          <Body style={[styles.controlLabel, { color: theme.primary }]}>Done</Body>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[styles.recapContent, { paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={[styles.summary, { borderColor: theme.border, backgroundColor: theme.surface }]}>
          {stats.map(({ label, count }, index) => (
            <View key={label} style={[styles.stat, index > 0 && styles.statDivider, { borderColor: theme.border }]}>
              <Heading>{count}</Heading>
              <Body muted style={styles.small}>{label}</Body>
            </View>
          ))}
        </View>
        <Body muted style={styles.explainer}>Phrase match compares the words we heard with the lesson example. Use the audio to practice how they sound.</Body>
        {rows.map((row) => {
          const info = feedback[row.level];
          const previewing = status.playing && previewId === row.id;
          return (
            <Card key={row.id} style={styles.resultCard}>
              <View style={[styles.badge, { backgroundColor: theme[info.color] }]}>
                <Body style={[styles.badgeLabel, { color: info.color === "surfaceMuted" ? theme.text : theme.navy }]}>{info.label}</Body>
              </View>
              <View>
                <Heading style={styles.model}>{row.expected}</Heading>
                {row.translation ? <Body muted style={styles.explainer}>{row.translation}</Body> : null}
              </View>
              {row.heard && row.level !== "matched" && row.level !== "checking" && row.level !== "skipped" ? (
                <View style={[styles.heard, { backgroundColor: theme.surfaceMuted }]}>
                  <Body muted style={styles.small}>We heard</Body>
                  <Body style={styles.recognized}>{row.heard}</Body>
                  {row.detail ? <Body muted style={styles.small}>{row.detail}</Body> : null}
                </View>
              ) : null}
              {info.tip ? <Body muted style={styles.explainer}>{info.tip}</Body> : null}
              <View style={styles.actions}>
                <Pressable accessibilityRole="button" onPress={() => listen(row)} style={[styles.listen, { borderColor: theme.border }]}>
                  <Body style={[styles.controlLabel, { color: theme.primary }]}>
                    {previewing ? "Pause example" : row.modelAudioUrl ? "Listen slowly" : "Hear it in the lesson"}
                  </Body>
                </Pressable>
                {onRetry && row.level !== "matched" && row.level !== "checking" ? (
                  <Pressable accessibilityRole="button" onPress={() => { preview.pause(); onRetry(row.id, onClose); }} style={[styles.listen, { borderColor: theme.border }]}>
                    <Body style={styles.controlLabel}>Retry aloud</Body>
                  </Pressable>
                ) : null}
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** A thin outline microphone, drawn from views so no icon font or native module is needed. */
function LineMic({ color }: { color: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.lineMic}>
      <View style={{ width: 9, height: 13, borderRadius: 4.5, borderWidth: 1.5, borderColor: color }} />
      <View style={{ width: 15, height: 7, marginTop: -5, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, borderWidth: 1.5, borderTopWidth: 0, borderColor: color }} />
      <View style={{ width: 1.5, height: 3, backgroundColor: color }} />
    </View>
  );
}

/** How long the verdict stays on screen after the learner speaks. */
const VERDICT_MS = 4_000;

/**
 * The prompt the learner is answering right now, or the one that was just graded.
 * Drives the "Your turn" card so feedback shows the moment they finish speaking.
 */
export function useCurrentTurn(plan: AnswerPlan | null, recordingId: string | null, results: Record<string, VoiceResult>) {
  const previous = useRef(results);
  const [graded, setGraded] = useState<string | null>(null);
  useEffect(() => {
    const id = newlyGraded(previous.current, results);
    previous.current = results;
    if (!id) return;
    setGraded(id);
    const timer = setTimeout(() => setGraded((current) => current === id ? null : current), VERDICT_MS);
    return () => clearTimeout(timer);
  }, [results]);
  if (!plan) return null;
  const listeningTo = recordingId ? plan.windows.find((prompt) => prompt.id === recordingId) : undefined;
  if (listeningTo) return { prompt: listeningTo, phase: "listening" as const };
  const result = graded ? results[graded] : undefined;
  const prompt = graded ? plan.windows.find((window) => window.id === graded) : undefined;
  if (!prompt || !result) return null;
  return { prompt, phase: "graded" as const, match: phraseMatch(answerModels(prompt), result, plan.language) };
}

export type CurrentTurn = NonNullable<ReturnType<typeof useCurrentTurn>>;

/**
 * A large card for the speaking moment: what to say while the mic listens,
 * then how close the learner was, with each model word marked heard or missed.
 * The target line is hidden while listening so the cue still tests recall.
 */
export function YourTurnCard({ turn, language, partial, onSkip }: { turn: CurrentTurn; language: AnswerPlan["language"]; partial?: string | undefined; onSkip?: (() => void) | undefined }) {
  const theme = useTheme();
  if (turn.phase === "listening") {
    return (
      <View accessibilityLiveRegion="polite" style={[styles.turnCard, { backgroundColor: theme.primaryTint, borderColor: theme.brand }]}>
        <View style={styles.turnHeader}>
          <View style={[styles.liveDot, { backgroundColor: theme.coral }]} />
          <Body style={[styles.turnEyebrow, { color: theme.primary }]}>YOUR TURN · SPEAK NOW</Body>
          {onSkip ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Skip this answer" onPress={onSkip} hitSlop={8} style={styles.turnSkip}>
              <Body style={[styles.controlLabel, { color: theme.primary }]}>Skip</Body>
            </Pressable>
          ) : null}
        </View>
        <Heading style={styles.turnPrompt}>{turn.prompt.translation ? `Say “${turn.prompt.translation}”` : "Say the line you just heard"}</Heading>
        <Body muted numberOfLines={2} style={styles.small}>{partial ? partial : "Listening…"}</Body>
      </View>
    );
  }
  const { level, heard } = turn.match;
  // Show the wording the learner was closest to, which can be an accepted alternative.
  const model = turn.match.model ?? turn.prompt.expected;
  const tone = level === "matched" ? theme.successFill : level === "close" ? theme.amber : level === "retry" ? theme.coral : theme.surfaceMuted;
  const words = heard && level !== "matched" ? wordMatches(model, heard, language) : null;
  return (
    <View accessibilityLiveRegion="polite" style={[styles.turnCard, { backgroundColor: theme.surface, borderColor: tone }]}>
      <View style={[styles.badge, { backgroundColor: tone }]}>
        <Body style={[styles.badgeLabel, { color: tone === theme.surfaceMuted ? theme.text : theme.navy }]}>{turnHeadline(level)}</Body>
      </View>
      <Body style={styles.turnModel}>
        {words
          ? words.map((word, index) => (
            <Fragment key={index}>
              {index ? " " : ""}
              <Body style={[styles.turnModel, word.matched ? null : { color: theme.danger, textDecorationLine: "underline" }]}>{word.text}</Body>
            </Fragment>
          ))
          : model}
      </Body>
      {heard && level !== "matched" ? <Body muted style={styles.small}>We heard “{heard}”</Body> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  askCard: { borderRadius: 18, padding: 14, gap: 12 },
  askHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  askCopy: { flex: 1, gap: 2 },
  askActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  askPrimary: { minHeight: 44, borderRadius: 14, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  askSecondary: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  turnCard: { borderRadius: 18, borderWidth: 2, padding: 14, gap: 6 },
  turnHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  liveDot: { width: 10, height: 10, borderRadius: 5 },
  turnEyebrow: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "800", letterSpacing: 0.6 },
  turnSkip: { minHeight: 32, justifyContent: "center" },
  turnPrompt: { fontSize: 19, lineHeight: 25 },
  turnModel: { fontSize: 19, lineHeight: 26, fontWeight: "700" },
  practiceBar: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", borderRadius: 15, paddingHorizontal: 12, columnGap: 8 },
  practiceToggle: { flex: 1, minHeight: 53, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  practiceText: { flex: 1 },
  lineMic: { width: 20, height: 22, alignItems: "center" },
  small: { fontSize: 12, lineHeight: 17 },
  controlLabel: { fontSize: 14, lineHeight: 21, fontWeight: "700" },
  reviewButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  sheet: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 22, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { flex: 1, fontSize: 27, lineHeight: 34 },
  done: { minHeight: 44, justifyContent: "center", paddingLeft: 16 },
  recapContent: { padding: 20, gap: 14 },
  summary: { flexDirection: "row", alignItems: "stretch", paddingVertical: 13, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20 },
  stat: { flex: 1, alignItems: "center", paddingHorizontal: 5 },
  statDivider: { borderLeftWidth: StyleSheet.hairlineWidth },
  explainer: { fontSize: 14, lineHeight: 21 },
  resultCard: { gap: 11 },
  badge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  badgeLabel: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  model: { fontSize: 20, lineHeight: 26 },
  heard: { padding: 11, borderRadius: 12, gap: 2 },
  recognized: { fontSize: 15, lineHeight: 21 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  listen: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
});
