import {
  EMPTY_TYPE_FIELDS,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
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
  Button,
  Drawer,
  Group,
  Modal,
  Select,
  Skeleton,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useIssueConfig, useIssueDetail, useIssueMutations, useMe } from '../../../api/hooks.js';
import { Inspector } from '../../../components/apc/Inspector.js';
import { PropertyList } from '../../../components/apc/PropertyList.js';
import { Segmented } from '../../../components/apc/Segmented.js';
import { StatusDot } from '../../../components/apc/StatusDot.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { RecordAttachments } from '../../../components/RecordAttachments.js';
import { formatDateTime, formatDay } from '../../../labels.js';
import { activityText } from './activity.js';
import { formatCustomValue } from './fields.js';
import { changedFields, IssueForm } from './IssueForm.js';
import { issueStatusColor } from './labels.js';

/** Görüntüleyiciden açıldığında: hangi sürüm görüntüleniyor, pini yeniden konumlandırma */
export interface ViewerContext {
  versionId: string;
  onRelocate: (issueId: string) => void;
  onFocus: (issue: Issue) => void;
  /** Issue'ya bağlı, görüntülenen sürümdeki işaretlemeler (dilim 2.5b) */
  linkedMarkups?: (issueId: string) => { id: string; label: string }[];
  onShowMarkup?: (markupId: string) => void;
}

type Section = 'details' | 'activity';

/** Issues sayfasında seçili Issue: yüzen inspector, bölümler Details / Activity (U2b) */
export function IssueInspector({
  projectId,
  issueId,
  onClose,
}: {
  projectId: string;
  issueId: string;
  onClose: () => void;
}) {
  const detail = useIssueDetail(issueId);
  const [section, setSection] = useState<Section>('details');
  const d = detail.data;
  return (
    <Inspector
      label={d ? `Issue #${d.issue.number}` : 'Issue'}
      eyebrow={d ? `#${d.issue.number}` : undefined}
      title={d?.issue.title ?? 'Issue'}
      onClose={onClose}
      tabs={
        d && (
          <Segmented
            size="sm"
            label="Issue sections"
            value={section}
            onChange={setSection}
            options={[
              { value: 'details', label: 'Details' },
              { value: 'activity', label: 'Activity', count: d.activity.length },
            ]}
          />
        )
      }
    >
      <ErrorAlert error={detail.error} />
      {detail.isPending && <Skeleton h={200} />}
      {d && <IssueBody key={d.issue.id} projectId={projectId} detail={d} section={section} />}
    </Inspector>
  );
}

/** Görüntüleyicilerde Issue ayrıntısı (ViewerDock U3'te gelene kadar çekmece) */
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
      size="lg"
      title={d ? `#${d.issue.number} ${d.issue.title}` : 'Issue'}
    >
      <ErrorAlert error={detail.error} />
      {detail.isPending && <Skeleton h={200} />}
      {d && <IssueBody key={d.issue.id} projectId={projectId} detail={d} viewer={viewer} />}
    </Drawer>
  );
}

