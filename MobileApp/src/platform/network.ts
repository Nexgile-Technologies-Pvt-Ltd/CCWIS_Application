import * as Network from 'expo-network';

/**
 * Network changes are only a hint to try now; reachable means CCWIS answered the probe
 * (Spec, tech §3.2). Returns an unsubscribe function.
 */
export function watchNetwork(onChange: (connected: boolean | null) => void): () => void {
  const sub = Network.addNetworkStateListener((s) => onChange(s.isInternetReachable ?? s.isConnected ?? null));
  return () => sub.remove();
}

export async function currentNetwork(): Promise<{ connected: boolean | null; type: string | null }> {
  const s = await Network.getNetworkStateAsync();
  return { connected: s.isInternetReachable ?? s.isConnected ?? null, type: s.type ?? null };
}
