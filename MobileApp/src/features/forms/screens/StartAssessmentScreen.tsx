import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import * as brief from '@/core/db/repos/briefcase';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { personName } from '@/screens/format';
import { Banner, Button, Card, EmptyState, ListGroup, ListRow, Screen, Section, Text } from '@/ui';
import { agencyNow, assessmentChildren } from '../assessments/rules';
import { startAssessment, startableOn } from '../assessments/service';

/** MOB-FORM-01: choose a template the case offers (and the child, for a per-child assessment). */
export function StartAssessmentScreen({ kind, caseId }: { kind: CaseKind; caseId: string }) {
  const s = useAppSession();
  const router = useRouter();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useLiveQuery(
    async ({ ctx }) => {
      const c = await brief.getCase(ctx.db, kind, caseId);
      if (!c) return null;
      const today = agencyNow(ctx.clock.now(), ctx.timeZone).slice(0, 10);
      return { templates: await startableOn(ctx, kind, caseId), children: assessmentChildren(kind, c.data.people, today) };
    },
    ['case_record', 'form_definition', 'ref_data'],
    [kind, caseId],
  );
  const data = q.data;
  if (data === null) return <Screen><EmptyState icon="briefcase-remove-outline" title="This case is not on the device" /></Screen>;
  if (!data) return <Screen><Text muted>Loading…</Text></Screen>;

  const start = async (template: string, childPersonId: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const id = await startAssessment(s.ctx, kind, caseId, template, { childPersonId });
      router.replace(routes.assessment(kind, caseId, id) as Href);
    } catch (e) {
      setError(e instanceof Error && e.message === 'FORM_NOT_ON_DEVICE' ? 'This form is not on the device yet. Sync when CCWIS is reachable, then try again.' : 'The assessment could not be started.');
    } finally {
      setBusy(false);
    }
  };
  const chosen = data.templates.find((t) => t.template === picked);

  return (
    <Screen>
      <Text variant="title">Start an assessment</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {!chosen ? (
        <Section title="Choose the assessment">
          {data.templates.length === 0 ? (
            <EmptyState icon="clipboard-outline" title="No assessment can be started on this case" compact />
          ) : (
            <ListGroup>
              {data.templates.map((t, i) => (
                <ListRow
                  key={t.template}
                  icon="clipboard-plus-outline"
                  title={t.label}
                  detail={[t.perChild ? 'For one child' : null, t.noApproval ? 'Completed without approval' : null, t.formOnDevice ? null : 'Form not on this device yet']}
                  onPress={() => (t.perChild ? setPicked(t.template) : void start(t.template, null))}
                  last={i === data.templates.length - 1}
                />
              ))}
            </ListGroup>
          )}
        </Section>
      ) : (
        <Section title={`${chosen.label}: choose the child`}>
          <Card>
            <Text muted>This assessment is for one child. You can change the child before you submit it.</Text>
          </Card>
          <ListGroup>
            {data.children.map((p, i) => (
              <ListRow key={p.personId} icon="account-child-outline" title={personName(p)} onPress={() => void start(chosen.template, p.personId)} last={i === data.children.length - 1} />
            ))}
          </ListGroup>
          <Button kind="secondary" label="Choose another assessment" disabled={busy} onPress={() => setPicked(null)} />
        </Section>
      )}
    </Screen>
  );
}
