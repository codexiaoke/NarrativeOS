import { describe, expect, it } from 'vitest';

import { structuredScriptContentHash } from './structured-script';

describe('Structured Script domain', () => {
  it('produces the same content hash for equivalent object key order', () => {
    expect(
      structuredScriptContentHash({
        coordinates: { branchId: 'branch', canonScopeId: 'canon' },
        title: '第一稿',
      }),
    ).toBe(
      structuredScriptContentHash({
        title: '第一稿',
        coordinates: { canonScopeId: 'canon', branchId: 'branch' },
      }),
    );
  });

  it('keeps authored array order in the content identity', () => {
    expect(structuredScriptContentHash({ elements: ['action', 'dialogue'] })).not.toBe(
      structuredScriptContentHash({ elements: ['dialogue', 'action'] }),
    );
  });
});
