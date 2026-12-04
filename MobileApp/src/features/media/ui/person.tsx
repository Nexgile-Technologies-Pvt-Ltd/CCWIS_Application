import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { useLiveQuery } from '@/runtime/SessionProvider';
import { Icon, makeStyles, Text, useColors } from '@/ui';
import { personPhoto, readKept } from '../documents';
import { toDataUri, useMediaContext } from './hooks';

/**
 * A person's photo (MOB-SUM-02), where the person-photo category is permitted: CCWIS gives the photo's
 * document id only to a worker who may see it, and the app keeps the photo in the vault after a sync
 * (documents.ts syncPersonPhotos). Until it is on the device: "photo on file".
 */
export function usePersonPhoto(personId: string, photoDocumentId: string | null | undefined) {
  const ctx = useMediaContext();
  const q = useLiveQuery((s) => personPhoto(s.db, personId, photoDocumentId), ['kept_document'], [personId, photoDocumentId]);
  const kept = q.data?.state === 'kept' ? q.data : null;
  const [img, setImg] = useState<{ id: string; uri: string } | null>(null);

  useEffect(() => {
    if (!kept) return;
    let live = true;
    readKept(ctx, kept.documentId).then(
      (bytes) => {
        if (live) setImg({ id: kept.documentId, uri: toDataUri(bytes, kept.contentType) });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [ctx, kept]);

  return {
    state: q.data?.state ?? (photoDocumentId ? 'on-file' : 'none'),
    uri: kept && img?.id === kept.documentId ? img.uri : null,
  };
}

/** The photo in a circle, or a person icon. */
export function PersonAvatar({ personId, photoDocumentId, name, size = 56 }: { personId: string; photoDocumentId?: string | null; name: string; size?: number }) {
  const colors = useColors();
  const styles = useStyles();
  const photo = usePersonPhoto(personId, photoDocumentId);
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (photo.uri) return <Image source={{ uri: photo.uri }} style={[round, styles.image]} accessibilityLabel={`Photo of ${name}`} accessibilityIgnoresInvertColors />;
  return (
    <View style={[round, styles.icon]} accessible={false}>
      <Icon name={photo.state === 'on-file' ? 'account-box-outline' : 'account'} size={Math.round(size * 0.6)} color={colors.primary} />
    </View>
  );
}

/** "Photo on file" while the photo is not on this device yet (offline, low-bandwidth, still checking). */
export function PersonPhotoNote({ personId, photoDocumentId }: { personId: string; photoDocumentId?: string | null }) {
  const photo = usePersonPhoto(personId, photoDocumentId);
  if (photo.state !== 'on-file') return null;
  return (
    <Text variant="small" muted>
      A photo is on file in CCWIS. It shows here once it is on this device.
    </Text>
  );
}

const useStyles = makeStyles((colors) => ({
  image: { backgroundColor: colors.borderLight },
  icon: { backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
}));
