import { describe, expect, it } from 'vitest';

import { compilePromptTemplate, validatePromptTemplate } from './prompt-dsl';

const schema = {
  variables: [
    { path: 'canon.title', required: true, type: 'string' as const },
    { path: 'canon.characters', required: true, type: 'array' as const },
    { path: 'profile.dark', required: false, type: 'boolean' as const },
    { path: 'user.note', required: false, type: 'string' as const },
  ],
};

describe('Prompt DSL', () => {
  it('compiles interpolation, defaults, conditions, loops, and versioned includes', () => {
    const result = compilePromptTemplate({
      includes: {
        'style/dialogue': {
          body: '对白：{% for character in canon.characters %}{{ character.name }}；{% endfor %}',
          versionId: 'asset-version-dialogue-1',
        },
      },
      source: {
        body: [
          '标题：{{ canon.title }}\n',
          '{% if profile.dark %}保持暗色调。{% else %}保持明亮。{% endif %}\n',
          '{% include "style/dialogue" %}\n',
          '备注：{{ user.note | default: "无" }}',
        ].join(''),
        maxOutputCharacters: 500,
        variableSchema: schema,
      },
      variables: {
        canon: { characters: [{ name: '林夏' }, { name: '周衡' }], title: '失落的一分钟' },
        profile: { dark: true },
        user: {},
      },
    });

    expect(result).toEqual({
      assetVersionIds: ['asset-version-dialogue-1'],
      finalPrompt: '标题：失落的一分钟\n保持暗色调。\n对白：林夏；周衡；\n备注：无',
      variableSnapshot: {
        canon: { characters: [{ name: '林夏' }, { name: '周衡' }], title: '失落的一分钟' },
        profile: { dark: true },
        user: {},
      },
    });
  });

  it('validates declared namespaces and runtime types', () => {
    expect(() =>
      validatePromptTemplate({
        body: '{{ process.env.SECRET }}',
        maxOutputCharacters: 100,
        variableSchema: { variables: [] },
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNKNOWN_VARIABLE' }));
    expect(() =>
      compilePromptTemplate({
        source: {
          body: '{{ canon.title }}',
          maxOutputCharacters: 100,
          variableSchema: schema,
        },
        variables: { canon: { characters: [], title: 42 } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'TYPE_ERROR' }));
    expect(() =>
      compilePromptTemplate({
        source: {
          body: '{{ canon.title }}',
          maxOutputCharacters: 100,
          variableSchema: schema,
        },
        variables: { canon: { characters: [], title: '测试' }, unknown: {} },
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNKNOWN_VARIABLE' }));
  });

  it('rejects unknown directives, filters, and unbalanced blocks', () => {
    for (const body of [
      '{% execute "danger" %}',
      '{{ canon.title | upper }}',
      '{% if profile.dark %}未闭合',
      '{{ 未闭合 {% if profile.dark %}文本{% endif %}',
    ]) {
      expect(() =>
        validatePromptTemplate({ body, maxOutputCharacters: 100, variableSchema: schema }),
      ).toThrowError(expect.objectContaining({ code: 'SYNTAX_ERROR' }));
    }
  });

  it('rejects missing includes, include cycles, excessive loops, and long output', () => {
    const source = {
      body: '{% include "shared/a" %}',
      maxOutputCharacters: 100,
      variableSchema: schema,
    };
    const variables = { canon: { characters: [], title: '测试' } };
    expect(() => compilePromptTemplate({ source, variables })).toThrowError(
      expect.objectContaining({ code: 'INCLUDE_NOT_FOUND' }),
    );
    expect(() =>
      compilePromptTemplate({
        includes: {
          'shared/a': { body: '{% include "shared/b" %}', versionId: 'asset-a' },
          'shared/b': { body: '{% include "shared/a" %}', versionId: 'asset-b' },
        },
        source,
        variables,
      }),
    ).toThrowError(expect.objectContaining({ code: 'INCLUDE_CYCLE' }));
    expect(() =>
      compilePromptTemplate({
        source: { ...source, body: '123456', maxOutputCharacters: 5 },
        variables,
      }),
    ).toThrowError(expect.objectContaining({ code: 'OUTPUT_TOO_LONG' }));
    expect(() =>
      compilePromptTemplate({
        source: {
          body: '{% for item in canon.characters %}x{% endfor %}',
          maxOutputCharacters: 2_000,
          variableSchema: schema,
        },
        variables: {
          canon: { characters: Array.from({ length: 1_001 }, () => 'x'), title: '测试' },
        },
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});
