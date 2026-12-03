/**
 * Read aloud (MOB-VIS-09, BA1079) behind an adapter, so the logic is plain TypeScript and runs in Node
 * tests. On the device it is expo-speech (expo-engine.ts), the first-party Expo module the project
 * chose over react-native-tts (Project Documentation §5.4).
 */
export interface SpeakCallbacks {
  onStart?(): void;
  onDone?(): void;
  onStopped?(): void;
  onError?(error: Error): void;
}

export interface TextToSpeechEngine {
  /** The longest text one `speak` call takes (Speech.maxSpeechInputLength; platform-dependent). */
  maxInputLength(): number;
  speak(text: string, options: { language: string } & SpeakCallbacks): void;
  /** Interrupts speech and empties the queue. */
  stop(): Promise<void>;
}
