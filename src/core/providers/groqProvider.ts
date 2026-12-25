import type { OllamaToolSchema } from '../tools/types';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const GROQ_CHAT_MODEL = 'openai/gpt-oss-120b';
export const GROQ_STT_MODEL = 'whisper-large-v3-turbo';

export type GroqMessageContent =
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    >;

export interface GroqToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface GroqMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: GroqMessageContent | null;
  tool_calls?: GroqToolCall[];
  tool_call_id?: string;
}

export interface GroqTurnResult {
  content: string;
  toolCalls: GroqToolCall[];
}

export async function streamGroqChat(params: {
  apiKey: string;
  model?: string;
  messages: GroqMessage[];
  tools?: OllamaToolSchema[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}): Promise<GroqTurnResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Groq API key is missing. Add it in Settings.');
  }

  const res = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: params.model ?? GROQ_CHAT_MODEL,
      messages: params.messages,
      tools: params.tools && params.tools.length > 0 ? params.tools : undefined,
      stream: true,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Groq error (${res.status}): ${errText}`);
  }

  if (!res.body) {
    throw new Error('Groq returned an empty response stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const toolMap = new Map<number, GroqToolCall>();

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
          delta?: {
            content?: string;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        error?: { message?: string };
      };

      if (parsed.error?.message) {
        throw new Error(parsed.error.message);
      }

      const delta = parsed.choices?.[0]?.delta;
      if (delta?.content) {
        content += delta.content;
        params.onDelta(delta.content);
      }

      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          const existing = toolMap.get(idx) ?? {
            id: tc.id ?? `call_${idx}`,
            type: 'function' as const,
            function: { name: '', arguments: '' },
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.function.name += tc.function.name;
          if (tc.function?.arguments) {
            existing.function.arguments += tc.function.arguments;
          }
          toolMap.set(idx, existing);
        }
      }
    }
  }

  const toolCalls = Array.from(toolMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

  return { content, toolCalls };
}

export async function transcribeWithGroq(
  apiKey: string,
  wavBase64: string
): Promise<{ ok: boolean; text?: string; error?: string }> {
  const key = apiKey.trim();
  if (!key) {
    return { ok: false, error: 'Groq API key is missing.' };
  }
  const bytes = Buffer.from(wavBase64, 'base64');
  if (bytes.length < 1600) {
    return { ok: true, text: '' };
  }

  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', GROQ_STT_MODEL);
  form.append('prompt', 'Hey Malus, English and Hindi Hinglish conversation.');

  const res = await fetch(`${GROQ_BASE_URL}/audio/transcriptions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
    },
    body: form,
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    return { ok: false, error: `Groq STT error (${res.status}): ${errText}` };
  }

  const data = (await res.json()) as { text?: string };
  let text = (data.text ?? '').trim();
  if (!text.replace(/[.\s,!?…-]+/g, '')) {
    return { ok: true, text: '' };
  }
  text = text.replace(
    /\b(Millers|Miless|Mellis|Malice|Malis|Malles|Mallas|Mallus|MLS)\b/gi,
    'Malus'
  );
  return { ok: true, text };
}
