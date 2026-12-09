import {
  rfiTypeSchema,
  type RfiConfig,
  type RfiExportInput,
  type SaveRfiTypeInput,
  type UpdateRfiTypeInput,
  rfiConfigSchema,
  rfiDetailSchema,
  rfiListSchema,
  rfiSchema,
  type CreateRfiInput,
  type RfiTransitionRequest,
  type UpdateRfiInput,
  companySchema,
  documentSchema,
  documentVersionsSchema,
  documentDetailsSchema,
  fileAttributeSchema,
  fileActivityListSchema,
  zipDownloadTicketSchema,
  activityLogSchema,
  type ActivityLogQuery,
  stampTemplateListSchema,
  stampTemplateSchema,
  type CreateStampTemplateInput,
  type UpdateStampTemplateInput,
  type PlaceStampInput,
  type CreateZipDownloadInput,
  type CreatePdfExportInput,
  folderSubscriptionSchema,
  type SubscribeFolderInput,
  folderAttributesSchema,
  type BulkAttributeValuesInput,
  type CreateFileAttributeInput,
  type SetFolderAttributesInput,
  type UpdateFileAttributeInput,
  versionInfoSchema,
  downloadUrlSchema,
  folderContentsSchema,
  folderPermissionsSchema,
  attachmentSchema,
  fileIssuesSchema,
  issueCategorySchema,
  issueConfigSchema,
  type CreateCustomFieldInput,
  bulkIssueResultSchema,
  bcfImportResultSchema,
  bcfPreviewSchema,
  type BcfImportRequest,
  issueSavedFilterSchema,
  type CreateSavedFilterInput,
  type IssueExportInput,
  type UpdateSavedFilterInput,
  type CreateIssueTemplateInput,
  type UpdateIssueTemplateInput,
  type IssueConfig,
  type IssueTypeFields,
  type IssueStatus,
  type UpdateCustomFieldInput,
  issueDetailSchema,
  issueListSchema,
  locationImportResultSchema,
  locationListSchema,
  locationSchema,
  type UpdateLocationInput,
  issueSchema,
  type CreateIssueInput,
  type IssueListQuery,
  type UpdateIssueInput,
  myToolLevelsSchema,
  notificationListSchema,
  notificationSettingsSchema,
  type NotificationSettings,
  type UpdateNotificationSettingsInput,
  type UpdateProjectInput,
  type Project,
  toolPermissionsSchema,
  type SetToolPermissionInput,
  type Tool,
  folderTreeResultSchema,
  trashSchema,
  permissionReportSchema,
  type SetFolderPermissionInput,
  folderSchema,
  memberSchema,
  partUrlsSchema,
  meResponseSchema,
  projectSchema,
  roleSchema,
  type AddMemberInput,
  type Company,
  type Member,
  type Role,
  type CreateProjectInput,
  type UpdateMemberInput,
  searchResultSchema,
  type SearchQuery,
  uploadSessionSchema,
  markupListSchema,
  markupSchema,
  type CreateMarkupInput,
  type Markup,
  type MarkupList,
  type UpdateMarkupInput,
} from '@cde/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';
import { z } from 'zod';
import type { UploaderPorts } from '../upload/uploader.js';
import { apiDownload, apiFetch, openDownload, saveBlob } from './client.js';

function useToken() {
  const auth = useAuth();
  return {
    getToken: () => auth.user?.access_token,
    enabled: auth.isAuthenticated,
    sub: auth.user?.profile.sub,
  };
}

const none = () => undefined;

const CONVERSION_POLL_MS = 4000;
const isConverting = (status: string) => status === 'pending' || status === 'processing';

export const queryKeys = {
  me: (sub?: string) => ['me', sub] as const,
  projects: ['projects'] as const,
  project: (id: string) => ['projects', id] as const,
  members: (projectId: string) => ['projects', projectId, 'members'] as const,
  folder: (id: string) => ['folders', id] as const,
  companies: ['companies'] as const,
  folderPermissions: (id: string) => ['folders', id, 'permissions'] as const,
  permissionReport: (projectId: string) => ['projects', projectId, 'permission-report'] as const,
  roles: ['roles'] as const,
};

export function useMe() {
  const { getToken, enabled, sub } = useToken();
  return useQuery({
    queryKey: queryKeys.me(sub),
    queryFn: () => apiFetch('/me', getToken, (d) => meResponseSchema.parse(d)),
    enabled,
  });
}

export function useProjects() {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.projects,
    queryFn: () => apiFetch('/projects', getToken, (d) => z.array(projectSchema).parse(d)),
    enabled,
  });
}

export function useProject(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.project(projectId),
    queryFn: () => apiFetch(`/projects/${projectId}`, getToken, (d) => projectSchema.parse(d)),
    enabled,
  });
}

export function useCreateProject() {
  const { getToken } = useToken();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      apiFetch('/projects', getToken, (d) => projectSchema.parse(d), {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.projects }),
  });
}

/** Klasör içeriği; `null` sorguyu kapatır (ör. kapalı ağaç düğümü) */
export function useFolder(folderId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.folder(folderId ?? ''),
    queryFn: () => apiFetch(`/folders/${folderId}`, getToken, (d) => folderContentsSchema.parse(d)),
    enabled: enabled && folderId !== null,
    // Dönüştürme sürerken durum rozetleri güncel kalsın
    refetchInterval: (q) =>
      q.state.data?.documents.some((d) =>
        d.latestVersion.derivatives.some((x) => isConverting(x.status)),
      )
        ? CONVERSION_POLL_MS
        : false,
  });
}

export function useCreateFolder(parentId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      apiFetch('/folders', getToken, (d) => folderSchema.parse(d), {
        method: 'POST',
        body: { parentId, name },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.folder(parentId) }),
  });
}

export function useMembers(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.members(projectId),
    queryFn: () =>
      apiFetch(`/projects/${projectId}/members`, getToken, (d) => z.array(memberSchema).parse(d)),
    enabled,
  });
}

export function useMemberMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: queryKeys.members(projectId) });
  const base = `/projects/${projectId}/members`;
  return {
    add: useMutation({
      mutationFn: (input: AddMemberInput) =>
        apiFetch(base, getToken, (d) => memberSchema.parse(d), { method: 'POST', body: input }),
      onSuccess,
    }),
    // İyimser: anahtar ve seçimler isteği beklemeden değişir; hata olursa geri alınır
    update: useMutation({
      mutationFn: ({ userId, ...body }: UpdateMemberInput & { userId: string }) =>
        apiFetch(`${base}/${userId}`, getToken, (d) => memberSchema.parse(d), {
          method: 'PATCH',
          body,
        }),
      onMutate: async ({ userId, ...body }) => {
        const key = queryKeys.members(projectId);
        await qc.cancelQueries({ queryKey: key });
        const previous = qc.getQueryData<Member[]>(key);
        const companies = qc.getQueryData<Company[]>(queryKeys.companies) ?? [];
        const roles = qc.getQueryData<Role[]>(queryKeys.roles) ?? [];
        qc.setQueryData<Member[]>(key, (list) =>
          list?.map((m) =>
            m.userId !== userId
              ? m
              : {
                  ...m,
                  isAdmin: body.isAdmin ?? m.isAdmin,
                  company:
                    body.companyId === undefined
                      ? m.company
                      : (companies.find((c) => c.id === body.companyId) ?? null),
                  roles: body.roleIds ? roles.filter((r) => body.roleIds?.includes(r.id)) : m.roles,
                },
          ),
        );
        return { previous };
      },
      onError: (_e, _v, ctx) => qc.setQueryData(queryKeys.members(projectId), ctx?.previous),
      onSettled: onSuccess,
    }),
    remove: useMutation({
      mutationFn: (userId: string) =>
        apiFetch(`${base}/${userId}`, getToken, none, { method: 'DELETE' }),
      onSuccess,
    }),
  };
}

