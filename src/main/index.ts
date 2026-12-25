import { app, BrowserWindow, ipcMain } from 'electron';
import {
  abortChatStream,
  generateChatTitle,
  runChatStream,
} from '../core/agent/agentService';
import { loadConfig, saveConfig } from '../core/config/configStore';
import { ensureOllamaRunning } from '../core/ollama/ollamaManager';
import {
  deleteChatSession,
  getChatById,
  listChats,
  saveChatSession,
  updateChatTitle,
} from '../core/storage/chatStore';
import {
  addMemory,
  deleteMemory,
  listMemories,
  updateMemory,
} from '../core/storage/memoryStore';
import { capturePrimaryScreenDataUrl } from '../core/vision/screenCapture';
import {
  listTtsVoices,
  shutdownVoiceWorkers,
  speakText,
  stopSpeaking,
  stopVoiceListen,
  synthesizeEdgeTts,
  transcribeWavBase64,
  warmupWhisperWorker,
} from '../core/voice/voiceService';
import type { ChatSession, MalusConfig } from '../shared/ai';
import {
  IPC_CHANNELS,
  type ModeChangePayload,
  type SendChatPayload,
  type WindowMode,
} from '../shared/ipc';
import {
  ISLAND_BOUNDS,
  clampWindowBoundsToWorkArea,
  createMalusWindow,
  getExpandedPlacementFromIsland,
} from './windows/islandWindow';

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
const isDev =
  process.argv.includes('--dev') || Boolean(process.env.VITE_DEV_SERVER_URL);

let malusWindow: BrowserWindow | null = null;
let currentMode: WindowMode = 'island';
let savedIslandPos: { x: number; y: number } | null = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function expandToWindow(): void {
  if (!malusWindow || malusWindow.isDestroyed() || currentMode === 'expanded') {
    if (malusWindow && !malusWindow.isDestroyed()) {
      malusWindow.show();
      malusWindow.focus();
    }
    return;
  }

  const currentBounds = malusWindow.getBounds();
  savedIslandPos = { x: currentBounds.x, y: currentBounds.y };

  const config = loadConfig();
  const { bounds: targetBounds, origin } = getExpandedPlacementFromIsland(
    currentBounds,
    { width: config.windowWidth, height: config.windowHeight }
  );
  currentMode = 'expanded';

  malusWindow.setAlwaysOnTop(true, 'floating');
  malusWindow.setSkipTaskbar(false);
  malusWindow.setBounds(targetBounds);
  malusWindow.show();
  malusWindow.moveTop();
  app.focus({ steal: true });
  malusWindow.focus();

  const payload: ModeChangePayload = { mode: 'expanded', origin };
  malusWindow.webContents.send(IPC_CHANNELS.MODE_CHANGED, payload);
}

function startCollapseToIsland(): void {
  if (!malusWindow || malusWindow.isDestroyed() || currentMode === 'island') {
    return;
  }
  currentMode = 'island';
  const payload: ModeChangePayload = { mode: 'island' };
  malusWindow.webContents.send(IPC_CHANNELS.MODE_CHANGED, payload);
}

function finishCollapseToIsland(): void {
  if (!malusWindow || malusWindow.isDestroyed()) return;

  const currentBounds = malusWindow.getBounds();
  const x =
    savedIslandPos?.x ??
    currentBounds.x +
      Math.round((currentBounds.width - ISLAND_BOUNDS.width) / 2);
  const y = savedIslandPos?.y ?? currentBounds.y;

  malusWindow.setBounds({
    x,
    y,
    width: ISLAND_BOUNDS.width,
    height: ISLAND_BOUNDS.height,
  });
  malusWindow.setSkipTaskbar(true);
  malusWindow.setAlwaysOnTop(true, 'floating');
}

