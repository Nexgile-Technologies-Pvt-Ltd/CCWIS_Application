import { fireEvent, render, screen } from '@testing-library/react-native';
import { PinPad } from './PinPad';

describe('PinPad', () => {
  it('keeps every digit when taps arrive before the screen draws the last one', async () => {
    const onChange = jest.fn();
    // The screen has not redrawn: `value` is still "1234" for both taps.
    await render(<PinPad value="1234" onChange={onChange} />);
    await fireEvent.press(screen.getByTestId('pin-key-5'));
    await fireEvent.press(screen.getByTestId('pin-key-6'));
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['12345', '123456']);
    // Full: a seventh digit is not added.
    await fireEvent.press(screen.getByTestId('pin-key-7'));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('starts again from what the screen shows when it changes the PIN, such as clearing a wrong one', async () => {
    const onChange = jest.fn();
    const r = await render(<PinPad value="12345" onChange={onChange} />);
    await r.rerender(<PinPad value="" onChange={onChange} />);
    await fireEvent.press(screen.getByTestId('pin-key-9'));
    expect(onChange).toHaveBeenLastCalledWith('9');
    await r.rerender(<PinPad value="9" onChange={onChange} />);
    await fireEvent.press(screen.getByTestId('pin-key-del'));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('ignores taps while disabled', async () => {
    const onChange = jest.fn();
    await render(<PinPad value="" onChange={onChange} disabled />);
    await fireEvent.press(screen.getByTestId('pin-key-1'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
