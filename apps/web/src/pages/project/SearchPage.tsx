import {
  FILE_TYPE_FILTERS,
  isBrowserViewable,
  type FileTypeFilter,
  type Project,
} from '@cde/shared';
import {
  Anchor,
  Badge,
  Breadcrumbs,
  Button,
  Group,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { useMembers, useProjectSearch } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { formatBytes, formatDateTime } from '../../labels.js';

const TYPE_LABELS: Record<FileTypeFilter, string> = {
  pdf: 'PDF',
  ifc: 'IFC',
  dwg: 'DWG / DXF',
  rvt: 'Revit',
  skp: 'SketchUp',
  office: 'Office',
  image: 'Görsel',
};
const TYPE_OPTIONS = (Object.keys(FILE_TYPE_FILTERS) as FileTypeFilter[]).map((value) => ({
  value,
  label: TYPE_LABELS[value],
}));

export function SearchPage() {
  const project = useOutletContext<Project>();
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const query = {
    q: get('q'),
    type: get('type'),
    uploadedBy: get('uploadedBy'),
    from: get('from'),
    to: get('to'),
  };
  const search = useProjectSearch(project.id, query as Parameters<typeof useProjectSearch>[1]);
  const members = useMembers(project.id);
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const folderLink = (id: string) => `/projects/${project.id}/folders/${id}`;
  const active = Object.values(query).some(Boolean);

  return (
    <Stack>
      <Group align="flex-end" gap="xs" wrap="wrap">
        <TextInput
          label="Ad"
          placeholder="Dosya veya klasör adı"
          defaultValue={query.q}
          key={query.q}
          onKeyDown={(e) => {
            if (e.key === 'Enter') setParam('q', e.currentTarget.value.trim() || null);
          }}
          w={260}
        />
        <Select
          label="Tür"
          placeholder="Tümü"
          data={TYPE_OPTIONS}
          value={query.type || null}
          onChange={(v) => setParam('type', v)}
          clearable
          w={150}
        />
        <Select
          label="Yükleyen"
          placeholder="Herkes"
          data={(members.data ?? []).map((m) => ({ value: m.userId, label: m.name ?? m.username }))}
          value={query.uploadedBy || null}
          onChange={(v) => setParam('uploadedBy', v)}
          clearable
          w={180}
        />
        <TextInput
          label="Başlangıç"
          type="date"
          value={query.from}
          onChange={(e) => setParam('from', e.currentTarget.value || null)}
          w={150}
        />
        <TextInput
          label="Bitiş"
          type="date"
          value={query.to}
          onChange={(e) => setParam('to', e.currentTarget.value || null)}
          w={150}
        />
        {active && (
          <Button variant="subtle" size="sm" onClick={() => setParams({}, { replace: true })}>
            Temizle
          </Button>
        )}
      </Group>

      <ErrorAlert error={search.error} />
      {!active && (
        <Text c="dimmed">Aramak için bir ad yazıp Enter'a basın veya bir filtre seçin.</Text>
      )}
      {active && search.isPending && <Skeleton h={120} />}
      {search.data && (
        <>
          <Text size="sm" c="dimmed" data-testid="search-summary">
            {search.data.folders.length} klasör, {search.data.documents.length} dosya
            {search.data.truncated && ' (ilk sonuçlar gösteriliyor; aramayı daraltın)'}
          </Text>
          {search.data.folders.length + search.data.documents.length > 0 && (
            <Table highlightOnHover data-testid="search-results">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Ad</Table.Th>
                  <Table.Th>Konum</Table.Th>
                  <Table.Th>Sürüm</Table.Th>
                  <Table.Th>Boyut</Table.Th>
                  <Table.Th>Son değişiklik</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {search.data.folders.map(({ folder, path }) => (
                  <Table.Tr key={folder.id}>
                    <Table.Td>
                      <Anchor component={Link} to={folderLink(folder.id)}>
                        📁 {folder.name}
                      </Anchor>
                    </Table.Td>
                    <Table.Td>
                      <PathCrumbs path={path.slice(0, -1)} link={folderLink} />
                    </Table.Td>
                    <Table.Td colSpan={4} />
                  </Table.Tr>
                ))}
                {search.data.documents.map(({ document: d, path }) => {
                  const v = d.latestVersion;
                  const isPdf = isBrowserViewable(d.name);
                  const frag = v.derivatives.find(
                    (x) => x.kind === 'fragments' && x.status === 'ready',
                  );
                  const viewTo = isPdf
                    ? `/projects/${project.id}/pdf/${v.id}`
                    : frag
                      ? `/projects/${project.id}/view/${v.id}`
                      : null;
                  return (
                    <Table.Tr key={d.id} data-testid={`result-${d.name}`}>
                      <Table.Td>📄 {d.name}</Table.Td>
                      <Table.Td>
                        <PathCrumbs path={path} link={folderLink} />
                      </Table.Td>
                      <Table.Td>
                        <Badge variant="light" size="sm" tt="none">
                          v{v.number}
                        </Badge>
                      </Table.Td>
                      <Table.Td>{formatBytes(v.sizeBytes)}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{formatDateTime(v.createdAt)}</Text>
                        <Text size="xs" c="dimmed">
                          {v.uploadedBy.name}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {viewTo && (
                          <Button
                            size="compact-xs"
                            variant="light"
                            component={Link}
                            to={viewTo}
                            aria-label={`${d.name} görüntüle`}
                          >
                            Görüntüle
                          </Button>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          )}
        </>
      )}
    </Stack>
  );
}

function PathCrumbs({
  path,
  link,
}: {
  path: { id: string; name: string }[];
  link: (id: string) => string;
}) {
  return (
    <Breadcrumbs separator="/" separatorMargin={4}>
      {path.map((p) => (
        <Anchor key={p.id} component={Link} to={link(p.id)} size="xs">
          {p.name}
        </Anchor>
      ))}
    </Breadcrumbs>
  );
}
