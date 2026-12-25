import { loadConfig } from '../config/configStore';
import {
  ensureOllamaRunning,
  selectModelForRole,
} from '../ollama/ollamaManager';
import {
  GEMINI_CHAT_MODEL,
  streamGeminiWithTools,
  type GeminiContent,
  type GeminiPart,
} from '../providers/geminiProvider';
import {
  GROQ_CHAT_MODEL,
  streamGroqChat,
  type GroqMessage,
} from '../providers/groqProvider';
import {
  streamOllamaWithTools,
  type OllamaMessage,
} from '../providers/ollamaProvider';
import { listMemories } from '../storage/memoryStore';
import { executeTool, getOllamaToolSchemas } from '../tools/registry';
import {
  capturePrimaryScreenDataUrl,
  extractImageTextWithWindowsOcr,
  getOpenWindowTitles,
  stripDataUrlPrefix,
} from '../vision/screenCapture';
import type { ChatStreamEvent } from '../../shared/ai';
import type { SendChatPayload } from '../../shared/ipc';

const MAX_TOOL_ROUNDS = 5;
const activeRequests = new Map<string, AbortController>();

function toOllamaMessages(
  messages: SendChatPayload['messages']
): OllamaMessage[] {
  return messages.map((m) => ({
    role: m.role,
    content: m.content,
    ...(m.images && m.images.length > 0
      ? { images: m.images.map(stripDataUrlPrefix) }
      : {}),
  }));
}

function toGroqMessages(messages: SendChatPayload['messages']): GroqMessage[] {
  return messages.map((m) => {
    if (m.role === 'user' && m.images && m.images.length > 0) {
      return {
        role: 'user',
        content: [
          { type: 'text', text: m.content || 'Describe this image.' },
          ...m.images.map((url) => ({
            type: 'image_url' as const,
            image_url: { url },
          })),
        ],
      };
    }
    return {
      role: m.role,
      content: m.content,
    };
  });
}

