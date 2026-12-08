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
  Drawer,
  Group,
  Modal,
  Paper,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { useMe, useRfiConfig, useRfiDetail, useRfiMutations } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { RecordAttachments } from '../../../components/RecordAttachments.js';
import { References } from './References.js';
import { formatCustomValue } from '../issues/fields.js';
import { formatDate, formatDateTime } from '../../../labels.js';
import { rfiActivityText, transitionLabel } from './labels.js';
import { StatusBadge } from './StatusBadge.js';
import { changedRfiFields, RfiForm, valuesFromRfi } from './RfiForm.js';

type Transition = Rfi['can']['transitions'][number];

export function RfiDrawer({
  projectId,
  rfiId,
  onClose,
}: {
  projectId: string;
  rfiId: string | null;
  onClose: () => void;
}) {
  const detail = useRfiDetail(rfiId);
  const d = detail.data;
  return (
    <Drawer
      opened={rfiId !== null}
      onClose={onClose}
      position="right"
      size="xl"
      title={d ? `RFI #${d.rfi.number} ${d.rfi.title}` : 'RFI'}
    >
      <ErrorAlert error={detail.error} />
      {detail.isPending && rfiId && <Skeleton h={200} />}
      {d && <RfiBody key={d.rfi.id} projectId={projectId} detail={d} />}
    </Drawer>
  );
}

