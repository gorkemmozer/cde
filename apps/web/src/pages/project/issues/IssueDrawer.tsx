import {
  EMPTY_TYPE_FIELDS,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  type Attachment,
  type Issue,
  type Placement,
  type PlacementInput,
  type IssueDetail,
  type IssueStatus,
  type UpdateIssueInput,
  LOCATION_PATH_SEPARATOR,
} from '@cde/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Drawer,
  FileButton,
  Group,
  Image,
  Modal,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  useAttachmentDownload,
  useAttachmentPreview,
  useAttachmentUploaderPorts,
  useIssueConfig,
  useIssueDetail,
  useIssueMutations,
  useMe,
} from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { formatBytes, formatDateTime } from '../../../labels.js';
import { uploadFile, xhrPutPart } from '../../../upload/uploader.js';
import { activityText } from './activity.js';
import { formatCustomValue } from './fields.js';
import { changedFields, IssueForm } from './IssueForm.js';
import { ISSUE_STATUS_COLORS } from './labels.js';

const IMAGE = /^image\/(png|jpeg|gif|webp)$/;

/** Görüntüleyiciden açıldığında: hangi sürüm görüntüleniyor, pini yeniden konumlandırma */
export interface ViewerContext {
  versionId: string;
  onRelocate: (issueId: string) => void;
  onFocus: (issue: Issue) => void;
  /** Issue'ya bağlı, görüntülenen sürümdeki işaretlemeler (dilim 2.5b) */
  linkedMarkups?: (issueId: string) => { id: string; label: string }[];
  onShowMarkup?: (markupId: string) => void;
}

export function IssueDrawer({
  projectId,
  issueId,
  onClose,
  viewer,
}: {
  projectId: string;
  issueId: string | null;
  onClose: () => void;
  viewer?: ViewerContext;
}) {
  const detail = useIssueDetail(issueId);
  const d = detail.data;
  return (
    <Drawer
      opened={issueId !== null}
      onClose={onClose}
      position="right"
      size="xl"
      title={d ? `#${d.issue.number} ${d.issue.title}` : 'Issue'}
    >
      <ErrorAlert error={detail.error} />
      {detail.isPending && <Skeleton h={200} />}
      {d && <IssueBody key={d.issue.id} projectId={projectId} detail={d} viewer={viewer} />}
    </Drawer>
  );
}

