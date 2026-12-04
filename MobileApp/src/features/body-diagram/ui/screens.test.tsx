import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { BodyDiagram, BodyMarker } from '../model';
import type { DiagramView, MarkView } from '../view-model';

// Gestures run on the UI thread on a device; here their callbacks are called directly, and shared
// values are plain objects. The zoom, pan and hit-test arithmetic is tested in viewport.test.ts.
const mockGestures: Record<string, { onActivate?: (e: object) => void; onBegin?: (e: object) => void; onUpdate?: (e: object) => void; onDeactivate?: (e: object) => void }> = {};
jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native');
  const keep = (name: string) => (config: object) => {
    mockGestures[name] = config;
    return config;
  };
  return {
    GestureHandlerRootView: View,
    GestureDetector: ({ children }: { children: unknown }) => children,
    usePanGesture: keep('pan'),
    usePinchGesture: keep('pinch'),
    useTapGesture: keep('tap'),
    useSimultaneousGestures: (...g: object[]) => g,
  };
});
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (v: unknown) =>
      useRef({
        value: v,
        get() {
          return this.value;
        },
        set(next: unknown) {
          this.value = next;
        },
      }).current,
    useAnimatedStyle: (f: () => object) => f(),
  };
});
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (f: (...a: unknown[]) => void, ...args: unknown[]) => f(...args) }));
jest.mock('expo-screen-capture', () => ({ usePreventScreenCapture: jest.fn() }));

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, Stack: { Screen: () => null } }));

let mockData: unknown;
const mockSession = {
  ctx: { userId: 'worker-1', userName: 'Test Worker', timeZone: 'America/Chicago' },
  db: {},
  clock: { now: () => Date.parse('2026-12-03T16:00:00Z') },
};
jest.mock('@/runtime/SessionProvider', () => ({
  useAppSession: () => mockSession,
  useLiveQuery: () => ({ data: mockData, error: null, loading: false, reload: jest.fn() }),
}));
jest.mock('@/services/audit', () => ({ uiEvent: jest.fn(async () => undefined) }));
jest.mock('../service', () => ({
  ...jest.requireActual('../service'),
  addMarker: jest.fn(async () => 'new-mark'),
  addMarkerInRegion: jest.fn(async () => 'new-mark'),
  moveMarker: jest.fn(async () => undefined),
  nudgeMarker: jest.fn(async () => undefined),
  setNoVisibleInjuries: jest.fn(async () => undefined),
  updateMarker: jest.fn(async () => undefined),
  removeMarker: jest.fn(async () => undefined),
  syncMarkerPhotos: jest.fn(async () => false),
  submitDiagram: jest.fn(async () => ({ ok: true, commandId: 'c1' })),
  startCorrection: jest.fn(async () => 'v2'),
}));

// eslint-disable-next-line import/first
import * as service from '../service';
// eslint-disable-next-line import/first
import { DiagramScreen } from './DiagramScreen';
// eslint-disable-next-line import/first
import { MarkScreen, parseNumber } from './MarkScreen';

const labels = {
  areas: new Map([
    ['arms', 'Arms'],
    ['buttocks', 'Buttocks'],
    ['face', 'Face'],
    ['head', 'Head'],
  ]),
  types: new Map([
    ['bruise', 'Bruise'],
    ['welt', 'Welt'],
  ]),
};

function marker(over: Partial<BodyMarker> = {}): BodyMarker {
  return {
    id: 'm1',
    outline: { id: 'child-all-front', version: 1 },
    view: 'front',
    x: 0.73,
    y: 0.35,
    region: 'arms',
    types: ['bruise'],
    lengthCm: 3,
    widthCm: 1.5,
    colour: 'purple-blue',
    pattern: 'oval',
    count: 2,
    description: 'Two oval bruises.',
    childStatement: null,
    caregiverExplanation: null,
    observedAt: '2026-12-03T09:00:00-06:00',
    observedBy: 'worker-1',
    photoIds: [],
    ...over,
  };
}

function diagram(over: Partial<BodyDiagram> = {}): BodyDiagram {
  return {
    id: 'd1',
    contactId: 'n1',
    caseKind: 'cps',
    caseId: 'c1',
    childPersonId: 'p1',
    state: 'draft',
    noVisibleInjuries: false,
    version: null,
    previousId: null,
    revision: 1,
    ageBand: 'all',
    renderedAttachmentId: null,
    commandId: null,
    capturedAt: '2026-12-03T09:00:00-06:00',
    updatedAt: '2026-12-03T15:00:00Z',
    submittedAt: null,
    syncedAt: null,
    errors: null,
    markers: [marker(), marker({ id: 'm2', view: 'back', x: 0.5, y: 0.55, region: 'buttocks', types: [], lengthCm: null, widthCm: null, colour: null, pattern: null, count: null, description: null })],
    ...over,
  };
}

