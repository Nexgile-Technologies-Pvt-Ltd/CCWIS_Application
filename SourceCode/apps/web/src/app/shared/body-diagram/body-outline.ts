/**
 * A body outline as the CCWIS Field app draws it (MobileApp/src/features/body-diagram/outlines.ts):
 * the web viewer draws markers on the same outline and version they were placed on (MOB-BODY-12).
 */
export interface BodyOutline {
  readonly id: string;
  readonly version: number;
  readonly view: 'front' | 'back' | 'left' | 'right' | 'head';
  /** viewBox width and height, outline units. */
  readonly width: number;
  readonly height: number;
  /** body: the figure's outline; guide: light orientation lines; zone: a dashed, labelled region. */
  readonly shapes: readonly { readonly d: string; readonly kind: 'body' | 'guide' | 'zone' }[];
  readonly labels: readonly {
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly size: number;
  }[];
}
