import { z } from 'zod';

// User-authored project direction, independent of generated story documents.
export const projectCreativeBriefSchema = z
  .object({
    synopsis: z.string().trim().max(4_000).default(''),
    creativeGoal: z.string().trim().max(2_000).default(''),
    genre: z.string().trim().max(200).default(''),
    tone: z.string().trim().max(200).default(''),
    targetAudience: z.string().trim().max(500).default(''),
    sourceKind: z
      .enum(['undecided', 'original', 'outline', 'novel', 'script', 'other'])
      .default('undecided'),
    sourceNotes: z.string().trim().max(4_000).default(''),
    requirements: z.string().trim().max(2_000).default(''),
    exclusions: z.string().trim().max(2_000).default(''),
    presentation: z
      .enum(['undecided', 'live-action', '2d', '3d', 'mixed', 'other'])
      .default('undecided'),
    visualStyle: z.string().trim().max(1_000).default(''),
  })
  .strict();

export const projectCreativeBriefVersionSchema = z
  .object({
    content: projectCreativeBriefSchema,
    revision: z.number().int().min(1),
    updatedAt: z.iso.datetime(),
  })
  .strict();

export type ProjectCreativeBrief = z.infer<typeof projectCreativeBriefSchema>;
export type ProjectCreativeBriefVersion = z.infer<typeof projectCreativeBriefVersionSchema>;

export function normalizeProjectCreativeBrief(
  input: ProjectCreativeBrief | undefined,
): ProjectCreativeBrief | undefined {
  if (input === undefined) return undefined;
  const content = projectCreativeBriefSchema.parse(input);
  return Object.values(content).every((value) => value === '' || value === 'undecided')
    ? undefined
    : content;
}
