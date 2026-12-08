import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { notePlaybackPaused } from "./audio-session-settle";
import { FEEDBACK_GIVE_UP_MS, FEEDBACK_KICK_MS, type FeedbackSound } from "./feedback-sound";

const SOURCES: Record<FeedbackSound, number> = {
  correct: require("../../assets/sounds/correct.wav") as number,
  close: require("../../assets/sounds/close.wav") as number,
  retry: require("../../assets/sounds/retry.wav") as number,
};

/**
 * Short correct, close and try-again sounds for reviews. One preloaded player per sound for the whole review.
 * Every stop counts as a pause for the recorder, so the next voice check still waits out the iOS session release.
 */
export function useFeedbackSound() {
  const players = useRef<Partial<Record<FeedbackSound, AudioPlayer>>>({});
  const current = useRef<AudioPlayer | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mounted = useRef(false);

  const clearTimers = () => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  };

  const playerFor = (sound: FeedbackSound): AudioPlayer | null => {
    const existing = players.current[sound];
    if (existing) return existing;
    try {
      const player = createAudioPlayer(SOURCES[sound]);
      player.addListener("playbackStatusUpdate", (update) => {
        // Finishing releases the session on iOS just like a pause does.
        if (update.didJustFinish) {
          notePlaybackPaused();
          if (current.current === player) current.current = null;
        }
      });
      players.current[sound] = player;
      return player;
    } catch {
      return null;
    }
  };

  const stop = useCallback(() => {
    clearTimers();
    const player = current.current;
    current.current = null;
    if (player?.playing) {
      player.pause();
      notePlaybackPaused();
    }
  }, []);

  const play = useCallback((sound: FeedbackSound) => {
    if (!mounted.current) return;
    stop();
    const player = playerFor(sound);
    if (!player) return;
    current.current = player;
    const start = () => {
      if (current.current !== player) return;
      try {
        player.play();
      } catch {
        current.current = null;
      }
    };
    // A sound that played before sits at its end, so rewind it first.
    if (player.currentTime > 0) void player.seekTo(0).catch(() => undefined).then(start);
    else start();
    // iOS can switch the session off just as the sound starts, after the recorder stopped. One nudge, then drop it.
    timers.current.push(setTimeout(() => {
      if (current.current === player && !player.playing && player.currentTime < 0.05) player.play();
    }, FEEDBACK_KICK_MS));
    timers.current.push(setTimeout(() => {
      if (current.current === player && !player.playing && player.currentTime < 0.05) {
        current.current = null;
        player.pause();
        notePlaybackPaused();
      }
    }, FEEDBACK_GIVE_UP_MS));
  }, [stop]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Load the sounds when the review opens so the first answer is heard at once. Release them when it closes.
  useEffect(() => {
    for (const sound of Object.keys(SOURCES) as FeedbackSound[]) playerFor(sound);
    const loaded = players.current;
    return () => {
      clearTimers();
      current.current = null;
      for (const player of Object.values(loaded)) {
        try {
          player?.remove();
        } catch {
          // Already released.
        }
      }
      players.current = {};
    };
  }, []);

  return { play, stop };
}
