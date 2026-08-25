import { randomUUID } from 'node:crypto';

import {
  creativeBriefCandidateContentSchema,
  type CreativeBriefCandidateContent,
  type CreativeBriefCandidateHistoryEntry,
  type DeliveryClassificationVersion,
} from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import type { NarrativeClassificationSnapshotData } from '../application/narrative-service';
import { compileCreativeBriefContext } from './creative-brief-context-compiler';

describe('compileCreativeBriefContext', () => {
  it('keeps iterative context bounded by summarizing unrequested revisions', () => {
    const content = createLargeCandidate();
    const compilation = compileCreativeBriefContext({
      ...baseInput(content),
      instruction: '采用推荐的中点揭示方案，并生成新的完整候选。',
    });
    const context = JSON.parse(compilation.contextContent) as {
      readonly currentCreativeSettingDraft: CreativeBriefCandidateContent;
      readonly revisionHistory: readonly {
        readonly content: Readonly<Record<string, unknown>>;
        readonly revision: number;
      }[];
    };

    expect(compilation.contextContent.length).toBeLessThan(54_000);
    expect(context.currentCreativeSettingDraft.creativeSetting?.storyOverview).toHaveLength(2_000);
    expect(context.revisionHistory).toHaveLength(8);
    expect(context.revisionHistory[0]?.content).toEqual({
      summary: content.summary,
      workingTitle: content.creativeSetting?.workingTitle,
    });
    expect(context.revisionHistory[0]?.content).not.toHaveProperty('creativeSetting');
  });

  it('includes a full historical snapshot only when the user names that revision', () => {
    const content = createLargeCandidate();
    const compilation = compileCreativeBriefContext({
      ...baseInput(content),
      instruction: '请回到 v2 的方向，再生成一个新版本。',
    });
    const context = JSON.parse(compilation.contextContent) as {
      readonly revisionHistory: readonly {
        readonly content: CreativeBriefCandidateContent;
        readonly revision: number;
      }[];
    };
    const revisionTwo = context.revisionHistory.find(({ revision }) => revision === 2);
    const revisionThree = context.revisionHistory.find(({ revision }) => revision === 3);

    expect(revisionTwo?.content.creativeSetting?.storyOverview).toHaveLength(2_000);
    expect(revisionThree?.content).not.toHaveProperty('creativeSetting');
  });
});

function baseInput(previousCandidate: CreativeBriefCandidateContent) {
  const targetCanonScopeId = randomUUID();
  const history: CreativeBriefCandidateHistoryEntry[] = Array.from({ length: 8 }, (_, index) => ({
    candidate: {
      baseClassificationVersionId: null,
      candidateId: randomUUID(),
      content: previousCandidate,
      createdAt: new Date(2026, 7, index + 1).toISOString(),
      runId: randomUUID(),
      status: 'pending',
      targetCanonScopeId,
    },
    instruction: `第 ${index + 1} 次修改`,
    revision: index + 1,
  }));
  return {
    candidateHistory: history,
    conversation: [{ content: '继续完善作品设定。', role: 'user' as const }],
    deliveryClassification: {
      aspectRatio: '9:16',
      contentFormTermId: 'nos.delivery.form.dynamic_comic',
      language: 'zh-CN',
      primaryPlatform: 'douyin',
      privacy: 'hybrid',
      quality: 'standard',
      rights: 'original',
      structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 90 },
    } as unknown as DeliveryClassificationVersion,
    mode: 'original' as const,
    narrative: {
      scopes: [
        {
          canonScope: { canonScopeId: targetCanonScopeId, kind: 'target' },
          currentClassification: null,
        },
      ],
      vocabularyRelease: { terms: [], vocabularyReleaseId: 'core:narrative:v1' },
    } as unknown as NarrativeClassificationSnapshotData,
    previousCandidate,
    researchDossier: null,
  };
}

function createLargeCandidate(): CreativeBriefCandidateContent {
  return creativeBriefCandidateContentSchema.parse({
    creativeSetting: {
      backgroundAndWorld: {
        governingRules: Array.from({ length: 8 }, () => '规'.repeat(500)),
        timeAndPlace: '时'.repeat(1_000),
        worldPremise: '界'.repeat(1_500),
      },
      creativeExpression: {
        pacing: '节'.repeat(600),
        pointOfView: '视'.repeat(600),
        toneAndStyle: '调'.repeat(1_000),
      },
      logline: '梗'.repeat(500),
      storyEngine: {
        centralConflict: '冲'.repeat(1_200),
        direction: '向'.repeat(1_500),
        protagonistFocus: '主'.repeat(1_000),
        stakes: '险'.repeat(1_000),
      },
      storyOverview: '故'.repeat(2_000),
      thematicDesign: {
        centralTheme: '题'.repeat(800),
        dramaticQuestion: '问'.repeat(800),
        emotionalExperience: '感'.repeat(1_200),
      },
      workingTitle: '大型迭代上下文',
    },
    openQuestions: Array.from({ length: 8 }, () => '待'.repeat(500)),
    rationale: '理'.repeat(2_000),
    selection: {
      primaryGenreTermId: 'nos.narrative.genre.unspecified',
      secondaryGenreTermIds: [],
      settingTermIds: [],
      storyEraTermId: 'nos.narrative.era.unspecified',
      toneTermIds: [],
      worldModeTermId: 'nos.narrative.world.unspecified',
    },
    summary: '摘'.repeat(500),
  });
}
