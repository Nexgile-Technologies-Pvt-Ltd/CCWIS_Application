import { useWindowDimensions, View } from 'react-native';
import type { CaseCard, DueItem } from '@/services/briefcase';
import { Badge, Card, elevation, Icon, type IconName, layoutFor, makeStyles, radius, space, Text, useColors } from '@/ui';
import { agoText, caseTypeLabel, dateText, dueText, plural } from '../format';

/** Small pieces shared by My Day, Cases and the case summary. */

export function StatTile({
  label,
  value,
  icon,
  detail,
  tone,
  summary = false,
}: {
  label: string;
  value: number;
  icon: IconName;
  detail?: string;
  tone?: 'error' | 'warning';
  summary?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { width, height, fontScale } = useWindowDimensions();
  const { gutter, isTablet } = layoutFor(width, height);
  const minWidth = Math.min(132 * fontScale, width - 2 * gutter);
  const color = tone === 'error' ? colors.errorDark : tone === 'warning' ? colors.warningDark : colors.primaryDark;
  const tint = tone === 'error' ? colors.errorLight : tone === 'warning' ? colors.warningLight : colors.primaryLight;
  const tileIcon = (
    <View style={[styles.tileIcon, { backgroundColor: tint }]}>
      <Icon name={icon} size={20} color={color} />
    </View>
  );
  const count = (
    <Text variant="metric" color={colors.primaryDeep} numberOfLines={1} adjustsFontSizeToFit style={styles.tileValue}>
      {String(value)}
    </Text>
  );
  return (
    <View
      style={[styles.tile, summary ? styles.summaryTile : { flexBasis: isTablet ? '23%' : '45%', minWidth }]}
      accessible
      accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ''}`}
    >
      {summary ? (
        <View style={styles.tileHeader}>
          {tileIcon}
          <Text variant="subheading" color={colors.primaryDeep} style={styles.flex}>{label}</Text>
          {count}
        </View>
      ) : (
        <>
          <View style={styles.tileHeader}>
            {count}
            {tileIcon}
          </View>
          <Text variant="label" color={colors.textMuted}>{label}</Text>
          {detail ? <Badge label={detail} tone={tone} /> : null}
        </>
      )}
    </View>
  );
}

export function StatGrid({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  return <View style={styles.grid}>{children}</View>;
}

export function dueTone(d: DueItem): 'error' | 'warning' | 'info' {
  if (d.overdue) return 'error';
  if (d.alert) return 'warning';
  return 'info';
}

export function DueLine({
  item,
  now,
  timeZone,
  onPress,
  distance,
}: {
  item: DueItem;
  now: number;
  timeZone: string;
  onPress?: () => void;
  /** C19 (MOB-GEO-02): how far the task's home is from the worker, when known ("2.4 mi away"). */
  distance?: string | null;
}) {
  const colors = useColors();
  const styles = useStyles();
  const icon: IconName = item.kind === 'response' ? 'timer-outline' : item.kind === 'monthly-visit' ? 'home-account' : 'calendar-clock';
  const when = item.dueAt ? dueText(item.dueAt, now, timeZone) : null;
  const tone = dueTone(item);
  const iconColor = { error: colors.error, warning: colors.warningDark, info: colors.primary }[tone];
  const iconBackground = { error: colors.errorLight, warning: colors.warningLight, info: colors.primaryLight }[tone];
  const status = item.overdue ? 'Overdue' : item.kind === 'monthly-visit' ? 'Due this month' : item.alert ? 'Alert' : null;
  const timing = [item.kind === 'monthly-visit' && item.alert && !item.overdue ? 'From day 20' : null, when?.short, distance].filter(Boolean).join(' · ');
  const caseLabel = `${item.caseNumber} · ${item.caseLabel}`;
  const content = (
    <>
      <View style={styles.dueHeading}>
        <View style={[styles.dueIcon, { backgroundColor: iconBackground }]}>
          <Icon name={icon} size={20} color={iconColor} />
        </View>
        <View style={styles.dueBody}>
          <Text variant={onPress ? 'subheading' : 'label'}>{item.label}</Text>
          {onPress ? <Text variant="small" muted>{caseLabel}</Text> : null}
        </View>
        {onPress ? <Icon name="chevron-right" color={colors.textMuted} /> : null}
      </View>
      {when || timing || status ? (
        <View style={[styles.dueDetails, onPress && styles.dueFooter]}>
          {when || timing ? (
            <View style={styles.deadline}>
              {when ? <Text variant="label" color={item.overdue ? colors.errorDark : colors.text}>{when.exact}</Text> : null}
              {timing ? <Text variant="caption" muted>{timing}</Text> : null}
            </View>
          ) : null}
          {status ? <Badge label={status} tone={tone} /> : null}
        </View>
      ) : null}
    </>
  );
  if (!onPress) return <View style={styles.due}>{content}</View>;
  return (
    <Card
      accent={item.overdue ? colors.error : item.alert ? colors.warning : undefined}
      accessibilityLabel={[`Open ${caseLabel}`, item.label, status, when?.exact, timing].filter(Boolean).join(', ')}
      onPress={onPress}
      style={styles.dueCard}
    >
      {content}
    </Card>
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
  const colors = useColors();
  const styles = useStyles();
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

const useStyles = makeStyles((colors) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: space.md,
    gap: space.sm,
    ...elevation.card,
  },
  tileHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  tileIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  tileValue: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  summaryTile: { flexBasis: '100%', backgroundColor: colors.infoLight, borderColor: colors.infoBorder, padding: space.lg },
  due: { gap: space.sm, paddingVertical: space.xs },
  dueCard: { gap: space.md },
  dueIcon: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  dueBody: { flex: 1, gap: space.xs },
  dueHeading: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  dueDetails: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  dueFooter: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.md },
  deadline: { flexBasis: 142, flexGrow: 1, gap: space.xxs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
  selected: { borderColor: colors.primary, borderWidth: 2 },
}));
