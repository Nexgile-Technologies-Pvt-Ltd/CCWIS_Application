import * as Speech from 'expo-speech';
import type { TextToSpeechEngine } from './types';

/**
 * MOB-VIS-09 on the device: expo-speech (Expo SDK 58, https://docs.expo.dev/versions/v58.0.0/sdk/speech/).
 * `speak` queues; `stop` interrupts and empties the queue; the longest input is
 * `Speech.maxSpeechInputLength`, which the docs call platform-dependent (iOS: Number.MAX_VALUE).
 * The docs also note that on iOS physical devices nothing is heard in silent mode.
 */
export function createExpoTextToSpeech(): TextToSpeechEngine {
  return {
    maxInputLength: () => Speech.maxSpeechInputLength,
    speak(text, { language, onStart, onDone, onStopped, onError }) {
      Speech.speak(text, {
        language,
        ...(onStart ? { onStart } : {}),
        ...(onDone ? { onDone } : {}),
        ...(onStopped ? { onStopped } : {}),
        ...(onError ? { onError } : {}),
      });
    },
    stop: () => Speech.stop(),
  };
}
