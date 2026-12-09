import {
  DEFAULT_RFI_SETTINGS,
  LOCATION_PATH_SEPARATOR,
  RFI_IMPACT_LABELS,
  RFI_LIMITS,
  RFI_PRIORITY_LABELS,
  RFI_STATUS_LABELS,
  type Rfi,
  type RfiDetail,
  type RfiResponse,
  type RfiSettings,
} from '@cde/shared';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Paper,
  Skeleton,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { useMe, useRfiConfig, useRfiDetail, useRfiMutations } from '../../../api/hooks.js';
import { Inspector } from '../../../components/apc/Inspector.js';
import { PropertyList } from '../../../components/apc/PropertyList.js';
import { Segmented } from '../../../components/apc/Segmented.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { RecordAttachments } from '../../../components/RecordAttachments.js';
import { References } from './References.js';
import { formatCustomValue } from '../issues/fields.js';
import { formatDateTime, formatDay } from '../../../labels.js';
import { rfiActivityText, transitionLabel } from './labels.js';
import { StatusBadge } from './StatusBadge.js';
import { changedRfiFields, RfiForm, valuesFromRfi } from './RfiForm.js';

type Transition = Rfi['can']['transitions'][number];
type Section = 'details' | 'responses' | 'activity';

/** Seçili RFI: yüzen inspector, bölümler Details / Responses / Activity (U2c) */
export function RfiInspector({
  projectId,
  rfiId,
  onClose,
}: {
  projectId: string;
  rfiId: string;
  onClose: () => void;
}) {
  const detail = useRfiDetail(rfiId);
  const [section, setSection] = useState<Section>('details');
  const d = detail.data;
  return (
    <Inspector
      label={d ? `RFI #${d.rfi.number}` : 'RFI'}
      eyebrow={d ? `RFI #${d.rfi.number}` : undefined}
      title={d?.rfi.title ?? 'RFI'}
      onClose={onClose}
      tabs={
        d && (
          <Segmented
            size="sm"
            label="RFI sections"
            value={section}
            onChange={setSection}
            options={[
              { value: 'details', label: 'Details' },
              { value: 'responses', label: 'Responses', count: d.responses.length },
              { value: 'activity', label: 'Activity', count: d.activity.length },
            ]}
          />
        )
      }
    >
      <ErrorAlert error={detail.error} />
      {detail.isPending && <Skeleton h={200} />}
      {d && <RfiBody key={d.rfi.id} projectId={projectId} detail={d} section={section} />}
    </Inspector>
  );
}

