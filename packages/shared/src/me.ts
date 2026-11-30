import { z } from 'zod';

/** Oturum açmış kullanıcının uygulamadaki kaydı (`GET /me`). */
export const meResponseSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z.email().nullable(),
  name: z.string().nullable(),
  /** Keycloak `project-creator` rolü varsa yeni proje açabilir. */
  canCreateProjects: z.boolean(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
