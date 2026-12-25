import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { ChatMessage } from '../../shared/ai';
import {
  speakWithNeuralVoice,
  stopAudioPlayback,
} from '../utils/audioPlayer';
import {
  startMicRecording,
  type ActiveRecording,
} from '../utils/audioRecorder';
import { renderMarkdown } from '../utils/renderMarkdown';
import { ImageViewerModal } from './ImageViewerModal';

interface ChatViewProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  isIncognito: boolean;
  micDeviceId: string;
  isCloudStt: boolean;
  error: string | null;
  onSend: (
    text: string,
    options: { forceWebSearch: boolean; images?: string[] }
  ) => void;
  onStop: () => void;
  onClear: () => void;
  onDragStart: (e: PointerEvent<HTMLElement>) => void;
  onDragMove: (e: PointerEvent<HTMLElement>) => void;
  onDragEnd: (e: PointerEvent<HTMLElement>) => void;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function ChatView({
  messages,
  isStreaming,
  isIncognito,
  micDeviceId,
  isCloudStt,
  error,
  onSend,
  onStop,
  onClear,
  onDragStart,
  onDragMove,
  onDragEnd,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [webSearchOn, setWebSearchOn] = useState(false);
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const activeRecordingRef = useRef<ActiveRecording | null>(null);
  const liveTimerRef = useRef<number | null>(null);
  const liveBusyRef = useRef(false);
  const isListeningRef = useRef(false);
  const voiceSessionRef = useRef(0);
  const speakNextReplyRef = useRef(false);
  const wasStreamingRef = useRef(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  useEffect(() => {
    const unsub = window.malus?.onSpeakStateChanged?.((speaking) => {
      setIsSpeaking(speaking);
      if (!speaking) {
        setSpeakingMsgId(null);
      }
    });
    return () => unsub?.();
  }, []);

  useEffect(() => {
    if (wasStreamingRef.current && !isStreaming && speakNextReplyRef.current) {
      speakNextReplyRef.current = false;
      const last = messages[messages.length - 1];
      if (last && last.role === 'assistant' && last.content.trim()) {
        setSpeakingMsgId(last.id);
        void speakWithNeuralVoice(last.content, (speaking) => {
          setIsSpeaking(speaking);
          if (!speaking) setSpeakingMsgId(null);
        });
      }
    }
    wasStreamingRef.current = isStreaming;
  }, [isStreaming, messages]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 48;
  };

  useEffect(() => {
    if (messages.length === 0 || !shouldAutoScrollRef.current) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isStreaming]);

  const handleCopy = async (id: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1400);
    } catch {
      // ignore clipboard failures
    }
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) =>
      f.type.startsWith('image/')
    );
    e.target.value = '';
    if (files.length === 0) return;
    const urls = await Promise.all(files.map(fileToDataUrl));
    setPendingImages((prev) => [...prev, ...urls].slice(0, 4));
  };

  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles = items
      .filter((item) => item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (imageFiles.length === 0) return;
    e.preventDefault();
    const urls = await Promise.all(imageFiles.map(fileToDataUrl));
    setPendingImages((prev) => [...prev, ...urls].slice(0, 4));
  };

  const handleCaptureScreen = async () => {
    const dataUrl = await window.malus?.captureScreen?.();
    if (dataUrl) {
      setPendingImages((prev) => [...prev, dataUrl].slice(0, 4));
    }
  };

  const stopLivePolling = () => {
    if (liveTimerRef.current !== null) {
      window.clearInterval(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    liveBusyRef.current = false;
  };

  useEffect(() => {
    return () => {
      stopLivePolling();
      activeRecordingRef.current?.cancel();
    };
  }, []);

  const handleToggleListen = async () => {
    setVoiceError(null);
    if (isListening && activeRecordingRef.current) {
      const sessionId = voiceSessionRef.current;
      isListeningRef.current = false;
      stopLivePolling();
      const rec = activeRecordingRef.current;
      activeRecordingRef.current = null;
      setIsListening(false);
      try {
        const wavBase64 = await rec.stop();
        if (voiceSessionRef.current !== sessionId) return;
        if (!wavBase64) {
          setVoiceError(
            'No audio captured from mic. Check your microphone in Settings → Voice.'
          );
          return;
        }
        const res = await window.malus?.transcribeWav?.(wavBase64);
        if (voiceSessionRef.current !== sessionId) return;
        if (res && !res.ok && res.error) {
          setVoiceError(res.error);
          return;
        }
        const rawText = res?.ok && res.text ? res.text.trim() : input.trim();
        const finalText = rawText.replace(/[.\s,!?…-]+/g, '') ? rawText : '';
        if (finalText) {
          shouldAutoScrollRef.current = true;
          speakNextReplyRef.current = true;
          setInput('');
          onSend(finalText, { forceWebSearch: webSearchOn });
        } else {
          setVoiceError('No speech detected. Try speaking closer to the mic.');
        }
      } catch (err) {
        if (voiceSessionRef.current === sessionId) {
          setVoiceError(err instanceof Error ? err.message : String(err));
        }
      }
      return;
    }
    if (isStreaming) return;
    const sessionId = ++voiceSessionRef.current;
    try {
      const rec = await startMicRecording(micDeviceId || undefined);
      if (voiceSessionRef.current !== sessionId) {
        rec.cancel();
        return;
      }
      activeRecordingRef.current = rec;
      isListeningRef.current = true;
      setIsListening(true);

      // Only run live polling in Local Whisper mode so we don't burn cloud STT daily limits.
      if (!isCloudStt) {
        liveTimerRef.current = window.setInterval(async () => {
          if (
            !isListeningRef.current ||
            liveBusyRef.current ||
            voiceSessionRef.current !== sessionId
          ) {
            return;
          }
          const snap = rec.snapshot();
          if (!snap) return;
          liveBusyRef.current = true;
          try {
            const res = await window.malus?.transcribeWav?.(snap);
            if (
              !isListeningRef.current ||
              voiceSessionRef.current !== sessionId ||
              !res
            ) {
              return;
            }
            if (!res.ok && res.error) {
              setVoiceError(res.error);
              return;
            }
            if (res.ok && res.text) {
              setInput(res.text);
            }
          } finally {
            liveBusyRef.current = false;
          }
        }, 2400);
      }
    } catch (err) {
      isListeningRef.current = false;
      setIsListening(false);
      setVoiceError(
        err instanceof Error
          ? err.message
          : 'Could not access microphone. Check Settings → Voice.'
      );
    }
  };

  const handleToggleSpeak = (id: string, text: string) => {
    if (isSpeaking && speakingMsgId === id) {
      stopAudioPlayback();
      setIsSpeaking(false);
      setSpeakingMsgId(null);
    } else {
      setSpeakingMsgId(id);
      void speakWithNeuralVoice(text, (speaking) => {
        setIsSpeaking(speaking);
        if (!speaking) setSpeakingMsgId(null);
      });
    }
  };

  const submit = () => {
    const trimmed = input.trim();
    if ((!trimmed && pendingImages.length === 0) || isStreaming) return;
    shouldAutoScrollRef.current = true;
    const textToSend = trimmed || 'Describe what is in this image.';
    const imgs = pendingImages.length > 0 ? [...pendingImages] : undefined;
    setInput('');
    setPendingImages([]);
    onSend(textToSend, { forceWebSearch: webSearchOn, images: imgs });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="chat-container">
      <div className="chat-messages" ref={listRef} onScroll={handleScroll}>
        {messages.length === 0 ? (
          <div className="chat-empty">
            <div className="island-dot chat-empty-dot" />
            <h2>{isIncognito ? 'Incognito Chat' : 'Ask Malus anything'}</h2>
            <p>
              {isIncognito
                ? 'Temporary chat · not saved to history or memory'
                : 'Your personal AI assistant'}
            </p>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isLast = idx === messages.length - 1;
            if (
              !msg.content &&
              (!msg.images || msg.images.length === 0) &&
              !(isLast && isStreaming)
            ) {
              return null;
            }
            return (
              <div
                key={msg.id}
                className={`msg-row ${msg.role === 'user' ? 'msg-user' : 'msg-assistant'}`}
              >
                <div className="msg-wrap">
                  <div className="msg-bubble">
                    {msg.images && msg.images.length > 0 && (
                      <div className="msg-images">
                        {msg.images.map((src, imgIdx) => (
                          <img
                            key={imgIdx}
                            src={src}
                            alt="Attached"
                            className="msg-image"
                            onClick={() => setViewerImage(src)}
                            title="Click to enlarge"
                          />
                        ))}
                      </div>
                    )}

                    {msg.content ? (
                      msg.role === 'assistant' ? (
                        renderMarkdown(msg.content)
                      ) : (
                        <div className="msg-content">{msg.content}</div>
                      )
                    ) : (
                      <div className="thinking-shimmer" aria-label="Thinking">
                        <span className="thinking-orb" />
                        <span className="thinking-orb" />
                        <span className="thinking-orb" />
                      </div>
                    )}
                  </div>

                  {msg.content && (
                    <div className="msg-actions-row">
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          className={`msg-action-btn ${isSpeaking && speakingMsgId === msg.id ? 'is-speaking' : ''}`}
                          onClick={() => handleToggleSpeak(msg.id, msg.content)}
                          title={
                            isSpeaking && speakingMsgId === msg.id
                              ? 'Stop speaking'
                              : 'Read aloud'
                          }
                          aria-label={
                            isSpeaking && speakingMsgId === msg.id
                              ? 'Stop speaking'
                              : 'Read aloud'
                          }
                        >
                          {isSpeaking && speakingMsgId === msg.id ? (
                            <svg
                              width="11"
                              height="11"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                            >
                              <rect x="6" y="6" width="12" height="12" rx="2.5" />
                            </svg>
                          ) : (
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                            </svg>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`msg-action-btn ${copiedId === msg.id ? 'is-copied' : ''}`}
                        onClick={() => handleCopy(msg.id, msg.content)}
                        title={copiedId === msg.id ? 'Copied!' : 'Copy message'}
                        aria-label="Copy message"
                      >
                        {copiedId === msg.id ? (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        ) : (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {(error || voiceError) && (
        <div className="chat-error">{voiceError ?? error}</div>
      )}

      {isSpeaking && (
        <button
          type="button"
          className="live-speak-pill"
          onClick={() => {
            stopAudioPlayback();
            setIsSpeaking(false);
            setSpeakingMsgId(null);
          }}
          title="Stop speaking"
        >
          <span className="live-speak-dot" />
          <span>Speaking… Click to stop</span>
        </button>
      )}

      {isListening && (
        <div className="live-voice-pill">
          <span className="live-voice-dot" />
          <span className="live-voice-text">
            {input.trim()
              ? input
              : isCloudStt
                ? 'Listening… click Mic again to send'
                : 'Listening… speak now'}
          </span>
        </div>
      )}

      {pendingImages.length > 0 && (
        <div className="pending-images-bar">
          {pendingImages.map((src, idx) => (
            <div key={idx} className="pending-image-chip">
              <img
                src={src}
                alt="Preview"
                onClick={() => setViewerImage(src)}
                title="Click to enlarge"
              />
              <button
                type="button"
                className="pending-image-remove"
                onClick={() =>
                  setPendingImages((prev) => prev.filter((_, i) => i !== idx))
                }
                aria-label="Remove image"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {viewerImage && (
        <ImageViewerModal
          src={viewerImage}
          onClose={() => setViewerImage(null)}
          onDragStart={onDragStart}
          onDragMove={onDragMove}
          onDragEnd={onDragEnd}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => void handleFilesSelected(e)}
      />

      <div className="chat-input-bar">
        <textarea
          className="chat-textarea"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => void handlePaste(e)}
          onKeyDown={handleKeyDown}
          placeholder={
            isListening
              ? 'Listening...'
              : webSearchOn
                ? 'Search the web with Malus...'
                : 'Message Malus...'
          }
        />
        <button
          type="button"
          className={`btn btn-icon ${isListening ? 'btn-mic-active' : ''}`}
          onClick={() => void handleToggleListen()}
          disabled={isStreaming}
          title={isListening ? 'Stop listening' : 'Speak to Malus'}
          aria-label="Voice input"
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
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={() => fileInputRef.current?.click()}
          title="Attach image (or Ctrl+V to paste)"
          aria-label="Attach image"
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
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
          </svg>
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={() => void handleCaptureScreen()}
          title="Capture screen"
          aria-label="Capture screen"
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
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
        </button>
        <button
          type="button"
          className={`btn btn-icon ${webSearchOn ? 'btn-web-active' : ''}`}
          onClick={() => setWebSearchOn((prev) => !prev)}
          title={webSearchOn ? 'Web Search: ON' : 'Web Search: OFF'}
          aria-label="Toggle Web Search"
          aria-pressed={webSearchOn}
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
            <circle cx="12" cy="12" r="10" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
          </svg>
        </button>
        {messages.length > 0 && !isStreaming && (
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClear}
            title="Clear chat"
            aria-label="Clear chat"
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
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
            </svg>
          </button>
        )}
        {isStreaming ? (
          <button
            type="button"
            className="btn btn-icon btn-danger"
            onClick={onStop}
            title="Stop"
            aria-label="Stop"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2.5" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-icon btn-primary"
            onClick={submit}
            disabled={!input.trim() && pendingImages.length === 0}
            title="Send"
            aria-label="Send"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="12" y1="19" x2="12" y2="5" />
              <polyline points="5 12 12 5 19 12" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