/** Kurum düzeyi şirket listesi (ADR 0010) */
export function useCompanies() {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.companies,
    queryFn: () => apiFetch('/companies', getToken, (d) => z.array(companySchema).parse(d)),
    enabled,
  });
}

/** Kurum düzeyi rol (iş unvanı) listesi */
export function useRoles() {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.roles,
    queryFn: () => apiFetch('/roles', getToken, (d) => z.array(roleSchema).parse(d)),
    enabled,
  });
}

export function useDirectoryMutations() {
  const { getToken } = useToken();
  const qc = useQueryClient();
  return {
    addCompany: useMutation({
      mutationFn: (name: string) =>
        apiFetch('/companies', getToken, (d) => companySchema.parse(d), {
          method: 'POST',
          body: { name },
        }),
      onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.companies }),
    }),
    addRole: useMutation({
      mutationFn: (name: string) =>
        apiFetch('/roles', getToken, (d) => roleSchema.parse(d), {
          method: 'POST',
          body: { name },
        }),
      onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.roles }),
    }),
  };
}

export function useArchiveProject() {
  const { getToken } = useToken();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) =>
      apiFetch(`/projects/${projectId}`, getToken, none, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.projects }),
  });
}

export function useDocumentVersions(documentId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['documents', documentId, 'versions'],
    queryFn: () =>
      apiFetch(`/documents/${documentId}/versions`, getToken, (d) =>
        documentVersionsSchema.parse(d),
      ),
    enabled: enabled && documentId !== null,
    refetchInterval: (q) =>
      q.state.data?.versions.some((v) => v.derivatives.some((x) => isConverting(x.status)))
        ? CONVERSION_POLL_MS
        : false,
  });
}

/** İndirme: kısa ömürlü presigned URL alınır, tarayıcı dosyayı doğrudan S3'ten indirir. */
export function useDownload() {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (versionId: string) => {
      const { url } = await apiFetch(`/versions/${versionId}/download`, getToken, (d) =>
        downloadUrlSchema.parse(d),
      );
      const a = document.createElement('a');
      a.href = url;
      a.rel = 'noopener';
      document.body.append(a);
      a.click();
      a.remove();
    },
  });
}

/** Yükleme çekirdeğinin API bağlantıları */
export function useUploaderPorts(): Omit<UploaderPorts, 'putPart'> {
  const { getToken } = useToken();
  return {
    start: (folderId, body) =>
      apiFetch(`/folders/${folderId}/uploads`, getToken, (d) => uploadSessionSchema.parse(d), {
        method: 'POST',
        body,
      }),
    partUrls: async (uploadId, partNumbers) =>
      (
        await apiFetch(`/uploads/${uploadId}/parts`, getToken, (d) => partUrlsSchema.parse(d), {
          method: 'POST',
          body: { partNumbers },
        })
      ).parts,
    complete: (uploadId, parts) =>
      apiFetch(`/uploads/${uploadId}/complete`, getToken, (d) => documentSchema.parse(d), {
        method: 'POST',
        body: { parts },
      }),
    abort: (uploadId) => apiFetch(`/uploads/${uploadId}`, getToken, none, { method: 'DELETE' }),
  };
}

/** Görüntüleme çıktısının (ör. .frag) kısa ömürlü indirme adresi */
export function useDerivativeUrl(versionId: string, kind: 'fragments') {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['versions', versionId, 'derivatives', kind],
    queryFn: () =>
      apiFetch(`/versions/${versionId}/derivatives/${kind}`, getToken, (d) =>
        downloadUrlSchema.parse(d),
      ),
    enabled,
    // Adres 5 dk geçerli (PRESIGN_TTL_SECONDS); süresi dolmadan yenilenir
    staleTime: 2 * 60_000,
  });
}

/** Dosyanın tarayıcıda görüntüleme adresi (ek olarak indirtmez; işlem kaydına "görüntüleme") */
/** Sürüm ve belgesi (dilim 2.9) */
export function useVersionInfo(versionId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['versions', versionId, 'info'],
    queryFn: () => apiFetch(`/versions/${versionId}`, getToken, (d) => versionInfoSchema.parse(d)),
    enabled: enabled && !!versionId,
  });
}

export function useViewUrl(versionId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['versions', versionId, 'view-url'],
    queryFn: () =>
      apiFetch(`/versions/${versionId}/view-url`, getToken, (d) => downloadUrlSchema.parse(d)),
    enabled: enabled && !!versionId,
    // Adres 5 dk geçerli (PRESIGN_TTL_SECONDS); süresi dolmadan yenilenir
    staleTime: 2 * 60_000,
  });
}

export function useProjectSearch(projectId: string, query: SearchQuery) {
  const { getToken, enabled } = useToken();
  const params = new URLSearchParams(
    Object.entries(query).filter(
      (e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '',
    ),
  );
  const active = params.toString() !== '';
  return useQuery({
    queryKey: ['projects', projectId, 'search', params.toString()],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/search?${params}`, getToken, (d) =>
        searchResultSchema.parse(d),
      ),
    enabled: enabled && active,
  });
}

/** Klasörün yetki paneli (yalnızca "Yönet" seviyesi) */
export function useFolderPermissions(folderId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.folderPermissions(folderId ?? ''),
    queryFn: () =>
      apiFetch(`/folders/${folderId}/permissions`, getToken, (d) =>
        folderPermissionsSchema.parse(d),
      ),
    enabled: enabled && folderId !== null,
  });
}

/** Yetki ekle/değiştir/kaldır; yanıt güncel paneldir. Klasör listeleri de yenilenir (seviyeler). */
export function useFolderPermissionMutations(folderId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const base = `/folders/${folderId}/permissions`;
  const onSuccess = (data: z.infer<typeof folderPermissionsSchema>) => {
    qc.setQueryData(queryKeys.folderPermissions(folderId), data);
    void qc.invalidateQueries({ queryKey: ['folders'] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };
  return {
    set: useMutation({
      mutationFn: (input: SetFolderPermissionInput) =>
        apiFetch(base, getToken, (d) => folderPermissionsSchema.parse(d), {
          method: 'PUT',
          body: input,
        }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: ({ principalType, principalId }: Omit<SetFolderPermissionInput, 'level'>) =>
        apiFetch(
          `${base}/${principalType}/${principalId}`,
          getToken,
          (d) => folderPermissionsSchema.parse(d),
          { method: 'DELETE' },
        ),
      onSuccess,
    }),
  };
}

export function usePermissionReport(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.permissionReport(projectId),
    queryFn: () =>
      apiFetch(`/projects/${projectId}/permission-report`, getToken, (d) =>
        permissionReportSchema.parse(d),
      ),
    enabled,
  });
}

/** Klasörün "Silinenler" listesi (ADR 0011) */
export function useTrash(folderId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['folders', folderId ?? '', 'trash'],
    queryFn: () => apiFetch(`/folders/${folderId}/trash`, getToken, (d) => trashSchema.parse(d)),
    enabled: enabled && folderId !== null,
  });
}

/** Dosya ve klasör işlemleri; her işlem klasör, sürüm ve arama önbelleğini yeniler */
// --- Dosya öznitelikleri ve ayrıntılar (dilim 2.10a) ---

export function useFileAttributes(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['projects', projectId, 'file-attributes'],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/file-attributes`, getToken, (d) =>
        z.array(fileAttributeSchema).parse(d),
      ),
    enabled,
  });
}

