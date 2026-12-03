/**
 * Talk-to-text (MOB-VIS-05) behind an adapter, so the dictation logic is plain TypeScript and runs in
 * Node tests. The device's speech recognition is reached through `expo-speech-recognition`
 * (expo-engine.ts); Expo SDK 58 has no first-party speech-recognition module (Project Documentation
 * §5.2, open item).
 */

export type SpeechPermission = 'granted' | 'denied';

export interface SpeechCapabilities {
  /** The device has a speech recognizer at all. */
  readonly available: boolean;
  /** Recognition can run on the device for this language, with no network (offline dictation). */
  readonly onDevice: boolean;
  /** Android 13+: the offline model for this language can be downloaded. */
  readonly canDownloadOffline: boolean;
}

/** Error codes the recognizer reports (the module's ExpoSpeechRecognitionErrorCode). */
export type SpeechErrorCode =
  | 'aborted'
  | 'audio-capture'
  | 'interrupted'
  | 'bad-grammar'
  | 'language-not-supported'
  | 'network'
  | 'no-speech'
  | 'not-allowed'
  | 'service-not-allowed'
  | 'busy'
  | 'client'
  | 'speech-timeout'
  | 'too-many-requests'
  | 'unknown';

export interface SpeechEvents {
  onStart(): void;
  /** A recognised phrase; `isFinal` false for a result that may still change. */
  onResult(transcript: string, isFinal: boolean): void;
  onError(code: SpeechErrorCode, message: string): void;
  /** Always the last event of a session, including after an error. */
  onEnd(): void;
}

export interface SpeechStartOptions {
  /** BCP 47 language, e.g. en-US. */
  readonly lang: string;
  /** Keep the audio on the device (requiresOnDeviceRecognition). */
  readonly onDevice: boolean;
}

export interface SpeechToTextEngine {
  /** Microphone and speech-recognition permission; asks when not yet decided (MA11 b). */
  requestPermission(onDevice: boolean): Promise<SpeechPermission>;
  capabilities(lang: string): Promise<SpeechCapabilities>;
  /** Starts one session; events arrive until onEnd. */
  start(options: SpeechStartOptions, events: SpeechEvents): void;
  /** Stops listening and returns a final result. */
  stop(): void;
  /** Cancels at once, without a final result. */
  abort(): void;
  /** Android 13+: asks the system to download the offline model for the language. */
  downloadOfflineModel?(lang: string): Promise<'downloaded' | 'scheduled' | 'dialog'>;
}
