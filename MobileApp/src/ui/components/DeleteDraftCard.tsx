import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../theme';
import { Button } from './Button';
import { Card } from './Card';
import { Icon } from './Icon';
import { Text } from './Text';

export function DeleteDraftCard({
  title,
  description,
  keepLabel,
  deleteLabel,
  onKeep,
  onDelete,
}: {
  title: string;
  description: string;
  keepLabel: string;
  deleteLabel: string;
  onKeep: () => void;
  onDelete: () => void;
}) {
  return (
    <Card style={styles.card}>
      <View style={styles.message}>
        <View style={styles.icon}>
          <Icon name="delete-outline" size={22} color={colors.error} />
        </View>
        <View style={styles.body} accessibilityLiveRegion="polite">
          <Text variant="subheading" accessibilityRole="header">{title}</Text>
          <Text variant="small" muted>{description}</Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Button kind="secondary" label={keepLabel} style={styles.action} onPress={onKeep} />
        <Button kind="danger" label={deleteLabel} style={styles.action} onPress={onDelete} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg },
  message: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  icon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.errorLight, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: space.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { flexBasis: 104, flexGrow: 1 },
});
