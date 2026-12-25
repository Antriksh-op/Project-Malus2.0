import { contextBridge, ipcRenderer } from 'electron';
import type { ChatSession, ChatStreamEvent, MalusConfig } from '../shared/ai';
import type {
  MalusBridge,
  ModeChangePayload,
  SendChatPayload,
} from '../shared/ipc';

const bridge: MalusBridge = {
  expandIsland: () => ipcRenderer.send('malus:expand-island'),
  collapseIsland: () => ipcRenderer.send('malus:collapse-island'),
  notifyCollapseComplete: () => ipcRenderer.send('malus:collapse-complete'),
  quitApp: () => ipcRenderer.send('malus:quit-app'),
  moveWindow: (deltaX: number, deltaY: number) =>
    ipcRenderer.send('malus:move-window', { deltaX, deltaY }),
  getAppInfo: () => ipcRenderer.invoke('malus:get-app-info'),
  onModeChanged: (callback: (payload: ModeChangePayload) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: ModeChangePayload
    ) => callback(payload);
    ipcRenderer.on('malus:mode-changed', listener);
    return () => ipcRenderer.removeListener('malus:mode-changed', listener);
  },
  getConfig: () => ipcRenderer.invoke('malus:get-config'),
  saveConfig: (partial: Partial<MalusConfig>) =>
    ipcRenderer.invoke('malus:save-config', partial),
  sendChat: (payload: SendChatPayload) =>
    ipcRenderer.send('malus:send-chat', payload),
  abortChat: (requestId: string) =>
    ipcRenderer.send('malus:abort-chat', requestId),
  onChatEvent: (callback: (event: ChatStreamEvent) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: ChatStreamEvent
    ) => callback(payload);
    ipcRenderer.on('malus:chat-event', listener);
    return () => ipcRenderer.removeListener('malus:chat-event', listener);
  },
  listChats: () => ipcRenderer.invoke('malus:list-chats'),
  getChat: (id: string) => ipcRenderer.invoke('malus:get-chat', id),
  saveChat: (session: ChatSession) =>
    ipcRenderer.invoke('malus:save-chat', session),
  deleteChat: (id: string) => ipcRenderer.invoke('malus:delete-chat', id),
  summarizeChatTitle: (chatId: string, firstMessage: string) =>
    ipcRenderer.invoke('malus:summarize-chat-title', { chatId, firstMessage }),
  listMemories: () => ipcRenderer.invoke('malus:list-memories'),
  addMemory: (content: string) =>
    ipcRenderer.invoke('malus:add-memory', content),
  updateMemory: (id: string, content: string) =>
    ipcRenderer.invoke('malus:update-memory', { id, content }),
  deleteMemory: (id: string) => ipcRenderer.invoke('malus:delete-memory', id),
  captureScreen: () => ipcRenderer.invoke('malus:capture-screen'),
  startVoiceListen: () => ipcRenderer.invoke('malus:voice-listen-start'),
  stopVoiceListen: () => ipcRenderer.send('malus:voice-listen-stop'),
  transcribeWav: (wavBase64: string) =>
    ipcRenderer.invoke('malus:voice-transcribe-wav', wavBase64),
  listVoices: () => ipcRenderer.invoke('malus:voice-list-voices'),
  synthesizeSpeech: (text: string) =>
    ipcRenderer.invoke('malus:voice-synthesize', text),
  speakText: (text: string) => ipcRenderer.send('malus:voice-speak', text),
  stopSpeaking: () => ipcRenderer.send('malus:voice-stop-speak'),
  onSpeakStateChanged: (callback: (speaking: boolean) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      speaking: boolean
    ) => callback(speaking);
    ipcRenderer.on('malus:voice-speak-state', listener);
    return () => ipcRenderer.removeListener('malus:voice-speak-state', listener);
  },
};

contextBridge.exposeInMainWorld('malus', bridge);
