import { memo, useSyncExternalStore } from 'react';
import { Appearance, StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { Badge } from './components/Badge';
import { Button } from './components/Button';
import { Card } from './components/Card';
import { Field } from './components/Field';
import { Text } from './components/Text';
import { applyAppearancePreference } from './appearance';
import { darkColors, lightColors } from './tokens';

/**
 * React Native's useColorScheme subscribes to the Appearance module with useSyncExternalStore and
 * re-renders its callers when the phone's appearance changes. The Jest preset replaces it with a
 * plain mock; here it is the same kind of subscription over a test value, so changing the value is
 * the phone switching between light and dark while the app is open.
 */
let appearance: 'light' | 'dark' | null = 'light';
const listeners = new Set<() => void>();
function setAppearance(next: 'light' | 'dark' | null) {
  appearance = next;
  for (const l of listeners) l();
}
const useColorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

beforeEach(() => {
  appearance = 'light';
  useColorScheme.mockImplementation(() =>
    useSyncExternalStore(
      (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      () => appearance,
    ),
  );
});
afterEach(() => {
  applyAppearancePreference('system');
  useColorScheme.mockReset().mockReturnValue('light');
});

const style = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

/** A part the parent never re-renders: it must still follow the appearance by itself. */
const Steady = memo(function Steady() {
  return <Text testID="steady">Kept</Text>;
});

function Page() {
  return (
    <Card>
      <Text testID="body">Visit note</Text>
      <Badge label="Sent" tone="success" />
      <Button label="Submit" />
      <Field label="Notes" />
      <Steady />
    </Card>
  );
}

describe('the app follows the phone appearance', () => {
  it('draws light colours when the phone is light', async () => {
    await render(<Page />);
    expect(style(screen.getByTestId('body')).color).toBe(lightColors.text);
    expect(style(screen.getByText('Sent')).color).toBe(lightColors.successDark);
    expect(style(screen.getByText('Submit')).color).toBe(lightColors.onPrimary);
    expect(style(screen.getByTestId('field-Notes')).color).toBe(lightColors.text);
  });

  it('switches every part to dark while open, and back', async () => {
    await render(<Page />);
    await act(async () => setAppearance('dark'));
    expect(style(screen.getByTestId('body')).color).toBe(darkColors.text);
    expect(style(screen.getByTestId('steady')).color).toBe(darkColors.text);
    expect(style(screen.getByText('Sent')).color).toBe(darkColors.successDark);
    expect(style(screen.getByText('Submit')).color).toBe(darkColors.onPrimary);
    const field = screen.getByTestId('field-Notes');
    expect(style(field).color).toBe(darkColors.text);
    expect(style(field).backgroundColor).toBe(darkColors.surfaceMuted);
    expect(field.props.placeholderTextColor).toBe(darkColors.textMuted);

    await act(async () => setAppearance('light'));
    expect(style(screen.getByTestId('steady')).color).toBe(lightColors.text);
    expect(style(screen.getByText('Submit')).color).toBe(lightColors.onPrimary);
  });

  it('treats an unknown appearance as light', async () => {
    await render(<Page />);
    await act(async () => setAppearance(null));
    expect(style(screen.getByTestId('body')).color).toBe(lightColors.text);
  });
});

describe('the Theme choice in More', () => {
  it('keeps the app dark or light whatever the phone is, and System preference follows the phone again', async () => {
    const override = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
    await render(<Page />);
    await act(async () => applyAppearancePreference('dark'));
    expect(style(screen.getByTestId('body')).color).toBe(darkColors.text);
    expect(style(screen.getByTestId('steady')).color).toBe(darkColors.text);
    // The system's own parts (keyboard, pickers, alerts) get the same override.
    expect(override).toHaveBeenLastCalledWith('dark');

    await act(async () => setAppearance('dark'));
    await act(async () => applyAppearancePreference('light'));
    expect(style(screen.getByTestId('body')).color).toBe(lightColors.text);
    expect(override).toHaveBeenLastCalledWith('light');

    await act(async () => applyAppearancePreference('system'));
    expect(style(screen.getByTestId('body')).color).toBe(darkColors.text);
    expect(override).toHaveBeenLastCalledWith('unspecified');
    await act(async () => setAppearance('light'));
    expect(style(screen.getByTestId('steady')).color).toBe(lightColors.text);
    override.mockRestore();
  });
});
