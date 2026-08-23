import { createHash } from 'node:crypto';

import type {
  DeliveryBriefRelease,
  DeliveryOutputSpecification,
  ProjectPublishDeliveryBriefRequest,
} from '@narrativeos/contracts';

import { WorkspaceProjectError } from './project';

export function validateDeliverySpecification(
  aspectRatio: DeliveryBriefRelease['deliveryClassification']['aspectRatio'],
  specification: DeliveryOutputSpecification,
): void {
  const ratio: readonly [number, number] | null =
    aspectRatio === '1:1'
      ? [1, 1]
      : aspectRatio === '4:3'
        ? [4, 3]
        : aspectRatio === '9:16'
          ? [9, 16]
          : aspectRatio === '16:9'
            ? [16, 9]
            : null;
  if (
    ratio !== null &&
    specification.widthPixels * ratio[1] !== specification.heightPixels * ratio[0]
  ) {
    throw new WorkspaceProjectError(
      'VALIDATION_ERROR',
      'Delivery resolution must match the authoritative aspect ratio.',
    );
  }
}

export function deliveryBriefManifestHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function deliveryBriefIntentFingerprint(
  operation: 'publish' | 'revoke',
  payload: ProjectPublishDeliveryBriefRequest['payload'] | Readonly<Record<string, unknown>>,
): string {
  return deliveryBriefManifestHash({ operation, payload });
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}
