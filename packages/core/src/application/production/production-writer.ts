import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { ProductionState, ProductionWriteOutput } from '@narrativeos/contracts/production';
import type { UnitOfWork } from '../../ports/persistence.js';
import type { ExecutionContext } from '../execution-context.js';
export type ProductionWriter = <I extends { scopeRef: string; expectedProductionRevision: string; idempotencyKey: string }>(action: string, input: I, ctx: ExecutionContext,
  change: (state: ProductionState, narrative: ContentSnapshot, tx: UnitOfWork) => { ref: string; version?: number }) => ProductionWriteOutput;
