import type { Issue, PlacementInput } from '@cde/shared';
import { Modal, Text } from '@mantine/core';
import { useIssueMutations } from '../../../api/hooks.js';
import { filledCustom, IssueForm } from './IssueForm.js';

/** "Yeni Issue" penceresi; görüntüleyiciden açılırsa yerleşimle (pin) birlikte oluşturur */
export function CreateIssueModal({
  projectId,
  opened,
  placement,
  markupIds = [],
  onClose,
  onCreated,
}: {
  projectId: string;
  opened: boolean;
  placement?: PlacementInput | null;
  /** İşaretlemeden açılan Issue (dilim 2.5b): bu işaretlemeler Issue'ya bağlanır */
  markupIds?: string[];
  onClose: () => void;
  onCreated: (issue: Issue) => void;
}) {
  const m = useIssueMutations(projectId);
  return (
    <Modal opened={opened} onClose={onClose} title="Yeni Issue" size="lg">
      {placement && (
        <Text size="sm" c="dimmed" mb="sm">
          {placement.kind === 'pdf'
            ? `Paftada seçilen noktaya (sayfa ${placement.page}) yerleştirilecek.`
            : 'Modelde seçilen noktaya yerleştirilecek; şu anki görünüm de kaydedilir.'}
          {markupIds.length > 0 &&
            " Seçili işaretleme Issue'ya bağlanır ve yayımlanır (herkes görür)."}
        </Text>
      )}
      {opened && (
        <IssueForm
          projectId={projectId}
          pending={m.create.isPending}
          error={m.create.error}
          onCancel={onClose}
          onSubmit={(v, draft) =>
            m.create.mutate(
              {
                title: v.title.trim(),
                typeId: v.typeId,
                draft,
                status: v.status,
                priority: v.priority,
                assignee: v.assignee,
                watchers: v.watchers,
                startDate: v.startDate,
                dueDate: v.dueDate,
                ...(v.description.trim() && { description: v.description.trim() }),
                locationId: v.locationId,
                locationDetail: v.locationDetail.trim() || null,
                rootCauseId: v.rootCauseId,
                custom: filledCustom(v.custom),
                placement: placement ?? null,
                markupIds,
              },
              { onSuccess: onCreated },
            )
          }
        />
      )}
    </Modal>
  );
}
