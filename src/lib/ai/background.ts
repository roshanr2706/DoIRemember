import type { AiCheckReply, BackgroundMessage, KeyTestResult } from '../messaging';
import { AI_ERROR_MESSAGES, runAiCheck, testKey, type ClientOptions } from './client';

export interface AiBackgroundDeps {
  getKey: () => Promise<string>;
  /** Optional host permission for api.deepseek.com granted? */
  hasPermission: () => Promise<boolean>;
  client?: ClientOptions;
}

/** Background handler for AI messages. The key is read here and never leaves. */
export async function handleBackgroundMessage(
  msg: BackgroundMessage,
  deps: AiBackgroundDeps,
): Promise<AiCheckReply | KeyTestResult> {
  if (!(await deps.hasPermission())) {
    const error = AI_ERROR_MESSAGES['no-permission'];
    return msg.type === 'ai/testKey' ? { ok: false, message: error } : { ok: false, error };
  }
  const key = await deps.getKey();
  if (msg.type === 'ai/testKey') return testKey(key, deps.client);
  try {
    return { ok: true, report: await runAiCheck(key, msg.input, deps.client) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
