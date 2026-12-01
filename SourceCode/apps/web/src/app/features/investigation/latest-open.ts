/**
 * Demo validation 2026-11-06 (video 1 @43m22s): the CPS case's assessment form opens asynchronously
 * (form, code tables, documents, pre-fill). When a second form is opened before the first has loaded
 * (the tab's default generic safety form, then "Start Safety Assessment" for SAFE-C), the slower load
 * must not win: the SAFE-C answers were shown under the SAFE-C form but sent as the generic one
 * ("Safety decision is required"). Each open takes a ticket; only the latest may finish.
 */
export class LatestOpen {
  private last = 0;

  /** A ticket for a new open; every earlier ticket is now stale. */
  take(): number {
    return ++this.last;
  }

  /** True while no later open has started. */
  current(ticket: number): boolean {
    return ticket === this.last;
  }

  /** True once anything has been opened (the default must not replace the worker's choice). */
  get started(): boolean {
    return this.last > 0;
  }
}