function view(d: BodyDiagram, over: Partial<DiagramView> = {}): DiagramView {
  return {
    access: { read: true, record: true },
    diagram: d,
    childName: 'Mia Calder',
    noteOpen: true,
    editable: d.state === 'draft' || d.state === 'attention',
    status: { label: 'Draft', detail: 'Saved on this device. It is sent with the visit note.', tone: 'neutral' },
    labels,
    views: ['front', 'back', 'left', 'right', 'head'],
    bandLabel: 'Child',
    versions: [{ id: d.id, revision: 1, state: d.state }],
    laterVersionId: null,
    canCorrect: false,
    canSend: false,
    canDiscard: true,
    errors: [{ field: 'markers[1].types', code: 'REQUIRED', message: 'Choose at least one injury type.' }],
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('body diagram screen', () => {
  it('MOB-BODY-11 lists every mark as text, says what is missing, and labels the marks for screen readers', async () => {
    mockData = { v: view(diagram()), areas: [{ key: 'head', label: 'Head' }, { key: 'face', label: 'Face' }, { key: 'arms', label: 'Arms' }] };
    await render(<DiagramScreen diagramId="d1" />);
    expect(screen.getByText('Mia Calder')).toBeTruthy();
    expect(screen.getByText('Marks (2)')).toBeTruthy();
    expect(screen.getByText('1. Arms (Front): Bruise, 3 × 1.5 cm')).toBeTruthy();
    expect(screen.getByText('2. Buttocks (Back): Type not chosen')).toBeTruthy();
    expect(screen.getByText('Still needed: Choose at least one injury type.')).toBeTruthy();
    expect(screen.getByLabelText('Front view, 1 mark')).toBeTruthy();
    expect(screen.getByLabelText('Back view, 1 mark')).toBeTruthy();

    // The canvas draws once it knows its width; each mark keeps its full description for screen readers.
    await fireEvent.layout(screen.getByTestId('body-canvas-area'), { width: 360, height: 500 });
    expect(screen.getByTestId('mark-1').props.accessibilityLabel).toMatch(/^Mark 1\. Arms, front view\. Bruise\. 3 by 1\.5 cm/);
    expect(screen.queryByTestId('mark-2')).toBeNull();
    expect(screen.getByLabelText('Zoom in')).toBeTruthy();
    expect(screen.getByText('Fit')).toBeTruthy();
    expect(screen.getByLabelText('Show the whole outline')).toBeTruthy();

    // A tap on the arm adds a mark there; a tap on a mark selects it; a tap off the body says where to tap.
    const box = StyleSheet.flatten(screen.getByTestId('body-canvas').props.style) as { width: number; height: number };
    expect(box.height / box.width).toBeCloseTo(2, 10);
    await act(async () => mockGestures.tap!.onActivate!({ x: 0.27 * box.width, y: 0.35 * box.height }));
    expect(service.addMarker).toHaveBeenCalledWith(mockSession.ctx, 'd1', { view: 'front', x: 0.27, y: 0.35 });
    await act(async () => mockGestures.tap!.onActivate!({ x: 0.73 * box.width + 5, y: 0.35 * box.height }));
    expect(service.addMarker).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Add or change details')).toBeTruthy();
    await act(async () => mockGestures.tap!.onActivate!({ x: 3, y: 3 }));
    expect(screen.getByText('Tap on the body to place a mark.')).toBeTruthy();
    // Dragging mark 1 moves it and saves the new place.
    await act(async () => {
      mockGestures.pan!.onBegin!({ x: 0.73 * box.width, y: 0.35 * box.height });
      mockGestures.pan!.onActivate!({});
      mockGestures.pan!.onUpdate!({ translationX: 0.1 * box.width, translationY: 0.1 * box.height });
      mockGestures.pan!.onDeactivate!({ canceled: false });
    });
    expect(service.moveMarker).toHaveBeenCalledWith(mockSession.ctx, 'm1', { x: expect.closeTo(0.83, 5), y: expect.closeTo(0.45, 5) });
    await fireEvent.press(screen.getByRole('tab', { name: 'Head and face view' }));
    expect(screen.getByRole('tab', { name: 'Head and face view', selected: true })).toBeTruthy();
    expect(screen.getByLabelText(/^Body outline, head and face view/)).toBeTruthy();
    expect(screen.getByText('Marks (2)')).toBeTruthy();
    // The audit trail gets the view, ids only (MOB-SUM-06).
    const { uiEvent } = jest.requireMock('@/services/audit');
    expect(uiEvent).toHaveBeenCalledWith(mockSession.ctx, 'body-diagram.viewed', 'investigation.contact', 'n1', { kind: 'cps', id: 'c1' });
  });

  it('adds a mark by choosing a body area, without precise touch', async () => {
    mockData = { v: view(diagram()), areas: [{ key: 'head', label: 'Head' }, { key: 'face', label: 'Face' }, { key: 'arms', label: 'Arms' }] };
    await render(<DiagramScreen diagramId="d1" />);
    await fireEvent.press(screen.getByText('Add a mark by body area'));
    await fireEvent.press(screen.getByLabelText('Add a mark on Face'));
    expect(service.addMarkerInRegion).toHaveBeenCalledWith(mockSession.ctx, 'd1', 'front', 'face');
  });

  it('opens a mark from the list, and offers a correction once the diagram is sent', async () => {
    const sent = diagram({ state: 'synced', version: 0 });
    mockData = {
      v: view(sent, { editable: false, canCorrect: true, canDiscard: false, errors: [], status: { label: 'In CCWIS', detail: 'CCWIS has this diagram.', tone: 'success' } }),
      areas: [],
    };
    await render(<DiagramScreen diagramId="d1" />);
    expect(screen.queryByText('Add a mark by body area')).toBeNull();
    expect(screen.queryByText('No visible injuries observed')).toBeNull();
    await fireEvent.press(screen.getByText('1. Arms (Front): Bruise, 3 × 1.5 cm'));
    expect(mockRouter.push).toHaveBeenCalledWith('/body-diagram/d1/mark/m1');
    await fireEvent.press(screen.getByText('Correct this diagram'));
    expect(service.startCorrection).toHaveBeenCalledWith(mockSession.ctx, 'd1');
    expect(mockRouter.replace).toHaveBeenCalledWith('/body-diagram/v2');
  });

  it('records "No visible injuries observed" only on a diagram with no marks', async () => {
    mockData = { v: view(diagram({ markers: [] }), { errors: [] }), areas: [] };
    await render(<DiagramScreen diagramId="d1" />);
    await fireEvent(screen.getByLabelText('No visible injuries observed'), 'valueChange', true);
    expect(service.setNoVisibleInjuries).toHaveBeenCalledWith(mockSession.ctx, 'd1', true);
  });

  it('shows nothing of the diagram to a user without access (MOB-BODY-10)', async () => {
    mockData = null;
    await render(<DiagramScreen diagramId="d1" />);
    expect(screen.getByText('This diagram is not available')).toBeTruthy();
    expect(screen.queryByText('Mia Calder')).toBeNull();
  });
});

describe('mark screen', () => {
  function markData(m: BodyMarker, editable = true): MarkView {
    const d = diagram({ markers: [m] });
    return {
      diagram: view(d, { editable, errors: [] }),
      marker: m,
      index: 0,
      photos: [],
      unlinked: [],
      areaChoices: [
        { key: 'arms', label: 'Arms' },
        { key: 'face', label: 'Face' },
      ],
      typeChoices: [
        { key: 'bruise', label: 'Bruise' },
        { key: 'welt', label: 'Welt' },
      ],
      errors: new Map([['types', 'Choose at least one injury type.']]),
    };
  }

  it('MOB-BODY-04, -05 records types from the code table and saves typed details', async () => {
    jest.useFakeTimers();
    mockData = markData(marker({ types: [] }));
    await render(<MarkScreen diagramId="d1" markerId="m1" />);
    expect(screen.getByText('Choose at least one injury type.')).toBeTruthy();
    expect(screen.getByText(/^Observed .* by Test Worker$/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Welt'));
    expect(service.updateMarker).toHaveBeenCalledWith(mockSession.ctx, 'm1', { types: ['welt'] });

    await fireEvent.changeText(screen.getByLabelText('Length (cm)'), '4.5');
    await fireEvent.changeText(screen.getByLabelText('Count'), '0');
    expect(screen.getByText('Enter a whole number of 1 or more.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Child's own words"), 'I fell.');
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(service.updateMarker).toHaveBeenCalledWith(mockSession.ctx, 'm1', { lengthCm: 4.5 });
    expect(service.updateMarker).toHaveBeenCalledWith(mockSession.ctx, 'm1', { childStatement: 'I fell.' });
    expect(service.updateMarker).not.toHaveBeenCalledWith(mockSession.ctx, 'm1', { count: 0 });
    jest.useRealTimers();
  });

  it('moves the mark with buttons and shows a sent mark read-only', async () => {
    mockData = markData(marker());
    const { unmount } = await render(<MarkScreen diagramId="d1" markerId="m1" />);
    await fireEvent.press(screen.getByLabelText('Up'));
    expect(service.nudgeMarker).toHaveBeenCalledWith(mockSession.ctx, 'm1', 0, -1);
    await unmount();

    mockData = markData(marker({ childStatement: 'I fell.' }), false);
    await render(<MarkScreen diagramId="d1" markerId="m1" />);
    expect(screen.queryByLabelText('Length (cm)')).toBeNull();
    expect(screen.getByLabelText("Child's own words: I fell.")).toBeTruthy();
    expect(screen.getByLabelText('Size: 3 × 1.5 cm')).toBeTruthy();
  });

  it('reads sizes and counts the way they are typed', () => {
    expect(parseNumber('', false)).toBeNull();
    expect(parseNumber('2,5', false)).toBe(2.5);
    expect(parseNumber('.5', false)).toBe(0.5);
    expect(parseNumber('0', false)).toBeUndefined();
    expect(parseNumber('-1', false)).toBeUndefined();
    expect(parseNumber('3 cm', false)).toBeUndefined();
    expect(parseNumber('2.5', true)).toBeUndefined();
    expect(parseNumber('3', true)).toBe(3);
  });
});
