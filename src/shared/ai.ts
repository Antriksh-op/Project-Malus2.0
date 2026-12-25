export type ProviderId = 'ollama' | 'groq' | 'gemini' | 'openai';

export type ModelRole = 'chat' | 'vision' | 'embed';

export type ThemeId = 'aurora' | 'obsidian' | 'midnight' | 'emerald' | 'crimson';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ToolActivity {
  name: string;
  status: 'running' | 'done' | 'error';
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  timestamp: number;
  images?: string[];
  tools?: ToolActivity[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

export interface MemoryItem {
  id: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: ProviderId;
}

export interface MalusConfig {
  activeProvider: ProviderId;
  activeModel: string;
  ollamaUrl: string;
  groqApiKey: string;
  geminiApiKey: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  systemPrompt: string;
  windowWidth: number;
  windowHeight: number;
  glassBlur: number;
  glassOpacity: number;
  theme: ThemeId;
  voiceMicDeviceId: string;
  voiceSpeakerName: string;
  voiceRate: number;
  voiceSttProvider: 'groq' | 'local';
}

export interface ChatStreamEvent {
  requestId: string;
  type: 'chunk' | 'tool' | 'done' | 'error';
  delta?: string;
  toolName?: string;
  toolStatus?: 'running' | 'done' | 'error';
  error?: string;
}
