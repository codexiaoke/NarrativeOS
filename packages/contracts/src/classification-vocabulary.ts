import { z } from 'zod';

export const CORE_CREATIVE_VOCABULARY_RELEASE_ID = 'nos.core.creative:v1' as const;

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
