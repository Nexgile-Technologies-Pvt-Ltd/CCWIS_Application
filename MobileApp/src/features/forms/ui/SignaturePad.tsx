import { useState } from 'react';
import { Image, PanResponder, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { reportActivity } from '@/runtime/activity';
import { Button, fixedColors, makeStyles, radius, space, Text } from '@/ui';
import { signaturePng, type Point, type Stroke } from './png';

const pathOf = (s: Stroke) => s.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

/**
 * A pad the signer draws on with a finger or stylus (MOB-SIG-01; engine-forms `signature` fields).
 * "Use this signature" gives a PNG data URL. Drawing cannot be done with a screen reader: a typed
 * signature is the accessible method where the agency accepts it.
 */
export function SignaturePad({
  label,
  onDone,
  onCancel,
  fill = false,
}: {
  label: string;
  onDone: (dataUrl: string) => void;
  onCancel?: () => void;
  fill?: boolean;
}) {
  const styles = useStyles();
  // The last stroke grows while the finger is down.
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [responder] = useState(() => {
    const at = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        reportActivity();
        const p = at(e);
        setStrokes((all) => [...all, [p]]);
      },
      onPanResponderMove: (e) => {
        const p = at(e);
        setStrokes((all) => (all.length ? [...all.slice(0, -1), [...all[all.length - 1]!, p]] : [[p]]));
      },
    });
  });

  const onLayout = (e: LayoutChangeEvent) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height });
  const empty = strokes.length === 0;

  return (
    <View style={[styles.wrap, fill && styles.fill]}>
      {fill ? (
        <View style={styles.heading}>
          <Text variant="heading">Draw signature</Text>
          <Text variant="label" muted style={styles.headingLabel}>{label}</Text>
        </View>
      ) : <Text variant="label">{label}</Text>}
      <View
        style={[styles.pad, fill ? styles.fill : styles.compactPad]}
        onLayout={onLayout}
        accessible
        accessibilityLabel={`${label}. Signature pad. Draw the signature with a finger.`}
        accessibilityHint={empty ? 'Nothing drawn yet' : 'A signature is drawn'}
        {...responder.panHandlers}
      >
        <Svg width="100%" height="100%" pointerEvents="none">
          {strokes.map((s, i) => (
            <Path key={i} d={pathOf(s)} stroke={fixedColors.paperInk} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </Svg>
        <View style={styles.line} pointerEvents="none" />
      </View>
      <View style={[styles.actions, fill && styles.landscapeActions]}>
        <Button
          icon="check"
          label="Use this signature"
          block={!fill}
          disabled={empty}
          onPress={() => {
            const url = signaturePng(strokes, size);
            if (url) onDone(url);
          }}
        />
        <Button kind="secondary" icon="eraser" label="Clear" block={!fill} disabled={empty} onPress={() => setStrokes([])} />
        {onCancel ? <Button kind="quiet" label="Cancel" block={!fill} onPress={onCancel} /> : null}
      </View>
    </View>
  );
}

/** A captured drawn signature, shown read-only. */
export function SignatureImage({ uri, label }: { uri: string; label: string }) {
  const styles = useStyles();
  return <Image source={{ uri }} style={styles.image} resizeMode="contain" accessibilityLabel={`${label}: drawn signature`} />;
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: space.sm },
  fill: { flex: 1 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md },
  headingLabel: { flexShrink: 1 },
  compactPad: { height: 200 },
  // White paper and dark ink in both appearances: what is drawn is what is saved (png.ts).
  pad: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: fixedColors.paper,
    overflow: 'hidden',
  },
  line: { position: 'absolute', left: space.lg, right: space.lg, bottom: 40, borderBottomWidth: 1, borderBottomColor: fixedColors.paperLine },
  actions: { gap: space.sm },
  landscapeActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
  image: { height: 100, width: '100%', backgroundColor: fixedColors.paper, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.borderLight },
}));
