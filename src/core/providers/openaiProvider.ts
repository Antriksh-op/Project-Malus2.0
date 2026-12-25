import type { MalusConfig, ModelInfo } from '../../shared/ai';
import type { AIProvider, ProviderChatRequest } from './types';

const DEFAULT_OPENAI_MODELS: ModelInfo[] = [
  { id: 'gpt-4o-mini', name: 'GPT-4o mini', provider: 'openai' },
  { id: 'gpt-4o', name: 'GPT-4o', provider: 'openai' },
  { id: 'o4-mini', name: 'o4-mini', provider: 'openai' },
];

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export const openaiProvider: AIProvider = {
  id: 'openai',
  name: 'OpenAI Compatible',

  async listModels(config: MalusConfig): Promise<ModelInfo[]> {
    const apiKey = config.openaiApiKey.trim();
    const baseUrl = trimTrailingSlash(
      config.openaiBaseUrl || 'https://api.openai.com/v1'
    );
    if (!apiKey) {
      return DEFAULT_OPENAI_MODELS;
    }

    try {
      const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return DEFAULT_OPENAI_MODELS;
      const data = (await res.json()) as {
        data?: Array<{ id: string }>;
      };
      const models = (data.data ?? [])
        .map((m) => ({
          id: m.id,
          name: m.id,
          provider: 'openai' as const,
        }))
        .slice(0, 40);
      return models.length > 0 ? models : DEFAULT_OPENAI_MODELS;
    } catch {
      return DEFAULT_OPENAI_MODELS;
    }
  },

  async streamChat(
    request: ProviderChatRequest,
    config: MalusConfig
  ): Promise<void> {
    const apiKey = config.openaiApiKey.trim();
    if (!apiKey) {
      throw new Error(
        'OpenAI API key is missing. Add it in Settings to use OpenAI-compatible models.'
      );
    }

    const baseUrl = trimTrailingSlash(
      config.openaiBaseUrl || 'https://api.openai.com/v1'
    );
    const model = request.model.trim() || 'gpt-4o-mini';

    const messages = [
      ...(request.systemPrompt?.trim()
        ? [{ role: 'system', content: request.systemPrompt.trim() }]
        : []),
      ...request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: request.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`OpenAI error (${res.status}): ${errText}`);
    }

    if (!res.body) {
      throw new Error('OpenAI returned an empty response stream.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;

        const parsed = JSON.parse(jsonStr) as {
          choices?: Array<{
            delta?: { content?: string };
          }>;
          error?: { message?: string };
        };
        if (parsed.error?.message) {
          throw new Error(parsed.error.message);
        }
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          request.onDelta(delta);
        }
      }
    }
  },
};