function RfiBody({
  projectId,
  detail,
  section,
}: {
  projectId: string;
  detail: RfiDetail;
  section: Section;
}) {
  const { rfi, responses } = detail;
  const me = useMe();
  const m = useRfiMutations(projectId);
  // Ayarlar yalnızca RFI erişimi olana açılır (izleyici olarak görenlere 403): varsayılanla devam
  const config = useRfiConfig(projectId);
  const settings = config.data?.settings ?? DEFAULT_RFI_SETTINGS;
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState<Transition | null>(null);
  const [comment, setComment] = useState('');
  const names = (id: string) =>
    [rfi.manager, rfi.coordinator, ...rfi.reviewers, ...rfi.optionalReviewers].find(
      (p) => p?.principalId === id,
    )?.name ?? 'Unknown person';

  if (editing)
    return (
      <Stack>
        <ErrorAlert error={m.update.error} />
        <RfiForm
          compact
          projectId={projectId}
          types={(config.data?.types ?? []).filter((t) => t.active || t.id === rfi.type.id)}
          customFields={config.data?.customFields ?? []}
          initial={valuesFromRfi(rfi)}
          typeEditable={rfi.status === 'draft' && (config.data?.types.length ?? 0) > 1}
          submitting={m.update.isPending}
          onCancel={() => setEditing(false)}
          actions={[
            {
              label: 'Save',
              onClick: (v) => {
                const changes = changedRfiFields(rfi, v);
                if (Object.keys(changes).length === 0) return setEditing(false);
                m.update.mutate({ id: rfi.id, ...changes }, { onSuccess: () => setEditing(false) });
              },
            },
          ]}
        />
      </Stack>
    );

  const direct = (t: Transition) =>
    t.action === 'submit' || t.action === 'open' || t.action === 'forward';
  const pendingReviewers = rfi.reviewers.filter((r) => !r.responded && !r.skipped);

  const list = (people: readonly { name: string }[]) => people.map((p) => p.name).join(', ');
  return (
    <Stack gap="md">
      <ErrorAlert
        error={m.transition.error ?? m.skip.error ?? m.comment.error ?? m.removeAttachment.error}
      />
      {section === 'details' && (
        <>
          <Group gap="xs">
            <StatusBadge status={rfi.status} holder={rfi.holder} />
            <Badge variant="outline">{rfi.type.name}</Badge>
            {rfi.can.edit && (
              <Button size="xs" variant="default" ml="auto" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </Group>
          {rfi.can.transitions.length > 0 && (
            <Group gap="xs" data-testid="rfi-actions">
              {rfi.can.transitions.map((t) => (
                <Button
                  key={`${t.action}:${t.target ?? ''}`}
                  size="xs"
                  variant={
                    t.action === 'void' ? 'subtle' : t.action === 'return' ? 'default' : 'filled'
                  }
                  {...(t.action === 'void' && { color: 'red' })}
                  loading={m.transition.isPending && direct(t)}
                  onClick={() =>
                    direct(t)
                      ? m.transition.mutate({
                          id: rfi.id,
                          action: t.action,
                          ...(t.target && { target: t.target }),
                        })
                      : setPending(t)
                  }
                >
                  {transitionLabel(t)}
                </Button>
              ))}
            </Group>
          )}

          <Block title="Question">
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {rfi.question}
            </Text>
          </Block>
          {rfi.suggestedAnswer && (
            <Block title="Suggested answer">
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {rfi.suggestedAnswer}
              </Text>
            </Block>
          )}
          {rfi.officialResponse && (
            <Alert color="green" title="Official response" data-testid="rfi-official-response">
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {rfi.officialResponse}
              </Text>
            </Alert>
          )}

          <div data-testid="rfi-fields">
            <PropertyList
              items={[
                { label: 'Ball in court', value: list(rfi.ballInCourt) },
                { label: 'RFI manager', value: rfi.manager?.name },
                ...(rfi.type.workflow === 'coordinator'
                  ? [{ label: 'Coordinator', value: rfi.coordinator?.name }]
                  : []),
                { label: 'Due date', value: rfi.dueDate && formatDay(rfi.dueDate), mono: true },
                { label: 'Optional reviewers', value: list(rfi.optionalReviewers) },
                { label: 'Watchers', value: list(rfi.watchers) },
                ...(rfi.location
                  ? [
                      {
                        label: 'Location',
                        value:
                          rfi.location.path.join(LOCATION_PATH_SEPARATOR) +
                          (rfi.locationDetail ? ` · ${rfi.locationDetail}` : ''),
                      },
                    ]
                  : []),
                ...(rfi.priority
                  ? [{ label: 'Priority', value: RFI_PRIORITY_LABELS[rfi.priority] }]
                  : []),
                ...(rfi.costImpact
                  ? [{ label: 'Cost impact', value: RFI_IMPACT_LABELS[rfi.costImpact] }]
                  : []),
                ...(rfi.scheduleImpact
                  ? [{ label: 'Schedule impact', value: RFI_IMPACT_LABELS[rfi.scheduleImpact] }]
                  : []),
                ...(rfi.discipline ? [{ label: 'Discipline', value: rfi.discipline }] : []),
                ...(rfi.category ? [{ label: 'Category', value: rfi.category }] : []),
                ...(rfi.externalId
                  ? [{ label: 'External ID', value: rfi.externalId, mono: true }]
                  : []),
                ...(config.data?.customFields ?? [])
                  .filter((f) => rfi.custom[f.id] !== undefined)
                  .map((f) => ({ label: f.name, value: formatCustomValue(rfi.custom[f.id]) })),
                {
                  label: 'Created by',
                  value: `${rfi.createdBy.name} · ${formatDateTime(rfi.createdAt)}`,
                },
              ]}
            />
          </div>

          <Block title="Reviewers">
            {rfi.reviewers.length === 0 && (
              <Text size="sm" c="dimmed">
                No reviewers
              </Text>
            )}
            <Stack gap={4} data-testid="rfi-reviewers">
              {rfi.reviewers.map((r) => (
                <Group key={r.principalId} gap="xs">
                  <Text size="sm">{r.name}</Text>
                  {r.responded ? (
                    <Badge size="sm" color="teal" variant="light">
                      Responded
                    </Badge>
                  ) : r.skipped ? (
                    <Badge size="sm" color="gray" variant="light">
                      Skipped
                    </Badge>
                  ) : (
                    <Badge size="sm" color="yellow" variant="light">
                      Waiting
                    </Badge>
                  )}
                  {rfi.can.skipReviewers &&
                    rfi.status === 'in_review' &&
                    rfi.holder === 'reviewers' &&
                    pendingReviewers.some((p) => p.principalId === r.principalId) && (
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        loading={m.skip.isPending}
                        onClick={() => {
                          if (window.confirm(`Skip ${r.name}? Their response will not be awaited.`))
                            m.skip.mutate({ id: rfi.id, userId: r.principalId });
                        }}
                      >
                        Skip
                      </Button>
                    )}
                </Group>
              ))}
            </Stack>
          </Block>

          <RecordAttachments
            tool="rfis"
            recordId={rfi.id}
            attachments={detail.attachments}
            canAdd={rfi.can.attach}
            canRemove={(a) =>
              (a.createdBy.id === me.data?.id && rfi.can.attach) ||
              (rfi.can.manage && rfi.status !== 'closed' && rfi.status !== 'void')
            }
            onRemove={(a) => m.removeAttachment.mutate({ attachmentId: a.id, id: rfi.id })}
            onChanged={() => m.refresh(rfi.id)}
          />

          <References
            projectId={projectId}
            rfi={rfi}
            references={detail.references}
            myId={me.data?.id ?? null}
          />
        </>
      )}

      {section === 'responses' && (
        <Responses
          projectId={projectId}
          rfi={rfi}
          responses={responses}
          myId={me.data?.id ?? null}
        />
      )}

      {section === 'activity' && (
        <>
          {rfi.can.comment && (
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
                      { id: rfi.id, body: comment.trim() },
                      { onSuccess: () => setComment('') },
                    )
                  }
                >
                  Add comment
                </Button>
              </Group>
            </Stack>
          )}
          <Stack gap={8} data-testid="rfi-activity">
            {detail.activity.length === 0 && (
              <Text size="sm" c="dimmed">
                No activity yet
              </Text>
            )}
            {detail.activity.map((a) => (
              <div key={a.id}>
                <Text size="sm">
                  <b>{a.actor.name}</b> {rfiActivityText(a.kind, a.data, names)}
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
      {pending && (
        <TransitionModal
          projectId={projectId}
          rfi={rfi}
          responses={responses}
          settings={settings}
          transition={pending}
          onClose={() => setPending(null)}
        />
      )}
    </Stack>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={600}>
        {title}
      </Text>
      {children}
    </Stack>
  );
}

const RESPONSE_KIND_LABELS: Record<RfiResponse['kind'], string> = {
  reviewer: 'Reviewer',
  optional_reviewer: 'Optional reviewer',
  coordinator: 'Coordinator',
};

/** Yanıtlar ve kişinin kendi yanıtı (kişi başına bir yanıt, top kendisindeyken düzenlenir) */
function Responses({
  projectId,
  rfi,
  responses,
  myId,
}: {
  projectId: string;
  rfi: Rfi;
  responses: RfiResponse[];
  myId: string | null;
}) {
  const m = useRfiMutations(projectId);
  const mine = responses.find((r) => r.author.id === myId && r.kind !== 'coordinator');
  const [body, setBody] = useState(mine?.body ?? '');
  const [editing, setEditing] = useState(!mine);
  const others = responses.filter((r) => r !== mine || !rfi.can.respond);
  return (
    <Block title="Responses">
      <Stack gap="xs" data-testid="rfi-responses">
        {responses.length === 0 && !rfi.can.respond && (
          <Text size="sm" c="dimmed">
            No responses yet
          </Text>
        )}
        {others.map((r) => (
          <Paper key={r.id} withBorder p="xs" data-testid={`rfi-response-${r.author.name}`}>
            <Text size="xs" c="dimmed">
              {r.author.name} · {RESPONSE_KIND_LABELS[r.kind]} · {formatDateTime(r.updatedAt)}
            </Text>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {r.body}
            </Text>
          </Paper>
        ))}
        {rfi.can.respond && (
          <Paper withBorder p="xs">
            <ErrorAlert error={m.respond.error} />
            {mine && !editing ? (
              <Stack gap={4} data-testid="rfi-my-response">
                <Text size="xs" c="dimmed">
                  Your response · {formatDateTime(mine.updatedAt)}
                </Text>
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {mine.body}
                </Text>
                <Group justify="flex-end">
                  <Button size="xs" variant="subtle" onClick={() => setEditing(true)}>
                    Edit response
                  </Button>
                </Group>
              </Stack>
            ) : (
              <Stack gap="xs">
                <Textarea
                  label="Your response"
                  autosize
                  minRows={3}
                  maxLength={RFI_LIMITS.response}
                  value={body}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setBody(value);
                  }}
                />
                <Group justify="flex-end">
                  {mine && (
                    <Button size="xs" variant="default" onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                  )}
                  <Button
                    size="xs"
                    disabled={!body.trim()}
                    loading={m.respond.isPending}
                    onClick={() =>
                      m.respond.mutate(
                        { id: rfi.id, body: body.trim() },
                        { onSuccess: () => setEditing(false) },
                      )
                    }
                  >
                    {mine ? 'Save response' : 'Respond'}
                  </Button>
                </Group>
              </Stack>
            )}
          </Paper>
        )}
      </Stack>
    </Block>
  );
}

/**
 * Girdi isteyen geçişler: kapatma (resmi yanıt: erken kapatmada yazılır, sonra yanıtlardan seçilir;
 * ayar açıksa yazılabilir), koordinatör yanıtı (resmi yanıt metni), geri gönderme / geçersiz
 * sayma / yeniden açma (isteğe bağlı yorum).
 */
function TransitionModal({
  projectId,
  rfi,
  responses,
  settings,
  transition: t,
  onClose,
}: {
  projectId: string;
  rfi: Rfi;
  responses: RfiResponse[];
  settings: RfiSettings;
  transition: Transition;
  onClose: () => void;
}) {
  const m = useRfiMutations(projectId);
  const early = t.action === 'close' && rfi.status === 'submitted';
  const answer = t.action === 'answer';
  const pick = t.action === 'close' && !early;
  const canWrite = early || answer || (pick && settings.editOfficialResponse);
  const [text, setText] = useState(answer ? (rfi.officialResponse ?? '') : '');
  const [picked, setPicked] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const mustWrite = early || answer;
  const ready = mustWrite
    ? text.trim() !== ''
    : !pick || picked.length > 0 || text.trim() !== '' || rfi.officialResponse !== null;
  const run = () =>
    m.transition.mutate(
      {
        id: rfi.id,
        action: t.action,
        ...(t.target && { target: t.target }),
        ...(text.trim() && { officialResponse: text.trim() }),
        ...(pick && picked.length > 0 && !text.trim() && { responseIds: picked }),
        ...(comment.trim() && { comment: comment.trim() }),
      },
      { onSuccess: onClose },
    );
  return (
    <Modal opened onClose={onClose} title={transitionLabel(t)} size="lg">
      <Stack>
        <Text size="sm" c="dimmed">
          New status: {RFI_STATUS_LABELS[t.to]}
        </Text>
        {pick && rfi.officialResponse && (
          <Alert color="green" title="Current official response">
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {rfi.officialResponse}
            </Text>
          </Alert>
        )}
        {pick && responses.length > 0 && (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              Responses to add to the official response
            </Text>
            {responses.map((r) => (
              <Checkbox
                key={r.id}
                label={`${r.author.name}: ${r.body.length > 120 ? `${r.body.slice(0, 120)}…` : r.body}`}
                checked={picked.includes(r.id)}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setPicked((p) => (on ? [...p, r.id] : p.filter((x) => x !== r.id)));
                }}
              />
            ))}
          </Stack>
        )}
        {canWrite && (
          <Textarea
            label={pick ? 'Or write the official response' : 'Official response'}
            withAsterisk={mustWrite}
            autosize
            minRows={3}
            maxLength={RFI_LIMITS.response}
            value={text}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setText(value);
            }}
          />
        )}
        {(t.action === 'return' || t.action === 'void' || t.action === 'reopen') && (
          <Textarea
            label="Comment (optional)"
            autosize
            minRows={2}
            value={comment}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setComment(value);
            }}
          />
        )}
        <ErrorAlert error={m.transition.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            {...(t.action === 'void' && { color: 'red' })}
            disabled={!ready}
            loading={m.transition.isPending}
            onClick={run}
          >
            {transitionLabel(t)}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
