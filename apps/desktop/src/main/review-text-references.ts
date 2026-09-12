import { ProjectAgentToolError } from './project-agent-query-service';

type TextReference = {
  origin: 'candidate' | 'source';
  path: (string | number)[];
  quote: string;
};

/** Labels select verbatim evidence; they never infer narrative meaning. */
export function createReviewTextReferences(source: unknown, candidate: unknown) {
  const references = new Map<string, TextReference>();
  const counts = { source: 0, candidate: 0 };
  const annotate = (
    value: unknown,
    origin: TextReference['origin'],
    path: (string | number)[] = [],
  ): unknown => {
    if (typeof value === 'string') {
      // Keep every character and its order, including whitespace. Short passages
      // let two conflicting statements in one field be selected independently.
      const passages = value.match(/[^。！？；\n]{1,120}[。！？；\n]?|[。！？；\n]/gu) ?? [];
      return passages
        .map((quote) => {
          const id = `${origin === 'candidate' ? 'c' : 's'}${++counts[origin]}`;
          references.set(id, { origin, path, quote });
          return `[${id}]${quote}`;
        })
        .join('');
    }
    if (Array.isArray(value)) return value.map((item, i) => annotate(item, origin, [...path, i]));
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, annotate(item, origin, [...path, key])]),
      );
    return value;
  };
  const annotatedSource = annotate(source, 'source');
  const annotatedCandidate = annotate(candidate, 'candidate');
  return {
    source: annotatedSource,
    candidate: annotatedCandidate,
    ids(origin?: TextReference['origin']) {
      return [...references]
        .filter(([, ref]) => !origin || ref.origin === origin)
        .map(([id]) => id);
    },
    resolve(id: string, origin?: TextReference['origin']): TextReference {
      const reference = references.get(id);
      if (!reference || (origin && reference.origin !== origin))
        throw new ProjectAgentToolError(
          'QUALITY_EVIDENCE_INVALID',
          '审读选择了不存在或来源不符的原文编号，未启动返修或保存。',
        );
      return { ...reference, path: [...reference.path] };
    },
  };
}
