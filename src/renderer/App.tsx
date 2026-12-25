import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import type {
  ChatMessage,
  ChatSession,
  ChatSessionSummary,
  MalusConfig,
} from '../shared/ai';
import type { WindowMode } from '../shared/ipc';
import { ChatDrawer } from './components/ChatDrawer';
import { ChatView } from './components/ChatView';
import { SettingsPanel } from './components/SettingsPanel';

const COLLAPSE_DURATION_MS = 380;

const DEFAULT_CONFIG: MalusConfig = {
  activeProvider: 'ollama',
  activeModel: '',
  ollamaUrl: 'http://localhost:11434',
  groqApiKey: '',
  geminiApiKey: '',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  systemPrompt:
    'You are Malus, a capable, concise, and helpful personal AI assistant.',
  windowWidth: 540,
  windowHeight: 720,
  glassBlur: 28,
  glassOpacity: 0.72,
  theme: 'aurora',
  voiceMicDeviceId: '',
  voiceSpeakerName: '',
  voiceRate: 1,
  voiceSttProvider: 'groq',
};

function createChatId(): string {
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function buildTitle(msgs: ChatMessage[]): string {
  const firstUser = msgs.find((m) => m.role === 'user');
  if (!firstUser) return 'New Chat';
  const clean = firstUser.content.trim().replace(/\s+/g, ' ');
  return clean.length > 38 ? `${clean.slice(0, 38)}…` : clean;
}

export function App() {
  const [mode, setMode] = useState<WindowMode>('island');
  const [config, setConfig] = useState<MalusConfig>(DEFAULT_CONFIG);
  const [previewAppearance, setPreviewAppearance] = useState<
    Partial<Pick<MalusConfig, 'theme' | 'glassBlur' | 'glassOpacity'>>
  >({});

  const [chatSummaries, setChatSummaries] = useState<ChatSessionSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string>(() => createChatId());
  const [chatCreatedAt, setChatCreatedAt] = useState<number>(() => Date.now());
  const [isIncognito, setIsIncognito] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const activeChatTitleRef = useRef<string | null>(null);
  const titledChatIdsRef = useRef<Set<string>>(new Set());
  const chatMetaRef = useRef({
    id: activeChatId,
    createdAt: chatCreatedAt,
    isIncognito: false,
  });

  useEffect(() => {
    chatMetaRef.current = {
      id: activeChatId,
      createdAt: chatCreatedAt,
      isIncognito,
    };
  }, [activeChatId, chatCreatedAt, isIncognito]);

  const persistMessages = useCallback((nextMessages: ChatMessage[]) => {
    const meta = chatMetaRef.current;
    if (meta.isIncognito) return;
    const cleanMessages = nextMessages.filter(
      (m) => m.content.trim().length > 0
    );
    if (cleanMessages.length === 0) return;

    const session: ChatSession = {
      id: meta.id,
      title: activeChatTitleRef.current ?? buildTitle(cleanMessages),
      messages: cleanMessages,
      createdAt: meta.createdAt,
      updatedAt: Date.now(),
    };
    window.malus
      ?.saveChat?.(session)
      .then(setChatSummaries)
      .catch(() => {});
  }, []);

  const dragState = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  const lastTapRef = useRef<number>(0);
  const collapseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    window.malus
      ?.getConfig?.()
      .then((loaded) => setConfig(loaded))
      .catch(() => {});

    window.malus
      ?.listChats?.()
      .then(setChatSummaries)
      .catch(() => {});

    const unsubMode = window.malus?.onModeChanged?.(
      ({ mode: nextMode, origin }) => {
        if (collapseTimerRef.current !== null) {
          window.clearTimeout(collapseTimerRef.current);
          collapseTimerRef.current = null;
        }

        const shell = shellRef.current;

        if (nextMode === 'expanded') {
          if (shell && origin) {
            shell.classList.add('no-transition');
            shell.style.setProperty('--pill-left', `${origin.left}px`);
            shell.style.setProperty('--pill-top', `${origin.top}px`);
            void shell.offsetWidth;
            shell.classList.remove('no-transition');
          }
          requestAnimationFrame(() => {
            setMode('expanded');
          });
        } else {
          setMode('island');
          collapseTimerRef.current = window.setTimeout(() => {
            if (shell) {
              shell.classList.add('no-transition');
              shell.style.setProperty('--pill-left', '22px');
              shell.style.setProperty('--pill-top', '10px');
              void shell.offsetWidth;
              shell.classList.remove('no-transition');
            }
            window.malus.notifyCollapseComplete();
            collapseTimerRef.current = null;
          }, COLLAPSE_DURATION_MS);
        }
      }
    );

    const unsubChat = window.malus?.onChatEvent?.((event) => {
      if (event.requestId !== activeRequestIdRef.current) return;

      if (event.type === 'chunk' && event.delta) {
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === 'assistant') {
            next[next.length - 1] = {
              ...last,
              content: last.content + event.delta,
            };
          }
          return next;
        });
      } else if (event.type === 'done') {
        activeRequestIdRef.current = null;
        setIsStreaming(false);
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          const cleaned =
            last && last.role === 'assistant' && !last.content.trim()
              ? prev.slice(0, -1)
              : prev;
          persistMessages(cleaned);
          return cleaned;
        });
      } else if (event.type === 'error') {
        activeRequestIdRef.current = null;
        setIsStreaming(false);
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          const cleaned =
            last && last.role === 'assistant' && !last.content.trim()
              ? prev.slice(0, -1)
              : prev;
          persistMessages(cleaned);
          return cleaned;
        });
        setChatError(event.error ?? 'Unknown error occurred.');
      }
    });

    return () => {
      unsubMode?.();
      unsubChat?.();
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
      }
    };
  }, [persistMessages]);

  const handleSaveSettings = async (partial: Partial<MalusConfig>) => {
    const updated = await window.malus.saveConfig(partial);
    setConfig(updated);
    setPreviewAppearance({});
  };

  const handleNewChat = (incognitoMode = false) => {
    if (activeRequestIdRef.current) {
      window.malus.abortChat(activeRequestIdRef.current);
      activeRequestIdRef.current = null;
    }
    setIsStreaming(false);
    setChatError(null);
    activeChatTitleRef.current = null;
    setMessages([]);
    setActiveChatId(createChatId());
    setChatCreatedAt(Date.now());
    setIsIncognito(incognitoMode);
  };

  const handleSelectChat = async (id: string) => {
    if (activeRequestIdRef.current) {
      window.malus.abortChat(activeRequestIdRef.current);
      activeRequestIdRef.current = null;
    }
    setIsStreaming(false);
    setChatError(null);
    const loaded = await window.malus.getChat(id);
    if (loaded) {
      activeChatTitleRef.current = loaded.title;
      titledChatIdsRef.current.add(loaded.id);
      setActiveChatId(loaded.id);
      setChatCreatedAt(loaded.createdAt);
      setIsIncognito(false);
      setMessages(loaded.messages);
    }
  };

  const handleDeleteChat = async (id: string) => {
    const updated = await window.malus.deleteChat(id);
    setChatSummaries(updated);
    if (!isIncognito && activeChatId === id) {
      handleNewChat(false);
    }
  };

  const activeTheme = previewAppearance.theme ?? config.theme ?? 'aurora';
  const activeBlur =
    previewAppearance.glassBlur ??
    (Number.isFinite(config.glassBlur) ? config.glassBlur : 28);
  const activeOpacity =
    previewAppearance.glassOpacity ??
    (Number.isFinite(config.glassOpacity) ? config.glassOpacity : 0.72);

  const handleSend = (
    text: string,
    options?: { forceWebSearch?: boolean; images?: string[] }
  ) => {
    setChatError(null);
    const userMsg: ChatMessage = {
      id: `${Date.now()}-u`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
      ...(options?.images ? { images: options.images } : {}),
    };
    const assistantMsg: ChatMessage = {
      id: `${Date.now()}-a`,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
    };

    const history = [...messages, userMsg];
    setMessages([...history, assistantMsg]);
    persistMessages(history);

    if (!isIncognito) {
      const targetChatId = chatMetaRef.current.id;
      if (!titledChatIdsRef.current.has(targetChatId)) {
        titledChatIdsRef.current.add(targetChatId);
        window.malus
          ?.summarizeChatTitle?.(targetChatId, text)
          .then((res) => {
            if (!res) return;
            if (chatMetaRef.current.id === targetChatId) {
              activeChatTitleRef.current = res.title;
            }
            setChatSummaries(res.summaries);
          })
          .catch(() => {});
      }
    }

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeRequestIdRef.current = requestId;
    setIsStreaming(true);

    window.malus.sendChat({
      requestId,
      messages: history,
      incognito: isIncognito,
      forceWebSearch: options?.forceWebSearch,
    });
  };

  const handleStop = () => {
    if (activeRequestIdRef.current) {
      window.malus.abortChat(activeRequestIdRef.current);
      activeRequestIdRef.current = null;
    }
    setIsStreaming(false);
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      const cleaned =
        last && last.role === 'assistant' && !last.content.trim()
          ? prev.slice(0, -1)
          : prev;
      persistMessages(cleaned);
      return cleaned;
    });
  };

  const isInteractiveTarget = (target: EventTarget | null): boolean =>
    Boolean(
      (target as HTMLElement | null)?.closest(
        'button, select, input, textarea'
      )
    );

  const startDrag = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || isInteractiveTarget(e.target)) return;
    dragState.current = {
      active: true,
      lastX: e.screenX,
      lastY: e.screenY,
      moved: false,
    };
  };

  const moveDrag = (e: PointerEvent<HTMLElement>) => {
    if (!dragState.current.active) return;
    const dx = e.screenX - dragState.current.lastX;
    const dy = e.screenY - dragState.current.lastY;
    if (!dragState.current.moved && Math.abs(dx) + Math.abs(dy) < 6) {
      return;
    }
    if (!dragState.current.moved) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    dragState.current.moved = true;
    dragState.current.lastX = e.screenX;
    dragState.current.lastY = e.screenY;
    window.malus.moveWindow(dx, dy);
  };

  const endDrag = (e: PointerEvent<HTMLElement>, allowDoubleTap: boolean) => {
    const wasMoved = dragState.current.moved;
    dragState.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isInteractiveTarget(e.target)) return;
    if (allowDoubleTap && !wasMoved && e.button === 0) {
      const now = Date.now();
      if (now - lastTapRef.current <= 450) {
        lastTapRef.current = 0;
        if (mode === 'expanded') {
          window.malus.collapseIsland();
        } else {
          window.malus.expandIsland();
        }
      } else {
        lastTapRef.current = now;
      }
    }
  };

  return (
    <div
      className="stage"
      data-theme={activeTheme}
      style={
        {
          '--glass-blur': `${activeBlur}px`,
          '--glass-opacity': String(activeOpacity),
        } as CSSProperties
      }
    >
      <div
        ref={shellRef}
        className={`malus-shell ${mode === 'expanded' ? 'is-expanded' : ''}`}
      >
        <div className="liquid-aura" aria-hidden="true">
          <div className="aura-orb aura-orb-1" />
          <div className="aura-orb aura-orb-2" />
        </div>

        <div
          className="island-dot-layer"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={(e) => endDrag(e, true)}
        >
          {isStreaming ? (
            <div className="island-thinking" aria-label="Malus is replying">
              <span className="thinking-orb" />
              <span className="thinking-orb" />
              <span className="thinking-orb" />
            </div>
          ) : (
            <span className="island-dot" />
          )}
        </div>

        <div className="malus-window-layer">
          <header
            className="main-header"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={(e) => endDrag(e, true)}
          >
            <div className="brand">
              <span className="island-dot" />
              <span className="brand-name">Malus</span>
              {isIncognito && (
                <button
                  type="button"
                  className="incognito-badge"
                  onClick={() => handleNewChat(false)}
                  title="Click to exit Incognito"
                >
                  Incognito ×
                </button>
              )}
            </div>

            <div className="header-actions">
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setShowDrawer(true)}
                title="Chats, New Chat & Incognito"
                aria-label="Chats"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </button>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setShowSettings(true)}
                title="Settings"
                aria-label="Settings"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => window.malus.collapseIsland()}
                title="Minimize to Island"
                aria-label="Minimize to Island"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                >
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </button>
              <button
                type="button"
                className="btn btn-icon btn-danger"
                onClick={() => window.malus.quitApp()}
                title="Quit Malus"
                aria-label="Quit Malus"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                >
                  <line x1="6" y1="6" x2="18" y2="18" />
                  <line x1="18" y1="6" x2="6" y2="18" />
                </svg>
              </button>
            </div>
          </header>

          <ChatView
            messages={messages}
            isStreaming={isStreaming}
            isIncognito={isIncognito}
            micDeviceId={config.voiceMicDeviceId ?? ''}
            isCloudStt={
              config.voiceSttProvider !== 'local' &&
              Boolean(config.groqApiKey?.trim())
            }
            error={chatError}
            onSend={handleSend}
            onStop={handleStop}
            onClear={() => {
              if (!isIncognito) {
                void handleDeleteChat(activeChatId);
              } else {
                setMessages([]);
                setChatError(null);
              }
            }}
            onDragStart={startDrag}
            onDragMove={moveDrag}
            onDragEnd={(e) => endDrag(e, false)}
          />

          {showDrawer && (
            <ChatDrawer
              chats={chatSummaries}
              activeChatId={activeChatId}
              isIncognito={isIncognito}
              onSelectChat={(id) => void handleSelectChat(id)}
              onDeleteChat={(id) => void handleDeleteChat(id)}
              onNewChat={() => handleNewChat(false)}
              onNewIncognito={() => handleNewChat(!isIncognito)}
              onClose={() => setShowDrawer(false)}
              onDragStart={startDrag}
              onDragMove={moveDrag}
              onDragEnd={(e) => endDrag(e, false)}
            />
          )}

          {showSettings && (
            <SettingsPanel
              config={config}
              onPreview={(partial) =>
                setPreviewAppearance((prev) => ({ ...prev, ...partial }))
              }
              onSave={handleSaveSettings}
              onClose={() => {
                setPreviewAppearance({});
                setShowSettings(false);
              }}
              onDragStart={startDrag}
              onDragMove={moveDrag}
              onDragEnd={(e) => endDrag(e, false)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
