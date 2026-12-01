import {
  documentSchema,
  documentVersionsSchema,
  downloadUrlSchema,
  folderContentsSchema,
  folderSchema,
  memberSchema,
  partUrlsSchema,
  meResponseSchema,
  projectSchema,
  type CreateProjectInput,
  type ProjectRole,
  searchResultSchema,
  type SearchQuery,
  uploadSessionSchema,
} from '@cde/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';
import { z } from 'zod';
import type { UploaderPorts } from '../upload/uploader.js';
import { apiFetch } from './client.js';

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

export function useFolder(folderId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: queryKeys.folder(folderId),
    queryFn: () => apiFetch(`/folders/${folderId}`, getToken, (d) => folderContentsSchema.parse(d)),
    enabled,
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
      mutationFn: (input: { email: string; role: ProjectRole }) =>
        apiFetch(base, getToken, (d) => memberSchema.parse(d), { method: 'POST', body: input }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ userId, role }: { userId: string; role: ProjectRole }) =>
        apiFetch(`${base}/${userId}`, getToken, (d) => memberSchema.parse(d), {
          method: 'PATCH',
          body: { role },
        }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (userId: string) =>
        apiFetch(`${base}/${userId}`, getToken, none, { method: 'DELETE' }),
      onSuccess,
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
    staleTime: 5 * 60_000,
  });
}

/** Dosyanın tarayıcıda görüntüleme adresi (ek olarak indirtmez; işlem kaydına "görüntüleme") */
export function useViewUrl(versionId: string) {
  const { getToken, enabled } = useToken();
  return useQuery({
    queryKey: ['versions', versionId, 'view-url'],
    queryFn: () =>
      apiFetch(`/versions/${versionId}/view-url`, getToken, (d) => downloadUrlSchema.parse(d)),
    enabled,
    staleTime: 5 * 60_000,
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
