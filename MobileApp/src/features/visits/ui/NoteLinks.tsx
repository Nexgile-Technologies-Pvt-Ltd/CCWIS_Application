import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { CaseKind } from '@/core/api/types';
import { bodyDiagramAccess } from '@/features/body-diagram';
import { listOwnerAttachments, OWNER } from '@/features/media/api';
import { routes } from '@/features/routes';
import type { ServiceContext } from '@/services/context';
import { Button, space } from '@/ui';

interface Extras {
  files: number;
  bodyDiagram: boolean;
}

/** How many files the note has, and whether this worker may see body diagrams; follows changes. */
function useNoteExtras(ctx: ServiceContext, contactId: string): Extras | null {
  const [extras, setExtras] = useState<Extras | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const [files, access] = await Promise.all([listOwnerAttachments(ctx.db, { type: OWNER.contact, id: contactId }), bodyDiagramAccess(ctx.db)]);
      if (live) setExtras({ files: files.length, bodyDiagram: access.read });
    };
    void load();
    const off = ctx.db.onChange((tables) => {
      // A sync pull refreshes the worker's permissions along with the cases.
      if (tables.has('attachment') || tables.has('case_record')) void load();
    });
    return () => {
      live = false;
      off();
    };
  }, [ctx, contactId]);
  return extras;
}

/**
 * The note's photos, videos, scans and files (MOB-ATT, through the media feature) and its body
 * diagrams (MOB-BODY, shown only to workers with the injury category, MOB-BODY-10). Files added to a
 * draft wait on the device and upload once CCWIS has the note.
 */
export function NoteLinks({
  ctx,
  contactId,
  kind,
  caseId,
  label,
  fill = false,
  onOpen,
}: {
  ctx: ServiceContext;
  contactId: string;
  kind: CaseKind;
  caseId: string;
  /** The heading of the file list, for example "Visit note, Dec 3, 2026". */
  label: string;
  /** Fill the width with evenly sized actions, wrapping them on smaller screens. */
  fill?: boolean;
  onOpen(href: string): void;
}) {
  const extras = useNoteExtras(ctx, contactId);
  const { fontScale } = useWindowDimensions();
  if (!extras) return null;
  const files = extras.files === 0 ? 'Photos and files' : `Photos and files (${extras.files})`;
  const actionStyle = fill ? [styles.action, { flexBasis: (extras.files ? 184 : 160) * fontScale }] : undefined;
  return (
    <View style={styles.row}>
      <Button
        kind="secondary"
        icon={fill ? 'paperclip' : 'camera-outline'}
        label={files}
        style={actionStyle}
        hint="Take photos or video, scan paper or attach files to this note"
        onPress={() => onOpen(routes.media({ kind, caseId, ownerType: OWNER.contact, ownerId: contactId, label }))}
      />
      {extras.bodyDiagram ? (
        <Button
          kind="secondary"
          icon="human-handsdown"
          label="Body diagram"
          style={actionStyle}
          hint="Mark injuries on a body outline"
          onPress={() => onOpen(routes.bodyDiagram(contactId))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { flexGrow: 1, flexShrink: 1 },
});
