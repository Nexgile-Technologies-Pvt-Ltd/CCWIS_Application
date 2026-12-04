import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { reportActivity } from '@/runtime/activity';
import { Button, space, Text, useColors } from '@/ui';
import { DICTATION_MESSAGES, type Dictation, type DictationState } from '../speech/dictation';

/**
 * MOB-VIS-05: the talk-to-text toggle beside a narrative field. Its name says which field it fills
 * ("Dictate into Notes"), as the CCWIS web button does; a polite status says when it listens, and
 * words not final yet show as a preview. Dictated words count as activity for the inactivity lock.
 */
export function DictationButton({
  dictation,
  state,
  field,
  label,
  onHeard,
  disabled,
  block = false,
  style,
}: {
  dictation: Dictation;
  state: DictationState;
  field: string;
  label: string;
  onHeard: (text: string) => void;
  disabled?: boolean;
  block?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const listening = state.status !== 'idle' && state.field === field;
  const mine = state.field === field || state.field === null;
  return (
    <View style={[styles.wrap, style]}>
      <Button
        kind={listening ? 'danger' : 'secondary'}
        block={block}
        icon={listening ? 'microphone-off' : 'microphone'}
        label={listening ? 'Stop' : 'Dictate'}
        accessibilityLabel={listening ? `Stop dictation into ${label}` : `Dictate into ${label}`}
        accessibilityState={{ selected: listening, busy: state.status === 'starting', disabled: !!disabled }}
        busy={listening && state.status === 'starting'}
        disabled={disabled}
        onPress={() => {
          reportActivity();
          void dictation.toggle(field, label, (text) => {
            reportActivity();
            onHeard(text);
          });
        }}
      />
      {listening && state.interim ? (
        <Text variant="small" muted accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {state.interim}…
        </Text>
      ) : null}
      {mine && state.message ? (
        <Text variant="small" color={listening ? colors.text : colors.textMuted} accessibilityLiveRegion="polite" accessibilityRole="text">
          {state.message}
        </Text>
      ) : null}
      {mine && state.offerDownload && Platform.OS === 'android' ? (
        <Button kind="quiet" icon="download" label={DICTATION_MESSAGES.downloadOffer} block={block} onPress={() => void dictation.downloadOffline()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { maxWidth: '100%', gap: space.xs, alignItems: 'flex-start' } });
