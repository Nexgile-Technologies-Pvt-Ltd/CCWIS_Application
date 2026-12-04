import { Platform } from 'react-native';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import type { SpeechCapabilities, SpeechEvents, SpeechPermission, SpeechStartOptions, SpeechToTextEngine } from './types';

/**
 * MOB-VIS-05: the device's speech recognition through expo-speech-recognition (installed version
 * 58.1.x for Expo SDK 58; API read from node_modules/expo-speech-recognition/build/*.d.ts and the
 * module's README). Notes from that source:
 * - `requiresOnDeviceRecognition` keeps the audio off the network; where the device cannot do it for
 *   the language, iOS answers `not-allowed` and Android `language-not-supported`.
 * - On Android, on-device recognition needs the language model installed (`installedLocales` of
 *   `getSupportedLocales`); `androidTriggerOfflineModelDownload` asks for it (Android 13+).
 * - `continuous` is not supported on Android 12 and below; there a session ends after one phrase.
 * - `recordingOptions.persist` stays false, so no audio file is written to caches (MOB-SEC-01).
 */

const norm = (l: string) => l.replace('_', '-').toLowerCase();

function sameLanguage(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

export function createExpoSpeechToText(): SpeechToTextEngine {
  let subscriptions: { remove(): void }[] = [];

  const unsubscribe = () => {
    for (const s of subscriptions) s.remove();
    subscriptions = [];
  };

  return {
    async requestPermission(onDevice: boolean): Promise<SpeechPermission> {
      // iOS on-device recognition needs only the microphone; network recognition also needs the
      // speech-recognition permission (module README).
      const m = ExpoSpeechRecognitionModule;
      const microphoneOnly = Platform.OS === 'ios' && onDevice;
      const current = await (microphoneOnly ? m.getMicrophonePermissionsAsync() : m.getPermissionsAsync());
      if (current.granted) return 'granted';
      if (!current.canAskAgain) return 'denied';
      const requested = await (microphoneOnly ? m.requestMicrophonePermissionsAsync() : m.requestPermissionsAsync());
      return requested.granted ? 'granted' : 'denied';
    },

    async capabilities(lang: string): Promise<SpeechCapabilities> {
      const available = ExpoSpeechRecognitionModule.isRecognitionAvailable();
      const supportsOnDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
      if (Platform.OS !== 'android') {
        // iOS reports on-device support for the device's recognizer; a language it cannot do on the
        // device is refused at start, and the dictation falls back to the network.
        return { available, onDevice: supportsOnDevice, canDownloadOffline: false };
      }
      let installed = false;
      let supported = false;
      if (supportsOnDevice) {
        try {
          const { locales, installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
          installed = installedLocales.some((l) => sameLanguage(l, lang));
          supported = locales.some((l) => sameLanguage(l, lang));
        } catch {
          installed = false;
        }
      }
      const androidVersion = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version);
      return {
        available,
        onDevice: supportsOnDevice && installed,
        canDownloadOffline: supportsOnDevice && !installed && supported && androidVersion >= 33,
      };
    },

    start(options: SpeechStartOptions, events: SpeechEvents): void {
      unsubscribe();
      const m = ExpoSpeechRecognitionModule;
      subscriptions = [
        m.addListener('start', () => events.onStart()),
        m.addListener('result', (e) => {
          const best = e.results[0]?.transcript ?? '';
          events.onResult(best, e.isFinal);
        }),
        m.addListener('error', (e) => events.onError(e.error, e.message)),
        m.addListener('end', () => {
          unsubscribe();
          events.onEnd();
        }),
      ];
      m.start({
        lang: options.lang,
        interimResults: true,
        continuous: true,
        maxAlternatives: 1,
        addsPunctuation: true,
        requiresOnDeviceRecognition: options.onDevice,
        iosTaskHint: 'dictation',
        recordingOptions: { persist: false },
      });
    },

    stop(): void {
      ExpoSpeechRecognitionModule.stop();
    },

    abort(): void {
      ExpoSpeechRecognitionModule.abort();
      unsubscribe();
    },

    async downloadOfflineModel(lang: string) {
      const r = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: lang });
      return r.status === 'download_success' ? 'downloaded' : r.status === 'download_scheduled' ? 'scheduled' : 'dialog';
    },
  };
}
