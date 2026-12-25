import type { MalusConfig, ModelInfo } from '../../shared/ai';
import type { OllamaToolSchema } from '../tools/types';
import type { AIProvider, ProviderChatRequest } from './types';

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export interface OllamaToolCall {
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  tool_calls?: OllamaToolCall[];
}

export interface OllamaToolTurnResult {
  content: string;
  toolCalls: OllamaToolCall[];
}

export async function streamOllamaWithTools(params: {
  baseUrl: string;
  model: string;
  messages: OllamaMessage[];
  tools?: OllamaToolSchema[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}): Promise<OllamaToolTurnResult> {
  const res = await fetch(`${trimTrailingSlash(params.baseUrl)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      tools: params.tools && params.tools.length > 0 ? params.tools : undefined,
      think: false,
      options: {
        num_ctx: 4096,
      },
      stream: true,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Ollama error (${res.status}): ${errText}`);
  }

  if (!res.body) {
    throw new Error('Ollama returned an empty response stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const toolCalls: OllamaToolCall[] = [];

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parsed = JSON.parse(trimmed) as {
        message?: {
          content?: string;
          tool_calls?: OllamaToolCall[];
        };
        error?: string;
      };
      if (parsed.error) {
        throw new Error(parsed.error);
      }
      if (parsed.message?.content) {
        content += parsed.message.content;
        params.onDelta(parsed.message.content);
      }
      if (parsed.message?.tool_calls && parsed.message.tool_calls.length > 0) {
        toolCalls.push(...parsed.message.tool_calls);
      }
    }
  }

  return { content, toolCalls };
}

export const ollamaProvider: AIProvider = {
  id: 'ollama',
  name: 'Ollama (Local)',

  async listModels(config: MalusConfig): Promise<ModelInfo[]> {
    const baseUrl = trimTrailingSlash(
      config.ollamaUrl || 'http://localhost:11434'
    );
    try {
      const res = await fetch(`${baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        models?: Array<{ name: string }>;
      };
      return (data.models ?? []).map((m) => ({
        id: m.name,
        name: m.name,
        provider: 'ollama' as const,
      }));
    } catch {
      return [];
    }
  },

  async streamChat(
    request: ProviderChatRequest,
    config: MalusConfig
  ): Promise<void> {
    const baseUrl = trimTrailingSlash(
      config.ollamaUrl || 'http://localhost:11434'
    );
    const model = request.model.trim();
    if (!model) {
      throw new Error(
        'No Ollama model selected. Make sure Ollama is running and select a model.'
      );
    }

    const messages: OllamaMessage[] = [
      ...(request.systemPrompt
        ? [{ role: 'system' as const, content: request.systemPrompt }]
        : []),
      ...request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    await streamOllamaWithTools({
      baseUrl,
      model,
      messages,
      signal: request.signal,
      onDelta: request.onDelta,
    });
  },
};
