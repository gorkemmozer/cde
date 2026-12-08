import type { Attachment } from '@cde/shared';
import {
  Anchor,
  Button,
  FileButton,
  Group,
  Image,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
} from '@mantine/core';
import { useState } from 'react';
import {
  useAttachmentDownload,
  useAttachmentPreview,
  useAttachmentUploaderPorts,
} from '../api/hooks.js';
import { formatBytes } from '../labels.js';
import { uploadFile, xhrPutPart } from '../upload/uploader.js';
import { ErrorAlert } from './ErrorAlert.js';

const IMAGE = /^image\/(png|jpeg|gif|webp)$/;

/**
 * Kayıt ekleri (Issue 2.3, RFI 3.1c): dosya yükleme akışıyla (presigned) eklenir; görseller
 * önizlenir, diğerleri indirilir. Kim ekleyip silebileceği kaydın aracına göre dışarıdan gelir;
 * API yine her isteği denetler.
 */
export function RecordAttachments({
  tool,
  recordId,
  attachments,
  canAdd,
  canRemove,
  onRemove,
  onChanged,
}: {
  tool: 'issues' | 'rfis';
  recordId: string;
  attachments: Attachment[];
  canAdd: boolean;
  canRemove: (a: Attachment) => boolean;
  onRemove: (a: Attachment) => void;
  onChanged: () => unknown;
}) {
  const ports = useAttachmentUploaderPorts(tool);
  const download = useAttachmentDownload();
  const [uploading, setUploading] = useState<string[]>([]);
  const [error, setError] = useState<unknown>();

  const add = (files: File[]) => {
    setError(undefined);
    for (const file of files) {
      setUploading((u) => [...u, file.name]);
      void uploadFile({ ...ports, putPart: xhrPutPart }, recordId, file)
        .catch((e: unknown) => setError(e))
        .finally(() => {
          setUploading((u) => u.filter((n) => n !== file.name));
          // Ek listesi ve etkinlik yenilensin
          void onChanged();
        });
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text fw={600} size="sm">
          Attachments
        </Text>
        {canAdd && (
          <FileButton onChange={add} multiple>
            {(props) => (
              <Button size="xs" variant="light" {...props}>
                Add files or photos
              </Button>
            )}
          </FileButton>
        )}
      </Group>
      <ErrorAlert error={error ?? download.error} />
      {uploading.map((n) => (
        <Text key={n} size="xs" c="dimmed">
          Uploading: {n}
        </Text>
      ))}
      {attachments.length === 0 && uploading.length === 0 && (
        <Text size="sm" c="dimmed">
          No attachments.
        </Text>
      )}
      <SimpleGrid cols={2} spacing="xs">
        {attachments.map((a) => (
          <Stack key={a.id} gap={2} data-testid={`attachment-${a.name}`}>
            {IMAGE.test(a.contentType) && <Preview id={a.id} name={a.name} />}
            <Anchor
              size="sm"
              component="button"
              type="button"
              onClick={() => download.mutate(a.id)}
            >
              {a.name}
            </Anchor>
            <Group gap={4}>
              <Text size="xs" c="dimmed">
                {formatBytes(a.sizeBytes)}
              </Text>
              {canRemove(a) && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="red"
                  aria-label={`Delete attachment ${a.name}`}
                  onClick={() => onRemove(a)}
                >
                  Delete
                </Button>
              )}
            </Group>
          </Stack>
        ))}
      </SimpleGrid>
    </Stack>
  );
}

function Preview({ id, name }: { id: string; name: string }) {
  const url = useAttachmentPreview(id, true);
  if (!url.data) return <Skeleton h={90} />;
  return <Image src={url.data.url} alt={name} h={90} fit="contain" radius="sm" />;
}
