import { useCallback, useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { parseSpeakAlong, type SpeakAlongChoice } from "./lesson-flow";

const SPEAK_ALONG_KEY = "speak-along-choice";

/**
 * Whether the learner wants to speak along in lessons, remembered on this device.
 * `loaded` is false until the stored choice is read, so the prompt never flashes.
 */
export function useSpeakAlong() {
  const [choice, setChoice] = useState<SpeakAlongChoice | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(SPEAK_ALONG_KEY).then((raw) => {
      if (active) setChoice(parseSpeakAlong(raw));
    }).catch(() => undefined).finally(() => {
      if (active) setLoaded(true);
    });
    return () => { active = false; };
  }, []);
  const remember = useCallback((next: SpeakAlongChoice) => {
    setChoice(next);
    void SecureStore.setItemAsync(SPEAK_ALONG_KEY, next).catch(() => undefined);
  }, []);
  return { choice, loaded, remember };
}
