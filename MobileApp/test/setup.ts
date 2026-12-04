// Screen test setup (filled in with the UI layer).

// The device speech engines (talk-to-text, read-aloud; MOB-VIS-05) are native modules. Narrative
// fields on many screens offer dictation, so every screen test gets the same stand-ins the visit
// and screen tests use; a test that drives dictation gives its screens a fake engine through
// VisitsPlatformProvider.
jest.mock('expo-speech-recognition', () => ({ ExpoSpeechRecognitionModule: {} }));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined), isSpeakingAsync: jest.fn(async () => false), maxSpeechInputLength: 4000 }));
