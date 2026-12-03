import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { ServiceContext } from '@/services/context';
import { Dictation, deviceLanguage, type DictationState } from './speech/dictation';
import type { SpeechToTextEngine } from './speech/types';
import { ReadAloud, type ReadAloudState } from './read-aloud/read-aloud';
import type { TextToSpeechEngine } from './read-aloud/types';
import { VisitForm, type VisitFormState } from './visit-form';

/**
 * React bindings for the visit feature. The speech engines come from a provider, so screen tests
 * pass fakes and the app uses the Expo modules (created on first use, never in Node tests).
 */

export interface VisitsPlatform {
  speechToText(): SpeechToTextEngine;
  textToSpeech(): TextToSpeechEngine;
  /** Whether the device has a network connection (expo-network); null when unknown. */
  isConnected(): Promise<boolean | null>;
  language(): string;
}

let expoPlatform: VisitsPlatform | null = null;

/** The device's own engines, loaded only when a screen first needs them. */
function defaultPlatform(): VisitsPlatform {
  if (expoPlatform) return expoPlatform;
  let stt: SpeechToTextEngine | null = null;
  let tts: TextToSpeechEngine | null = null;
  expoPlatform = {
    speechToText: () => (stt ??= (require('./speech/expo-engine') as typeof import('./speech/expo-engine')).createExpoSpeechToText()),
    textToSpeech: () => (tts ??= (require('./read-aloud/expo-engine') as typeof import('./read-aloud/expo-engine')).createExpoTextToSpeech()),
    isConnected: async () => {
      const { currentNetwork } = require('@/platform/network') as typeof import('@/platform/network');
      return (await currentNetwork()).connected;
    },
    language: deviceLanguage,
  };
  return expoPlatform;
}

const PlatformContext = createContext<VisitsPlatform | null>(null);

export function VisitsPlatformProvider({ platform, children }: { platform: VisitsPlatform; children: ReactNode }) {
  return <PlatformContext.Provider value={platform}>{children}</PlatformContext.Provider>;
}

export function useVisitsPlatform(): VisitsPlatform {
  return useContext(PlatformContext) ?? defaultPlatform();
}

/** The note form for one note id; it follows changes the sync engine makes while it is open. */
export function useVisitForm(ctx: ServiceContext, id: string): { form: VisitForm; state: VisitFormState } {
  const form = useMemo(() => new VisitForm(ctx, id), [ctx, id]);
  useEffect(() => {
    void form.open();
    return () => form.dispose();
  }, [form]);
  const state = useSyncExternalStore(form.subscribe, form.getState, form.getState);
  return { form, state };
}

/** One dictation for the screen; it stops, keeping what was heard, when the screen closes or the app leaves the foreground. */
export function useDictation(): { dictation: Dictation; state: DictationState } {
  const platform = useVisitsPlatform();
  const [dictation] = useState(
    () => new Dictation({ engine: platform.speechToText(), isConnected: () => platform.isConnected(), lang: () => platform.language() }),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') dictation.finish();
    });
    return () => {
      sub.remove();
      dictation.finish();
    };
  }, [dictation]);
  const state = useSyncExternalStore(dictation.subscribe, dictation.getState, dictation.getState);
  return { dictation, state };
}

/** One reader for the screen; reading stops when the screen closes or the app leaves the foreground. */
export function useReadAloud(): { reader: ReadAloud; state: ReadAloudState } {
  const platform = useVisitsPlatform();
  const [reader] = useState(() => new ReadAloud(platform.textToSpeech(), () => platform.language()));
  const readerRef = useRef(reader);
  useEffect(() => {
    const r = readerRef.current;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') void r.stop();
    });
    return () => {
      sub.remove();
      void r.stop();
    };
  }, []);
  const state = useSyncExternalStore(reader.subscribe, reader.getState, reader.getState);
  return { reader, state };
}
