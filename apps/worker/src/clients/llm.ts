import { readFileSync } from 'node:fs';
import { HttpError } from '../lib/rateLimit.ts';

/**
 * OpenAI-compatible chat completions client (used with the local magpie gateway). Settings:
 * LLM_BASE_URL (default http://127.0.0.1:3425/v1), LLM_MODEL (default codex/gpt-6.2-sol),
 * LLM_EFFORT (reasoning effort, default medium), LLM_API_KEY_FILE (optional bearer key).
 */
export class LlmClient {
  readonly model = process.env.LLM_MODEL || 'codex/gpt-6.2-sol';
  private baseUrl = (process.env.LLM_BASE_URL || 'http://127.0.0.1:3425/v1').replace(/\/$/, '');
  private effort = process.env.LLM_EFFORT || 'medium';
  private key = process.env.LLM_API_KEY_FILE ? readFileSync(process.env.LLM_API_KEY_FILE, 'utf8').trim() : undefined;

  /** One structured-output call; returns the parsed JSON object. */
  async json<T>(system: string, user: string, schemaName: string, schema: object): Promise<{ data: T; usage: { prompt: number; completion: number } }> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(this.key ? { Authorization: `Bearer ${this.key}` } : {}) },
      body: JSON.stringify({
        model: this.model,
        reasoning_effort: this.effort,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        response_format: { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema } },
      }),
      signal: AbortSignal.timeout(5 * 60_000),
    });
    if (!res.ok) throw new HttpError(res.status, `llm ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as {
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new Error(`llm returned no content (finish: ${body.choices?.[0]?.finish_reason ?? '?'})`);
    return { data: JSON.parse(content) as T, usage: { prompt: body.usage?.prompt_tokens ?? 0, completion: body.usage?.completion_tokens ?? 0 } };
  }
}