export function useFileAttributeMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const onSuccess = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['projects', projectId, 'file-attributes'] }),
      qc.invalidateQueries({ queryKey: ['folders'] }),
    ]);
  const parse = (d: unknown) => fileAttributeSchema.parse(d);
  return {
    create: useMutation({
      mutationFn: (input: CreateFileAttributeInput) =>
        apiFetch(`/projects/${projectId}/file-attributes`, getToken, parse, {
          method: 'POST',
          body: input,
        }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: UpdateFileAttributeInput & { id: string }) =>
        apiFetch(`/file-attributes/${id}`, getToken, parse, { method: 'PATCH', body }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        apiFetch(`/file-attributes/${id}`, getToken, none, { method: 'DELETE' }),
      onSuccess,
    }),
  };
}

export function useFolderAttributes(folderId: string | null) {
  const { getToken, enabled } = useToken();
  const qc = useQueryClient();
  const key = ['folders', folderId, 'attributes'];
  return {
    query: useQuery({
      queryKey: key,
      queryFn: () =>
        apiFetch(`/folders/${folderId}/attributes`, getToken, (d) =>
          folderAttributesSchema.parse(d),
        ),
      enabled: enabled && !!folderId,
    }),
    save: useMutation({
      mutationFn: (input: SetFolderAttributesInput) =>
        apiFetch(
          `/folders/${folderId}/attributes`,
          getToken,
          (d) => folderAttributesSchema.parse(d),
          {
            method: 'PUT',
            body: input,
          },
        ),
      // Alt klasörler devraldığı için tüm klasör listeleri yenilenir
      onSuccess: () => qc.invalidateQueries({ queryKey: ['folders'] }),
    }),
  };
}

export function useDocumentDetails(documentId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['documents', documentId, 'details'],
    queryFn: () =>
      apiFetch(`/documents/${documentId}/details`, getToken, (d) => documentDetailsSchema.parse(d)),
    enabled: enabled && !!documentId,
  });
}

export function useAttributeValueMutations() {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const onSuccess = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['folders'] }),
      qc.invalidateQueries({ queryKey: ['documents'] }),
    ]);
  return {
    setOne: useMutation({
      mutationFn: ({
        documentId,
        values,
      }: {
        documentId: string;
        values: Record<string, string | null>;
      }) =>
        apiFetch(`/documents/${documentId}/attributes`, getToken, (d) => documentSchema.parse(d), {
          method: 'PUT',
          body: { values },
        }),
      onSuccess,
    }),
    setMany: useMutation({
      mutationFn: ({ folderId, ...body }: BulkAttributeValuesInput & { folderId: string }) =>
        apiFetch(
          `/folders/${folderId}/attribute-values`,
          getToken,
          (d) => z.object({ updated: z.number() }).parse(d),
          { method: 'PATCH', body },
        ),
      onSuccess,
    }),
  };
}

export function useFileOperations() {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const onSuccess = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['folders'] }),
      qc.invalidateQueries({ queryKey: ['documents'] }),
      qc.invalidateQueries({ queryKey: ['projects'] }),
    ]);
  };
  const doc = (d: unknown) => documentSchema.parse(d);
  const useOp = <I>(fn: (input: I) => Promise<unknown>) =>
    useMutation({ mutationFn: fn, onSuccess });
  return {
    renameDocument: useOp(({ id, name }: { id: string; name: string }) =>
      apiFetch(`/documents/${id}`, getToken, doc, { method: 'PATCH', body: { name } }),
    ),
    moveDocument: useOp(({ id, targetFolderId }: { id: string; targetFolderId: string }) =>
      apiFetch(`/documents/${id}/move`, getToken, doc, {
        method: 'POST',
        body: { targetFolderId },
      }),
    ),
    copyDocument: useOp(({ id, targetFolderId }: { id: string; targetFolderId: string }) =>
      apiFetch(`/documents/${id}/copy`, getToken, doc, {
        method: 'POST',
        body: { targetFolderId },
      }),
    ),
    deleteDocument: useOp((id: string) =>
      apiFetch(`/documents/${id}`, getToken, none, { method: 'DELETE' }),
    ),
    restoreDocument: useOp((id: string) =>
      apiFetch(`/documents/${id}/restore`, getToken, doc, { method: 'POST' }),
    ),
    lockDocument: useOp(({ id, locked }: { id: string; locked: boolean }) =>
      apiFetch(`/documents/${id}/lock`, getToken, doc, { method: 'PUT', body: { locked } }),
    ),
    makeCurrent: useOp((versionId: string) =>
      apiFetch(`/versions/${versionId}/make-current`, getToken, doc, { method: 'POST' }),
    ),
    renameFolder: useOp(({ id, name }: { id: string; name: string }) =>
      apiFetch(`/folders/${id}`, getToken, none, { method: 'PATCH', body: { name } }),
    ),
    moveFolder: useOp(({ id, targetFolderId }: { id: string; targetFolderId: string }) =>
      apiFetch(`/folders/${id}/move`, getToken, none, { method: 'POST', body: { targetFolderId } }),
    ),
    deleteFolder: useOp((id: string) =>
      apiFetch(`/folders/${id}`, getToken, none, { method: 'DELETE' }),
    ),
    restoreFolder: useOp((id: string) =>
      apiFetch(`/folders/${id}/restore`, getToken, none, { method: 'POST' }),
    ),
  };
}

/** Klasör yükleme: hedefin altında klasör yollarını oluşturur, yol → klasör kimliği döner */
export function useCreateFolderTree() {
  const { getToken } = useToken();
  return (folderId: string, paths: string[][]) =>
    apiFetch(`/folders/${folderId}/tree`, getToken, (d) => folderTreeResultSchema.parse(d), {
      method: 'POST',
      body: { paths },
    });
}

// --- Araç yetkileri (ADR 0013) ---

/** Kişinin projedeki araç seviyeleri (sekme ve düğmeleri göstermek için) */
export function useMyToolLevels(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['projects', projectId, 'tools', 'me'],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/tools/me`, getToken, (d) => myToolLevelsSchema.parse(d)),
    enabled,
  });
}

export function useToolPermissions(projectId: string, tool: Tool) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['projects', projectId, 'tools', tool, 'permissions'],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/tools/${tool}/permissions`, getToken, (d) =>
        toolPermissionsSchema.parse(d),
      ),
    enabled,
  });
}

