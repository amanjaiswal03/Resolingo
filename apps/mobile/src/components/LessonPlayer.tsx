import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { ActionSheetIOS, ActivityIndicator, Alert, AppState, findNodeHandle, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Asset } from "expo-asset";
import { LinearGradient } from "expo-linear-gradient";
import {
	createAudioPlayer,
	setAudioModeAsync,
	useAudioPlayerStatus,
} from "expo-audio";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { lessonDisplayText, type Lesson } from "@resolingo/shared";
import { cuesRewoundTo } from "@/lesson/answer-attempts";
import { answerModels, answerPlan } from "@/lesson/answer-windows";
import { percentWidth } from "@/lesson/navigation";
import { joinLessonAudio } from "@/lesson/join-lesson-audio";
import { stopOwnedPlayer } from "@/lesson/player-lifecycle";
import { useAnswerChecks } from "@/lesson/use-answer-checks";
import { useSpeakAlong } from "@/lesson/use-speak-along";
import { useLessonCredits } from "@/skills/use-lesson-credits";
import { hasResumablePosition, lessonDurationLabel, listenedDelta, resumePositionMs, type LessonProgress, type ListeningSample } from "@/playback/lesson-progress";
import type { SaveReason } from "@/playback/LessonProgressProvider";
import { LessonSpeaker } from "@/playback/LessonTranscript";
import {
	elapsedMs,
	formatClock,
	lessonTimeline,
	playbackClips,
	seekInTimeline,
	segmentAtClipTime,
	segmentStartInClip,
} from "@/lesson/timeline";
import { LessonArtwork } from "./LessonArtwork";
import { PlayGlyph } from "./PlayGlyph";
import { SkipIcon } from "./SkipIcon";
import { Body, Title } from "./Typography";
import { SpeakingPractice, useCurrentTurn, YourTurnCard } from "./SpeakingPractice";
import { practiceSummary, summaryLine } from "@/lesson/lesson-flow";
import { phraseMatch } from "@/lesson/phrase-match";
import { lessonAccent } from "@/theme/colors";
import { useTheme } from "@/theme/tokens";
import { usePlayback } from "@/playback/PlaybackProvider";

const speeds = [0.8, 1, 1.2] as const;

const kindLabel = { conversation: "Conversation", grammar: "Grammar", phrase: "Phrase" } as const;
const appIcon = require("../../assets/resolingo-icon.png") as number;

const playbackMode = {
	playsInSilentMode: true,
	shouldPlayInBackground: true,
	interruptionMode: "doNotMix",
	allowsRecording: false,
} as const;
// Checking keeps playAndRecord for the whole lesson. Switching back to playback
// while the screen is locked stops the microphone, and iOS will not start it again.
const checkingMode = {
	playsInSilentMode: true,
	shouldPlayInBackground: true,
	interruptionMode: "doNotMix",
	allowsRecording: true,
} as const;

