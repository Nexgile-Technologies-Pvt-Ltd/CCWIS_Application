import { useWindowDimensions, View } from 'react-native';
import { makeStyles, radius, space, useColors } from '../theme';
import { Button } from './Button';
import { Card } from './Card';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function ConfirmationCard({
  title,
  description,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
  icon = 'delete-outline',
  busy,
  cancelDisabled,
}: {
  title: string;
  description?: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  icon?: IconName;
  busy?: boolean;
  cancelDisabled?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const actionWidth = Math.max(124, 8 * Math.max(cancelLabel.length, confirmLabel.length) + 2 * space.md);
  const actionStyle = [styles.action, { flexBasis: actionWidth * fontScale }];
  return (
    <Card style={styles.card}>
      <View style={styles.message}>
        <View style={styles.icon}>
          <Icon name={icon} size={22} color={colors.error} />
        </View>
        <View style={styles.body} accessibilityLiveRegion="polite">
          <Text variant="subheading" accessibilityRole="header">{title}</Text>
          {description ? <Text variant="small" muted>{description}</Text> : null}
        </View>
      </View>
      <View style={styles.actions}>
        <Button kind="secondary" label={cancelLabel} style={actionStyle} onPress={onCancel} disabled={cancelDisabled} />
        <Button kind="danger" label={confirmLabel} style={actionStyle} onPress={onConfirm} busy={busy} />
      </View>
    </Card>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { gap: space.lg, borderColor: colors.errorBorder },
  message: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  icon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.errorLight, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: space.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { flexGrow: 1 },
}));