export function useToolPermissionMutations(projectId: string, tool: Tool) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const base = `/projects/${projectId}/tools/${tool}/permissions`;
  const onSuccess = (data: z.infer<typeof toolPermissionsSchema>) => {
    qc.setQueryData(['projects', projectId, 'tools', tool, 'permissions'], data);
    void qc.invalidateQueries({ queryKey: ['projects', projectId, 'tools', 'me'] });
  };
  return {
    set: useMutation({
      mutationFn: (input: SetToolPermissionInput) =>
        apiFetch(base, getToken, (d) => toolPermissionsSchema.parse(d), {
          method: 'PUT',
          body: input,
        }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: ({ principalType, principalId }: Omit<SetToolPermissionInput, 'level'>) =>
        apiFetch(
          `${base}/${principalType}/${principalId}`,
          getToken,
          (d) => toolPermissionsSchema.parse(d),
          { method: 'DELETE' },
        ),
      onSuccess,
    }),
  };
}

// --- Bildirimler (ADR 0013) ---

const NOTIFICATION_POLL_MS = 30_000;

export function useNotifications() {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch('/notifications', getToken, (d) => notificationListSchema.parse(d)),
    enabled,
    refetchInterval: NOTIFICATION_POLL_MS,
  });
}

export function useNotificationMutations() {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  return {
    read: useMutation({
      mutationFn: (id: string) =>
        apiFetch(`/notifications/${id}/read`, getToken, none, { method: 'POST' }),
      onSuccess,
    }),
    readAll: useMutation({
      mutationFn: () => apiFetch('/notifications/read-all', getToken, none, { method: 'POST' }),
      onSuccess,
    }),
  };
}

/** E-posta ayarları (2.11b): konu başına mod ve özet saati; iyimser güncellenir */
export function useNotificationSettings() {
  const { getToken, enabled } = useToken();
  const qc = useQueryClient();
  const key = ['me', 'notification-settings'];
  const query = useQuery({
    queryKey: key,
    queryFn: () =>
      apiFetch('/me/notification-settings', getToken, (d) => notificationSettingsSchema.parse(d)),
    enabled,
  });
  const set = useMutation({
    mutationFn: (input: UpdateNotificationSettingsInput) =>
      apiFetch('/me/notification-settings', getToken, (d) => notificationSettingsSchema.parse(d), {
        method: 'PUT',
        body: input,
      }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<NotificationSettings>(key);
      if (previous) qc.setQueryData(key, { ...previous, ...input });
      return { previous };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(key, ctx?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  return { query, set };
}

// --- Issues (dilim 2.3) ---

export const issueKeys = {
  types: (projectId: string) => ['projects', projectId, 'issue-types'] as const,
  config: (projectId: string) => ['projects', projectId, 'issue-config'] as const,
  list: (projectId: string) => ['projects', projectId, 'issues'] as const,
  detail: (id: string) => ['issues', id] as const,
};

export function useIssueTypes(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: issueKeys.types(projectId),
    queryFn: () =>
      apiFetch(`/projects/${projectId}/issue-types`, getToken, (d) =>
        z.array(issueCategorySchema).parse(d),
      ),
    enabled,
  });
}

export function useIssueTypeMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const parse = (d: unknown) => z.array(issueCategorySchema).parse(d);
  const onSuccess = async (data: z.infer<typeof issueCategorySchema>[]) => {
    qc.setQueryData(issueKeys.types(projectId), data);
    await qc.invalidateQueries({ queryKey: issueKeys.config(projectId) });
  };
  return {
    addCategory: useMutation({
      mutationFn: (name: string) =>
        apiFetch(`/projects/${projectId}/issue-categories`, getToken, parse, {
          method: 'POST',
          body: { name },
        }),
      onSuccess,
    }),
    addType: useMutation({
      mutationFn: ({ categoryId, name }: { categoryId: string; name: string }) =>
        apiFetch(`/issue-categories/${categoryId}/types`, getToken, parse, {
          method: 'POST',
          body: { name },
        }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({
        kind,
        id,
        ...body
      }: {
        kind: 'category' | 'type';
        id: string;
        name?: string;
        active?: boolean;
        fields?: IssueTypeFields;
      }) =>
        apiFetch(
          kind === 'category' ? `/issue-categories/${id}` : `/issue-types/${id}`,
          getToken,
          parse,
          { method: 'PATCH', body },
        ),
      // İyimser: anahtar isteği beklemeden değişir, hata olursa geri alınır
      onMutate: async ({ kind, id, active }) => {
        const key = issueKeys.types(projectId);
        await qc.cancelQueries({ queryKey: key });
        const previous = qc.getQueryData<z.infer<typeof issueCategorySchema>[]>(key);
        if (previous && active !== undefined)
          qc.setQueryData(
            key,
            previous.map((c) =>
              kind === 'category' && c.id === id
                ? { ...c, active }
                : {
                    ...c,
                    types: c.types.map((t) =>
                      kind === 'type' && t.id === id ? { ...t, active } : t,
                    ),
                  },
            ),
          );
        return { previous };
      },
      onError: (_e, _v, ctx) => qc.setQueryData(issueKeys.types(projectId), ctx?.previous),
      onSuccess,
    }),
  };
}

/** Proje Issue yapılandırması: tipler (alan ayarıyla), etkin durumlar, kök nedenler, özel alanlar */
export function useIssueConfig(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: issueKeys.config(projectId),
    queryFn: () =>
      apiFetch(`/projects/${projectId}/issue-config`, getToken, (d) => issueConfigSchema.parse(d)),
    enabled,
  });
}

