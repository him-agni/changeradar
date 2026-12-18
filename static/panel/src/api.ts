import { invoke } from '@forge/bridge';

/**
 * Typed wrapper around the Forge bridge invoke().
 * invoke() only wraps the result in { body, metadata } when call metadata is requested,
 * which ChangeRadar never does, so the plain resolver result is returned.
 */
export async function callBackend<T>(functionKey: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke(functionKey, payload)) as T;
}
