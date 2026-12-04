import { useRouter, type Href } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import * as brief from '@/core/db/repos/briefcase';
import { routes } from '@/features/routes';
import { useLiveQuery } from '@/runtime/SessionProvider';
import { Badge, Banner, Button, Card, EmptyState, ListGroup, ListRow, LoadingState, Screen, Section, Text } from '@/ui';
import { dateText } from '@/screens/format';
import { listCaseAssessments, startableOn, type AssessmentListItem } from '../assessments/service';
import { assessmentBadge } from './status';

const IN_PROGRESS = new Set(['draft', 'returned', 'attention', 'sending']);

/** MOB-FORM-01: a case's assessments, those in progress first, and the way to start one. */
export function AssessmentsScreen({ kind, caseId }: { kind: CaseKind; caseId: string }) {
  const router = useRouter();
  const q = useLiveQuery(
    async ({ ctx }) => {
      const c = await brief.getCase(ctx.db, kind, caseId);
      if (!c) return null;
      const [items, startable] = await Promise.all([listCaseAssessments(ctx, kind, caseId), startableOn(ctx, kind, caseId)]);
      return { c: c.data, items, startable, tz: ctx.timeZone };
    },
    ['assessment', 'outbox', 'case_record', 'form_definition'],
    [kind, caseId],
  );
  const data = q.data;
  if (q.error) return <Screen><Banner tone="error">{`Could not read the assessments on this device. ${q.error.message}`}</Banner></Screen>;
  if (data === null) return <Screen><EmptyState icon="briefcase-remove-outline" title="This case is not on the device" /></Screen>;
  if (!data) return <Screen><LoadingState /></Screen>;

  const open = data.items.filter((a) => IN_PROGRESS.has(a.status));
  const done = data.items.filter((a) => !IN_PROGRESS.has(a.status));
  const row = (a: AssessmentListItem, i: number, all: AssessmentListItem[]) => {
    const badge = assessmentBadge(a.status, a.deviceOnly);
    return (
      <ListRow
        key={a.id}
        icon={a.status === 'attention' ? 'alert-circle-outline' : 'clipboard-text-outline'}
        title={a.label}
        detail={[`Updated ${dateText(a.updatedAt, data.tz)}`, a.result ? `Result: ${a.result}` : null, a.status === 'returned' && a.decisionNote ? `Supervisor: ${a.decisionNote}` : null]}
        footer={<Badge label={badge.label} tone={badge.tone} />}
        accessibilityLabel={`${a.label}, ${badge.label}`}
        onPress={() => router.push(routes.assessment(kind, caseId, a.id) as Href)}
        last={i === all.length - 1}
      />
    );
  };

  return (
    <Screen scrollKey={`assessments:${kind}:${caseId}`}>
      <Card>
        <Text variant="subheading">{`${data.c.caseNumber} · ${data.c.caseLabel}`}</Text>
        <Button
          icon="plus"
          label="Start an assessment"
          block
          disabled={data.startable.length === 0}
          hint={data.startable.length === 0 ? 'No assessment can be started on this case.' : undefined}
          onPress={() => router.push(routes.startAssessment(kind, caseId) as Href)}
        />
      </Card>
      <Section title={`In progress (${open.length})`}>
        {open.length ? <ListGroup>{open.map(row)}</ListGroup> : <EmptyState icon="clipboard-text-outline" title="No assessment is in progress" compact />}
      </Section>
      <Section title={`Sent and decided (${done.length})`}>
        {done.length ? <ListGroup>{done.map(row)}</ListGroup> : <EmptyState icon="clipboard-check-outline" title="No sent or decided assessments" compact />}
      </Section>
    </Screen>
  );
}
