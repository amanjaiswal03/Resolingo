import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { lessonDisplayText, type Lesson, type LessonSegment, type SpeakerNames } from "@resolingo/shared";
import { MicGlyph } from "@/components/MicGlyph";
import { Body } from "@/components/Typography";
import { transcriptSpeakerLabel } from "@/lesson/lesson-flow";
import { useTheme } from "@/theme/tokens";

export function LessonSpeaker({ speaker, names }: { speaker: LessonSegment["speaker"]; names: SpeakerNames }) {
  const theme = useTheme();
  const color = speaker === "speakerA" ? theme.coral : speaker === "speakerB" ? theme.amber : theme.brand;
  return (
    <View style={styles.speakerRow}>
      <View accessibilityElementsHidden style={[styles.speakerDot, { backgroundColor: color }]} />
      <Body muted style={styles.speakerName}>{transcriptSpeakerLabel(speaker, names)}</Body>
    </View>
  );
}

export function LessonTranscript({ lesson, activeSegmentId, followPlayback, onJump }: {
  lesson: Lesson;
  activeSegmentId: string | null;
  followPlayback: boolean;
  onJump: (id: string) => void;
}) {
  const theme = useTheme();
  const transcriptRef = useRef<ScrollView>(null);
  const frames = useRef<Record<string, { y: number; height: number }>>({});
  const scrollY = useRef(0);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);
  const scrollFrame = useRef<number | null>(null);
  const programmatic = useRef(false);
  const following = useRef(true);
  const [showCurrentLine, setShowCurrentLine] = useState(false);
  const frameOf = useCallback((id: string | null) => id ? frames.current[id] : undefined, []);
  const visible = useCallback((frame: { y: number; height: number } | undefined) => {
    const viewHeight = viewportHeight.current;
    if (!frame || viewHeight <= 0) return false;
    const top = scrollY.current;
    return frame.y + frame.height > top + 12 && frame.y < top + viewHeight - 12;
  }, []);
  const syncJump = useCallback(() => {
    const frame = frameOf(activeSegmentId);
    const viewHeight = viewportHeight.current;
    setShowCurrentLine(Boolean(frame && viewHeight > 0 && !visible(frame)));
  }, [activeSegmentId, frameOf, visible]);
  const glideTo = useCallback((target: number) => {
    const start = scrollY.current;
    const end = Math.max(0, Math.min(target, contentHeight.current - viewportHeight.current));
    const change = end - start;
    if (Math.abs(change) < 2) return;
    if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current);
    programmatic.current = true;
    const duration = Math.min(560, Math.max(260, Math.abs(change) * 0.38));
    const startedAt = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - startedAt) / duration);
      const eased = 1 - (1 - t) ** 3;
      scrollY.current = start + change * eased;
      transcriptRef.current?.scrollTo({ y: scrollY.current, animated: false });
      if (t < 1) scrollFrame.current = requestAnimationFrame(tick);
      else {
        scrollFrame.current = null;
        programmatic.current = false;
        syncJump();
      }
    };
    scrollFrame.current = requestAnimationFrame(tick);
  }, [syncJump]);
  const revealActive = useCallback(() => {
    if (!followPlayback) return;
    const frame = frameOf(activeSegmentId);
    const viewHeight = viewportHeight.current;
    if (!frame || viewHeight <= 0 || visible(frame)) return;
    const padding = 24;
    glideTo(frame.y - padding);
  }, [activeSegmentId, followPlayback, frameOf, glideTo, visible]);
  const scrollToActive = () => {
    const frame = frameOf(activeSegmentId);
    if (!frame) return;
    following.current = true;
    glideTo(frame.y - 24);
  };
  useEffect(() => {
    if (!followPlayback) {
      if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current);
      scrollFrame.current = null;
      programmatic.current = false;
      return;
    }
    if (!following.current) {
      syncJump();
      return;
    }
    revealActive();
  }, [activeSegmentId, followPlayback, revealActive, syncJump]);
  useEffect(() => () => {
    if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current);
  }, []);
  return (
    <View style={styles.transcript}>
      <View style={styles.readerHeader}>
        <Body numberOfLines={2} style={styles.readerTitle}>{lesson.title}</Body>
        <Body muted style={styles.hint}>Tap any line to play from there.</Body>
      </View>
      <ScrollView
        ref={transcriptRef}
        contentContainerStyle={styles.transcriptContent}
        scrollEventThrottle={32}
        onContentSizeChange={(_, height) => {
          contentHeight.current = height;
          if (following.current) revealActive();
        }}
        onScrollBeginDrag={() => {
          if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current);
          scrollFrame.current = null;
          programmatic.current = false;
        }}
        onLayout={(event) => { viewportHeight.current = event.nativeEvent.layout.height; if (following.current) revealActive(); else syncJump(); }}
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y;
          viewportHeight.current = event.nativeEvent.layoutMeasurement.height;
          if (programmatic.current) return;
          following.current = visible(frameOf(activeSegmentId));
          syncJump();
        }}
      >
        {lesson.segments.map((segment, index) => {
          const highlighted = segment.id === activeSegmentId;
          const previous = lesson.segments[index - 1];
          const newSpeaker = !previous || previous.speaker !== segment.speaker;
          const inTarget = lesson.targetLanguage ? segment.language === lesson.targetLanguage : segment.speaker !== "teacher";
          const yourTurn = (segment.pauseAfterMs ?? 0) >= 3_000;
          const name = transcriptSpeakerLabel(segment.speaker, lesson.speakerNames);
          return (
            <Pressable
              key={segment.id}
              accessibilityRole="button"
              accessibilityLabel={`${name}: ${lessonDisplayText(segment.text)}`}
              accessibilityHint="Plays the lesson from this line"
              accessibilityState={{ selected: highlighted }}
              onPress={() => onJump(segment.id)}
              onLayout={(event) => { frames.current[segment.id] = { y: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height }; if (segment.id === activeSegmentId && following.current) revealActive(); else if (segment.id === activeSegmentId) syncJump(); }}
              style={({ pressed }) => [
                styles.line,
                newSpeaker && index > 0 ? styles.lineNewSpeaker : null,
                highlighted ? { backgroundColor: theme.primaryTint } : pressed ? { backgroundColor: theme.surfaceMuted } : null,
              ]}
            >
              <View style={[styles.lineAccent, { backgroundColor: highlighted ? theme.brand : "transparent" }]} />
              <View style={styles.lineBody}>
                {newSpeaker ? (
                  <LessonSpeaker speaker={segment.speaker} names={lesson.speakerNames} />
                ) : null}
                <Body style={[styles.lineText, inTarget ? styles.lineTarget : null, !highlighted && !inTarget ? { color: theme.textMuted } : null]}>{lessonDisplayText(segment.text)}</Body>
                {segment.transliteration ? <Body muted style={styles.lineTranslation}>{segment.transliteration}</Body> : null}
                {segment.translation ? <Body muted style={styles.lineTranslation}>{lessonDisplayText(segment.translation)}</Body> : null}
                {yourTurn ? (
                  <View style={[styles.turnChip, { backgroundColor: theme.surfaceMuted }]}>
                    <MicGlyph color={theme.textMuted} size={11} />
                    <Body muted style={styles.turnLabel}>Your turn to answer</Body>
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      {showCurrentLine ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Jump to the line that is playing" onPress={scrollToActive} style={[styles.jump, { backgroundColor: theme.primaryFill }]}>
          <Body style={[styles.jumpLabel, { color: theme.onPrimary }]}>Back to current line</Body>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  transcript: { flex: 1, minHeight: 0 },
  readerHeader: { marginHorizontal: 24, marginBottom: 8, gap: 2 },
  readerTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  hint: { fontSize: 13, lineHeight: 18 },
  transcriptContent: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 70 },
  speakerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  speakerDot: { width: 7, height: 7, borderRadius: 4 },
  speakerName: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  line: { flexDirection: "row", borderRadius: 16, paddingVertical: 10, paddingRight: 12 },
  lineNewSpeaker: { marginTop: 10 },
  lineAccent: { width: 3, borderRadius: 2, marginLeft: 9, marginRight: 12 },
  lineBody: { flex: 1, gap: 4 },
  lineText: { fontSize: 17, lineHeight: 25 },
  lineTarget: { fontWeight: "600" },
  lineTranslation: { fontSize: 14, lineHeight: 21 },
  turnChip: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 2 },
  turnLabel: { fontSize: 12, lineHeight: 16, fontWeight: "600", flexShrink: 1 },
  jump: { position: "absolute", alignSelf: "center", bottom: 12, minHeight: 44, borderRadius: 22, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", shadowColor: "#08152F", shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  jumpLabel: { fontSize: 14, lineHeight: 18, fontWeight: "700" },
});
