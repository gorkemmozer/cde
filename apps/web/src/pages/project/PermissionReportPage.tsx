import {
  canProject,
  FOLDER_LEVEL_LABELS,
  type FolderLevel,
  type PermissionReport,
  type Project,
} from '@cde/shared';
import { Badge, Button, Group, Skeleton, Stack, Table, Text } from '@mantine/core';
import { useOutletContext } from 'react-router';
import { usePermissionReport } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

const SHORT: Record<FolderLevel, { label: string; color: string }> = {
  none: { label: '—', color: 'gray' },
  view: { label: 'Görüntüle', color: 'gray' },
  download: { label: 'İndir', color: 'blue' },
  upload: { label: 'Yükle', color: 'teal' },
  edit: { label: 'Düzenle', color: 'orange' },
  manage: { label: 'Yönet', color: 'red' },
};

const BOM = String.fromCharCode(0xfeff);

/** Excel'in Türkçe karakterleri doğru açması için BOM + noktalı virgül */
function toCsv(r: PermissionReport): string {
  const cell = (v: string) => `"${v.replaceAll('"', '""')}"`;
  const head = ['Klasör', ...r.members.map((m) => m.name)];
  const lines = r.folders.map((f, i) => [
    `${'  '.repeat(f.depth)}${f.name}`,
    ...(r.levels[i] ?? []).map((l) => FOLDER_LEVEL_LABELS[l]),
  ]);
  return `${BOM}${[head, ...lines].map((row) => row.map(cell).join(';')).join('\r\n')}`;
}

/** Yetki raporu: kim hangi klasörde hangi seviyede (proje yöneticisi) */
export function PermissionReportPage() {
  const project = useOutletContext<Project>();
  const report = usePermissionReport(project.id);
  if (!canProject(project, 'member.manage')) {
    return <Text c="dimmed">Yetki raporunu yalnızca proje yöneticileri görebilir.</Text>;
  }

  const download = (r: PermissionReport) => {
    const url = URL.createObjectURL(new Blob([toCsv(r)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code}-yetki-raporu.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Text size="sm" c="dimmed">
          Her üyenin her klasördeki etkin yetkisi (kişi, rol, şirket ve tüm üyeler girdileri ile üst
          klasörlerden devralınanlar birlikte).
        </Text>
        {report.data && (
          <Button size="xs" variant="default" onClick={() => download(report.data)}>
            CSV indir
          </Button>
        )}
      </Group>
      <ErrorAlert error={report.error} />
      {report.isPending && <Skeleton h={160} />}
      {report.data && (
        <Table.ScrollContainer minWidth={400}>
          <Table striped withColumnBorders aria-label="Yetki raporu">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Klasör</Table.Th>
                {report.data.members.map((m) => (
                  <Table.Th key={m.userId}>
                    <Text size="sm" fw={600}>
                      {m.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {m.isAdmin ? 'Proje yöneticisi' : (m.company ?? '')}
                    </Text>
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {report.data.folders.map((f, i) => (
                <Table.Tr key={f.id} data-testid={`report-${f.name}`}>
                  <Table.Td style={{ paddingLeft: 12 + f.depth * 16, whiteSpace: 'nowrap' }}>
                    📁 {f.name}
                  </Table.Td>
                  {(report.data.levels[i] ?? []).map((l, j) => (
                    <Table.Td key={report.data.members[j]?.userId ?? j}>
                      {l === 'none' ? (
                        <Text c="dimmed" size="sm" aria-label="Erişim yok">
                          —
                        </Text>
                      ) : (
                        <Badge variant="light" color={SHORT[l].color} tt="none">
                          {SHORT[l].label}
                        </Badge>
                      )}
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
    </Stack>
  );
}
