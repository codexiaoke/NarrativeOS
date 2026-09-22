import { readFileSync } from 'node:fs';
import { OntologySchema, type Ontology } from '@narrativeos/contracts/ontology';
import { Value } from '@narrativeos/contracts/common';
export function loadOntology(path: string): Ontology {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Value.Check(OntologySchema, value)) throw new Error('本体声明格式不受支持。');
  return value;
}
