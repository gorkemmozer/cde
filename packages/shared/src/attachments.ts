// Kayıt eki (Issue, RFI): araçlardan bağımsız; döngüsel içe aktarma olmasın diye ayrı dosya
import { z } from 'zod';

export const attachmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sizeBytes: z.number().int(),
  contentType: z.string(),
  createdBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
});
export type Attachment = z.infer<typeof attachmentSchema>;