/** Issue ayarları (dilim 2.6a); yanıt güncel yapılandırmadır */
export function useIssueConfigMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const key = issueKeys.config(projectId);
  const parse = (d: unknown) => issueConfigSchema.parse(d);
  const onSuccess = (data: IssueConfig) => qc.setQueryData(key, data);
  const send = (url: string, method: 'POST' | 'PUT' | 'PATCH', body: object) =>
    apiFetch(url, getToken, parse, { method, body });
  /** İyimser değişiklik; hata olursa geri alınır */
  const optimistic = async (change: (c: IssueConfig) => IssueConfig) => {
    await qc.cancelQueries({ queryKey: key });
    const previous = qc.getQueryData<IssueConfig>(key);
    if (previous) qc.setQueryData(key, change(previous));
    return { previous };
  };
  const onError = (_e: unknown, _v: unknown, ctx?: { previous?: IssueConfig | undefined }) =>
    qc.setQueryData(key, ctx?.previous);
  const remove = (url: string) =>
    apiFetch(url, getToken, none, { method: 'DELETE' }).then(() =>
      qc.invalidateQueries({ queryKey: key }),
    );
  return {
    setStatuses: useMutation({
      mutationFn: (active: IssueStatus[]) =>
        send(`/projects/${projectId}/issue-statuses`, 'PUT', { active }),
      onMutate: (active) => optimistic((c) => ({ ...c, activeStatuses: active })),
      onError,
      onSuccess,
    }),
    addRootCauseCategory: useMutation({
      mutationFn: (name: string) =>
        send(`/projects/${projectId}/issue-root-cause-categories`, 'POST', { name }),
      onSuccess,
    }),
    addRootCause: useMutation({
      mutationFn: ({ categoryId, name }: { categoryId: string; name: string }) =>
        send(`/issue-root-cause-categories/${categoryId}/causes`, 'POST', { name }),
      onSuccess,
    }),
    updateRootCause: useMutation({
      mutationFn: ({
        kind,
        id,
        ...body
      }: {
        kind: 'category' | 'cause';
        id: string;
        name?: string;
        active?: boolean;
      }) =>
        send(
          kind === 'category' ? `/issue-root-cause-categories/${id}` : `/issue-root-causes/${id}`,
          'PATCH',
          body,
        ),
      onMutate: ({ kind, id, active }) =>
        optimistic((c) =>
          active === undefined
            ? c
            : {
                ...c,
                rootCauses: c.rootCauses.map((cat) =>
                  kind === 'category' && cat.id === id
                    ? { ...cat, active }
                    : {
                        ...cat,
                        causes: cat.causes.map((x) =>
                          kind === 'cause' && x.id === id ? { ...x, active } : x,
                        ),
                      },
                ),
              },
        ),
      onError,
      onSuccess,
    }),
    removeRootCause: useMutation({
      mutationFn: ({ kind, id }: { kind: 'category' | 'cause'; id: string }) =>
        remove(
          kind === 'category' ? `/issue-root-cause-categories/${id}` : `/issue-root-causes/${id}`,
        ),
    }),
    addCustomField: useMutation({
      mutationFn: (input: CreateCustomFieldInput) =>
        send(`/projects/${projectId}/issue-custom-fields`, 'POST', input),
      onSuccess,
    }),
    updateCustomField: useMutation({
      mutationFn: ({ id, ...body }: UpdateCustomFieldInput & { id: string }) =>
        send(`/issue-custom-fields/${id}`, 'PATCH', body),
      onMutate: ({ id, active }) =>
        optimistic((c) =>
          active === undefined
            ? c
            : {
                ...c,
                customFields: c.customFields.map((f) => (f.id === id ? { ...f, active } : f)),
              },
        ),
      onError,
      onSuccess,
    }),
    removeCustomField: useMutation({
      mutationFn: (id: string) => remove(`/issue-custom-fields/${id}`),
    }),
    addTemplate: useMutation({
      mutationFn: (input: CreateIssueTemplateInput) =>
        send(`/projects/${projectId}/issue-templates`, 'POST', input),
      onSuccess,
    }),
    updateTemplate: useMutation({
      mutationFn: ({ id, ...body }: UpdateIssueTemplateInput & { id: string }) =>
        send(`/issue-templates/${id}`, 'PATCH', body),
      onMutate: ({ id, active }) =>
        optimistic((c) =>
          active === undefined
            ? c
            : { ...c, templates: c.templates.map((t) => (t.id === id ? { ...t, active } : t)) },
        ),
      onError,
      onSuccess,
    }),
    removeTemplate: useMutation({
      mutationFn: (id: string) => remove(`/issue-templates/${id}`),
    }),
  };
}

export function useIssues(projectId: string, query: IssueListQuery) {
  const { getToken, enabled } = useToken();
  const params = new URLSearchParams(
    Object.entries(query).filter(
      (e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '',
    ),
  );
  return useQuery({
    queryKey: [...issueKeys.list(projectId), params.toString()],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/issues?${params}`, getToken, (d) =>
        issueListSchema.parse(d),
      ),
    enabled,
  });
}

/**
 * Komut paleti (U5) araması: yalnızca palet açıkken ve en az 2 karakterle. Dosya/klasör araması
 * ve Issue listesi sunucuda süzülür (görünmeyen gelmez), RFI listesi istemcide süzülür; araç
 * sekmesi görünmüyorsa o araç sorgulanmaz. Anahtarlar liste sayfalarıyla aynı (önbellek ortak).
 */
export function usePaletteSearch(
  projectId: string | null,
  q: string,
  tools: { issues: boolean; rfis: boolean },
) {
  const { getToken, enabled } = useToken();
  const on = enabled && !!projectId && q.trim().length >= 2;
  const pid = projectId ?? '';
  const params = new URLSearchParams({ q: q.trim() }).toString();
  const files = useQuery({
    queryKey: ['projects', pid, 'search', params],
    queryFn: () =>
      apiFetch(`/projects/${pid}/search?${params}`, getToken, (d) => searchResultSchema.parse(d)),
    enabled: on,
  });
  const issues = useQuery({
    queryKey: [...issueKeys.list(pid), params],
    queryFn: () =>
      apiFetch(`/projects/${pid}/issues?${params}`, getToken, (d) => issueListSchema.parse(d)),
    enabled: on && tools.issues,
  });
  const rfis = useQuery({
    queryKey: rfiKeys.list(pid),
    queryFn: () => apiFetch(`/projects/${pid}/rfis`, getToken, (d) => rfiListSchema.parse(d)),
    enabled: on && tools.rfis,
  });
  // Kişiler tek karakterle de aranır (liste küçük, istemcide süzülür)
  const members = useQuery({
    queryKey: queryKeys.members(pid),
    queryFn: () =>
      apiFetch(`/projects/${pid}/members`, getToken, (d) => z.array(memberSchema).parse(d)),
    enabled: enabled && !!projectId,
  });
  return { files, issues, rfis, members };
}

export function useIssueDetail(id: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: issueKeys.detail(id ?? ''),
    queryFn: () => apiFetch(`/issues/${id}`, getToken, (d) => issueDetailSchema.parse(d)),
    enabled: enabled && id !== null,
  });
}

export function useIssueMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const refresh = async (id?: string) => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: issueKeys.list(projectId) }),
      ...(id ? [qc.invalidateQueries({ queryKey: issueKeys.detail(id) })] : []),
      qc.invalidateQueries({ queryKey: ['notifications'] }),
      // Görüntüleyicideki pinler
      qc.invalidateQueries({
        // İşaretlemeden açılan Issue işaretlemeleri de değiştirir (bağlantı, yayım)
        predicate: (q) =>
          q.queryKey[0] === 'versions' &&
          (q.queryKey[2] === 'issues' || q.queryKey[2] === 'markups'),
      }),
    ]);
  };
  return {
    /** Liste + ayrıntı + bildirimleri yeniler (ör. ek yüklendikten sonra) */
    refresh,
    create: useMutation({
      mutationFn: (input: CreateIssueInput) =>
        apiFetch(`/projects/${projectId}/issues`, getToken, (d) => issueSchema.parse(d), {
          method: 'POST',
          body: input,
        }),
      onSuccess: (issue) => refresh(issue.id),
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: UpdateIssueInput & { id: string }) =>
        apiFetch(`/issues/${id}`, getToken, (d) => issueSchema.parse(d), {
          method: 'PATCH',
          body,
        }),
      onSuccess: (issue) => refresh(issue.id),
    }),
    /** Silme (2.6b); isteğe bağlı neden etkinliğe yazılır */
    remove: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
        apiFetch(`/issues/${id}/delete`, getToken, none, {
          method: 'POST',
          body: reason ? { reason } : {},
        }),
      onSuccess: (_d, v) => refresh(v.id),
    }),
    restore: useMutation({
      mutationFn: (id: string) =>
        apiFetch(`/issues/${id}/restore`, getToken, (d) => issueSchema.parse(d), {
          method: 'POST',
        }),
      onSuccess: (issue) => refresh(issue.id),
    }),
    comment: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) =>
        apiFetch(`/issues/${id}/comments`, getToken, none, { method: 'POST', body: { body } }),
      onSuccess: (_d, v) => refresh(v.id),
    }),
    removeAttachment: useMutation({
      mutationFn: ({ attachmentId }: { attachmentId: string; issueId: string }) =>
        apiFetch(`/attachments/${attachmentId}`, getToken, none, { method: 'DELETE' }),
      onSuccess: (_d, v) => refresh(v.issueId),
    }),
  };
}

// --- Liste: kayıtlı süzgeçler, toplu işlemler, dışa aktarma (dilim 2.6c) ---

export function useIssueFilters(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['projects', projectId, 'issue-filters'],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/issue-filters`, getToken, (d) =>
        z.array(issueSavedFilterSchema).parse(d),
      ),
    enabled,
  });
}

