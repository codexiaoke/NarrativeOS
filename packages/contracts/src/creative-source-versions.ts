import { z } from 'zod';

/** Host-populated read set; validated again inside the document write transaction. */
export const creativeSourceVersionsSchema = z
  .array(z.object({ documentId: z.uuid(), versionId: z.uuid() }).strict())
  .max(5000);

export type CreativeSourceVersions = z.infer<typeof creativeSourceVersionsSchema>;