export function LessonPlayer({
	lesson,
	onComplete,
	onStart,
	onSegmentChange,
	jumpTo,
	renderPlayer,
	onOpen,
	transcript,
	onToggleTranscript,
	allowAnswerChecks = true,
	savedProgress,
	onProgress,
	onDone,
}: {
	lesson: Lesson;
	onComplete: () => void;
	onStart?: () => void;
	onSegmentChange?: (segmentId: string) => void;
	jumpTo?: { id: string; token: number } | null;
	/** Places both controls around a single audio player and shared playback state. */
	renderPlayer: (full: ReactNode, mini: ReactNode) => ReactNode;
	onOpen?: () => void;
	transcript?: ReactNode;
	onToggleTranscript: () => void;
	allowAnswerChecks?: boolean;
	/** Where the learner stopped last time. Read once, when the audio first loads. */
	savedProgress?: LessonProgress | undefined;
	/** Reports the lesson position so it can be saved. "tick" comes often while playing. */
	onProgress?: (positionMs: number, totalMs: number, reason: SaveReason, listenedMs: number) => void;
	/** Closes the player from the end-of-lesson card. */
	onDone?: () => void;
}) {
	const theme = useTheme();
	const insets = useSafeAreaInsets();
	const { registerControls, reportPlaybackState, stopExample } = usePlayback();
	const playable = useMemo(
		() => playbackClips(lesson.segments),
		[lesson.segments],
	);
	const [speedIndex, setSpeedIndex] = useState(1);
	const [measuredMs, setMeasuredMs] = useState<Record<number, number>>({});
	const [scrubLock, setScrubLock] = useState(0);
	const scrubRatioRef = useRef<number | null>(null);
	const scrubbingRef = useRef(false);
	const fillRef = useRef<View>(null);
	const thumbRef = useRef<View>(null);
	const elapsedRef = useRef<Text>(null);
	const speedButton = useRef<View>(null);
	const paintFrame = useRef<number | null>(null);
	const pendingRatio = useRef<number | null>(null);
	const started = useRef(false);
	const autoPlay = useRef(true);
	const completed = useRef(false);
	const alive = useRef(true);
	const generation = useRef(0);
	const trackWidth = useRef(0);
	const trackPageX = useRef(0);
	const scrubberRef = useRef<View>(null);
	const seekGeneration = useRef(0);
	const jumpToken = useRef<number | null>(null);
	const indexRef = useRef(0);
	const handledFinish = useRef(-1);
	const [clipIndex, setClipIndex] = useState(0);
	const [joined, setJoined] = useState<{ uri: string; durationsMs: number[] } | null>(null);
	const [joinFailed, setJoinFailed] = useState(false);
	const [opening, setOpening] = useState(true);
	const [iconUrl, setIconUrl] = useState<string | null>(null);
	const savedRef = useRef(savedProgress);
	// eslint-disable-next-line react-hooks/refs -- latest saved position until the audio decides where to start
	savedRef.current = savedProgress;
	const reportRef = useRef(onProgress);
	// eslint-disable-next-line react-hooks/refs -- latest callback for unmount and app-state saves
	reportRef.current = onProgress;
	const listeningSample = useRef<ListeningSample | null>(null);
	const listeningSinceReport = useRef(0);
	const saveProgress = useCallback((positionMs: number, totalMs: number, reason: SaveReason) => {
		const listenedMs = Math.floor(listeningSinceReport.current);
		listeningSinceReport.current -= listenedMs;
		reportRef.current?.(positionMs, totalMs, reason, listenedMs);
	}, []);
	// "deciding" until the audio loads, "seeking"/"applying" while jumping to the saved spot, then "ready".
	// Positions are only reported once ready, so a half-loaded player never saves 0:00 over a real spot.
	const resumeState = useRef<"deciding" | "seeking" | "applying" | "ready">("deciding");
	const positionRef = useRef<{ ms: number; totalMs: number }>({ ms: 0, totalMs: 0 });
	const [resumedFromMs, setResumedFromMs] = useState<number | null>(null);
	const [startOverDismissed, setStartOverDismissed] = useState(false);
	// The lock screen and Control Center show the lesson's topic artwork, or the app icon for older lessons.
	const artworkUrl = lesson.artworkUrl ?? iconUrl;
	// One player, not a queue, so the lock screen and background session stay attached
	// to the audio that is actually playing. Clips advance with replace().
	const [player] = useState(() =>
		createAudioPlayer(null, {
			updateInterval: 250,
			keepAudioSessionActive: true,
		}),
	);
	const continuous = playable.length <= 1 || joined != null;
	const sourceUri = playable.length <= 1 ? playable[0]?.audioUrl ?? null : joined?.uri ?? (joinFailed ? playable[0]?.audioUrl ?? null : null);
	const status = useAudioPlayerStatus(player);
	const checks = useMemo(
		() => joined ? answerPlan(lesson.segments, playable, joined.durationsMs) : null,
		[joined, lesson.segments, playable],
	);
	const {
		available: canCheckAnswers, enable: enableChecks, isArmed, recording, partial, skip, results,
		feedbackPlaying, cancelFeedback, state: checkState, disable: disableChecks, rewind: rewindChecks,
	} = useAnswerChecks(player, lesson.id, checks, status.isLoaded, allowAnswerChecks);
	const { choice: speakAlong, remember: rememberSpeakAlong } = useSpeakAlong();
	const appliedSpeakAlong = useRef(false);
	useEffect(() => {
		if (appliedSpeakAlong.current || !canCheckAnswers || speakAlong !== "on") return;
		appliedSpeakAlong.current = true;
		if (checkState === "off") enableChecks(undefined, { confirm: false });
	}, [canCheckAnswers, checkState, enableChecks, speakAlong]);
	const toggleSpeakAlong = () => {
		appliedSpeakAlong.current = true;
		if (checkState === "on") {
			rememberSpeakAlong("off");
			disableChecks();
			return;
		}
		enableChecks(() => rememberSpeakAlong("on"));
	};
	const flushCredits = useLessonCredits(lesson, checks, results);
	const turn = useCurrentTurn(checkState === "on" ? checks : null, recording, results);
	// The end-of-lesson card shows until the learner plays or seeks again.
	const [finished, setFinished] = useState(false);
	const [recapToken, setRecapToken] = useState(0);
	const summary = useMemo(() => practiceSummary(
		checks?.windows.length ?? 0,
		(checks?.windows ?? []).flatMap((prompt) => {
			const result = results[prompt.id];
			return result ? [phraseMatch(answerModels(prompt), result, checks!.language).level] : [];
		}),
	), [checks, results]);
	const playing = status.playing || feedbackPlaying;
	const loadingAudio = playable.length > 0 && !playing && !status.error && status.playbackState !== "failed" &&
		(opening || status.timeControlStatus === "waitingToPlayAtSpecifiedRate");
	const playbackState = playing ? "playing" : loadingAudio ? "loading" : finished ? "finished" : "paused";
	useEffect(() => reportPlaybackState(lesson.id, playbackState), [lesson.id, playbackState, reportPlaybackState]);
	const playLabel = loadingAudio ? "Loading lesson audio" : playing ? "Pause" : finished ? "Play again" : "Play";
	const pauseLesson = useCallback(() => {
		if (!alive.current) return;
		autoPlay.current = false;
		setOpening(false);
		cancelFeedback();
		player.pause();
	}, [cancelFeedback, player]);
	useEffect(() => {
		if (!status.playing) return;
		// eslint-disable-next-line react-hooks/set-state-in-effect -- remember that the native player has started
		setOpening(false);
		stopExample();
		if (!started.current) {
			started.current = true;
			onStart?.();
		}
	}, [onStart, status.playing, stopExample]);
	const timeline = useMemo(
		() =>
			lessonTimeline(
				playable.map((clip, index) => {
					const durationMs = joined?.durationsMs[index] ?? measuredMs[index] ?? clip.durationMs;
					return durationMs ? { durationMs } : {};
				}),
			),
		[joined, measuredMs, playable],
	);
	const fileMs = status.currentTime * 1_000;
	const fileDurationMs = status.duration * 1_000;
	const playedElapsed = continuous && fileDurationMs > 0 && timeline.totalMs > 0
		? fileMs * (timeline.totalMs / fileDurationMs)
		: elapsedMs(timeline, clipIndex, status.currentTime);
	// The finger position lives outside React so playback ticks do not pull the thumb backward.
	// eslint-disable-next-line react-hooks/refs -- latest scrub position, written by the drag responder
	const shownElapsed = scrubRatioRef.current == null ? playedElapsed : scrubRatioRef.current * timeline.totalMs;
	const position = seekInTimeline(timeline, shownElapsed);
	const shown = playable[position.index] ?? playable[0];
	const activeSegmentId = shown
		? segmentAtClipTime(
				shown,
				position.offsetSec * 1_000,
				timeline.durationsMs[position.index],
			)
		: undefined;
	const progress =
		timeline.totalMs > 0 ? Math.min(1, shownElapsed / timeline.totalMs) : 0;

	useEffect(() => {
		alive.current = true;
		const currentGeneration = ++generation.current;
		return () => {
			alive.current = false;
			seekGeneration.current += 1;
			if (paintFrame.current != null) {
				cancelAnimationFrame(paintFrame.current);
				paintFrame.current = null;
			}
			queueMicrotask(() => {
				// Let playback listeners clean up first. Fast Refresh may keep the same player.
				// eslint-disable-next-line react-hooks/exhaustive-deps
				if (generation.current !== currentGeneration) return;
				stopOwnedPlayer(player);
			});
		};
	}, [player]);
	useEffect(() => {
		const apply = () => {
			void setAudioModeAsync(isArmed() ? checkingMode : playbackMode).catch(() => undefined);
		};
		apply();
		const subscription = AppState.addEventListener("change", apply);
		return () => subscription.remove();
	}, [isArmed]);
	useEffect(() => {
		if (playable.length <= 1) return;
		let cancelled = false;
		void joinLessonAudio(playable.map((clip) => {
			const audioPath = clip.segments[0]?.audioPath;
			return audioPath ? { audioUrl: clip.audioUrl, audioPath } : { audioUrl: clip.audioUrl };
		})).then((next) => {
			if (cancelled) return;
			if (next) setJoined(next);
			else setJoinFailed(true);
		}).catch(() => {
			if (!cancelled) setJoinFailed(true);
		});
		return () => { cancelled = true; };
	}, [playable]);
	useEffect(() => {
		if (!sourceUri) return;
		let cancelled = false;
		void (async () => {
			await setAudioModeAsync(isArmed() ? checkingMode : playbackMode).catch(() => undefined);
			if (cancelled || !alive.current) return;
			listeningSample.current = null;
			player.replace({ uri: sourceUri });
			player.setPlaybackRate(1);
			if (resumeState.current === "deciding") {
				// Decide once, so a position that syncs in later never jumps a lesson already playing.
				resumeState.current = hasResumablePosition(savedRef.current) ? "seeking" : "ready";
				// Hold playback until the saved spot is applied below.
				if (resumeState.current === "seeking") return;
			}
			if (!autoPlay.current) return;
			player.play();
		})();
		return () => {
			cancelled = true;
		};
	}, [isArmed, player, sourceUri]);
	useEffect(() => {
		let cancelled = false;
		void Asset.fromModule(appIcon).downloadAsync().then((asset) => {
			const uri = asset.localUri ?? asset.uri;
			if (!cancelled && uri) setIconUrl(uri);
		}).catch(() => undefined);
		return () => { cancelled = true; };
	}, []);
	useEffect(() => {
		if (!status.isLoaded) return;
		try {
			player.setActiveForLockScreen(true, {
				title: lesson.title,
				artist: "Resolingo",
				albumTitle: kindLabel[lesson.type],
				...(artworkUrl ? { artworkUrl } : {}),
			}, { showSeekForward: true, showSeekBackward: true });
		} catch {
			// The installed dev client was built before lock-screen controls existed.
		}
	}, [artworkUrl, lesson.title, lesson.type, player, status.isLoaded]);
	useEffect(() => {
		if (scrubbingRef.current || scrubRatioRef.current != null) return;
		if (activeSegmentId) onSegmentChange?.(activeSegmentId);
	}, [activeSegmentId, onSegmentChange, scrubLock]);
	useEffect(() => {
		if (scrubbingRef.current || scrubRatioRef.current == null || timeline.totalMs <= 0) return;
		const target = scrubRatioRef.current * timeline.totalMs;
		if (Math.abs(playedElapsed - target) > 700) return;
		scrubRatioRef.current = null;
		setScrubLock((lock) => lock + 1);
	}, [playedElapsed, timeline.totalMs]);
	useEffect(() => {
		if (!jumpTo || !status.isLoaded || jumpTo.token === jumpToken.current) return;
		jumpToken.current = jumpTo.token;
		const index = playable.findIndex((clip) =>
			clip.segmentIds.includes(jumpTo.id),
		);
		const clip = playable[index];
		const start = timeline.startsMs[index];
		if (!clip || index < 0 || start == null) return;
		listeningSample.current = null;
		seekGeneration.current += 1;
		cancelFeedback();
		completed.current = false;
		autoPlay.current = true;
		resumeState.current = "ready";
		scrubbingRef.current = false;
		scrubRatioRef.current = null;
		// eslint-disable-next-line react-hooks/set-state-in-effect -- drop the scrub preview when an external jump is applied
		setScrubLock((lock) => lock + 1);
		setFinished(false);
		const offsetSec = segmentStartInClip(clip, jumpTo.id, timeline.durationsMs[index]) / 1_000;
		if (continuous) {
			const targetMs = (timeline.startsMs[index] ?? 0) + offsetSec * 1_000;
			const durationSec = status.duration > 0 ? status.duration : timeline.totalMs / 1_000;
			void player.seekTo(timeline.totalMs > 0 ? (targetMs / timeline.totalMs) * durationSec : offsetSec).catch(() => undefined);
		} else {
			if (index !== indexRef.current) {
				indexRef.current = index;
				setClipIndex(index);
				player.replace({ uri: clip.audioUrl });
			}
			void player.seekTo(offsetSec).catch(() => undefined);
		}
		player.play();
	}, [cancelFeedback, continuous, jumpTo, playable, player, status.duration, status.isLoaded, timeline.durationsMs, timeline.startsMs, timeline.totalMs]);
	useEffect(() => {
		if (!status.isLoaded || status.duration <= 0) return;
		const durationMs = Math.round(status.duration * 1_000);
		// eslint-disable-next-line react-hooks/set-state-in-effect -- record the loaded clip length for the timeline
		setMeasuredMs((currentMs) =>
			currentMs[clipIndex] === durationMs
				? currentMs
				: { ...currentMs, [clipIndex]: durationMs },
		);
	}, [clipIndex, status.duration, status.isLoaded]);
	useEffect(() => {
		if (resumeState.current !== "ready" || !status.isLoaded || scrubbingRef.current) {
			listeningSample.current = null;
			return;
		}
		const sample = { positionMs: (status.didJustFinish ? status.duration : status.currentTime) * 1_000, at: Date.now(), clip: clipIndex };
		listeningSinceReport.current += listenedDelta(listeningSample.current, sample, status.playbackRate);
		listeningSample.current = status.playing ? sample : null;
	}, [clipIndex, status.currentTime, status.didJustFinish, status.duration, status.isLoaded, status.playbackRate, status.playing]);
	useEffect(() => {
		const nearEnd = status.duration > 0 && status.currentTime >= status.duration - 0.25;
		if (!nearEnd && status.currentTime > 0.3) handledFinish.current = -1;
		if (!alive.current || !status.didJustFinish) return;
		if (continuous) {
			if (completed.current) return;
			completed.current = true;
			flushCredits();
			// A finished lesson opens at the start next time.
			saveProgress(0, timeline.totalMs, "reset");
			setFinished(true);
			onComplete();
			return;
		}
		const index = indexRef.current;
		if (handledFinish.current === index) return;
		handledFinish.current = index;
		const next = playable[index + 1];
		if (next) {
			listeningSample.current = null;
			handledFinish.current = index + 1;
			indexRef.current = index + 1;
			setClipIndex(index + 1);
			player.replace({ uri: next.audioUrl });
			player.play();
			return;
		}
		if (completed.current) return;
		completed.current = true;
		flushCredits();
		// A finished lesson opens at the start next time.
		saveProgress(0, timeline.totalMs, "reset");
		setFinished(true);
		onComplete();
	}, [continuous, flushCredits, onComplete, playable, player, saveProgress, status.currentTime, status.didJustFinish, status.duration, timeline.totalMs]);
	const chooseSpeed = () => {
		const labels = speeds.map((speed, index) => `${speed}×${index === speedIndex ? " ✓" : ""}`);
		const setSpeed = (index: number) => {
			const speed = speeds[index];
			if (speed === undefined || !alive.current) return;
			setSpeedIndex(index);
			player.setPlaybackRate(speed);
		};
		if (Platform.OS === "ios") {
			ActionSheetIOS.showActionSheetWithOptions({
				title: "Playback speed",
				options: [...labels, "Cancel"],
				cancelButtonIndex: labels.length,
				anchor: findNodeHandle(speedButton.current) ?? undefined,
			}, setSpeed);
		} else {
			Alert.alert("Playback speed", undefined, labels.map((text, index) => ({
				text, onPress: () => setSpeed(index),
			})), { cancelable: true });
		}
	};
	const seekToLessonMs = (targetMs: number) => {
		if (!alive.current || timeline.totalMs <= 0) return;
		rewindChecks(cuesRewoundTo(checks?.windows ?? [], targetMs / 1_000));
		completed.current = false;
		setFinished(false);
		const target = seekInTimeline(timeline, targetMs);
		const clip = playable[target.index];
		if (!clip) return;
		listeningSample.current = null;
		const seekId = ++seekGeneration.current;
		const isCurrentSeek = () => alive.current && seekGeneration.current === seekId;
		if (continuous) {
			const durationSec = status.duration > 0 ? status.duration : timeline.totalMs / 1_000;
			if (feedbackPlaying) cancelFeedback();
			void player.seekTo((targetMs / timeline.totalMs) * durationSec).then(() => {
				if (feedbackPlaying && isCurrentSeek()) player.play();
			}).catch(() => undefined);
			return;
		}
		void (async () => {
			// Replacing the clip starts at time zero, and a seek issued in that
			// same moment is dropped. Retry until the new clip accepts the position.
			if (target.index !== indexRef.current) {
				indexRef.current = target.index;
				setClipIndex(target.index);
				player.replace({ uri: clip.audioUrl });
			}
			for (let attempt = 0; attempt < 6; attempt += 1) {
				if (!isCurrentSeek()) return;
				await player.seekTo(target.offsetSec);
				if (!isCurrentSeek()) return;
				const landed = indexRef.current === target.index && Math.abs(player.currentTime - target.offsetSec) < 0.35;
				if (landed || target.offsetSec < 0.05) return;
				await new Promise((resolve) => setTimeout(resolve, 60));
			}
		})().catch(() => undefined);
	};
	const seekBy = (deltaSec: number) =>
		seekToLessonMs(playedElapsed + deltaSec * 1_000);
	const ratioFromX = (x: number) =>
		trackWidth.current <= 0
			? 0
			: Math.min(1, Math.max(0, x / trackWidth.current));
	const paintScrub = (ratio: number) => {
		const x = ratio * trackWidth.current;
		fillRef.current?.setNativeProps({ style: { width: x } });
		thumbRef.current?.setNativeProps({ style: { left: x } });
		elapsedRef.current?.setNativeProps({ text: formatClock(ratio * timeline.totalMs) });
	};
	const queueScrub = (ratio: number) => {
		scrubRatioRef.current = ratio;
		pendingRatio.current = ratio;
		if (paintFrame.current != null) return;
		paintFrame.current = requestAnimationFrame(() => {
			paintFrame.current = null;
			const next = pendingRatio.current;
			if (next == null) return;
			scrubRatioRef.current = next;
			paintScrub(next);
		});
	};
	const activeLine = shown?.segments.find((segment) => segment.id === activeSegmentId);
	const lineText = activeLine ? lessonDisplayText(activeLine.text) : "";
	const toggle = () => {
		if (playing) {
			pauseLesson();
			return;
		}
		autoPlay.current = true;
		setFinished(false);
		if (sourceUri) player.play();
		else if (playable.length > 0) setOpening(true);
	};
	const playSegmentInLesson = (segmentId: string) => {
		const index = playable.findIndex((clip) => clip.segmentIds.includes(segmentId));
		const start = timeline.startsMs[index];
		if (start == null || !continuous || timeline.totalMs <= 0) return;
		rewindChecks(cuesRewoundTo(checks?.windows ?? [], start / 1_000));
		const duration = status.duration > 0 ? status.duration : timeline.totalMs / 1_000;
		completed.current = false;
		pauseLesson();
		listeningSample.current = null;
		void player.seekTo(start / timeline.totalMs * duration, 0, 0).then(() => {
			if (alive.current) player.play();
		}).catch(() => undefined);
	};
	// Jump to where the learner stopped, once the audio is loaded and the lesson length is known.
	useEffect(() => {
		if (resumeState.current !== "seeking" || !sourceUri || !status.isLoaded || status.duration <= 0 || timeline.totalMs <= 0) return;
		const target = resumePositionMs(savedRef.current, timeline.totalMs);
		const start = () => {
			resumeState.current = "ready";
			if (alive.current && autoPlay.current) player.play();
		};
		if (target == null) {
			start();
			return;
		}
		// Mark it now so this effect never seeks twice while the seek is in flight.
		resumeState.current = "applying";
		setResumedFromMs(target);
		if (continuous) {
			void player.seekTo((target / timeline.totalMs) * status.duration).then(start, start);
			return;
		}
		seekToLessonMs(target);
		start();
		// eslint-disable-next-line react-hooks/exhaustive-deps -- seekToLessonMs is rebuilt each render; this runs once
	}, [continuous, player, sourceUri, status.duration, status.isLoaded, timeline.totalMs]);
	// Keep the latest position for pause, background and close saves.
	useEffect(() => {
		if (resumeState.current !== "ready" || timeline.totalMs <= 0 || !status.isLoaded) return;
		positionRef.current = { ms: playedElapsed, totalMs: timeline.totalMs };
		if (playing && !completed.current) saveProgress(playedElapsed, timeline.totalMs, "tick");
	}, [playedElapsed, playing, saveProgress, status.isLoaded, timeline.totalMs]);
	const wasPlaying = useRef(false);
	useEffect(() => {
		const stopped = wasPlaying.current && !playing;
		wasPlaying.current = playing;
		if (!stopped || completed.current || resumeState.current !== "ready") return;
		const { ms, totalMs } = positionRef.current;
		if (totalMs > 0) saveProgress(ms, totalMs, "pause");
	}, [playing, saveProgress]);
	useEffect(() => {
		const saveNow = () => {
			if (completed.current || resumeState.current !== "ready") return;
			const { ms, totalMs } = positionRef.current;
			if (totalMs > 0) saveProgress(ms, totalMs, "leave");
		};
		const subscription = AppState.addEventListener("change", (next) => {
			if (next !== "active") saveNow();
		});
		return () => {
			subscription.remove();
			saveNow();
		};
	}, [saveProgress]);
	const startOver = () => {
		setStartOverDismissed(true);
		setFinished(false);
		seekToLessonMs(0);
		positionRef.current = { ms: 0, totalMs: timeline.totalMs };
		saveProgress(0, timeline.totalMs, "reset");
		if (!playing) {
			autoPlay.current = true;
			player.play();
		}
	};
	const continueFromCard = useEffectEvent(() => {
		if (playing || loadingAudio) return;
		if (finished) startOver();
		else toggle();
	});
	useEffect(() => registerControls(lesson.id, { pause: pauseLesson, play: () => continueFromCard() }), [lesson.id, pauseLesson, registerControls]);
	const showStartOver = !finished && resumedFromMs != null && !startOverDismissed && shownElapsed < resumedFromMs + 20_000;
	const mini = (
		<View style={[styles.mini, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
			<View style={[styles.miniTrack, { backgroundColor: theme.border }]}>
				<View style={[styles.miniFill, { backgroundColor: theme.brand, width: percentWidth(progress * 100) }]} />
			</View>
			<View style={styles.miniRow}>
				<Pressable accessibilityRole="button" accessibilityLabel={`Open ${lesson.title}`} accessibilityHint="Opens the full player" onPress={onOpen} style={styles.miniOpen}>
					<LessonArtwork lesson={lesson} size={44} radius={12} />
					<View style={styles.miniCopy}>
						<Text numberOfLines={1} style={[styles.miniTitle, { color: theme.text }]}>{lesson.title}</Text>
						<Text numberOfLines={1} style={[styles.miniSubtitle, { color: turn?.phase === "listening" ? theme.primary : theme.textMuted }]}>{turn?.phase === "listening" ? "Your turn · speak now" : lineText || kindLabel[lesson.type]}</Text>
					</View>
				</Pressable>
				<Pressable accessibilityRole="button" accessibilityLabel={playLabel} accessibilityState={{ busy: loadingAudio }} disabled={loadingAudio} onPress={finished ? startOver : toggle} hitSlop={6} style={[styles.miniPlay, { backgroundColor: theme.primaryTint }]}>
					{loadingAudio ? <ActivityIndicator color={theme.primary} /> : <PlayGlyph playing={playing} color={theme.primary} size={18} />}
				</Pressable>
			</View>
		</View>
	);
	const elapsedLabel = formatClock(shownElapsed);
	const totalLabel = formatClock(timeline.totalMs);
	const duration = lessonDurationLabel(lesson);
	const reading = transcript != null;
	const speakingTurn = !finished && turn && checks
		? <YourTurnCard turn={turn} language={checks.language} partial={partial} onSkip={turn.phase === "listening" ? skip : undefined} />
		: null;
	const full = (
		<View style={styles.full}>
			<ScrollView
				style={[styles.content, reading ? styles.hidden : null]}
				contentContainerStyle={styles.listening}
				accessibilityElementsHidden={reading}
				importantForAccessibility={reading ? "no-hide-descendants" : "auto"}
			>
				<View style={styles.identity}>
					<LessonArtwork lesson={lesson} size={64} radius={16} />
					<View style={styles.identityCopy}>
						<View style={styles.metadata}>
							<View accessibilityElementsHidden style={[styles.typeDot, { backgroundColor: lessonAccent(theme, lesson.type) }]} />
							<Body muted style={styles.meta}>{kindLabel[lesson.type]}{duration ? ` · ${duration}` : ""}</Body>
						</View>
						<Title accessibilityRole="header" accessibilityLabel={lesson.title} numberOfLines={3} style={styles.lessonTitle}>{lesson.title}</Title>
					</View>
				</View>
				{showStartOver ? (
					<View style={styles.resume}>
						<Body muted style={styles.meta}>Resumed at {formatClock(resumedFromMs)}</Body>
						<Pressable accessibilityRole="button" onPress={startOver} style={styles.startOver}>
							<Body style={[styles.startOverLabel, { color: theme.primary }]}>Start over</Body>
						</Pressable>
					</View>
				) : null}
				{checks && (canCheckAnswers || Object.keys(results).length > 0) ? (
					<SpeakingPractice
						plan={checks}
						available={canCheckAnswers}
						state={checkState}
						recording={recording !== null}
						results={results}
						showControl={!finished}
						onToggle={toggleSpeakAlong}
						recapToken={recapToken}
						onPauseLesson={pauseLesson}
						onPlayInLesson={playSegmentInLesson}
						onRetry={(id, close) => enableChecks(() => { close(); playSegmentInLesson(id); })}
					/>
				) : null}
				<View style={styles.stage}>
					{finished ? (
						<View accessibilityLiveRegion="polite" style={[styles.complete, { backgroundColor: theme.primaryTint }]}>
							<Text accessibilityRole="header" style={[styles.completeTitle, { color: theme.text }]}>Lesson complete 🎉</Text>
							<Text style={[styles.completeLine, { color: theme.textMuted }]}>{summaryLine(summary)}</Text>
							<View style={styles.completeActions}>
								{summary.spoken + summary.skipped + summary.unclear > 0 ? (
									<Pressable accessibilityRole="button" onPress={() => setRecapToken((token) => token + 1)} style={({ pressed }) => [styles.completeButton, { backgroundColor: pressed ? theme.primaryPressed : theme.primaryFill }]}>
										<Text style={[styles.completeButtonLabel, { color: theme.onPrimary }]}>Speaking recap</Text>
									</Pressable>
								) : null}
								{onDone ? (
									<Pressable accessibilityRole="button" onPress={onDone} style={styles.completeLink}>
										<Text style={[styles.completeButtonLabel, { color: theme.primary }]}>Done</Text>
									</Pressable>
								) : null}
							</View>
						</View>
					) : speakingTurn ?? (activeLine ? (
						<View style={[styles.currentLine, { borderLeftColor: theme.brand }]}>
							<LessonSpeaker speaker={activeLine.speaker} names={lesson.speakerNames} />
							<Body style={styles.currentText} numberOfLines={4}>{lineText}</Body>
							{activeLine.translation ? <Body muted style={styles.currentTranslation} numberOfLines={2}>{lessonDisplayText(activeLine.translation)}</Body> : null}
						</View>
					) : null)}
				</View>
			</ScrollView>
			{reading ? (
				<View style={styles.content}>
					{turn?.phase === "listening" && speakingTurn ? <View style={styles.readerPrompt}>{speakingTurn}</View> : null}
					{transcript}
				</View>
			) : null}
			<View style={[styles.player, { backgroundColor: theme.background, paddingBottom: Math.max(10, insets.bottom + 2) }]}>
				<LinearGradient pointerEvents="none" colors={[`${theme.background}00`, theme.background]} style={styles.playerFade} />
				<View
					ref={scrubberRef}
					accessibilityRole="adjustable"
					accessibilityLabel="Lesson position"
					accessibilityValue={{
						text: `${elapsedLabel} of ${totalLabel}`,
					}}
					accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
					onAccessibilityAction={(event) =>
						seekBy(event.nativeEvent.actionName === "increment" ? 10 : -10)
					}
					onLayout={(event) => {
						trackWidth.current = event.nativeEvent.layout.width;
						scrubberRef.current?.measureInWindow((x, _y, width) => {
							trackPageX.current = x;
							if (width > 0) trackWidth.current = width;
						});
					}}
					onStartShouldSetResponder={() => timeline.totalMs > 0}
					onMoveShouldSetResponder={() => false}
					onResponderTerminationRequest={() => false}
					onResponderGrant={(event) => {
						scrubbingRef.current = true;
						queueScrub(ratioFromX(event.nativeEvent.pageX - trackPageX.current));
					}}
					onResponderMove={(event) => queueScrub(ratioFromX(event.nativeEvent.pageX - trackPageX.current))}
					onResponderRelease={(event) => {
						if (paintFrame.current != null) cancelAnimationFrame(paintFrame.current);
						paintFrame.current = null;
						const ratio = ratioFromX(event.nativeEvent.pageX - trackPageX.current);
						scrubbingRef.current = false;
						scrubRatioRef.current = ratio;
						paintScrub(ratio);
						seekToLessonMs(ratio * timeline.totalMs);
						setScrubLock((lock) => lock + 1);
					}}
					onResponderTerminate={() => {
						if (paintFrame.current != null) cancelAnimationFrame(paintFrame.current);
						paintFrame.current = null;
						scrubbingRef.current = false;
						scrubRatioRef.current = null;
						setScrubLock((lock) => lock + 1);
					}}
					style={styles.scrubber}
				>
					<View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
						<View
							ref={fillRef}
							collapsable={false}
							style={[
								styles.fill,
								{
									backgroundColor: theme.brand,
									width: percentWidth(progress * 100),
								},
							]}
						/>
					</View>
					<View
						ref={thumbRef}
						collapsable={false}
						style={[
							styles.thumb,
							{
								backgroundColor: theme.brand,
								borderColor: theme.background,
								left: percentWidth(progress * 100),
							},
						]}
					/>
				</View>
				<View style={styles.times}>
					<Text ref={elapsedRef} style={[styles.time, { color: theme.textMuted }]}>{elapsedLabel}</Text>
					<Text style={[styles.time, styles.timeEnd, { color: theme.textMuted }]}>{totalLabel}</Text>
				</View>
				<View style={styles.transport}>
					<View style={styles.transportSide}>
						<Pressable
							ref={speedButton}
							accessibilityRole="button"
							accessibilityLabel={`Playback speed ${speeds[speedIndex]} times`}
							accessibilityHint="Opens playback speed options"
							onPress={chooseSpeed}
							style={({ pressed }) => [styles.speedButton, {
								backgroundColor: pressed || speedIndex !== 1 ? theme.primaryTint : "transparent",
							}]}
						>
							<View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.speedIcon}>
								<View style={[styles.speedDial, { borderColor: theme.primary }]} />
								<View style={[styles.speedNeedle, { backgroundColor: theme.primary }]} />
								<View style={[styles.speedHub, { backgroundColor: theme.primary }]} />
							</View>
							<Body maxFontSizeMultiplier={1.4} style={[styles.speedValue, { color: theme.primary }]}>{speeds[speedIndex]}×</Body>
						</Pressable>
					</View>
					<Pressable accessibilityRole="button" accessibilityLabel="Back ten seconds" onPress={() => seekBy(-10)} style={styles.skip}>
						<SkipIcon direction="back" color={theme.text} />
					</Pressable>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={playLabel}
						accessibilityState={{ busy: loadingAudio }}
						disabled={loadingAudio}
						onPress={finished ? startOver : toggle}
						style={({ pressed }) => [styles.bigPlay, { backgroundColor: pressed ? theme.primaryPressed : theme.primaryFill, transform: [{ scale: pressed ? 0.96 : 1 }] }]}
					>
						{loadingAudio ? <ActivityIndicator size="large" color={theme.onPrimary} /> : <PlayGlyph playing={playing} color={theme.onPrimary} size={30} />}
					</Pressable>
					<Pressable accessibilityRole="button" accessibilityLabel="Forward ten seconds" onPress={() => seekBy(10)} style={styles.skip}>
						<SkipIcon direction="forward" color={theme.text} />
					</Pressable>
					<View style={styles.transportSide}>
						{lesson.segments.length ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={reading ? "Back to player" : "Full transcript"}
								accessibilityState={{ expanded: reading }}
								onPress={onToggleTranscript}
								style={({ pressed }) => [styles.transcriptTool, {
									backgroundColor: pressed || reading ? theme.primaryTint : "transparent",
								}]}
							>
								<View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.transcriptIcon}>
									{reading ? <Body maxFontSizeMultiplier={1} style={[styles.backTranscriptIcon, { color: theme.primary }]}>←</Body> : (
										<View style={[styles.transcriptPage, { borderColor: theme.primary }]}>
											<View style={[styles.transcriptLine, { backgroundColor: theme.primary }]} />
											<View style={[styles.transcriptLine, styles.transcriptLineShort, { backgroundColor: theme.primary }]} />
										</View>
									)}
								</View>
								<Body maxFontSizeMultiplier={1.2} style={[styles.transcriptLabel, { color: theme.primary }]}>
									{reading ? "Back to\nplayer" : "Full\ntranscript"}
								</Body>
							</Pressable>
						) : null}
					</View>
				</View>
			</View>
		</View>
	);
	return renderPlayer(full, mini);
}