export function useIssueFilterMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const refresh = () =>
    qc.invalidateQueries({ queryKey: ['projects', projectId, 'issue-filters'] });
  const parse = (d: unknown) => issueSavedFilterSchema.parse(d);
  return {
    create: useMutation({
      mutationFn: (input: CreateSavedFilterInput) =>
        apiFetch(`/projects/${projectId}/issue-filters`, getToken, parse, {
          method: 'POST',
          body: input,
        }),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: UpdateSavedFilterInput & { id: string }) =>
        apiFetch(`/issue-filters/${id}`, getToken, parse, { method: 'PATCH', body }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        apiFetch(`/issue-filters/${id}`, getToken, none, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
  };
}

/** Toplu silme/geri yükleme: yapılamayanlar sonuçta nedeniyle döner */
export function useIssueBulk(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const options = (action: 'delete' | 'restore') => ({
    mutationFn: (input: { ids: string[]; reason?: string }) =>
      apiFetch(
        `/projects/${projectId}/issues/bulk-${action}`,
        getToken,
        (d) => bulkIssueResultSchema.parse(d),
        { method: 'POST', body: input },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: issueKeys.list(projectId) }),
  });
  return { remove: useMutation(options('delete')), restore: useMutation(options('restore')) };
}

/** Rapor dosyasını sunucuda üretir ve indirir */
/** RFI raporu (3.1e): dosya yanıtı indirilir */
export function useRfiExport(projectId: string) {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (input: RfiExportInput) => {
      const { blob, fileName } = await apiDownload(
        `/projects/${projectId}/rfis/export`,
        getToken,
        input,
      );
      saveBlob(blob, fileName);
      return fileName;
    },
  });
}

export function useIssueExport(projectId: string) {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (input: IssueExportInput) => {
      const { blob, fileName } = await apiDownload(
        `/projects/${projectId}/issues/export`,
        getToken,
        input,
      );
      saveBlob(blob, fileName);
      return fileName;
    },
  });
}

/** Görsel ekin kısa ömürlü önizleme adresi */
export function useAttachmentPreview(attachmentId: string, enabledFor: boolean) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['attachments', attachmentId, 'view-url'],
    queryFn: () =>
      apiFetch(`/attachments/${attachmentId}/view-url`, getToken, (d) =>
        downloadUrlSchema.parse(d),
      ),
    enabled: enabled && enabledFor,
    staleTime: 4 * 60_000,
  });
}

export function useAttachmentDownload() {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (attachmentId: string) => {
      const { url } = await apiFetch(`/attachments/${attachmentId}/download`, getToken, (d) =>
        downloadUrlSchema.parse(d),
      );
      const a = document.createElement('a');
      a.href = url;
      a.rel = 'noopener';
      document.body.append(a);
      a.click();
      a.remove();
    },
  });
}

/** Issue eki yükleme bağlantıları (dosya yüklemeyle aynı akış; başlangıç Issue'ya) */
export function useAttachmentUploaderPorts(
  tool: 'issues' | 'rfis' = 'issues',
): Omit<UploaderPorts<z.infer<typeof attachmentSchema>>, 'putPart'> {
  const { getToken } = useToken();
  const file = useUploaderPorts();
  return {
    start: (recordId, body) =>
      apiFetch(
        `/${tool}/${recordId}/attachments/uploads`,
        getToken,
        (d) => uploadSessionSchema.parse(d),
        { method: 'POST', body },
      ),
    partUrls: file.partUrls,
    complete: (uploadId, parts) =>
      apiFetch(`/uploads/${uploadId}/complete`, getToken, (d) => attachmentSchema.parse(d), {
        method: 'POST',
        body: { parts },
      }),
    abort: file.abort,
  };
}

/** Görüntülenen dosyanın (tüm sürümleri) Issue'ları – pinler (dilim 2.4) */
export function useFileIssues(versionId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['versions', versionId, 'issues'],
    queryFn: () =>
      apiFetch(`/versions/${versionId}/issues`, getToken, (d) => fileIssuesSchema.parse(d)),
    enabled,
  });
}

// --- BCF içe aktarma (dilim 2.7) ---

export function useBcfImport(versionId: string, projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  return {
    preview: useMutation({
      mutationFn: (file: string) =>
        apiFetch(`/versions/${versionId}/bcf/preview`, getToken, (d) => bcfPreviewSchema.parse(d), {
          method: 'POST',
          body: { file },
        }),
    }),
    run: useMutation({
      mutationFn: (input: BcfImportRequest) =>
        apiFetch(
          `/versions/${versionId}/bcf/import`,
          getToken,
          (d) => bcfImportResultSchema.parse(d),
          {
            method: 'POST',
            body: input,
          },
        ),
      onSuccess: () =>
        Promise.all([
          qc.invalidateQueries({ queryKey: ['versions', versionId, 'issues'] }),
          qc.invalidateQueries({ queryKey: issueKeys.list(projectId) }),
        ]),
    }),
  };
}

// --- 2B işaretlemeler (dilim 2.5a) ---

const markupKey = (versionId: string) => ['versions', versionId, 'markups'];

export function useMarkups(versionId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: markupKey(versionId),
    queryFn: () =>
      apiFetch(`/versions/${versionId}/markups`, getToken, (d) => markupListSchema.parse(d)),
    enabled,
  });
}

/**
 * İşaretleme değişiklikleri önbelleğe hemen yazılır (iyimser): yeni çizim sunucu yanıtını
 * beklemeden görünür, hata olursa liste sunucudan yeniden okunur.
 */
export function useMarkupMutations(versionId: string, me: { id: string; name: string } | null) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const key = markupKey(versionId);
  const patch = (fn: (items: Markup[]) => Markup[]) =>
    qc.setQueryData<MarkupList>(key, (old) => (old ? { ...old, items: fn(old.items) } : old));
  const resync = () => qc.invalidateQueries({ queryKey: key });
  return {
    create: useMutation({
      mutationFn: ({ page, shape, style }: CreateMarkupInput & { tempId: string }) =>
        apiFetch(`/versions/${versionId}/markups`, getToken, (d) => markupSchema.parse(d), {
          method: 'POST',
          body: { page, shape, style },
        }),
      onMutate: async ({ tempId, ...input }) => {
        await qc.cancelQueries({ queryKey: key });
        const now = new Date().toISOString();
        patch((items) => [
          ...items,
          {
            ...input,
            id: tempId,
            versionId,
            published: false,
            issue: null,
            createdBy: me ?? { id: '', name: '' },
            createdAt: now,
            updatedAt: now,
            can: { edit: false, delete: false, publish: false, unpublish: false },
          },
        ]);
      },
      onSuccess: (markup, { tempId }) =>
        patch((items) => items.map((m) => (m.id === tempId ? markup : m))),
      onError: () => resync(),
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: UpdateMarkupInput & { id: string }) =>
        apiFetch(`/markups/${id}`, getToken, (d) => markupSchema.parse(d), {
          method: 'PATCH',
          body,
        }),
      onMutate: ({ id, ...body }) =>
        patch((items) =>
          items.map((m) =>
            m.id === id
              ? {
                  ...m,
                  ...(body.shape ? { shape: body.shape } : {}),
                  ...(body.style ? { style: body.style } : {}),
                }
              : m,
          ),
        ),
      onSuccess: (markup) => patch((items) => items.map((m) => (m.id === markup.id ? markup : m))),
      onError: () => resync(),
    }),
    remove: useMutation({
      mutationFn: (id: string) => apiFetch(`/markups/${id}`, getToken, none, { method: 'DELETE' }),
      onMutate: (id) => patch((items) => items.filter((m) => m.id !== id)),
      onError: () => resync(),
    }),
  };
}

