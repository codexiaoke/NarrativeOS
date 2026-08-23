import { z } from 'zod';

export const CORE_CREATIVE_VOCABULARY_RELEASE_ID = 'nos.core.creative:v1' as const;
export const VISUAL_CREATIVE_VOCABULARY_RELEASE_ID = 'nos.core.visual:v1' as const;

export const classificationDimensionIdSchema = z.enum([
  'delivery.content_form',
  'narrative.genre',
  'narrative.setting',
  'narrative.story_era',
  'narrative.tone',
  'narrative.world_mode',
  'visual.medium',
  'visual.motion_style',
  'visual.palette_mood',
  'visual.realism_level',
  'visual.render_technique',
  'visual.style_family',
]);
export const classificationOwnerContextSchema = z.enum([
  'narrative',
  'production',
  'workspace-project',
]);
export const classificationTermStatusSchema = z.enum([
  'deprecated',
  'draft',
  'published',
  'review',
  'revoked',
]);
export const classificationTermIdSchema = z
  .string()
  .min(5)
  .max(160)
  .regex(
    /^(?:nos\.(?:delivery|narrative|visual)\.[a-z0-9_]+\.[a-z0-9_]+|project:[0-9a-f-]+:[a-z0-9_.-]+)$/u,
  );
export const vocabularyReleaseIdSchema = z.string().min(5).max(120);

export const classificationTermDefinitionSchema = z
  .object({
    aliases: z.array(z.string().trim().min(1).max(80)).max(20),
    broaderTermIds: z.array(classificationTermIdSchema).max(20),
    canonicalKey: z
      .string()
      .regex(/^[a-z0-9_]+$/u)
      .max(80),
    description: z.string().trim().min(1).max(500),
    dimensionId: classificationDimensionIdSchema,
    label: z.string().trim().min(1).max(80),
    ownerContext: classificationOwnerContextSchema,
    replacementTermIds: z.array(classificationTermIdSchema).max(20),
    status: classificationTermStatusSchema,
    termId: classificationTermIdSchema,
  })
  .strict();

export const creativeVocabularyReleaseSchema = z
  .object({
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    packageId: z.literal('nos.core.creative'),
    publishedAt: z.iso.datetime(),
    schemaVersion: z.literal(1),
    status: z.literal('published'),
    terms: z.array(classificationTermDefinitionSchema).min(1).max(200),
    version: z.literal(1),
    vocabularyReleaseId: z.literal(CORE_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict();

export const deliveryContentFormTermIdSchema = z.enum([
  'nos.delivery.form.advertisement',
  'nos.delivery.form.animation',
  'nos.delivery.form.dynamic_comic',
  'nos.delivery.form.film',
  'nos.delivery.form.film_previsualization',
  'nos.delivery.form.interactive_story',
  'nos.delivery.form.series',
  'nos.delivery.form.short_drama',
  'nos.delivery.form.story_video',
  'nos.delivery.form.unspecified',
]);

export type DeliveryContentFormTermId = z.infer<typeof deliveryContentFormTermIdSchema>;
export type ClassificationDimensionId = z.infer<typeof classificationDimensionIdSchema>;
export type ClassificationTermDefinition = z.infer<typeof classificationTermDefinitionSchema>;
export type ClassificationTermId = z.infer<typeof classificationTermIdSchema>;
export type CreativeVocabularyRelease = z.infer<typeof creativeVocabularyReleaseSchema>;
