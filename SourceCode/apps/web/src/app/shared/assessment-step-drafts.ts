import { signal } from '@angular/core';

/** An instance as a step save needs it: its id and the version to send as If-Match. */
export interface DraftRef {
  readonly id: string;
  readonly version?: number | null;
}

/**
 * Increment 206 (host wiring): a stepper form's "Save as draft" keeps the instance as a draft
 * through the existing draft save — the first save creates it (`draft: true`), every later one
 * revises it (PUT with If-Match). `id` is the instance the form is saving to: the one opened for
 * editing (`adopt`) or the one the first step save created. The host refreshes its editing item
 * from the reloaded case by this id, so the final submit sends that instance.
 */
export class StepDrafts {
  readonly id = signal<string | null>(null);

  adopt(id: string | null): void {
    this.id.set(id);
  }

  /** The instance with this draft's id among the case's instances. */
  find<T extends DraftRef>(items: readonly T[]): T | undefined {
    const id = this.id();
    return id ? items.find((i) => i.id === id) : undefined;
  }

  async save<T extends DraftRef>(
    items: readonly T[],
    ops: { create: () => Promise<{ id: string }>; revise: (current: T) => Promise<unknown> },
  ): Promise<void> {
    const current = this.find(items);
    if (current) {
      await ops.revise(current);
      return;
    }
    this.id.set((await ops.create()).id);
  }
}
