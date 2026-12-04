import { useEffect, useRef, useState } from 'react';
import type { CaseKind } from '@/core/api/types';
import type { ServiceContext } from '@/services/context';
import { Banner, LoadingState, Screen } from '@/ui';
import { VisitForm } from '../visit-form';

export interface NewVisitScreenProps {
  ctx: ServiceContext;
  kind: string | undefined;
  caseId: string | undefined;
  /** The draft is on the device; open it (replace this screen so Back returns to the case). */
  onCreated(contactId: string): void;
}

const isKind = (k: string | undefined): k is CaseKind => k === 'cps' || k === 'service';

/**
 * "Record a visit" (MOB-VIS-01): makes the draft on the device at once, before anything is typed,
 * so that nothing entered is lost if the app closes (MOB-VIS-03). Works offline.
 */
export function NewVisitScreen({ ctx, kind, caseId, onCreated }: NewVisitScreenProps) {
  const [failure, setFailure] = useState<string | null>(null);
  const started = useRef(false);
  const done = useRef(onCreated);
  useEffect(() => {
    done.current = onCreated;
  });

  useEffect(() => {
    if (started.current || !isKind(kind) || !caseId) return;
    started.current = true;
    VisitForm.create(ctx, kind, caseId).then(
      (id) => done.current(id),
      (err: Error) =>
        setFailure(
          err.message === 'CASE_NOT_ON_DEVICE'
            ? 'This case is not on this device. Add it to your cases while connected, then record the visit.'
            : `The note could not be started on this device. ${err.message}`,
        ),
    );
  }, [ctx, kind, caseId]);

  const problem = isKind(kind) && caseId ? failure : 'This link does not name a case.';
  return (
    <Screen>
      {problem ? (
        <Banner tone="error" title="The visit note was not started">
          {problem}
        </Banner>
      ) : (
        <LoadingState label="Starting the note…" />
      )}
    </Screen>
  );
}