function IssueBody({
  projectId,
  detail,
  viewer,
}: {
  projectId: string;
  detail: IssueDetail;
  viewer?: ViewerContext | undefined;
}) {
  const { issue } = detail;
  const m = useIssueMutations(projectId);
  const config = useIssueConfig(projectId);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const update = (body: UpdateIssueInput) => m.update.mutate({ id: issue.id, ...body });

  if (editing) {
    return (
      <IssueForm
        projectId={projectId}
        issue={issue}
        pending={m.update.isPending}
        error={m.update.error}
        onCancel={() => setEditing(false)}
        onSubmit={(v) => {
          const body = changedFields(issue, v);
          if (Object.keys(body).length === 0) return setEditing(false);
          m.update.mutate(
            { id: issue.id, ...(body as UpdateIssueInput) },
            { onSuccess: () => setEditing(false) },
          );
        }}
      />
    );
  }

  // Projede etkin durumlar; Issue'nun pasif kalmış mevcut durumu da listede görünür
  const active = config.data?.activeStatuses ?? [];
  const statusOptions = ISSUE_STATUSES.filter((s) => active.includes(s) || s === issue.status).map(
    (value) => ({ value, label: ISSUE_STATUS_LABELS[value] }),
  );
  const type = config.data?.categories.flatMap((c) => c.types).find((t) => t.id === issue.type.id);
  const fields = type?.fields ?? EMPTY_TYPE_FIELDS;
  const shown = (k: (typeof fields.hidden)[number]) => !fields.hidden.includes(k);
  // Tipteki özel alanlar ve tipten çıkarılmış ama değeri olanlar
  const customFields = (config.data?.customFields ?? []).filter(
    (f) => fields.custom.includes(f.id) || issue.custom[f.id] !== undefined,
  );
  return (
    <Stack>
      <ErrorAlert
        error={m.update.error ?? m.comment.error ?? m.removeAttachment.error ?? m.restore.error}
      />
      {issue.deletedAt && (
        <Alert color="red" variant="light" data-testid="issue-deleted">
          <Group justify="space-between">
            <Text size="sm">Bu Issue {formatDateTime(issue.deletedAt)} tarihinde silindi.</Text>
            {issue.can.restore && (
              <Button
                size="xs"
                variant="light"
                loading={m.restore.isPending}
                onClick={() => m.restore.mutate(issue.id)}
              >
                Geri yükle
              </Button>
            )}
          </Group>
        </Alert>
      )}
      <Modal opened={deleting} onClose={() => setDeleting(false)} title="Issue silinsin mi?">
        <Stack>
          <Text size="sm">
            Issue ve bağlı işaretlemeleri gizlenir; yönetenler "Silinenler"den geri yükleyebilir.
          </Text>
          <Textarea
            label="Silme nedeni (isteğe bağlı)"
            autosize
            minRows={2}
            value={reason}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setReason(value);
            }}
          />
          <ErrorAlert error={m.remove.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDeleting(false)}>
              Vazgeç
            </Button>
            <Button
              color="red"
              loading={m.remove.isPending}
              onClick={() =>
                m.remove.mutate(
                  { id: issue.id, ...(reason.trim() && { reason: reason.trim() }) },
                  { onSuccess: () => setDeleting(false) },
                )
              }
            >
              Sil
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Group>
        <Select
          aria-label="Durum"
          data={statusOptions}
          value={issue.status}
          allowDeselect={false}
          disabled={(!issue.can.edit && !issue.can.publish) || !!issue.deletedAt}
          w={180}
          onChange={(s) => s && s !== issue.status && update({ status: s as IssueStatus })}
        />
        {issue.can.publish && (
          <Button size="xs" onClick={() => update({ status: 'open' })} loading={m.update.isPending}>
            Yayımla
          </Button>
        )}
        {issue.can.edit && (
          <Button size="xs" variant="default" ml="auto" onClick={() => setEditing(true)}>
            Düzenle
          </Button>
        )}
        {issue.can.delete && (
          <Button
            size="xs"
            variant="subtle"
            color="red"
            {...(!issue.can.edit && { ml: 'auto' })}
            onClick={() => {
              setReason('');
              m.remove.reset();
              setDeleting(true);
            }}
          >
            Sil
          </Button>
        )}
      </Group>

      <SimpleGrid cols={2} spacing="xs" data-testid="issue-fields">
        <Field label="Tip">
          {issue.type.category} › {issue.type.name}
        </Field>
        <Field label="Durum">
          <Badge color={ISSUE_STATUS_COLORS[issue.status]} variant="light" tt="none">
            {ISSUE_STATUS_LABELS[issue.status]}
          </Badge>
        </Field>
        {shown('assignee') && <Field label="Atanan">{issue.assignee?.name ?? '—'}</Field>}
        {shown('priority') && (
          <Field label="Öncelik">
            {issue.priority ? ISSUE_PRIORITY_LABELS[issue.priority] : '—'}
          </Field>
        )}
        {shown('startDate') && <Field label="Başlangıç">{issue.startDate ?? '—'}</Field>}
        {shown('dueDate') && <Field label="Termin">{issue.dueDate ?? '—'}</Field>}
        {shown('watchers') && (
          <Field label="İzleyiciler">{issue.watchers.map((w) => w.name).join(', ') || '—'}</Field>
        )}
        {shown('location') && (
          <Field label="Konum">{issue.location?.path.join(LOCATION_PATH_SEPARATOR) ?? '—'}</Field>
        )}
        {shown('locationDetail') && (
          <Field label="Konum ayrıntısı">{issue.locationDetail ?? '—'}</Field>
        )}
        {shown('rootCause') && (
          <Field label="Kök neden">
            {issue.rootCause ? `${issue.rootCause.category} › ${issue.rootCause.name}` : '—'}
          </Field>
        )}
        {customFields.map((f) => (
          <Field key={f.id} label={f.name}>
            {formatCustomValue(issue.custom[f.id])}
          </Field>
        ))}
        <Field label="Oluşturan">
          {issue.createdBy.name} · {formatDateTime(issue.createdAt)}
        </Field>
      </SimpleGrid>
      <PlacementRow
        issue={issue}
        projectId={projectId}
        viewer={viewer}
        pending={m.update.isPending}
        onUpdate={update}
      />
      {viewer?.linkedMarkups?.(issue.id).map((mk) => (
        <Group key={mk.id} gap="xs" data-testid="issue-markup">
          <Text size="sm">Bağlı işaretleme: {mk.label}</Text>
          <Button size="compact-xs" variant="subtle" onClick={() => viewer.onShowMarkup?.(mk.id)}>
            Göster
          </Button>
        </Group>
      ))}
      {issue.description && shown('description') && (
        <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
          {issue.description}
        </Text>
      )}

      <Attachments
        issueId={issue.id}
        projectId={projectId}
        attachments={detail.attachments}
        canAdd={issue.can.edit}
      />

      <Title order={5}>Etkinlik</Title>
      <Stack gap={6} data-testid="issue-activity">
        {detail.activity.map((a) => (
          <div key={a.id}>
            <Text size="sm">
              <b>{a.actor.name}</b> {activityText(a.kind, a.data)}
              <Text span size="xs" c="dimmed">
                {' '}
                · {formatDateTime(a.createdAt)}
              </Text>
            </Text>
            {a.kind === 'comment' && (
              <Text size="sm" ml="md" style={{ whiteSpace: 'pre-wrap' }}>
                {String(a.data.body ?? '')}
              </Text>
            )}
          </div>
        ))}
      </Stack>
      {issue.can.comment && (
        <Stack gap="xs">
          <Textarea
            aria-label="Yorum"
            placeholder="Yorum yazın"
            autosize
            minRows={2}
            value={comment}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setComment(value);
            }}
          />
          <Group justify="flex-end">
            <Button
              size="xs"
              disabled={!comment.trim()}
              loading={m.comment.isPending}
              onClick={() =>
                m.comment.mutate(
                  { id: issue.id, body: comment.trim() },
                  { onSuccess: () => setComment('') },
                )
              }
            >
              Yorum ekle
            </Button>
          </Group>
        </Stack>
      )}
    </Stack>
  );
}

