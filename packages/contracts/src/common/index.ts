import { Type, type Static } from '@sinclair/typebox';
export { Type, type Static, type TSchema, type TObject } from '@sinclair/typebox';
export { Value } from '@sinclair/typebox/value';

export const ReferenceSchema = Type.String({ minLength: 1, maxLength: 256 });
export const LocalRefSchema = Type.String({ pattern: '^new:[a-z][a-z0-9_-]{0,63}$' });
export const IdempotencyKeySchema = Type.String({ minLength: 1, maxLength: 128 });
export const ErrorSchema = Type.Object({
  code: Type.Union([
    Type.Literal('INVALID_INPUT'), Type.Literal('NOT_FOUND'), Type.Literal('FORBIDDEN'),
    Type.Literal('UNAUTHENTICATED'), Type.Literal('IDEMPOTENCY_CONFLICT'),
    Type.Literal('REVISION_CONFLICT'), Type.Literal('INTERNAL_ERROR'),
    Type.Literal('SEMANTIC_REVIEW_REQUIRED'), Type.Literal('DECISION_UNAVAILABLE'),
    Type.Literal('MAINTENANCE'),
  ]),
  message: Type.String(), retryable: Type.Boolean(),
  currentRevision: Type.Optional(ReferenceSchema),
  decisionRef: Type.Optional(ReferenceSchema),
}, { additionalProperties: false });
export type ErrorDetail = Static<typeof ErrorSchema>;
export const ErrorResponseSchema = Type.Object({ error: ErrorSchema }, { additionalProperties: false });

export class BusinessError extends Error {
  constructor(readonly detail: ErrorDetail) { super(detail.message); this.name = 'BusinessError'; }
}
