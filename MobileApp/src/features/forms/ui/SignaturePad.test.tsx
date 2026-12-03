import { fireEvent, render, screen } from '@testing-library/react-native';
import { SignaturePad } from './SignaturePad';

/** A touch as React Native's responder system reports it (PanResponder reads the touch history). */
function touch(x: number, y: number, t: number, active: boolean) {
  const record = { touchActive: active, startPageX: 10, startPageY: 20, startTimeStamp: 1, currentPageX: x, currentPageY: y, currentTimeStamp: t, previousPageX: x, previousPageY: y, previousTimeStamp: t };
  return {
    nativeEvent: { locationX: x, locationY: y, pageX: x, pageY: y, timestamp: t, identifier: 0, touches: [], changedTouches: [] },
    touchHistory: { touchBank: [record], numberActiveTouches: active ? 1 : 0, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: t },
  };
}

describe('the signature pad (MOB-SIG-01)', () => {
  it('cannot be used until something is drawn, then gives a PNG data URL', async () => {
    const done = jest.fn();
    await render(<SignaturePad label="Signature drawing area for Grace Okafor" onDone={done} />);
    const use = screen.getByRole('button', { name: 'Use this signature' });
    expect(use).toBeDisabled();
    const pad = screen.getByLabelText(/Signature drawing area for Grace Okafor\. Signature pad/);
    await fireEvent(pad, 'layout', { nativeEvent: { layout: { width: 300, height: 200, x: 0, y: 0 } } });
    await fireEvent(pad, 'responderGrant', touch(10, 20, 1, true));
    await fireEvent(pad, 'responderMove', touch(120, 80, 2, true));
    await fireEvent(pad, 'responderRelease', touch(120, 80, 3, false));
    await fireEvent.press(screen.getByRole('button', { name: 'Use this signature' }));
    expect(done).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/));
  });
});