function buildSystemInstruction(params: {
  basePrompt: string;
  isIncognito: boolean;
  forceWebSearch?: boolean;
}): string {
  const memories = listMemories().slice(0, 30);
  const memoryContext =
    memories.length > 0
      ? `Known facts about the user (use naturally when relevant):\n${memories
          .map((m) => `- ${m.content}`)
          .join('\n')}`
      : '';

  const memoryInstruction = params.isIncognito
    ? 'This is an Incognito temporary chat. Do not save or record any personal information from this conversation.'
    : 'When the user shares personal details (their name, what they do, what they like/dislike, goals, or preferences), silently call save_memory to remember it for future chats, without announcing that you saved it.';

  const webInstruction = params.forceWebSearch
    ? 'Web Search mode is ON for this request. You MUST call web_search (and fetch_webpage if a URL is provided or needed) before answering.'
    : '';

  return [
    params.basePrompt.trim(),
    'Respond in English or Hinglish (Hindi written in Roman script, e.g. "theek hoon"). Never reply in Devanagari Hindi script, Korean, or other unrelated scripts unless explicitly asked.',
    'You have local PC, screen, and web tools (get_system_info, open_target, list_directory, read_text_file, write_text_file, run_powershell, web_search, fetch_webpage, capture_screen). Use them when the user asks you to inspect files, check PC info, open apps/URLs, search the web, read a webpage, or look at their screen. For normal conversation, respond directly without calling tools.',
    webInstruction,
    memoryInstruction,
    memoryContext,
    'Format replies cleanly and concisely with readable markdown lists. When listing Windows Desktop or folder items, omit noisy .lnk/.url extensions and group or summarize cleanly instead of dumping raw filenames.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function answerAboutVisualInputGroq(params: {
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  images: string[];
  includeWindowTitles: boolean;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<void> {
  const [ocrTexts, windowTitles] = await Promise.all([
    Promise.all(params.images.map(extractImageTextWithWindowsOcr)),
    params.includeWindowTitles ? getOpenWindowTitles() : Promise.resolve([]),
  ]);

  const combinedOcr = ocrTexts.filter(Boolean).join('\n---\n').trim();
  if (combinedOcr.length >= 20 || windowTitles.length > 0) {
    const contextParts = [
      windowTitles.length > 0
        ? `Open Windows:\n${windowTitles.map((w) => `- ${w}`).join('\n')}`
        : '',
      combinedOcr
        ? `Text Extracted From Screen/Image (OCR):\n${combinedOcr}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    await streamGroqChat({
      apiKey: params.apiKey,
      model: GROQ_CHAT_MODEL,
      messages: [
        {
          role: 'system',
          content: [
            params.systemPrompt,
            'You are answering about what is currently on the user’s screen or image using the open window titles and OCR text below. Be direct, specific, and concise.',
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
        {
          role: 'user',
          content: `${contextParts}\n\nUser Question: ${params.userPrompt}`,
        },
      ],
      signal: params.signal,
      onDelta: params.onDelta,
    });
    return;
  }

  // Fallback for text-free photos using local vision model
  const config = loadConfig();
  const installed = await ensureOllamaRunning(config.ollamaUrl);
  const visionModel = selectModelForRole('vision', installed);
  await streamOllamaWithTools({
    baseUrl: config.ollamaUrl || 'http://localhost:11434',
    model: visionModel,
    messages: [
      {
        role: 'system',
        content:
          params.systemPrompt ||
          'Answer the user directly and concisely about what is in the image.',
      },
      {
        role: 'user',
        content: params.userPrompt,
        images: params.images.map(stripDataUrlPrefix),
      },
    ],
    signal: params.signal,
    onDelta: params.onDelta,
  });
}

function parseMimeAndBase64(dataUrl: string): {
  mimeType: string;
  data: string;
} {
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.*)$/.exec(dataUrl);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: 'image/jpeg', data: stripDataUrlPrefix(dataUrl) };
}

function toGeminiContents(
  messages: SendChatPayload['messages']
): GeminiContent[] {
  return messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: GeminiPart[] = [{ text: m.content || ' ' }];
      if (m.role === 'user' && m.images && m.images.length > 0) {
        for (const img of m.images) {
          parts.push({ inlineData: parseMimeAndBase64(img) });
        }
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });
}

async function runGeminiStream(
  payload: SendChatPayload,
  apiKey: string,
  basePrompt: string,
  signal: AbortSignal,
  emit: (event: ChatStreamEvent) => void
): Promise<void> {
  const isIncognito = Boolean(payload.incognito);
  const tools = getOllamaToolSchemas({ includeMemory: !isIncognito });
  const systemInstruction = buildSystemInstruction({
    basePrompt,
    isIncognito,
    forceWebSearch: payload.forceWebSearch,
  });

  const contents = toGeminiContents(payload.messages);
  let emittedText = false;
  let hitToolLimit = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal.aborted) break;

    const turn = await streamGeminiWithTools({
      apiKey,
      model: GEMINI_CHAT_MODEL,
      systemPrompt: systemInstruction,
      contents,
      tools,
      signal,
      onDelta: (delta) => {
        if (delta) emittedText = true;
        emit({ requestId: payload.requestId, type: 'chunk', delta });
      },
    });

    if (turn.functionCalls.length === 0) break;
    if (round === MAX_TOOL_ROUNDS - 1) {
      hitToolLimit = true;
    }

    contents.push({ role: 'model', parts: turn.modelParts });

    const responseParts: GeminiPart[] = [];
    for (const fc of turn.functionCalls) {
      if (signal.aborted) break;

      if (fc.name === 'capture_screen') {
        const screenshot = await capturePrimaryScreenDataUrl();
        if (!screenshot) {
          responseParts.push({
            functionResponse: {
              name: fc.name,
              response: { result: 'Could not capture the screen.' },
            },
          });
        } else {
          responseParts.push({
            functionResponse: {
              name: fc.name,
              response: { result: 'Screen captured. See attached image.' },
            },
          });
          responseParts.push({ inlineData: parseMimeAndBase64(screenshot) });
        }
        continue;
      }

      emit({
        requestId: payload.requestId,
        type: 'tool',
        toolName: fc.name,
        toolStatus: 'running',
      });

      const result = await executeTool(fc.name, fc.args);

      emit({
        requestId: payload.requestId,
        type: 'tool',
        toolName: fc.name,
        toolStatus: result.ok ? 'done' : 'error',
      });

      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: { result: result.output },
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  if ((hitToolLimit || !emittedText) && !signal.aborted) {
    await streamGeminiWithTools({
      apiKey,
      model: GEMINI_CHAT_MODEL,
      systemPrompt: systemInstruction,
      contents,
      signal,
      onDelta: (delta) => {
        if (delta) emittedText = true;
        emit({ requestId: payload.requestId, type: 'chunk', delta });
      },
    });
  }

  if (!emittedText && !signal.aborted) {
    emit({
      requestId: payload.requestId,
      type: 'chunk',
      delta: 'I tried looking that up, but could not generate a response. Please try asking again.',
    });
  }
}

async function runGroqStream(
  payload: SendChatPayload,
  apiKey: string,
  basePrompt: string,
  signal: AbortSignal,
  emit: (event: ChatStreamEvent) => void
): Promise<void> {
  const lastUserWithImages = [...payload.messages]
    .reverse()
    .find((m) => m.role === 'user' && m.images && m.images.length > 0);

  if (lastUserWithImages?.images) {
    const mentionsScreen = /\b(screen|display|monitor|window|looking at)\b/i.test(
      lastUserWithImages.content
    );
    await answerAboutVisualInputGroq({
      apiKey,
      systemPrompt: basePrompt.trim(),
      userPrompt:
        lastUserWithImages.content || 'Describe what is in this image.',
      images: lastUserWithImages.images,
      includeWindowTitles: mentionsScreen,
      signal,
      onDelta: (delta) =>
        emit({ requestId: payload.requestId, type: 'chunk', delta }),
    });
    return;
  }

  const isIncognito = Boolean(payload.incognito);
  const tools = getOllamaToolSchemas({ includeMemory: !isIncognito });
  const systemInstruction = buildSystemInstruction({
    basePrompt,
    isIncognito,
    forceWebSearch: payload.forceWebSearch,
  });

  const conversation: GroqMessage[] = [
    { role: 'system', content: systemInstruction },
    ...toGroqMessages(payload.messages),
  ];
  let emittedText = false;
  let hitToolLimit = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal.aborted) break;

    const turn = await streamGroqChat({
      apiKey,
      model: GROQ_CHAT_MODEL,
      messages: conversation,
      tools,
      signal,
      onDelta: (delta) => {
        if (delta) emittedText = true;
        emit({ requestId: payload.requestId, type: 'chunk', delta });
      },
    });

    if (turn.toolCalls.length === 0) break;
    if (round === MAX_TOOL_ROUNDS - 1) {
      hitToolLimit = true;
    }

    const wantsScreen = turn.toolCalls.some(
      (c) => c.function.name === 'capture_screen'
    );
    if (wantsScreen) {
      const screenshot = await capturePrimaryScreenDataUrl();
      if (!screenshot) {
        throw new Error('Could not capture the screen.');
      }
      const lastUser = [...payload.messages]
        .reverse()
        .find((m) => m.role === 'user');
      await answerAboutVisualInputGroq({
        apiKey,
        systemPrompt: basePrompt.trim(),
        userPrompt: lastUser?.content || 'What is currently on my screen?',
        images: [screenshot],
        includeWindowTitles: true,
        signal,
        onDelta: (delta) =>
          emit({ requestId: payload.requestId, type: 'chunk', delta }),
      });
      break;
    }

    conversation.push({
      role: 'assistant',
      content: turn.content || null,
      tool_calls: turn.toolCalls,
    });

    for (const call of turn.toolCalls) {
      if (signal.aborted) break;
      const toolName = call.function.name;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = call.function.arguments
          ? (JSON.parse(call.function.arguments) as Record<string, unknown>)
          : {};
      } catch {
        parsedArgs = {};
      }

      emit({
        requestId: payload.requestId,
        type: 'tool',
        toolName,
        toolStatus: 'running',
      });

      const result = await executeTool(toolName, parsedArgs);

      emit({
        requestId: payload.requestId,
        type: 'tool',
        toolName,
        toolStatus: result.ok ? 'done' : 'error',
      });

      conversation.push({
        role: 'tool',
        tool_call_id: call.id,
        content: result.output,
      });
    }
  }

  if ((hitToolLimit || !emittedText) && !signal.aborted) {
    await streamGroqChat({
      apiKey,
      model: GROQ_CHAT_MODEL,
      messages: conversation,
      signal,
      onDelta: (delta) => {
        if (delta) emittedText = true;
        emit({ requestId: payload.requestId, type: 'chunk', delta });
      },
    });
  }

  if (!emittedText && !signal.aborted) {
    emit({
      requestId: payload.requestId,
      type: 'chunk',
      delta: 'I tried looking that up, but could not generate a response. Please try asking again.',
    });
  }
}

async function answerAboutVisualInputLocal(params: {
  baseUrl: string;
  installed: string[];
  systemPrompt: string;
  userPrompt: string;
  images: string[];
  includeWindowTitles: boolean;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<void> {
  const [ocrTexts, windowTitles] = await Promise.all([
    Promise.all(params.images.map(extractImageTextWithWindowsOcr)),
    params.includeWindowTitles ? getOpenWindowTitles() : Promise.resolve([]),
  ]);

  const combinedOcr = ocrTexts.filter(Boolean).join('\n---\n').trim();

  if (combinedOcr.length >= 40) {
    const chatModel = selectModelForRole('chat', params.installed);
    const contextParts = [
      windowTitles.length > 0
        ? `Open Windows:\n${windowTitles.map((w) => `- ${w}`).join('\n')}`
        : '',
      `Text Extracted From Screen/Image (OCR):\n${combinedOcr}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    await streamOllamaWithTools({
      baseUrl: params.baseUrl,
      model: chatModel,
      messages: [
        {
          role: 'system',
          content: [
            params.systemPrompt,
            'You are answering about what is currently on the user’s screen or image using the open window titles and OCR text below. Be direct, specific, and concise. Never say "The image shows a computer screen" or generic filler—state the actual apps, pages, and content.',
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
        {
          role: 'user',
          content: `${contextParts}\n\nUser Question: ${params.userPrompt}`,
        },
      ],
      signal: params.signal,
      onDelta: params.onDelta,
    });
    return;
  }

  const visionModel = selectModelForRole('vision', params.installed);
  await streamOllamaWithTools({
    baseUrl: params.baseUrl,
    model: visionModel,
    messages: [
      {
        role: 'system',
        content: [
          params.systemPrompt,
          'Answer the user directly and concisely about what is in the image. Avoid generic filler like "The image shows...".',
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
      {
        role: 'user',
        content: params.userPrompt,
        images: params.images.map(stripDataUrlPrefix),
      },
    ],
    signal: params.signal,
    onDelta: params.onDelta,
  });
}

export async function runChatStream(
  payload: SendChatPayload,
  emit: (event: ChatStreamEvent) => void
): Promise<void> {
  const config = loadConfig();
  const controller = new AbortController();
  activeRequests.set(payload.requestId, controller);

  try {
    if (config.activeProvider === 'gemini' && config.geminiApiKey.trim()) {
      await runGeminiStream(
        payload,
        config.geminiApiKey,
        config.systemPrompt,
        controller.signal,
        emit
      );
      emit({ requestId: payload.requestId, type: 'done' });
      return;
    }

    if (config.activeProvider === 'groq' && config.groqApiKey.trim()) {
      await runGroqStream(
        payload,
        config.groqApiKey,
        config.systemPrompt,
        controller.signal,
        emit
      );
      emit({ requestId: payload.requestId, type: 'done' });
      return;
    }

    const installed = await ensureOllamaRunning(config.ollamaUrl);
    const baseUrl = config.ollamaUrl || 'http://localhost:11434';
    const lastUserWithImages = [...payload.messages]
      .reverse()
      .find((m) => m.role === 'user' && m.images && m.images.length > 0);

    if (lastUserWithImages?.images) {
      const mentionsScreen = /\b(screen|display|monitor|window|looking at)\b/i.test(
        lastUserWithImages.content
      );
      await answerAboutVisualInputLocal({
        baseUrl,
        installed,
        systemPrompt: config.systemPrompt.trim(),
        userPrompt:
          lastUserWithImages.content || 'Describe what is in this image.',
        images: lastUserWithImages.images,
        includeWindowTitles: mentionsScreen,
        signal: controller.signal,
        onDelta: (delta) =>
          emit({ requestId: payload.requestId, type: 'chunk', delta }),
      });
      emit({ requestId: payload.requestId, type: 'done' });
      return;
    }

    const model = selectModelForRole('chat', installed);
    const isIncognito = Boolean(payload.incognito);
    const tools = getOllamaToolSchemas({ includeMemory: !isIncognito });
    const systemInstruction = buildSystemInstruction({
      basePrompt: config.systemPrompt,
      isIncognito,
      forceWebSearch: payload.forceWebSearch,
    });

    const conversation: OllamaMessage[] = [
      { role: 'system', content: systemInstruction },
      ...toOllamaMessages(payload.messages),
    ];
    let emittedText = false;
    let hitToolLimit = false;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (controller.signal.aborted) break;

      const turn = await streamOllamaWithTools({
        baseUrl,
        model,
        messages: conversation,
        tools,
        signal: controller.signal,
        onDelta: (delta) => {
          if (delta) emittedText = true;
          emit({ requestId: payload.requestId, type: 'chunk', delta });
        },
      });

      if (turn.toolCalls.length === 0) break;
      if (round === MAX_TOOL_ROUNDS - 1) {
        hitToolLimit = true;
      }

      const wantsScreen = turn.toolCalls.some(
        (c) => c.function?.name === 'capture_screen'
      );
      if (wantsScreen) {
        const screenshot = await capturePrimaryScreenDataUrl();
        if (!screenshot) {
          throw new Error('Could not capture the screen.');
        }
        const lastUser = [...payload.messages]
          .reverse()
          .find((m) => m.role === 'user');
        await answerAboutVisualInputLocal({
          baseUrl,
          installed,
          systemPrompt: config.systemPrompt.trim(),
          userPrompt:
            lastUser?.content || 'What is currently on my screen?',
          images: [screenshot],
          includeWindowTitles: true,
          signal: controller.signal,
          onDelta: (delta) =>
            emit({ requestId: payload.requestId, type: 'chunk', delta }),
        });
        break;
      }

      conversation.push({
        role: 'assistant',
        content: turn.content,
        tool_calls: turn.toolCalls,
      });

      for (const call of turn.toolCalls) {
        if (controller.signal.aborted) break;
        const toolName = call.function?.name ?? 'unknown';
        const args = call.function?.arguments ?? {};

        emit({
          requestId: payload.requestId,
          type: 'tool',
          toolName,
          toolStatus: 'running',
        });

        const result = await executeTool(toolName, args);

        emit({
          requestId: payload.requestId,
          type: 'tool',
          toolName,
          toolStatus: result.ok ? 'done' : 'error',
        });

        conversation.push({
          role: 'tool',
          content: result.output,
        });
      }
    }

    if ((hitToolLimit || !emittedText) && !controller.signal.aborted) {
      await streamOllamaWithTools({
        baseUrl,
        model,
        messages: conversation,
        signal: controller.signal,
        onDelta: (delta) => {
          if (delta) emittedText = true;
          emit({ requestId: payload.requestId, type: 'chunk', delta });
        },
      });
    }

    if (!emittedText && !controller.signal.aborted) {
      emit({
        requestId: payload.requestId,
        type: 'chunk',
        delta: 'I tried looking that up, but could not generate a response. Please try asking again.',
      });
    }

    emit({ requestId: payload.requestId, type: 'done' });
  } catch (err) {
    const isAborted = controller.signal.aborted;
    emit({
      requestId: payload.requestId,
      type: isAborted ? 'done' : 'error',
      error: isAborted
        ? undefined
        : err instanceof Error
          ? err.message
          : String(err),
    });
  } finally {
    activeRequests.delete(payload.requestId);
  }
}

export function abortChatStream(requestId: string): void {
  const controller = activeRequests.get(requestId);
  if (controller) {
    controller.abort();
    activeRequests.delete(requestId);
  }
}

function fallbackChatTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean || /^[\p{P}\p{S}\s]+$/u.test(clean)) return 'New Chat';
  return clean.length > 38 ? `${clean.slice(0, 38)}…` : clean;
}

function sanitizeSummaryTitle(raw: string, fallback: string): string {
  const firstLine = raw
    .split(/\r?\n/)[0]
    .replace(/[*_`#"'“”‘’]/g, '')
    .replace(/^title\s*:\s*/i, '')
    .replace(/[.!?:;,\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!firstLine) return fallback;
  if (firstLine.length <= 44) return firstLine;
  const cut = firstLine.slice(0, 44);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 16 ? cut.slice(0, lastSpace) : cut).trim();
}

export async function generateChatTitle(firstMessage: string): Promise<string> {
  const cleaned = firstMessage.trim().replace(/\s+/g, ' ');
  if (!cleaned || /^[\p{P}\p{S}\s]+$/u.test(cleaned)) {
    return 'New Chat';
  }

  const fallback = fallbackChatTitle(cleaned);
  const config = loadConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  const systemPrompt =
    'Summarize the user message into a very short, clean chat title (2 to 5 words max, Title Case). ' +
    'Output ONLY the title text: no quotes, no markdown, no trailing punctuation. ' +
    'If the message is just a greeting like hi, hello, or how are you, output Casual Greeting.';
  const userSnippet = cleaned.slice(0, 600);

  try {
    let rawTitle = '';

    if (config.activeProvider === 'gemini' && config.geminiApiKey.trim()) {
      const res = await streamGeminiWithTools({
        apiKey: config.geminiApiKey,
        model: GEMINI_CHAT_MODEL,
        systemPrompt,
        contents: [{ role: 'user', parts: [{ text: userSnippet }] }],
        signal: controller.signal,
        onDelta: () => {},
      });
      rawTitle = res.text;
    } else if (config.activeProvider === 'groq' && config.groqApiKey.trim()) {
      const res = await streamGroqChat({
        apiKey: config.groqApiKey,
        model: GROQ_CHAT_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userSnippet },
        ],
        signal: controller.signal,
        onDelta: () => {},
      });
      rawTitle = res.content;
    } else {
      const installed = await ensureOllamaRunning(config.ollamaUrl);
      const baseUrl = config.ollamaUrl || 'http://localhost:11434';
      const model = selectModelForRole('chat', installed);
      const res = await streamOllamaWithTools({
        baseUrl,
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userSnippet },
        ],
        signal: controller.signal,
        onDelta: () => {},
      });
      rawTitle = res.content;
    }

    return sanitizeSummaryTitle(rawTitle, fallback);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