// --- Klasör aboneliği ve dosya etkinlikleri (2.10b) ---

export function useFolderSubscription(folderId: string | null) {
  const { getToken, enabled } = useToken();
  const qc = useQueryClient();
  const key = ['folders', folderId, 'subscription'];
  // Alt klasörlerin "üst klasör aboneliği" bilgisi de değişir
  const refresh = () => qc.invalidateQueries({ queryKey: ['folders'] });
  return {
    query: useQuery({
      queryKey: key,
      queryFn: () =>
        apiFetch(`/folders/${folderId}/subscription`, getToken, (d) =>
          folderSubscriptionSchema.parse(d),
        ),
      enabled: enabled && !!folderId,
    }),
    subscribe: useMutation({
      mutationFn: (input: SubscribeFolderInput) =>
        apiFetch(
          `/folders/${folderId}/subscription`,
          getToken,
          (d) => folderSubscriptionSchema.parse(d),
          { method: 'PUT', body: input },
        ),
      onSuccess: refresh,
    }),
    unsubscribe: useMutation({
      mutationFn: () =>
        apiFetch(`/folders/${folderId}/subscription`, getToken, none, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
  };
}

export function useFileActivities(documentId: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['documents', documentId, 'activities'],
    queryFn: () =>
      apiFetch(`/documents/${documentId}/activities`, getToken, (d) =>
        fileActivityListSchema.parse(d),
      ),
    enabled: enabled && !!documentId,
  });
}

// --- Toplu indirme (2.10c) ---

/** Bilet alır ve tarayıcıya ZIP'i indirtir (gezinme; büyük dosya belleğe alınmaz) */
export function useZipDownload(projectId: string) {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (input: CreateZipDownloadInput) => {
      const ticket = await apiFetch(
        `/projects/${projectId}/zip-downloads`,
        getToken,
        (d) => zipDownloadTicketSchema.parse(d),
        { method: 'POST', body: input },
      );
      openDownload(ticket.path);
      return ticket;
    },
  });
}

/** İşaretlemeli PDF dışa aktarma (2.10d): aynı bilet akışı; tek dosya PDF, birden çoğu ZIP */
export function usePdfExport(projectId: string) {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (input: CreatePdfExportInput) => {
      const ticket = await apiFetch(
        `/projects/${projectId}/pdf-exports`,
        getToken,
        (d) => zipDownloadTicketSchema.parse(d),
        { method: 'POST', body: input },
      );
      openDownload(ticket.path);
      return ticket;
    },
  });
}

// --- Damgalar (2.10e) ---

export function useStampTemplates(projectId: string) {
  const { getToken, enabled } = useToken();
  const qc = useQueryClient();
  const key = ['projects', projectId, 'stamp-templates'];
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  return {
    query: useQuery({
      queryKey: key,
      queryFn: () =>
        apiFetch(`/projects/${projectId}/stamp-templates`, getToken, (d) =>
          stampTemplateListSchema.parse(d),
        ),
      enabled,
    }),
    create: useMutation({
      mutationFn: (input: CreateStampTemplateInput) =>
        apiFetch(
          `/projects/${projectId}/stamp-templates`,
          getToken,
          (d) => stampTemplateSchema.parse(d),
          { method: 'POST', body: input },
        ),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, ...input }: UpdateStampTemplateInput & { id: string }) =>
        apiFetch(`/stamp-templates/${id}`, getToken, (d) => stampTemplateSchema.parse(d), {
          method: 'PATCH',
          body: input,
        }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        apiFetch(`/stamp-templates/${id}`, getToken, none, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
  };
}

export function usePlaceStamp(versionId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaceStampInput) =>
      apiFetch(`/versions/${versionId}/stamps`, getToken, (d) => markupSchema.parse(d), {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: markupKey(versionId) }),
  });
}

// --- İşlem kaydı (2.11a) ---

/** Süzgece göre yeniden eskiye; sonraki sayfa imleçle (`nextCursor`) */
export function useActivityLog(projectId: string, filter: ActivityLogQuery) {
  const { getToken, enabled } = useToken();
  const params = (cursor?: string) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filter, cursor }))
      if (typeof v === 'string' && v) q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : '';
  };
  return useInfiniteQuery({
    queryKey: ['projects', projectId, 'activity', filter],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      apiFetch(`/projects/${projectId}/activity${params(pageParam)}`, getToken, (d) =>
        activityLogSchema.parse(d),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

export function useActivityExport(projectId: string) {
  const { getToken } = useToken();
  return useMutation({
    mutationFn: async (filter: ActivityLogQuery) => {
      const { blob, fileName } = await apiDownload(
        `/projects/${projectId}/activity/export`,
        getToken,
        filter,
      );
      saveBlob(blob, fileName);
    },
  });
}

// --- Proje ayarları (2.11b) ---

export function useProjectSettings(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const refresh = (p: Project) => {
    qc.setQueryData(queryKeys.project(projectId), p);
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };
  return {
    update: useMutation({
      mutationFn: (input: UpdateProjectInput) =>
        apiFetch(`/projects/${projectId}`, getToken, (d) => projectSchema.parse(d), {
          method: 'PATCH',
          body: input,
        }),
      onSuccess: refresh,
    }),
    uploadImage: useMutation({
      mutationFn: async (file: File) => {
        const buf = new Uint8Array(await file.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000)
          bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        return apiFetch(`/projects/${projectId}/image`, getToken, (d) => projectSchema.parse(d), {
          method: 'PUT',
          body: { data: btoa(bin) },
        });
      },
      onSuccess: refresh,
    }),
    removeImage: useMutation({
      mutationFn: () =>
        apiFetch(`/projects/${projectId}/image`, getToken, none, { method: 'DELETE' }),
      onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
    }),
  };
}

/** Proje görselinin kısa ömürlü adresi; görsel yoksa istek yapılmaz */
export function useProjectImage(projectId: string, updatedAt: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['projects', projectId, 'image', updatedAt],
    queryFn: () =>
      apiFetch(`/projects/${projectId}/image-url`, getToken, (d) => downloadUrlSchema.parse(d)),
    enabled: enabled && !!updatedAt,
    staleTime: 2 * 60_000,
  });
}

/** Proje konumları (2.11c): okuma tüm üyelere, değişiklik yöneticiye */
export function useLocations(projectId: string) {
  const { getToken, enabled } = useToken();
  const qc = useQueryClient();
  const key = ['projects', projectId, 'locations'];
  // Konum adı/yeri Issue'larda yol olarak görünür
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: issueKeys.list(projectId) }),
      qc.invalidateQueries({ queryKey: ['issues'] }),
    ]);
  const parse = (d: unknown) => locationSchema.parse(d);
  return {
    query: useQuery({
      queryKey: key,
      queryFn: () =>
        apiFetch(`/projects/${projectId}/locations`, getToken, (d) => locationListSchema.parse(d)),
      enabled,
    }),
    create: useMutation({
      mutationFn: (body: { parentId: string | null; name: string }) =>
        apiFetch(`/projects/${projectId}/locations`, getToken, parse, { method: 'POST', body }),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: UpdateLocationInput & { id: string }) =>
        apiFetch(`/locations/${id}`, getToken, parse, { method: 'PATCH', body }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        apiFetch(`/locations/${id}`, getToken, none, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
    importText: useMutation({
      mutationFn: (text: string) =>
        apiFetch(
          `/projects/${projectId}/locations/import`,
          getToken,
          (d) => locationImportResultSchema.parse(d),
          { method: 'POST', body: { text } },
        ),
      onSuccess: refresh,
    }),
  };
}

// --- RFI (dilim 3.1b, ADR 0030) ---

export const rfiKeys = {
  config: (projectId: string) => ['projects', projectId, 'rfi-config'] as const,
  list: (projectId: string) => ['projects', projectId, 'rfis'] as const,
  detail: (id: string) => ['rfis', id] as const,
};

export function useRfiConfig(projectId: string, enabledIf = true) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: rfiKeys.config(projectId),
    queryFn: () =>
      apiFetch(`/projects/${projectId}/rfi-config`, getToken, (d) => rfiConfigSchema.parse(d)),
    enabled: enabled && enabledIf,
  });
}

