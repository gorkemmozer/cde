import {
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
  Switch,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { useNavigate } from 'react-router';
import { useNotificationMutations, useNotificationPrefs, useNotifications } from '../api/hooks.js';
import { formatDateTime } from '../labels.js';
import { ErrorAlert } from './ErrorAlert.js';

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const TOOL_PREFIX: Record<string, string> = { issues: 'Issue' };

/** "Ali Veli – Issue #12 "Sızıntı" size atandı" */
export function notificationText(n: NotificationItem) {
  if (n.kind === FILE_NOTIFICATION_KIND) return fileNotificationText(n.data);
  const d = n.data;
  const ref = `${TOOL_PREFIX[str(d.tool)] ?? 'Kayıt'} #${str(d.number)}`;
  return `${str(d.actorName)} – ${ref} "${str(d.title)}" ${NOTIFICATION_TEXT[n.kind] ?? 'güncellendi'}`;
}

/** Bildirimin açtığı sayfa: Issue, abone olunan klasör ya da proje */
export function notificationLink(n: NotificationItem): string {
  if (!n.projectId) return '/';
  if (n.recordId && n.data.tool === 'issues')
    return `/projects/${n.projectId}/issues/${n.recordId}`;
  if (n.kind === FILE_NOTIFICATION_KIND && typeof n.data.folderId === 'string')
    return `/projects/${n.projectId}/folders/${n.data.folderId}`;
  return `/projects/${n.projectId}`;
}

/** Üst çubuktaki zil: okunmamış sayısı, son bildirimler, e-posta tercihi (ADR 0013) */
export function NotificationBell() {
  const list = useNotifications();
  const m = useNotificationMutations();
  const prefs = useNotificationPrefs();
  const navigate = useNavigate();
  const unread = list.data?.unread ?? 0;

  return (
    <Popover width={380} position="bottom-end" shadow="md" withinPortal>
      <Popover.Target>
        <Indicator label={unread} size={16} disabled={unread === 0} offset={4}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            aria-label={unread ? `Bildirimler (${unread} okunmamış)` : 'Bildirimler'}
          >
            🔔
          </ActionIcon>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={600}>Bildirimler</Text>
            {unread > 0 && (
              <Button size="compact-xs" variant="subtle" onClick={() => m.readAll.mutate()}>
                Tümünü okundu say
              </Button>
            )}
          </Group>
          <ErrorAlert error={list.error ?? m.read.error ?? m.readAll.error} />
          {list.data && list.data.items.length === 0 && (
            <Text c="dimmed" size="sm">
              Bildirim yok.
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
                  {...(n.readAt === null && { bg: 'var(--mantine-color-blue-0)' })}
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
          <Switch
            size="xs"
            label="Issues e-posta bildirimleri"
            checked={prefs.query.data?.issues.email ?? true}
            disabled={!prefs.query.data}
            onChange={(e) => {
              const email = e.currentTarget.checked;
              prefs.set.mutate({ tool: 'issues', email });
            }}
          />
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
