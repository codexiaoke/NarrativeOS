import { BusinessError } from '@narrativeos/contracts/common';
import type { Ontology } from '@narrativeos/contracts/ontology';

// This release supports additive registered upgrades only. Predicate meaning,
// perspective and impact semantics may not change under existing assertions.
export function assertAdditiveUpgrade(current: Ontology, target: Ontology): void {
  const invalid = (): never => { throw new BusinessError({ code: 'INVALID_INPUT', message: '本体升级必须保留现有类型、关系含义和影响规则；当前版本不能直接迁移。', retryable: false }); };
  if (current.namespace !== target.namespace || !['0.1.0', '0.2.0', '0.3.0'].includes(current.version) || !['0.2.0', '0.3.0', '0.4.0'].includes(target.version) || current.version >= target.version) invalid();
  if (current.entities.some(type => !target.entities.includes(type))) invalid();
  for (const previous of current.predicates) {
    const next = target.predicates.find(row => row.name === previous.name);
    if (!next || next.description !== previous.description || next.objectKind !== previous.objectKind || next.propagatesImpact !== previous.propagatesImpact
      || previous.subjectTypes.some(type => !next.subjectTypes.includes(type)) || previous.objectTypes.some(type => !next.objectTypes.includes(type))) invalid();
  }
}
