import { describe, expect, it } from 'vitest';

import {
  CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
  createNarrativeGetOntologyRequest,
  narrativeOntologySnapshotSchema,
} from './narrative-ontology';
import { PROTOCOL_VERSION } from './protocol';

describe('Narrative Ontology contracts', () => {
  it('creates a strict versioned project query', () => {
    const request = createNarrativeGetOntologyRequest(
      '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
      '9b3cb9a1-bac2-4508-950a-e17868aa5543',
    );

    expect(request).toEqual({
      operation: 'narrative.getOntology',
      payload: { projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543' },
      protocolVersion: PROTOCOL_VERSION,
      requestId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
    });
  });

  it('keeps uninitialized state pathless and rejects undeclared release data', () => {
    const snapshot = narrativeOntologySnapshotSchema.parse({
      projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
      state: 'not_initialized',
    });

    expect(snapshot.state).toBe('not_initialized');
    expect(
      narrativeOntologySnapshotSchema.safeParse({
        ...snapshot,
        ontologyReleaseId: CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
      }).success,
    ).toBe(false);
  });
});
