// İşaretlemeli PDF dışa aktarma (dilim 2.10d, ADR 0023; Forma: Export Files)
import { PDF_EXPORT_LIMITS, PDF_EXPORT_OPTION_LABELS, type PdfExportOptions } from '@cde/shared';
import { Button, Checkbox, Group, Modal, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { usePdfExport } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { NameFormatFields, useNameFormat } from './ZipDownload.js';

const KEYS = Object.keys(PDF_EXPORT_OPTION_LABELS) as (keyof PdfExportOptions)[];
const ALL: PdfExportOptions = {
  publishedMarkups: true,
  unpublishedMarkups: true,
  publishedIssues: true,
  unpublishedIssues: true,
};

export function PdfExportModal({
  projectId,
  documents,
  opened,
  onClose,
  onExported,
}: {
  projectId: string;
  documents: { id: string; name: string }[];
  opened: boolean;
  onClose: () => void;
  onExported: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Export as PDF">
      {opened && (
        <ExportForm
          projectId={projectId}
          documents={documents}
          onCancel={onClose}
          onDone={() => {
            onExported();
            onClose();
          }}
        />
      )}
    </Modal>
  );
}

function ExportForm({
  projectId,
  documents,
  onCancel,
  onDone,
}: {
  projectId: string;
  documents: { id: string; name: string }[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const exporter = usePdfExport(projectId);
  const format = useNameFormat(projectId);
  const [options, setOptions] = useState<PdfExportOptions>(ALL);
  const all = KEYS.every((k) => options[k]);
  const some = KEYS.some((k) => options[k]);
  const tooMany = documents.length > PDF_EXPORT_LIMITS.files;
  return (
    <Stack>
      <Text size="sm" data-testid="export-summary">
        {documents.length === 1
          ? `"${documents[0]?.name}" downloads as a PDF.`
          : `${documents.length} PDFs download as one ZIP.`}{' '}
        The chosen markups and issue pins are drawn onto the pages. The current version of each file
        is used.
      </Text>
      <Checkbox
        label="Select all"
        checked={all}
        indeterminate={some && !all}
        onChange={(e) => {
          const on = e.currentTarget.checked;
          setOptions(Object.fromEntries(KEYS.map((k) => [k, on])) as PdfExportOptions);
        }}
      />
      <Stack gap={6} pl="md">
        {KEYS.map((k) => (
          <Checkbox
            key={k}
            label={PDF_EXPORT_OPTION_LABELS[k]}
            checked={options[k]}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setOptions((o) => ({ ...o, [k]: on }));
            }}
          />
        ))}
      </Stack>
      <NameFormatFields format={format} sample={documents[0]?.name ?? 'Dosya.pdf'} />
      {tooMany && (
        <Text size="sm" c="red">
          You can export up to {PDF_EXPORT_LIMITS.files} files at a time.
        </Text>
      )}
      <ErrorAlert error={exporter.error} />
      <Group justify="flex-end">
        <Button variant="default" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          loading={exporter.isPending}
          disabled={tooMany}
          onClick={() =>
            exporter.mutate(
              {
                documentIds: documents.map((d) => d.id),
                options,
                nameAttributes: format.nameAttributes,
                delimiter: format.delimiter,
              },
              { onSuccess: onDone },
            )
          }
        >
          Export
        </Button>
      </Group>
    </Stack>
  );
}
