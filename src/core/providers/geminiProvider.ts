import type { MalusConfig, ModelInfo } from '../../shared/ai';
import type { OllamaToolSchema } from '../tools/types';
import type { AIProvider, ProviderChatRequest } from './types';

export const GEMINI_CHAT_MODEL = 'gemini-3.5-flash-lite';

const GEMINI_MODELS: ModelInfo[] = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    provider: 'gemini',
  },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', provider: 'gemini' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', provider: 'gemini' },
];

export type GeminiPart =
  | { text: string; thought?: boolean; thoughtSignature?: string }
  | { inlineData: { mimeType: string; data: string } }
  | {
      functionCall: { name: string; args: Record<string, unknown> };
      thoughtSignature?: string;
    }
  | { functionResponse: { name: string; response: { result: string } } };

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface GeminiTurnResult {
  text: string;
  modelParts: GeminiPart[];
  functionCalls: Array<{ name: string; args: Record<string, unknown> }>;
}

export async function streamGeminiWithTools(params: {
  apiKey: string;
  model?: string;
  systemPrompt?: string;
  contents: GeminiContent[];
  tools?: OllamaToolSchema[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}): Promise<GeminiTurnResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Gemini API key is missing. Add it in Settings → API Keys.');
  }

  const model = params.model || GEMINI_CHAT_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse`;

  const body: Record<string, unknown> = {
    contents: params.contents,
  };

  if (params.systemPrompt?.trim()) {
    body.systemInstruction = {
      parts: [{ text: params.systemPrompt.trim() }],
    };
  }

  if (params.tools && params.tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: params.tools.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          parameters: t.function.parameters,
        })),
      },
    ];
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
    signal: params.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini error (${res.status}): ${errText}`);
  }

  if (!res.body) {
    throw new Error('Gemini returned an empty response stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  const modelParts: GeminiPart[] = [];
  const functionCalls: Array<{ name: string; args: Record<string, unknown> }> =
    [];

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
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              thought?: boolean;
              thoughtSignature?: string;
              functionCall?: { name?: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
        error?: { message?: string };
      };

      if (parsed.error?.message) {
        throw new Error(parsed.error.message);
      }

      const parts = parsed.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.text) {
          if (!part.thought) {
            text += part.text;
            params.onDelta(part.text);
          }
          modelParts.push({
            text: part.text,
            ...(part.thought ? { thought: true } : {}),
            ...(part.thoughtSignature
              ? { thoughtSignature: part.thoughtSignature }
              : {}),
          });
        }
        if (part.functionCall?.name) {
          const fc = {
            name: part.functionCall.name,
            args: part.functionCall.args ?? {},
          };
          functionCalls.push(fc);
          modelParts.push({
            functionCall: fc,
            ...(part.thoughtSignature
              ? { thoughtSignature: part.thoughtSignature }
              : {}),
          });
        }
      }
    }
  }

  return { text, modelParts, functionCalls };
}

export const geminiProvider: AIProvider = {
  id: 'gemini',
  name: 'Google Gemini',

  async listModels(): Promise<ModelInfo[]> {
    return GEMINI_MODELS;
  },

  async streamChat(
    request: ProviderChatRequest,
    config: MalusConfig
  ): Promise<void> {
    const contents: GeminiContent[] = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    await streamGeminiWithTools({
      apiKey: config.geminiApiKey,
      model: request.model || GEMINI_CHAT_MODEL,
      systemPrompt: request.systemPrompt,
      contents,
      signal: request.signal,
      onDelta: request.onDelta,
    });
  },
};