/** Aynı yerleşim, başka sürümde (konum ve kamera korunur) */
function atVersion(p: Placement, versionId: string): PlacementInput {
  return p.kind === 'pdf'
    ? { kind: 'pdf', versionId, page: p.page, x: p.x, y: p.y }
    : { kind: 'model', versionId, point: p.point, camera: p.camera, guid: p.guid };
}

function PlacementRow({
  issue,
  projectId,
  viewer,
  pending,
  onUpdate,
}: {
  issue: Issue;
  projectId: string;
  viewer?: ViewerContext | undefined;
  pending: boolean;
  onUpdate: (body: UpdateIssueInput) => void;
}) {
  const p = issue.placement;
  if (issue.placementHidden)
    return (
      <Text size="sm" c="dimmed" data-testid="issue-placement">
        Yerleşim: dosyaya erişiminiz yok
      </Text>
    );
  if (!p) {
    return viewer && issue.can.edit ? (
      <Group gap="xs" data-testid="issue-placement">
        <Text size="sm" c="dimmed">
          Yerleşim yok
        </Text>
        <Button size="compact-xs" variant="light" onClick={() => viewer.onRelocate(issue.id)}>
          Paftaya yerleştir
        </Button>
      </Group>
    ) : null;
  }
  const otherVersion = viewer && p.versionId !== viewer.versionId;
  return (
    <Group gap="xs" data-testid="issue-placement">
      <Text size="sm">
        Yerleşim: {p.documentName} · v{p.versionNumber} ·{' '}
        {p.kind === 'pdf' ? `sayfa ${p.page}` : 'model'}
      </Text>
      {viewer ? (
        <Button size="compact-xs" variant="subtle" onClick={() => viewer.onFocus(issue)}>
          Pine git
        </Button>
      ) : (
        <Anchor
          size="sm"
          component={Link}
          to={`/projects/${projectId}/${p.kind === 'pdf' ? 'pdf' : 'view'}/${p.versionId}?issue=${issue.id}`}
        >
          {p.kind === 'pdf' ? 'Paftada göster' : 'Modelde göster'}
        </Anchor>
      )}
      {issue.can.edit && otherVersion && (
        <Button
          size="compact-xs"
          variant="light"
          loading={pending}
          onClick={() => onUpdate({ placement: atVersion(p, viewer.versionId) })}
        >
          Bu sürüme taşı
        </Button>
      )}
      {issue.can.edit && viewer && (
        <Button size="compact-xs" variant="subtle" onClick={() => viewer.onRelocate(issue.id)}>
          Konumu değiştir
        </Button>
      )}
      {issue.can.edit && (
        <Button
          size="compact-xs"
          variant="subtle"
          color="red"
          onClick={() => onUpdate({ placement: null })}
        >
          Yerleşimi kaldır
        </Button>
      )}
    </Group>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm" component="div">
        {children}
      </Text>
    </div>
  );
}

function Attachments({
  issueId,
  projectId,
  attachments,
  canAdd,
}: {
  issueId: string;
  projectId: string;
  attachments: Attachment[];
  canAdd: boolean;
}) {
  const ports = useAttachmentUploaderPorts();
  const m = useIssueMutations(projectId);
  const me = useMe();
  const download = useAttachmentDownload();
  const [uploading, setUploading] = useState<string[]>([]);
  const [error, setError] = useState<unknown>();

  const add = (files: File[]) => {
    setError(undefined);
    for (const file of files) {
      setUploading((u) => [...u, file.name]);
      void uploadFile({ ...ports, putPart: xhrPutPart }, issueId, file)
        .catch((e: unknown) => setError(e))
        .finally(() => {
          setUploading((u) => u.filter((n) => n !== file.name));
          // Ek listesi ve etkinlik yenilensin
          void m.refresh(issueId);
        });
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Title order={5}>Ekler</Title>
        {canAdd && (
          <FileButton onChange={add} multiple>
            {(props) => (
              <Button size="xs" variant="light" {...props}>
                Ek / fotoğraf ekle
              </Button>
            )}
          </FileButton>
        )}
      </Group>
      <ErrorAlert error={error ?? download.error} />
      {uploading.map((n) => (
        <Text key={n} size="xs" c="dimmed">
          Yükleniyor: {n}
        </Text>
      ))}
      {attachments.length === 0 && uploading.length === 0 && (
        <Text size="sm" c="dimmed">
          Ek yok.
        </Text>
      )}
      <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="xs">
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
              {(a.createdBy.id === me.data?.id || canAdd) && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="red"
                  aria-label={`${a.name} ekini sil`}
                  onClick={() => m.removeAttachment.mutate({ attachmentId: a.id, issueId })}
                >
                  Sil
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