/** RFI tipleri ve genel ayarlar (3.1c; proje yöneticisi) */
export function useRfiSettingsMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const key = rfiKeys.config(projectId);
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: rfiKeys.list(projectId) }),
      qc.invalidateQueries({ queryKey: ['rfis'] }),
    ]);
  const parseType = (d: unknown) => rfiTypeSchema.parse(d);
  return {
    createType: useMutation({
      mutationFn: (body: SaveRfiTypeInput) =>
        apiFetch(`/projects/${projectId}/rfi-types`, getToken, parseType, {
          method: 'POST',
          body,
        }),
      onSuccess: refresh,
    }),
    updateType: useMutation({
      mutationFn: ({ id, ...body }: UpdateRfiTypeInput & { id: string }) =>
        apiFetch(`/rfi-types/${id}`, getToken, parseType, { method: 'PATCH', body }),
      onSuccess: refresh,
    }),
    createField: useMutation({
      mutationFn: (body: CreateCustomFieldInput) =>
        apiFetch(`/projects/${projectId}/rfi-custom-fields`, getToken, (d) => d, {
          method: 'POST',
          body,
        }),
      onSuccess: refresh,
    }),
    updateField: useMutation({
      mutationFn: ({ id, ...body }: UpdateCustomFieldInput & { id: string }) =>
        apiFetch(`/rfi-custom-fields/${id}`, getToken, (d) => d, { method: 'PATCH', body }),
      onSuccess: refresh,
    }),
    // İyimser: anahtar isteği beklemeden değişir; hata olursa geri alınır
    settings: useMutation({
      mutationFn: (body: Partial<RfiConfig['settings']>) =>
        apiFetch(`/projects/${projectId}/rfi-settings`, getToken, (d) => d, {
          method: 'PUT',
          body,
        }),
      onMutate: async (body) => {
        await qc.cancelQueries({ queryKey: key });
        const prev = qc.getQueryData<RfiConfig>(key);
        if (prev)
          qc.setQueryData<RfiConfig>(key, { ...prev, settings: { ...prev.settings, ...body } });
        return { prev };
      },
      onError: (_e, _b, ctx) => {
        if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      },
      onSettled: refresh,
    }),
  };
}

export function useRfis(projectId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: rfiKeys.list(projectId),
    queryFn: () => apiFetch(`/projects/${projectId}/rfis`, getToken, (d) => rfiListSchema.parse(d)),
    enabled,
  });
}

export function useRfiDetail(id: string | null) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: rfiKeys.detail(id ?? ''),
    queryFn: () => apiFetch(`/rfis/${id}`, getToken, (d) => rfiDetailSchema.parse(d)),
    enabled: enabled && id !== null,
  });
}

export function useRfiMutations(projectId: string) {
  const { getToken } = useToken();
  const qc = useQueryClient();
  const refresh = (id?: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: rfiKeys.list(projectId) }),
      ...(id ? [qc.invalidateQueries({ queryKey: rfiKeys.detail(id) })] : []),
      qc.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
  const parse = (d: unknown) => rfiSchema.parse(d);
  return {
    create: useMutation({
      mutationFn: (input: CreateRfiInput) =>
        apiFetch(`/projects/${projectId}/rfis`, getToken, parse, { method: 'POST', body: input }),
      onSuccess: (r) => refresh(r.id),
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: UpdateRfiInput & { id: string }) =>
        apiFetch(`/rfis/${id}`, getToken, parse, { method: 'PATCH', body }),
      onSuccess: (r) => refresh(r.id),
    }),
    transition: useMutation({
      mutationFn: ({ id, ...body }: RfiTransitionRequest & { id: string }) =>
        apiFetch(`/rfis/${id}/transitions`, getToken, parse, { method: 'POST', body }),
      onSuccess: (r) => refresh(r.id),
    }),
    respond: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) =>
        apiFetch(`/rfis/${id}/response`, getToken, parse, { method: 'PUT', body: { body } }),
      onSuccess: (r) => refresh(r.id),
    }),
    skip: useMutation({
      mutationFn: ({ id, userId }: { id: string; userId: string }) =>
        apiFetch(`/rfis/${id}/reviewers/${userId}/skip`, getToken, parse, { method: 'POST' }),
      onSuccess: (r) => refresh(r.id),
    }),
    comment: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) =>
        apiFetch(`/rfis/${id}/comments`, getToken, (d) => z.object({ id: z.uuid() }).parse(d), {
          method: 'POST',
          body: { body },
        }),
      onSuccess: (_r, v) => refresh(v.id),
    }),
    /** Liste + ayrıntı yenilenir (ör. ek yüklendikten sonra) */
    refresh,
    removeAttachment: useMutation({
      mutationFn: ({ attachmentId }: { attachmentId: string; id: string }) =>
        apiFetch(`/attachments/${attachmentId}`, getToken, () => undefined, { method: 'DELETE' }),
      onSuccess: (_r, v) => refresh(v.id),
    }),
    addReference: useMutation({
      mutationFn: ({ id, documentId }: { id: string; documentId: string }) =>
        apiFetch(`/rfis/${id}/references`, getToken, (d) => z.object({ id: z.uuid() }).parse(d), {
          method: 'POST',
          body: { documentId },
        }),
      onSuccess: (_r, v) => refresh(v.id),
    }),
    removeReference: useMutation({
      mutationFn: ({ id, refId }: { id: string; refId: string }) =>
        apiFetch(`/rfis/${id}/references/${refId}`, getToken, () => undefined, {
          method: 'DELETE',
        }),
      onSuccess: (_r, v) => refresh(v.id),
    }),
  };
}
