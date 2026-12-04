import { StyleSheet, View } from 'react-native';
import type { CaseCard, DueItem } from '@/services/briefcase';
import { Badge, Card, colors, elevation, Icon, radius, space, Text, useLayout, type IconName } from '@/ui';
import { agoText, caseTypeLabel, dateText, dueText, plural } from '../format';

/** Small pieces shared by My Day, Cases and the case summary. */

export function StatTile({ label, value, detail, tone }: { label: string; value: number; detail?: string; tone?: 'error' | 'warning' }) {
  const layout = useLayout();
  const accent = tone === 'error' ? colors.error : tone === 'warning' ? colors.warning : colors.primary;
  return (
    <View
      style={[styles.tile, { flexBasis: layout.isTablet ? '18%' : '46%', borderTopColor: accent }]}
      accessible
      accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ''}`}
    >
      <Text variant="metric">{String(value)}</Text>
      <Text variant="small" muted>
        {label}
      </Text>
      {detail ? (
        <Text variant="caption" color={tone === 'error' ? colors.error : colors.textMuted}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

export function StatGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

export function dueTone(d: DueItem): 'error' | 'warning' | 'info' {
  if (d.overdue) return 'error';
  if (d.alert) return 'warning';
  return 'info';
}

export function DueLine({ item, now, timeZone, showCase }: { item: DueItem; now: number; timeZone: string; showCase?: boolean }) {
  const icon: IconName = item.kind === 'response' ? 'timer-outline' : item.kind === 'monthly-visit' ? 'home-account' : 'calendar-clock';
  const when = item.dueAt ? dueText(item.dueAt, now, timeZone) : null;
  const status = item.overdue ? 'Overdue' : item.kind === 'monthly-visit' ? (item.alert ? 'Due this month (from day 20)' : 'Due this month') : null;
  return (
    <View style={styles.due}>
      <Icon name={icon} color={item.overdue ? colors.error : colors.primary} />
      <View style={styles.dueBody}>
        <Text variant="label">{item.label}</Text>
        {showCase ? (
          <Text variant="small" muted>
            {`${item.caseNumber} ${item.caseLabel}`}
          </Text>
        ) : null}
        <Text variant="small" color={item.overdue ? colors.error : colors.textMuted}>
          {[status, when ? `${when.short} (${when.exact})` : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {item.overdue ? <Badge label="Overdue" tone="error" /> : item.alert ? <Badge label="Alert" tone="warning" /> : null}
    </View>
  );
}

/** A case in a list: number, family, type, what is due, and its offline copy (MOB-CASE-01, -02). */
export function CaseRow({
  c,
  now,
  timeZone,
  onPress,
  selected,
}: {
  c: CaseCard;
  now: number;
  timeZone: string;
  onPress: () => void;
  selected?: boolean;
}) {
  const accent = c.due?.overdue ? colors.error : c.alertCount > 0 ? colors.warning : undefined;
  const due = c.due ? `${c.due.label}${c.due.dueAt ? `, ${dueText(c.due.dueAt, now, timeZone).short}` : ''}` : 'Nothing due';
  const offline = `On this device · refreshed ${agoText(c.refreshedAt, now)} · offline copy until ${dateText(c.expiresAt, timeZone)}`;
  return (
    <Card
      onPress={onPress}
      accent={accent}
      style={selected ? styles.selected : undefined}
      accessibilityLabel={`${c.caseNumber}, ${c.caseLabel}, ${caseTypeLabel(c.kind)}, ${c.statusLabel}. ${due}. ${offline}${c.unsent ? `. ${plural(c.unsent, 'item')} waiting to send` : ''}`}
    >
      <View style={styles.head}>
        <Text variant="subheading" style={styles.flex}>
          {c.caseLabel}
        </Text>
        {c.warnings > 0 ? <Badge label={plural(c.warnings, 'warning')} tone="warning" icon="alert-outline" /> : null}
      </View>
      <Text variant="small" muted>
        {`${c.caseNumber} · ${caseTypeLabel(c.kind)}${c.pathway ? ` · ${c.pathway}` : ''} · ${c.statusLabel}`}
      </Text>
      <Text variant="small" color={c.due?.overdue ? colors.error : colors.text}>
        {due}
      </Text>
      <View style={styles.badges}>
        <Badge label="On device" tone="success" icon="cellphone-check" />
        {c.addedByWorker ? <Badge label="Added by you" /> : null}
        {c.unsent ? <Badge label={`${c.unsent} unsent`} tone="info" /> : null}
        {c.drafts ? <Badge label={plural(c.drafts, 'draft')} tone="info" /> : null}
        {c.removalPending ? <Badge label="Leaving device after sync" tone="warning" /> : null}
      </View>
      <Text variant="caption" muted>
        {offline}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderTopWidth: 3,
    padding: space.md,
    gap: space.xxs,
    minWidth: 140,
    ...elevation.card,
  },
  due: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.sm },
  dueBody: { flex: 1, gap: space.xxs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
  selected: { borderColor: colors.primary, borderWidth: 2 },
});
