import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, MIN_TOUCH, space, Text } from '@/ui';
import { READ_ALOUD_MESSAGES, type ReadAloud, type ReadAloudState } from '../read-aloud/read-aloud';

/**
 * MOB-VIS-09: read a note or report aloud with the device's text-to-speech; press again to stop.
 * On iOS, expo-speech is silent while the device is in silent mode (Expo SDK 58 docs), so the hint
 * says so while reading.
 */
export function ReadAloudButton({
  reader,
  state,
  readKey,
  text,
  what,
  prominent = false,
  block = false,
  style,
}: {
  reader: ReadAloud;
  state: ReadAloudState;
  /** What is read (a note id or a report key). */
  readKey: string;
  text: () => string;
  /** For the button's accessible name, e.g. "this note". */
  what: string;
  /** Emphasize playback on a read-only note. */
  prominent?: boolean;
  block?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const speaking = state.speaking === readKey;
  return (
    <View style={[styles.wrap, style]}>
      <Button
        kind={prominent ? 'primary' : 'secondary'}
        block={block}
        icon={speaking ? 'stop' : 'volume-high'}
        label={speaking ? READ_ALOUD_MESSAGES.stop : READ_ALOUD_MESSAGES.read}
        accessibilityLabel={speaking ? `Stop reading ${what}` : `Read ${what} aloud`}
        accessibilityState={{ selected: speaking }}
        onPress={() => void reader.toggle(readKey, text())}
      />
      {speaking && Platform.OS === 'ios' ? (
        <Text variant="small" muted>
          {READ_ALOUD_MESSAGES.iosSilent}
        </Text>
      ) : null}
      {state.last === readKey && !speaking && state.message ? (
        <Text variant="small" muted accessibilityLiveRegion="polite">
          {state.message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { minHeight: MIN_TOUCH, maxWidth: '100%', gap: space.xs, alignItems: 'flex-start' } });
