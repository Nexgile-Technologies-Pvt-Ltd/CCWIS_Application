/**
 * server.ts imports './features' before it defines registerTick and registerAdmin, so a feature that
 * calls them while it loads finds the hook lists not yet created (an import cycle). Registering once
 * the current module graph has loaded avoids that; it runs before any request is served.
 */
export function afterServerLoads(register: () => void): void {
  void Promise.resolve().then(register);
}
