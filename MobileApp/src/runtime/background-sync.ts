import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { appSession } from './app-session';

/**
 * Background sync through the OS schedulers (MOB-SYNC-07): WorkManager on Android, BGTaskScheduler
 * on iOS. It sends the queue only while the store is open (unlocked, or locked behind the unlock
 * screen); after the OS ends the app the store is closed and the queue waits for the next unlock,
 * because the data key never leaves the Keychain or Keystore without the worker (MOB-SEC-01).
 */
export const SYNC_TASK = 'ccwis-field-sync';

TaskManager.defineTask(SYNC_TASK, async () => {
  try {
    const engine = appSession().backgroundEngine();
    if (engine) await engine.syncNow('background');
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Registers the task once; the OS decides when it runs (at least 15 minutes apart). */
export async function registerBackgroundSync(): Promise<void> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (await TaskManager.isTaskRegisteredAsync(SYNC_TASK)) return;
    await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 15 });
  } catch {
    // Not available (Expo Go, simulator restrictions): foreground sync still runs.
  }
}
