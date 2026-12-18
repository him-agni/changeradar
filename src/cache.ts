/**
 * Result cache in Forge key-value storage, keyed by issue key and the issue's last update time.
 * Re-opening an unchanged issue returns the stored result without searching again.
 */
import { kvs } from '@forge/kvs';
import type { ImpactResult } from './types';
import { ALGORITHM_VERSION } from './core/analyze';

interface CacheEntry {
  version: string;
  issueUpdatedAt: string;
  result: ImpactResult;
}

const keyFor = (issueKey: string) => `impact:${issueKey}`;

export async function getCached(issueKey: string, issueUpdatedAt: string): Promise<ImpactResult | undefined> {
  const entry = await kvs.get<CacheEntry>(keyFor(issueKey));
  if (!entry || entry.version !== ALGORITHM_VERSION || entry.issueUpdatedAt !== issueUpdatedAt) return undefined;
  return entry.result;
}

export async function putCached(result: ImpactResult): Promise<void> {
  const entry: CacheEntry = { version: ALGORITHM_VERSION, issueUpdatedAt: result.issueUpdatedAt, result };
  await kvs.set(keyFor(result.issueKey), entry);
}