function registerIpcHandlers(): void {
  ipcMain.on(IPC_CHANNELS.EXPAND_ISLAND, () => {
    expandToWindow();
  });

  ipcMain.on(IPC_CHANNELS.COLLAPSE_ISLAND, () => {
    startCollapseToIsland();
  });

  ipcMain.on(IPC_CHANNELS.COLLAPSE_COMPLETE, () => {
    if (currentMode === 'island') {
      finishCollapseToIsland();
    }
  });

  ipcMain.on(IPC_CHANNELS.QUIT_APP, () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.on(
    IPC_CHANNELS.MOVE_WINDOW,
    (_event, payload: { deltaX: number; deltaY: number }) => {
      if (!malusWindow || malusWindow.isDestroyed()) return;
      const [x, y] = malusWindow.getPosition();
      const dx = Math.round(payload.deltaX);
      const dy = Math.round(payload.deltaY);
      malusWindow.setPosition(x + dx, y + dy);
      if (currentMode === 'expanded' && savedIslandPos) {
        savedIslandPos = {
          x: savedIslandPos.x + dx,
          y: savedIslandPos.y + dy,
        };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_APP_INFO, () => ({
    name: 'Malus',
    version: app.getVersion(),
    platform: process.platform,
  }));

  ipcMain.handle(IPC_CHANNELS.GET_CONFIG, () => loadConfig());

  ipcMain.handle(
    IPC_CHANNELS.SAVE_CONFIG,
    (_event, partial: Partial<MalusConfig>) => {
      const updated = saveConfig(partial);
      if (
        currentMode === 'expanded' &&
        malusWindow &&
        !malusWindow.isDestroyed() &&
        (partial.windowWidth !== undefined || partial.windowHeight !== undefined)
      ) {
        const nextBounds = clampWindowBoundsToWorkArea(
          malusWindow.getBounds(),
          { width: updated.windowWidth, height: updated.windowHeight }
        );
        malusWindow.setBounds(nextBounds);
      }
      return updated;
    }
  );

  ipcMain.on(IPC_CHANNELS.SEND_CHAT, (_event, payload: SendChatPayload) => {
    void runChatStream(payload, (streamEvent) => {
      if (malusWindow && !malusWindow.isDestroyed()) {
        malusWindow.webContents.send(IPC_CHANNELS.CHAT_EVENT, streamEvent);
      }
    });
  });

  ipcMain.on(IPC_CHANNELS.ABORT_CHAT, (_event, requestId: string) => {
    abortChatStream(requestId);
  });

  ipcMain.handle(IPC_CHANNELS.LIST_CHATS, () => listChats());

  ipcMain.handle(IPC_CHANNELS.GET_CHAT, (_event, id: string) =>
    getChatById(id)
  );

  ipcMain.handle(IPC_CHANNELS.SAVE_CHAT, (_event, session: ChatSession) =>
    saveChatSession(session)
  );

  ipcMain.handle(IPC_CHANNELS.DELETE_CHAT, (_event, id: string) =>
    deleteChatSession(id)
  );

  ipcMain.handle(
    IPC_CHANNELS.SUMMARIZE_CHAT_TITLE,
    async (_event, payload: { chatId: string; firstMessage: string }) => {
      const title = await generateChatTitle(payload.firstMessage);
      const summaries = updateChatTitle(payload.chatId, title);
      return { title, summaries };
    }
  );

  ipcMain.handle(IPC_CHANNELS.LIST_MEMORIES, () => listMemories());

  ipcMain.handle(IPC_CHANNELS.ADD_MEMORY, (_event, content: string) =>
    addMemory(content)
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_MEMORY,
    (_event, payload: { id: string; content: string }) =>
      updateMemory(payload.id, payload.content)
  );

  ipcMain.handle(IPC_CHANNELS.DELETE_MEMORY, (_event, id: string) =>
    deleteMemory(id)
  );

  ipcMain.handle(IPC_CHANNELS.CAPTURE_SCREEN, () =>
    capturePrimaryScreenDataUrl()
  );

  ipcMain.handle(IPC_CHANNELS.VOICE_LISTEN_START, () =>
    Promise.resolve({ ok: false, error: 'Use transcribeWav' })
  );

  ipcMain.on(IPC_CHANNELS.VOICE_LISTEN_STOP, () => {
    stopVoiceListen();
  });

  ipcMain.handle(
    IPC_CHANNELS.VOICE_TRANSCRIBE_WAV,
    (_event, wavBase64: string) => transcribeWavBase64(wavBase64)
  );

  ipcMain.handle(IPC_CHANNELS.VOICE_LIST_VOICES, () => listTtsVoices());

  ipcMain.handle(IPC_CHANNELS.VOICE_SYNTHESIZE, (_event, text: string) => {
    const cfg = loadConfig();
    return synthesizeEdgeTts(text, {
      voiceName: cfg.voiceSpeakerName,
      rate: cfg.voiceRate,
    });
  });

  ipcMain.on(IPC_CHANNELS.VOICE_SPEAK, (_event, text: string) => {
    const cfg = loadConfig();
    speakText(
      text,
      { voiceName: cfg.voiceSpeakerName, rate: cfg.voiceRate },
      (speaking) => {
        if (malusWindow && !malusWindow.isDestroyed()) {
          malusWindow.webContents.send(IPC_CHANNELS.VOICE_SPEAK_STATE, speaking);
        }
      }
    );
  });

  ipcMain.on(IPC_CHANNELS.VOICE_STOP_SPEAK, () => {
    stopSpeaking((speaking) => {
      if (malusWindow && !malusWindow.isDestroyed()) {
        malusWindow.webContents.send(IPC_CHANNELS.VOICE_SPEAK_STATE, speaking);
      }
    });
  });
}

app.on('second-instance', () => {
  expandToWindow();
});

app.whenReady().then(() => {
  registerIpcHandlers();
  malusWindow = createMalusWindow(isDev, DEV_SERVER_URL);
  const cfg = loadConfig();
  if (cfg.activeProvider === 'ollama') {
    void ensureOllamaRunning(cfg.ollamaUrl).catch(() => {});
  }
  if (cfg.voiceSttProvider === 'local') {
    warmupWhisperWorker();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  shutdownVoiceWorkers();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
