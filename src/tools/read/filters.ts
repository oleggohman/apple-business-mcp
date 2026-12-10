import { z } from 'zod';
import type { QueryValue } from '../../client.js';

const RANGE_SUFFIXES = ['', '[GT]', '[GTE]', '[LT]', '[LTE]'];

function withRanges(keys: string[]): string[] {
  return keys.flatMap((k) => RANGE_SUFFIXES.map((s) => k + s));
}

// Allowed filter keys, copied from docs/apple-api-reference.md (a test keeps them in sync).
export const ORG_DEVICE_FILTER_KEYS: readonly string[] = [
  'serialNumber',
  'productFamily',
  'purchaseSourceType',
  'orderNumber',
  'status',
  ...withRanges(['addedToOrgDateTime', 'orderDateTime']),
];

export const MDM_DEVICE_FILTER_KEYS: readonly string[] = [
  'serialNumber',
  'deviceName',
  'productFamily',
  'modelName',
  'model',
  'osVersionIsRelease',
  'platform',
  'deviceCapacity',
  'enrollmentType',
  'udid',
  'buildVersion',
  'isSupervised',
  'isAppleSilicon',
  'isMultiUser',
  'isSystemIntegrityProtectionEnabled',
  'isFirewallEnabled',
  'isFileVaultEnabled',
  'bundleId',
  'appName',
  ...withRanges([
    'osVersion',
    'lastCheckIn',
    'lastEnrollment',
    'availableDeviceCapacityInBytes',
    'deviceCapacityInBytes',
    'appVersion',
  ]),
];

/** Optional `filters` input: a map of allowed key to value, rejecting unknown keys. */
export function filtersSchema(allowed: readonly string[]) {
  const set = new Set(allowed);
  return z
    .record(z.string(), z.string())
    .superRefine((value, ctx) => {
      const unknown = Object.keys(value).filter((k) => !set.has(k));
      if (unknown.length > 0) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown filter key(s): ${unknown.join(', ')}. Allowed: ${allowed.join(', ')}`,
        });
      }
    })
    .optional()
    .describe(`Filters as {key: value}. Allowed keys: ${allowed.join(', ')}`);
}

/** Maps {'osVersion[GT]': v} to {'filter[osVersion][GT]': v}. */
export function filterQuery(
  filters: Record<string, string> | undefined,
): Record<string, QueryValue> {
  const query: Record<string, QueryValue> = {};
  for (const [key, value] of Object.entries(filters ?? {})) {
    // 'osVersion[GT]' -> 'filter[osVersion][GT]'
    const [base, suffix = ''] = key.split(/(?=\[)/, 2);
    query[`filter[${base}]${suffix}`] = value;
  }
  return query;
}