function RfiBody({ projectId, detail }: { projectId: string; detail: RfiDetail }) {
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
    )?.name ?? 'Bilinmeyen kişi';

  if (editing)
    return (
      <Stack>
        <ErrorAlert error={m.update.error} />
        <RfiForm
          projectId={projectId}
          types={(config.data?.types ?? []).filter((t) => t.active || t.id === rfi.type.id)}
          customFields={config.data?.customFields ?? []}
          initial={valuesFromRfi(rfi)}
          typeEditable={rfi.status === 'draft' && (config.data?.types.length ?? 0) > 1}
          submitting={m.update.isPending}
          onCancel={() => setEditing(false)}
          actions={[
            {
              label: 'Kaydet',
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

  return (
    <Stack>
      <ErrorAlert
        error={m.transition.error ?? m.skip.error ?? m.comment.error ?? m.removeAttachment.error}
      />
      <Group gap="xs">
        <StatusBadge status={rfi.status} holder={rfi.holder} />
        <Badge variant="outline" tt="none">
          {rfi.type.name}
        </Badge>
        {rfi.can.edit && (
          <Button size="xs" variant="subtle" ml="auto" onClick={() => setEditing(true)}>
            Düzenle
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

      <Section title="Soru">
        <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
          {rfi.question}
        </Text>
      </Section>
      {rfi.suggestedAnswer && (
        <Section title="Önerilen yanıt">
          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            {rfi.suggestedAnswer}
          </Text>
        </Section>
      )}
      {rfi.officialResponse && (
        <Alert color="green" title="Resmi yanıt" data-testid="rfi-official-response">
          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            {rfi.officialResponse}
          </Text>
        </Alert>
      )}

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Field label="Top kimde">{rfi.ballInCourt.map((p) => p.name).join(', ') || '—'}</Field>
        <Field label="RFI yöneticisi">{rfi.manager?.name ?? '—'}</Field>
        {rfi.type.workflow === 'coordinator' && (
          <Field label="Koordinatör">{rfi.coordinator?.name ?? '—'}</Field>
        )}
        <Field label="Termin">{rfi.dueDate ? formatDate(rfi.dueDate) : '—'}</Field>
        <Field label="İsteğe bağlı inceleyenler">
          {rfi.optionalReviewers.map((p) => p.name).join(', ') || '—'}
        </Field>
        <Field label="İzleyiciler">{rfi.watchers.map((p) => p.name).join(', ') || '—'}</Field>
        {rfi.location && (
          <Field label="Konum">
            {rfi.location.path.join(LOCATION_PATH_SEPARATOR)}
            {rfi.locationDetail ? ` · ${rfi.locationDetail}` : ''}
          </Field>
        )}
        {rfi.priority && <Field label="Öncelik">{RFI_PRIORITY_LABELS[rfi.priority]}</Field>}
        {rfi.costImpact && (
          <Field label="Maliyet etkisi">{RFI_IMPACT_LABELS[rfi.costImpact]}</Field>
        )}
        {rfi.scheduleImpact && (
          <Field label="Süre etkisi">{RFI_IMPACT_LABELS[rfi.scheduleImpact]}</Field>
        )}
        {rfi.discipline && <Field label="Disiplin">{rfi.discipline}</Field>}
        {rfi.category && <Field label="Kategori">{rfi.category}</Field>}
        {rfi.externalId && <Field label="Dış numara">{rfi.externalId}</Field>}
        {(config.data?.customFields ?? [])
          .filter((f) => rfi.custom[f.id] !== undefined)
          .map((f) => (
            <Field key={f.id} label={f.name}>
              {formatCustomValue(rfi.custom[f.id])}
            </Field>
          ))}
        <Field label="Oluşturan">
          {rfi.createdBy.name} · {formatDateTime(rfi.createdAt)}
        </Field>
      </SimpleGrid>

      <Section title="İnceleyenler">
        {rfi.reviewers.length === 0 && (
          <Text size="sm" c="dimmed">
            İnceleyen yok
          </Text>
        )}
        <Stack gap={4} data-testid="rfi-reviewers">
          {rfi.reviewers.map((r) => (
            <Group key={r.principalId} gap="xs">
              <Text size="sm">{r.name}</Text>
              {r.responded ? (
                <Badge size="sm" color="teal" variant="light" tt="none">
                  Yanıtladı
                </Badge>
              ) : r.skipped ? (
                <Badge size="sm" color="gray" variant="light" tt="none">
                  Atlandı
                </Badge>
              ) : (
                <Badge size="sm" color="yellow" variant="light" tt="none">
                  Bekleniyor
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
                      if (window.confirm(`${r.name} atlansın mı? Yanıtı beklenmez.`))
                        m.skip.mutate({ id: rfi.id, userId: r.principalId });
                    }}
                  >
                    Atla
                  </Button>
                )}
            </Group>
          ))}
        </Stack>
      </Section>

      <Responses projectId={projectId} rfi={rfi} responses={responses} myId={me.data?.id ?? null} />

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

      <Title order={5}>Etkinlik</Title>
      <Stack gap={6} data-testid="rfi-activity">
        {detail.activity.length === 0 && (
          <Text size="sm" c="dimmed">
            Henüz etkinlik yok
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
      {rfi.can.comment && (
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
                  { id: rfi.id, body: comment.trim() },
                  { onSuccess: () => setComment('') },
                )
              }
            >
              Yorum ekle
            </Button>
          </Group>
        </Stack>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={600}>
        {title}
      </Text>
      {children}
    </Stack>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm">{children}</Text>
    </div>
  );
}

const RESPONSE_KIND_LABELS: Record<RfiResponse['kind'], string> = {
  reviewer: 'İnceleyen',
  optional_reviewer: 'İsteğe bağlı inceleyen',
  coordinator: 'Koordinatör',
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
    <Section title="Yanıtlar">
      <Stack gap="xs" data-testid="rfi-responses">
        {responses.length === 0 && !rfi.can.respond && (
          <Text size="sm" c="dimmed">
            Henüz yanıt yok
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
                  Yanıtınız · {formatDateTime(mine.updatedAt)}
                </Text>
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {mine.body}
                </Text>
                <Group justify="flex-end">
                  <Button size="xs" variant="subtle" onClick={() => setEditing(true)}>
                    Yanıtı düzenle
                  </Button>
                </Group>
              </Stack>
            ) : (
              <Stack gap="xs">
                <Textarea
                  label="Yanıtınız"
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
                      Vazgeç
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
                    {mine ? 'Yanıtı kaydet' : 'Yanıtla'}
                  </Button>
                </Group>
              </Stack>
            )}
          </Paper>
        )}
      </Stack>
    </Section>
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
          Yeni durum: {RFI_STATUS_LABELS[t.to]}
        </Text>
        {pick && rfi.officialResponse && (
          <Alert color="green" title="Mevcut resmi yanıt">
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {rfi.officialResponse}
            </Text>
          </Alert>
        )}
        {pick && responses.length > 0 && (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              Resmi yanıta eklenecek yanıtlar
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
            label={pick ? 'Ya da resmi yanıtı yazın' : 'Resmi yanıt'}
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
            label="Yorum (isteğe bağlı)"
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
            Vazgeç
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
