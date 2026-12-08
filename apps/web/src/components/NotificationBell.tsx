import {
  EMAIL_MODE_LABELS,
  EMAIL_MODES,
  NOTIFICATION_TOPIC_LABELS,
  NOTIFICATION_TOPICS,
  type EmailMode,
  FILE_NOTIFICATION_KIND,
  fileNotificationText,
  NOTIFICATION_TEXT,
  type NotificationItem,
} from '@cde/shared';
import {
  ActionIcon,
  Button,
  Divider,
  Group,
  Indicator,
  Popover,
  ScrollArea,
  Stack,
  Modal,
  Select,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { useNavigate } from 'react-router';
import {
  useNotificationMutations,
  useNotificationSettings,
  useNotifications,
} from '../api/hooks.js';
import { formatDateTime } from '../labels.js';
import { useState } from 'react';
import { ErrorAlert } from './ErrorAlert.js';
import { Icon } from './Icon.js';

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const TOOL_PREFIX: Record<string, string> = { issues: 'Issue', rfis: 'RFI' };

/** "Ali Veli – Issue #12 "Sızıntı" size atandı" */
export function notificationText(n: NotificationItem) {
  if (n.kind === FILE_NOTIFICATION_KIND) return fileNotificationText(n.data);
  const d = n.data;
  const ref = `${TOOL_PREFIX[str(d.tool)] ?? 'Kayıt'} #${str(d.number)}`;
  return `${str(d.actorName)} – ${ref} "${str(d.title)}" ${NOTIFICATION_TEXT[n.kind] ?? 'güncellendi'}`;
}

/** Bildirimin açtığı sayfa: Issue/RFI, abone olunan klasör ya da proje */
export function notificationLink(n: NotificationItem): string {
  if (!n.projectId) return '/';
  if (n.recordId && (n.data.tool === 'issues' || n.data.tool === 'rfis'))
    return `/projects/${n.projectId}/${n.data.tool}/${n.recordId}`;
  if (n.kind === FILE_NOTIFICATION_KIND && typeof n.data.folderId === 'string')
    return `/projects/${n.projectId}/folders/${n.data.folderId}`;
  return `/projects/${n.projectId}`;
}

/** Üst çubuktaki zil: okunmamış sayısı, son bildirimler, e-posta tercihi (ADR 0013) */
export function NotificationBell() {
  const list = useNotifications();
  const m = useNotificationMutations();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const navigate = useNavigate();
  const unread = list.data?.unread ?? 0;

  return (
    <>
      <Popover width={380} position="right-end" shadow="md" withinPortal>
        <Popover.Target>
          <Indicator
            label={unread}
            size={16}
            disabled={unread === 0}
            offset={4}
            color="var(--accent)"
          >
            <ActionIcon
              variant="subtle"
              color="gray"
              size={32}
              aria-label={unread ? `Notifications (${unread} unread)` : 'Notifications'}
            >
              <Icon name="bell" size={18} />
            </ActionIcon>
          </Indicator>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="xs">
            <Group justify="space-between">
              <Text fw={600}>Notifications</Text>
              {unread > 0 && (
                <Button size="compact-xs" variant="subtle" onClick={() => m.readAll.mutate()}>
                  Mark all as read
                </Button>
              )}
            </Group>
            <ErrorAlert error={list.error ?? m.read.error ?? m.readAll.error} />
            {list.data && list.data.items.length === 0 && (
              <Text c="dimmed" size="sm">
                No notifications.
              </Text>
            )}
            <ScrollArea.Autosize mah={360}>
              <Stack gap={4}>
                {list.data?.items.map((n) => (
                  <UnstyledButton
                    key={n.id}
                    data-testid="notification"
                    data-unread={n.readAt === null}
                    p={6}
                    style={{ borderRadius: 4 }}
                    {...(n.readAt === null && { bg: 'var(--surface-selected)' })}
                    onClick={() => {
                      if (n.readAt === null) m.read.mutate(n.id);
                      if (n.projectId) void navigate(notificationLink(n));
                    }}
                  >
                    <Text size="sm" fw={n.readAt === null ? 600 : 400}>
                      {notificationText(n)}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {str(n.data.projectName)} · {formatDateTime(n.createdAt)}
                    </Text>
                  </UnstyledButton>
                ))}
              </Stack>
            </ScrollArea.Autosize>
            <Divider />
            <Button size="compact-xs" variant="subtle" onClick={() => setSettingsOpen(true)}>
              Email settings
            </Button>
          </Stack>
        </Popover.Dropdown>
      </Popover>
      <Modal opened={settingsOpen} onClose={() => setSettingsOpen(false)} title="Email settings">
        {settingsOpen && <EmailSettingsForm />}
      </Modal>
    </>
  );
}

const MODE_OPTIONS = EMAIL_MODES.map((value) => ({ value, label: EMAIL_MODE_LABELS[value] }));
const HOURS = Array.from({ length: 24 }, (_, h) => ({
  value: String(h),
  label: `${String(h).padStart(2, '0')}:00`,
}));

/** Konu başına anında / günlük özet / kapalı; özet saati (2.11b). Uygulama içi zil hep açık */
function EmailSettingsForm() {
  const { query, set } = useNotificationSettings();
  const s = query.data;
  return (
    <Stack>
      <ErrorAlert error={query.error ?? set.error} />
      <Text size="sm" c="dimmed">
        In-app notifications always arrive. Choose whether to get emails straight away, as one daily
        digest, or not at all. A project administrator can turn off emails for a project.
      </Text>
      {NOTIFICATION_TOPICS.map((topic) => (
        <Select
          key={topic}
          label={NOTIFICATION_TOPIC_LABELS[topic]}
          data={MODE_OPTIONS}
          value={s?.[topic] ?? null}
          disabled={!s}
          allowDeselect={false}
          onChange={(v) => v && set.mutate({ [topic]: v as EmailMode })}
        />
      ))}
      <Select
        label="Digest time"
        data={HOURS}
        value={s ? String(s.digestHour) : null}
        disabled={!s}
        allowDeselect={false}
        onChange={(v) => v && set.mutate({ digestHour: Number(v) })}
      />
    </Stack>
  );
}
