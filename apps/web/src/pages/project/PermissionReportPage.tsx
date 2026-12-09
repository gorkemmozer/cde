import { canProject, type FolderLevel, type PermissionReport, type Project } from '@cde/shared';
import { Badge, Button, Group, Skeleton, Stack, Table, Text } from '@mantine/core';
import { useOutletContext } from 'react-router';
import { usePermissionReport } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Icon } from '../../components/Icon.js';
import { toCsv } from './report-csv.js';

const SHORT: Record<FolderLevel, { label: string; color: string }> = {
  none: { label: '—', color: 'gray' },
  view: { label: 'View', color: 'gray' },
  download: { label: 'Download', color: 'blue' },
  upload: { label: 'Upload', color: 'teal' },
  edit: { label: 'Edit', color: 'orange' },
  manage: { label: 'Manage', color: 'red' },
};

/** Yetki raporu: kim hangi klasörde hangi seviyede (proje yöneticisi) */
export function PermissionReportPage() {
  const project = useOutletContext<Project>();
  const report = usePermissionReport(project.id);
  if (!canProject(project, 'member.manage')) {
    return <Text c="dimmed">Only project admins can see the permission report.</Text>;
  }

  const download = (r: PermissionReport) => {
    const url = URL.createObjectURL(new Blob([toCsv(r)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code}-permission-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Text size="sm" c="dimmed">
          Each member's effective permission in each folder (person, role, company and all-members
          entries together with what is inherited from parent folders).
        </Text>
        {report.data && (
          <Button size="xs" variant="default" onClick={() => download(report.data)}>
            Download CSV
          </Button>
        )}
      </Group>
      <ErrorAlert error={report.error} />
      {report.isPending && <Skeleton h={160} />}
      {report.data && (
        <Table.ScrollContainer minWidth={400}>
          <Table striped withColumnBorders aria-label="Permission report">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Folder</Table.Th>
                {report.data.members.map((m) => (
                  <Table.Th key={m.userId}>
                    <Text size="sm" fw={600}>
                      {m.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {m.isAdmin ? 'Project admin' : (m.company ?? '')}
                    </Text>
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {report.data.folders.map((f, i) => (
                <Table.Tr key={f.id} data-testid={`report-${f.name}`}>
                  <Table.Td style={{ paddingLeft: 12 + f.depth * 16, whiteSpace: 'nowrap' }}>
                    <Icon name="folder" size={14} /> {f.name}
                  </Table.Td>
                  {(report.data.levels[i] ?? []).map((l, j) => (
                    <Table.Td key={report.data.members[j]?.userId ?? j}>
                      {l === 'none' ? (
                        <Text c="dimmed" size="sm" aria-label="No access">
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
