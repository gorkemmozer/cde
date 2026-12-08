// Toplu indirme (dilim 2.10c, ADR 0022; Forma: Download Source Files): seçilen dosya ve klasörler ZIP
// olarak; doğrudan seçilen dosyaların adına en çok 5 öznitelik eklenebilir.
import {
  appendToFileName,
  NAME_ATTRIBUTE_LIMIT,
  NAME_DELIMITER_LABELS,
  NAME_DELIMITERS,
  SYSTEM_NAME_ATTRIBUTE_LABELS,
  SYSTEM_NAME_ATTRIBUTES,
  type NameAttribute,
  type NameDelimiter,
} from '@cde/shared';
import { Button, Group, Modal, MultiSelect, Select, Stack, Switch, Text } from '@mantine/core';
import { useState } from 'react';
import { useFileAttributes, useZipDownload } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

/** Seçenek değeri: "system:version" / "custom:<id>" */
const toAttr = (v: string): NameAttribute | null => {
  const [kind, rest] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
  if (kind === 'custom') return { kind: 'custom', id: rest };
  const key = SYSTEM_NAME_ATTRIBUTES.find((k) => k === rest);
  return kind === 'system' && key ? { kind: 'system', key } : null;
};

export function ZipDownloadModal({
  projectId,
  documents,
  folders,
  opened,
  onClose,
  onDownloaded,
}: {
  projectId: string;
  documents: { id: string; name: string }[];
  folders: { id: string; name: string }[];
  opened: boolean;
  onClose: () => void;
  onDownloaded: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Download files">
      {opened && (
        <ZipForm
          projectId={projectId}
          documents={documents}
          folders={folders}
          onCancel={onClose}
          onDone={() => {
            onDownloaded();
            onClose();
          }}
        />
      )}
    </Modal>
  );
}

/** Dosya adına öznitelik ekleme durumu (ZIP ve PDF dışa aktarmada ortak) */
export function useNameFormat(projectId: string) {
  const attributes = useFileAttributes(projectId);
  const [append, setAppend] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [delimiter, setDelimiter] = useState<NameDelimiter>('_');
  const options = [
    {
      group: 'System',
      items: SYSTEM_NAME_ATTRIBUTES.map((k) => ({
        value: `system:${k}`,
        label: SYSTEM_NAME_ATTRIBUTE_LABELS[k],
      })),
    },
    {
      group: 'Attributes',
      items: (attributes.data ?? []).map((a) => ({ value: `custom:${a.id}`, label: a.name })),
    },
  ];
  const nameAttributes = append
    ? picked.map(toAttr).filter((a): a is NameAttribute => a !== null)
    : [];
  return { append, setAppend, picked, setPicked, delimiter, setDelimiter, options, nameAttributes };
}

export function NameFormatFields({
  format: f,
  sample,
}: {
  format: ReturnType<typeof useNameFormat>;
  sample: string;
}) {
  const labelOf = (v: string) =>
    f.options.flatMap((g) => g.items).find((i) => i.value === v)?.label ?? v;
  return (
    <>
      <Switch
        label="Add attribute values to file names"
        checked={f.append}
        onChange={(e) => {
          const on = e.currentTarget.checked;
          f.setAppend(on);
        }}
      />
      {f.append && (
        <>
          <MultiSelect
            label="Attributes"
            description={`Up to ${NAME_ATTRIBUTE_LIMIT}, in the order you pick them. Added only to files you selected directly.`}
            data={f.options}
            value={f.picked}
            onChange={f.setPicked}
            maxValues={NAME_ATTRIBUTE_LIMIT}
            searchable
          />
          <Select
            label="Separator"
            data={NAME_DELIMITERS.map((d) => ({ value: d, label: NAME_DELIMITER_LABELS[d] }))}
            value={f.delimiter}
            allowDeselect={false}
            onChange={(v) => v && f.setDelimiter(v as NameDelimiter)}
          />
          <Text size="sm" c="dimmed" data-testid="zip-name-format">
            Format: {appendToFileName(sample, f.picked.map(labelOf), f.delimiter)}
          </Text>
        </>
      )}
    </>
  );
}

function ZipForm({
  projectId,
  documents,
  folders,
  onCancel,
  onDone,
}: {
  projectId: string;
  documents: { id: string; name: string }[];
  folders: { id: string; name: string }[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const download = useZipDownload(projectId);
  const format = useNameFormat(projectId);
  return (
    <Stack>
      <Text size="sm" data-testid="zip-summary">
        {[
          documents.length && `${documents.length} ${documents.length === 1 ? 'file' : 'files'}`,
          folders.length &&
            `${folders.length} ${folders.length === 1 ? 'folder' : 'folders'} (with subfolders)`,
        ]
          .filter(Boolean)
          .join(' and ')}{' '}
        will be downloaded as a ZIP. The current version of each file is included.
      </Text>
      {documents.length > 0 && (
        <NameFormatFields format={format} sample={documents[0]?.name ?? 'File.pdf'} />
      )}
      <ErrorAlert error={download.error} />
      <Group justify="flex-end">
        <Button variant="default" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          loading={download.isPending}
          onClick={() =>
            download.mutate(
              {
                documentIds: documents.map((d) => d.id),
                folderIds: folders.map((f) => f.id),
                nameAttributes: format.nameAttributes,
                delimiter: format.delimiter,
              },
              { onSuccess: onDone },
            )
          }
        >
          Download
        </Button>
      </Group>
    </Stack>
  );
}