const styles = StyleSheet.create({
	full: { flex: 1, minHeight: 0 },
	content: { flex: 1, minHeight: 0 },
	hidden: { display: "none" },
	listening: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16, gap: 14 },
	identity: { flexDirection: "row", alignItems: "center", gap: 14 },
	identityCopy: { flex: 1, minWidth: 0, gap: 4 },
	metadata: { flexDirection: "row", alignItems: "center", gap: 7 },
	typeDot: { width: 7, height: 7, borderRadius: 4 },
	meta: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: "700" },
	lessonTitle: { fontSize: 25, lineHeight: 31 },
	stage: { flexGrow: 1, justifyContent: "center", paddingVertical: 6 },
	currentLine: { borderLeftWidth: 2, paddingLeft: 16, gap: 8 },
	currentText: { fontSize: 21, lineHeight: 30, fontWeight: "600" },
	currentTranslation: { fontSize: 15, lineHeight: 22 },
	readerPrompt: { paddingHorizontal: 24, paddingBottom: 12 },
	player: {
		flexShrink: 0,
		paddingHorizontal: 20,
		paddingTop: 4,
		gap: 7,
	},
	playerFade: { position: "absolute", top: -16, height: 16, left: 0, right: 0 },
	mini: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth },
	miniTrack: { height: 2 },
	miniFill: { height: 2 },
	miniRow: { flex: 1, flexDirection: "row", alignItems: "center", paddingRight: 14 },
	miniOpen: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 14, paddingVertical: 10 },
	miniCopy: { flex: 1, gap: 2 },
	miniTitle: { fontSize: 15, lineHeight: 19, fontWeight: "700" },
	miniSubtitle: { fontSize: 13, lineHeight: 17 },
	miniPlay: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
	scrubber: { height: 28, justifyContent: "center" },
	track: { height: 5, borderRadius: 3, overflow: "hidden" },
	fill: { height: 5, borderRadius: 3 },
	thumb: {
		position: "absolute",
		top: 6,
		width: 16,
		height: 16,
		borderRadius: 8,
		marginLeft: -8,
		borderWidth: 3,
		borderColor: "#FFFFFF",
		shadowColor: "#08152F",
		shadowOpacity: 0.18,
		shadowRadius: 3,
		shadowOffset: { width: 0, height: 1 },
		elevation: 2,
	},
	times: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: -6 },
	time: { fontSize: 12, lineHeight: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
	timeEnd: { textAlign: "right" },
	resume: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	startOver: { minHeight: 44, paddingHorizontal: 8, justifyContent: "center" },
	startOverLabel: { fontSize: 13, lineHeight: 17, fontWeight: "700" },
	complete: { borderRadius: 18, padding: 14, gap: 6, marginBottom: 4 },
	completeTitle: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
	completeLine: { fontSize: 14, lineHeight: 20 },
	completeActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 },
	completeButton: { minHeight: 40, borderRadius: 12, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
	completeButtonLabel: { fontSize: 14, lineHeight: 18, fontWeight: "700" },
	completeLink: { minHeight: 40, justifyContent: "center", paddingHorizontal: 8 },
	transcriptTool: { width: "100%", minHeight: 44, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: 14 },
	transcriptLabel: { textAlign: "center", fontSize: 10, lineHeight: 12, fontWeight: "700" },
	speedButton: { minWidth: 44, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", gap: 1 },
	speedIcon: { width: 18, height: 12 },
	speedDial: { width: 18, height: 10, borderWidth: 1.5, borderBottomWidth: 0, borderTopLeftRadius: 9, borderTopRightRadius: 9 },
	speedNeedle: { position: "absolute", left: 8, top: 6, width: 7, height: 1.5, borderRadius: 1, transform: [{ rotate: "-48deg" }] },
	speedHub: { position: "absolute", left: 7.5, top: 8, width: 3, height: 3, borderRadius: 1.5 },
	speedValue: { fontSize: 14, lineHeight: 19, fontWeight: "800", fontVariant: ["tabular-nums"] },
	transcriptIcon: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
	transcriptPage: { width: 13, height: 16, borderWidth: 1.5, borderRadius: 2.5, paddingHorizontal: 2, justifyContent: "center", gap: 2 },
	transcriptLine: { height: 1.5, borderRadius: 1 },
	transcriptLineShort: { width: 4 },
	backTranscriptIcon: { textAlign: "center", fontSize: 16, lineHeight: 16, fontWeight: "700" },
	transport: { alignSelf: "center", width: "100%", maxWidth: 360, flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
	transportSide: { flex: 1, minWidth: 50, alignItems: "center" },
	skip: { flex: 1, minWidth: 44, height: 50, alignItems: "center", justifyContent: "center" },
	bigPlay: {
		width: 68,
		height: 68,
		borderRadius: 34,
		alignItems: "center",
		justifyContent: "center",
		shadowColor: "#0B7A6B",
		shadowOpacity: 0.2,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 6 },
		elevation: 6,
	},
});
