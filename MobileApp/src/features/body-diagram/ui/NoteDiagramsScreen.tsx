import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { useScreenProtection } from '@/platform/privacy';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { Badge, Banner, EmptyState, ListGroup, ListRow, LoadingState, Screen, Section, Text } from '@/ui';
import { startDiagram } from '../service';
import { noteDiagramsView } from '../view-model';
import { errorText } from './messages';

/**
 * From an open contact note, choose Body diagram and pick a child who is on the case (functional
 * spec §5.1). One diagram per child per note; the note's diagrams are listed with their state.
 */
export function NoteDiagramsScreen({ contactId }: { contactId: string }) {
  useScreenProtection('body-diagram');
  const s = useAppSession();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = useLiveQuery(({ db, clock }) => noteDiagramsView(db, contactId, clock.now()), ['body_diagram', 'contact', 'case_record', 'meta'], [contactId]);
  const v = q.data;

  const open = (id: string) => router.push(routes.bodyDiagramEdit(id) as Href);

  const start = async (personId: string) => {
    setBusy(personId);
    setError(null);
    try {
      open(await startDiagram(s.ctx, contactId, personId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (!v) return <Screen>{q.error ? <Banner tone="error">{errorText(q.error)}</Banner> : <LoadingState />}</Screen>;
  if (!v.access.read)
    return (
      <Screen>
        <EmptyState icon="lock-outline" title="You do not have access to body diagrams">
          Body diagrams can be seen only by staff who can read the case and the injury records category.
        </EmptyState>
      </Screen>
    );
  if (!v.note)
    return (
      <Screen>
        <EmptyState icon="file-question-outline" title="This visit note is not on this device" />
      </Screen>
    );

  const free = v.children.filter((c) => !c.diagramId);
  const canStart = v.note.open && v.access.record;

  return (
    <Screen>
      <Text variant="title">Body diagram</Text>
      {v.note.caseNumber ? <Text muted>{`Case ${v.note.caseNumber}`}</Text> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}

      <Section title={`Diagrams on this note (${v.diagrams.length})`}>
        {v.diagrams.length === 0 ? (
          <EmptyState icon="human-handsup" title="No diagram yet" compact />
        ) : (
          <ListGroup>
            {v.diagrams.map((r, i) => (
              <ListRow
                key={r.diagram.id}
                icon="human-handsup"
                title={r.childName}
                detail={[r.summary, r.status.detail]}
                trailing={<Badge label={r.status.label} tone={r.status.tone} />}
                onPress={() => open(r.diagram.id)}
                accessibilityLabel={`${r.childName}. ${r.status.label}. ${r.summary}. ${r.status.detail}`}
                last={i === v.diagrams.length - 1}
              />
            ))}
          </ListGroup>
        )}
      </Section>

      {canStart ? (
        <Section title="Start a diagram">
          <Text variant="small" muted>
            Choose a child who is on the case.
          </Text>
          {free.length === 0 ? (
            <EmptyState
              icon="account-multiple-outline"
              title={v.children.length === 0 ? 'No people on this case are on this device' : 'Every person on the case has a diagram on this note'}
              compact
            />
          ) : (
            <ListGroup>
              {free.map((c, i) => (
                <ListRow
                  key={c.personId}
                  icon={busy === c.personId ? 'progress-clock' : 'plus-circle-outline'}
                  title={c.name}
                  detail={c.detail ?? undefined}
                  onPress={busy ? undefined : () => void start(c.personId)}
                  accessibilityLabel={`Start a body diagram for ${c.name}${c.detail ? `, ${c.detail}` : ''}`}
                  last={i === free.length - 1}
                />
              ))}
            </ListGroup>
          )}
        </Section>
      ) : !v.note.open ? (
        <Banner tone="info">The note has been submitted. To change a diagram, open it and choose Correct this diagram.</Banner>
      ) : null}
    </Screen>
  );
}

