import { describe, expect, it } from 'vitest';

import { projectContentTypeToTermId, type ProjectContentType } from './project';

describe('Project Content Form compatibility', () => {
  it('maps every legacy contentType to Delivery only', () => {
    const contentTypes: readonly ProjectContentType[] = [
      'advertisement',
      'dynamic-comic',
      'film-previsualization',
      'interactive-story',
      'short-drama',
      'story-video',
      'unspecified',
    ];

    expect(contentTypes.map(projectContentTypeToTermId)).toEqual([
      'nos.delivery.form.advertisement',
      'nos.delivery.form.dynamic_comic',
      'nos.delivery.form.film_previsualization',
      'nos.delivery.form.interactive_story',
      'nos.delivery.form.short_drama',
      'nos.delivery.form.story_video',
      'nos.delivery.form.unspecified',
    ]);
    expect(projectContentTypeToTermId('dynamic-comic')).not.toContain('visual');
  });
});