/** Issue içeriği; `section` verilmezse (görüntüleyici) ayrıntılar ve etkinlik alt alta */
function IssueBody({
  projectId,
  detail,
  viewer,
  section,
}: {
  projectId: string;
  detail: IssueDetail;
  viewer?: ViewerContext | undefined;
  section?: Section;
}) {
  const { issue } = detail;
  const m = useIssueMutations(projectId);
  const me = useMe();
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
        compact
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
  const showDetails = section !== 'activity';
  const showActivity = section !== 'details';
  const custom = (v: string) => (v === '—' ? null : v);

  return (
    <Stack gap="md">
      <ErrorAlert
        error={m.update.error ?? m.comment.error ?? m.removeAttachment.error ?? m.restore.error}
      />
      {issue.deletedAt && (
        <Alert color="red" variant="light" data-testid="issue-deleted">
          <Group justify="space-between">
            <Text size="sm">Deleted on {formatDateTime(issue.deletedAt)}.</Text>
            {issue.can.restore && (
              <Button
                size="xs"
                variant="light"
                loading={m.restore.isPending}
                onClick={() => m.restore.mutate(issue.id)}
              >
                Restore
              </Button>
            )}
          </Group>
        </Alert>
      )}
      <Modal opened={deleting} onClose={() => setDeleting(false)} title="Delete this issue?">
        <Stack>
          <Text size="sm">
            The issue and its linked markups are hidden; managers can restore it from Deleted.
          </Text>
          <Textarea
            label="Reason (optional)"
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
              Cancel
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
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>

      {showDetails && (
        <>
          <Group gap="xs">
            <Select
              aria-label="Status"
              data={statusOptions}
              value={issue.status}
              allowDeselect={false}
              disabled={(!issue.can.edit && !issue.can.publish) || !!issue.deletedAt}
              w={170}
              size="xs"
              onChange={(s) => s && s !== issue.status && update({ status: s as IssueStatus })}
            />
            {issue.can.publish && (
              <Button
                size="xs"
                onClick={() => update({ status: 'open' })}
                loading={m.update.isPending}
              >
                Publish
              </Button>
            )}
            {issue.can.edit && (
              <Button size="xs" variant="default" ml="auto" onClick={() => setEditing(true)}>
                Edit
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
                Delete
              </Button>
            )}
          </Group>

          <div data-testid="issue-fields">
            <PropertyList
              items={[
                {
                  label: 'Status',
                  value: (
                    <StatusDot
                      color={issueStatusColor(issue.status)}
                      label={ISSUE_STATUS_LABELS[issue.status]}
                    />
                  ),
                },
                { label: 'Type', value: `${issue.type.category} › ${issue.type.name}` },
                ...(shown('assignee')
                  ? [{ label: 'Assigned to', value: issue.assignee?.name }]
                  : []),
                ...(shown('priority')
                  ? [
                      {
                        label: 'Priority',
                        value: issue.priority ? ISSUE_PRIORITY_LABELS[issue.priority] : null,
                      },
                    ]
                  : []),
                ...(shown('startDate')
                  ? [
                      {
                        label: 'Start date',
                        value: issue.startDate && formatDay(issue.startDate),
                        mono: true,
                      },
                    ]
                  : []),
                ...(shown('dueDate')
                  ? [
                      {
                        label: 'Due date',
                        value: issue.dueDate && formatDay(issue.dueDate),
                        mono: true,
                      },
                    ]
                  : []),
                ...(shown('watchers')
                  ? [{ label: 'Watchers', value: issue.watchers.map((w) => w.name).join(', ') }]
                  : []),
                ...(shown('location')
                  ? [
                      {
                        label: 'Location',
                        value: issue.location?.path.join(LOCATION_PATH_SEPARATOR),
                      },
                    ]
                  : []),
                ...(shown('locationDetail')
                  ? [{ label: 'Location detail', value: issue.locationDetail }]
                  : []),
                ...(shown('rootCause')
                  ? [
                      {
                        label: 'Root cause',
                        value:
                          issue.rootCause &&
                          `${issue.rootCause.category} › ${issue.rootCause.name}`,
                      },
                    ]
                  : []),
                ...customFields.map((f) => ({
                  label: f.name,
                  value: custom(formatCustomValue(issue.custom[f.id])),
                })),
                {
                  label: 'Created by',
                  value: `${issue.createdBy.name} · ${formatDateTime(issue.createdAt)}`,
                },
              ]}
            />
          </div>
          <PlacementRow
            issue={issue}
            projectId={projectId}
            viewer={viewer}
            pending={m.update.isPending}
            onUpdate={update}
          />
          {viewer?.linkedMarkups?.(issue.id).map((mk) => (
            <Group key={mk.id} gap="xs" data-testid="issue-markup">
              <Text size="sm">Linked markup: {mk.label}</Text>
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={() => viewer.onShowMarkup?.(mk.id)}
              >
                Show
              </Button>
            </Group>
          ))}
          {issue.description && shown('description') && (
            <div>
              <Text size="xs" c="dimmed" mb={4}>
                Description
              </Text>
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {issue.description}
              </Text>
            </div>
          )}

          <RecordAttachments
            tool="issues"
            recordId={issue.id}
            attachments={detail.attachments}
            canAdd={issue.can.edit}
            canRemove={(a) => a.createdBy.id === me.data?.id || issue.can.edit}
            onRemove={(a) => m.removeAttachment.mutate({ attachmentId: a.id, issueId: issue.id })}
            onChanged={() => m.refresh(issue.id)}
          />
        </>
      )}

      {showActivity && (
        <>
          {!section && (
            <Text fw={600} size="sm">
              Activity
            </Text>
          )}
          {issue.can.comment && (
            <Stack gap="xs">
              <Textarea
                aria-label="Comment"
                placeholder="Write a comment"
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
                  Add comment
                </Button>
              </Group>
            </Stack>
          )}
          <Stack gap={8} data-testid="issue-activity">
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
        </>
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
        Placement: you don't have access to the file
      </Text>
    );
  if (!p) {
    return viewer && issue.can.edit ? (
      <Group gap="xs" data-testid="issue-placement">
        <Text size="sm" c="dimmed">
          Not placed
        </Text>
        <Button size="compact-xs" variant="light" onClick={() => viewer.onRelocate(issue.id)}>
          Place on sheet
        </Button>
      </Group>
    ) : null;
  }
  const otherVersion = viewer && p.versionId !== viewer.versionId;
  return (
    <Group gap="xs" data-testid="issue-placement">
      <Text size="sm">
        Placement: {p.documentName} · v{p.versionNumber} ·{' '}
        {p.kind === 'pdf' ? `page ${p.page}` : 'model'}
      </Text>
      {viewer ? (
        <Button size="compact-xs" variant="subtle" onClick={() => viewer.onFocus(issue)}>
          Go to pin
        </Button>
      ) : (
        <Anchor
          size="sm"
          component={Link}
          to={`/projects/${projectId}/${p.kind === 'pdf' ? 'pdf' : 'view'}/${p.versionId}?issue=${issue.id}`}
        >
          {p.kind === 'pdf' ? 'Show on sheet' : 'Show in model'}
        </Anchor>
      )}
      {issue.can.edit && otherVersion && (
        <Button
          size="compact-xs"
          variant="light"
          loading={pending}
          onClick={() => onUpdate({ placement: atVersion(p, viewer.versionId) })}
        >
          Move to this version
        </Button>
      )}
      {issue.can.edit && viewer && (
        <Button size="compact-xs" variant="subtle" onClick={() => viewer.onRelocate(issue.id)}>
          Move pin
        </Button>
      )}
      {issue.can.edit && (
        <Button
          size="compact-xs"
          variant="subtle"
          color="red"
          onClick={() => onUpdate({ placement: null })}
        >
          Remove placement
        </Button>
      )}
    </Group>
  );
}
