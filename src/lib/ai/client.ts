import { buildMessages, MAX_RECALL_CHARS, MAX_SOURCE_CHARS, type AiInput } from './prompt';
import { parseAiReport, type AiReport } from './report';

/** DeepSeek's current Flash model (verified against api-docs.deepseek.com, 2026-12). */
export const MODEL = 'deepseek-flash';
export const API_BASE = 'https://api.deepseek.com';
export const API_ORIGIN_PATTERN = 'https://api.deepseek.com/*';
export const KEYS_URL = 'https://platform.deepseek.com/api_keys';

export type AiErrorReason =
  | 'no-key'
  | 'no-permission'
  | 'bad-key'
  | 'no-balance'
  | 'rate-limited'
  | 'busy'
  | 'bad-request'
  | 'too-long'
  | 'truncated'
  | 'invalid-output'
  | 'timeout'
  | 'offline';

export const AI_ERROR_MESSAGES: Record<AiErrorReason, string> = {
  'no-key': 'Add your DeepSeek API key in the side panel to use the AI check.',
  'no-permission':
    'Allow DoIRemember to reach DeepSeek: turn the AI check off and on in the side panel.',
  'bad-key': 'DeepSeek rejected the API key. Check it in the side panel.',
  'no-balance': 'Your DeepSeek balance is empty. Top it up on platform.deepseek.com.',
  'rate-limited': 'Too many requests to DeepSeek. Try again in a moment.',
  busy: 'DeepSeek is busy right now. Try again in a moment.',
  'bad-request': 'DeepSeek could not handle this request.',
  'too-long': 'This part is too long for the AI check. Pick a smaller part of the doc.',
  truncated: 'The AI answer was cut off. Try "Brief" feedback or a smaller part.',
  'invalid-output': 'The AI check failed. Try again.',
  timeout: 'DeepSeek took too long to answer. Try again.',
  offline: 'Could not reach DeepSeek. Check your internet connection.',
};

export class AiCheckError extends Error {
  constructor(readonly reason: AiErrorReason) {
    super(AI_ERROR_MESSAGES[reason]);
    this.name = 'AiCheckError';
  }
}

export function reasonForStatus(status: number): AiErrorReason {
  if (status === 401 || status === 403) return 'bad-key';
  if (status === 402) return 'no-balance';
  if (status === 429) return 'rate-limited';
  if (status >= 500) return 'busy';
  return 'bad-request';
}

export interface ClientOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

async function call(
  path: string,
  key: string,
  init: RequestInit,
  { fetch: f = fetch, timeoutMs = 60_000 }: ClientOptions,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await f(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new AiCheckError(reasonForStatus(res.status));
    return res;
  } catch (e) {
    if (e instanceof AiCheckError) throw e;
    throw new AiCheckError(ctrl.signal.aborted ? 'timeout' : 'offline');
  } finally {
    clearTimeout(timer);
  }
}

interface ChatResponse {
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
}

export function requestBody(input: AiInput) {
  return {
    model: MODEL,
    messages: buildMessages(input),
    response_format: { type: 'json_object' },
    // Flash thinks by default; grading doesn't need it and it is slower and costs more.
    thinking: { type: 'disabled' },
    temperature: 0.2,
    max_tokens: input.detail === 'detailed' ? 6000 : 3000,
    stream: false,
  };
}

/**
 * Grade a recall with DeepSeek. Retries once when the answer is blank or not the
 * expected JSON (a known JSON-mode quirk). Throws `AiCheckError`.
 */
export async function runAiCheck(
  key: string,
  input: AiInput,
  opts: ClientOptions = {},
): Promise<AiReport> {
  if (!key.trim()) throw new AiCheckError('no-key');
  if (input.source.length > MAX_SOURCE_CHARS || input.recall.length > MAX_RECALL_CHARS) {
    throw new AiCheckError('too-long');
  }
  const body = JSON.stringify(requestBody(input));
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await call('/chat/completions', key.trim(), { method: 'POST', body }, opts);
    let data: ChatResponse;
    try {
      data = (await res.json()) as ChatResponse;
    } catch {
      continue;
    }
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'length') throw new AiCheckError('truncated');
    const report = parseAiReport(choice?.message?.content);
    if (report) return report;
  }
  throw new AiCheckError('invalid-output');
}

export interface KeyTestResult {
  /** The key works and the balance can pay for calls. */
  ok: boolean;
  message: string;
}

/** Check a key without spending tokens (GET /user/balance). */
export async function testKey(key: string, opts: ClientOptions = {}): Promise<KeyTestResult> {
  if (!key.trim()) return { ok: false, message: AI_ERROR_MESSAGES['no-key'] };
  try {
    const res = await call(
      '/user/balance',
      key.trim(),
      { method: 'GET' },
      {
        timeoutMs: 15_000,
        ...opts,
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      is_available?: boolean;
      balance_infos?: { currency?: string; total_balance?: string }[];
    };
    const b = data.balance_infos?.[0];
    const balance = b?.total_balance
      ? ` Balance: ${b.total_balance} ${b.currency ?? ''}`.trimEnd()
      : '';
    return data.is_available === false
      ? {
          ok: false,
          message: `The key works, but the balance is too low to make calls.${balance ? `${balance}.` : ''}`,
        }
      : { ok: true, message: `The key works.${balance ? `${balance}.` : ''}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
