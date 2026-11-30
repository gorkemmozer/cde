import {
  folderContentsSchema,
  folderSchema,
  memberSchema,
  meResponseSchema,
  projectSchema,
  type CreateProjectInput,
  type ProjectRole,
} from '@cde/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';
import { z } from 'zod';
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
