import type {
  ChatMessage,
  ChatSession,
  ChatSessionSummary,
  ChatStreamEvent,
  MalusConfig,
  MemoryItem,
} from './ai';

export type WindowMode = 'island' | 'expanded';

export interface PillOrigin {
  left: number;
  top: number;
}

export interface ModeChangePayload {
  mode: WindowMode;
  origin?: PillOrigin;
}

export const IPC_CHANNELS = {
  EXPAND_ISLAND: 'malus:expand-island',
  COLLAPSE_ISLAND: 'malus:collapse-island',
  COLLAPSE_COMPLETE: 'malus:collapse-complete',
  QUIT_APP: 'malus:quit-app',
  MOVE_WINDOW: 'malus:move-window',
  GET_APP_INFO: 'malus:get-app-info',
  MODE_CHANGED: 'malus:mode-changed',
  GET_CONFIG: 'malus:get-config',
  SAVE_CONFIG: 'malus:save-config',
  SEND_CHAT: 'malus:send-chat',
  ABORT_CHAT: 'malus:abort-chat',
  CHAT_EVENT: 'malus:chat-event',
  LIST_CHATS: 'malus:list-chats',
  GET_CHAT: 'malus:get-chat',
  SAVE_CHAT: 'malus:save-chat',
  DELETE_CHAT: 'malus:delete-chat',
  SUMMARIZE_CHAT_TITLE: 'malus:summarize-chat-title',
  LIST_MEMORIES: 'malus:list-memories',
  ADD_MEMORY: 'malus:add-memory',
  UPDATE_MEMORY: 'malus:update-memory',
  DELETE_MEMORY: 'malus:delete-memory',
  CAPTURE_SCREEN: 'malus:capture-screen',
  VOICE_LISTEN_START: 'malus:voice-listen-start',
  VOICE_LISTEN_STOP: 'malus:voice-listen-stop',
  VOICE_TRANSCRIBE_WAV: 'malus:voice-transcribe-wav',
  VOICE_LIST_VOICES: 'malus:voice-list-voices',
  VOICE_SYNTHESIZE: 'malus:voice-synthesize',
  VOICE_SPEAK: 'malus:voice-speak',
  VOICE_STOP_SPEAK: 'malus:voice-stop-speak',
  VOICE_SPEAK_STATE: 'malus:voice-speak-state',
} as const;

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
}

export interface SendChatPayload {
  requestId: string;
  messages: ChatMessage[];
  incognito?: boolean;
  forceWebSearch?: boolean;
}

export interface MalusBridge {
  expandIsland: () => void;
  collapseIsland: () => void;
  notifyCollapseComplete: () => void;
  quitApp: () => void;
  moveWindow: (deltaX: number, deltaY: number) => void;
  getAppInfo: () => Promise<AppInfo>;
  onModeChanged: (callback: (payload: ModeChangePayload) => void) => () => void;
  getConfig: () => Promise<MalusConfig>;
  saveConfig: (partial: Partial<MalusConfig>) => Promise<MalusConfig>;
  sendChat: (payload: SendChatPayload) => void;
  abortChat: (requestId: string) => void;
  onChatEvent: (callback: (event: ChatStreamEvent) => void) => () => void;
  listChats: () => Promise<ChatSessionSummary[]>;
  getChat: (id: string) => Promise<ChatSession | null>;
  saveChat: (session: ChatSession) => Promise<ChatSessionSummary[]>;
  deleteChat: (id: string) => Promise<ChatSessionSummary[]>;
  summarizeChatTitle: (
    chatId: string,
    firstMessage: string
  ) => Promise<{ title: string; summaries: ChatSessionSummary[] }>;
  listMemories: () => Promise<MemoryItem[]>;
  addMemory: (content: string) => Promise<MemoryItem[]>;
  updateMemory: (id: string, content: string) => Promise<MemoryItem[]>;
  deleteMemory: (id: string) => Promise<MemoryItem[]>;
  captureScreen: () => Promise<string | null>;
  startVoiceListen: () => Promise<{ ok: boolean; text?: string; error?: string }>;
  stopVoiceListen: () => void;
  transcribeWav: (wavBase64: string) => Promise<{ ok: boolean; text?: string; error?: string }>;
  listVoices: () => Promise<string[]>;
  synthesizeSpeech: (
    text: string
  ) => Promise<{ ok: boolean; audioDataUrl?: string; error?: string }>;
  speakText: (text: string) => void;
  stopSpeaking: () => void;
  onSpeakStateChanged: (callback: (speaking: boolean) => void) => () => void;
}
