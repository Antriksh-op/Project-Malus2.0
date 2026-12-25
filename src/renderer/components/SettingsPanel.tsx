import { useEffect, useState, type FormEvent, type PointerEvent } from 'react';
import type { MalusConfig, MemoryItem, ProviderId, ThemeId } from '../../shared/ai';
import { speakWithNeuralVoice } from '../utils/audioPlayer';
import { GlassSelect } from './GlassSelect';

interface SettingsPanelProps {
  config: MalusConfig;
  onPreview: (partial: Partial<MalusConfig>) => void;
  onSave: (partial: Partial<MalusConfig>) => Promise<void>;
  onClose: () => void;
  onDragStart: (e: PointerEvent<HTMLElement>) => void;
  onDragMove: (e: PointerEvent<HTMLElement>) => void;
  onDragEnd: (e: PointerEvent<HTMLElement>) => void;
}

const SIZE_PRESETS = [
  { label: 'Compact', width: 440, height: 640 },
  { label: 'Tall (Default)', width: 540, height: 720 },
  { label: 'Wide', width: 820, height: 660 },
];

const THEMES: Array<{ id: ThemeId; label: string; color: string }> = [
  { id: 'aurora', label: 'Aurora', color: 'linear-gradient(135deg, #38bdf8, #a78bfa)' },
  { id: 'obsidian', label: 'Obsidian', color: 'linear-gradient(135deg, #e2e8f0, #64748b)' },
  { id: 'midnight', label: 'Midnight', color: 'linear-gradient(135deg, #60a5fa, #2563eb)' },
  { id: 'emerald', label: 'Emerald', color: 'linear-gradient(135deg, #34d399, #0d9488)' },
  { id: 'crimson', label: 'Crimson', color: 'linear-gradient(135deg, #fb7185, #e11d48)' },
];

export function SettingsPanel({
  config,
  onPreview,
  onSave,
  onClose,
  onDragStart,
  onDragMove,
  onDragEnd,
}: SettingsPanelProps) {
  const [tab, setTab] = useState<
    'appearance' | 'voice' | 'keys' | 'memories'
  >('appearance');
  const [activeProvider, setActiveProvider] = useState<ProviderId>(
    config.activeProvider ?? 'ollama'
  );
  const [voiceSttProvider, setVoiceSttProvider] = useState<'groq' | 'local'>(
    config.voiceSttProvider ?? 'groq'
  );
  const [groqApiKey, setGroqApiKey] = useState(config.groqApiKey ?? '');
  const [geminiApiKey, setGeminiApiKey] = useState(config.geminiApiKey ?? '');
  const [openaiApiKey, setOpenaiApiKey] = useState(config.openaiApiKey ?? '');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(
    config.openaiBaseUrl ?? 'https://api.openai.com/v1'
  );
  const [theme, setTheme] = useState<ThemeId>(config.theme ?? 'aurora');
  const [glassBlur, setGlassBlur] = useState(
    Number.isFinite(config.glassBlur) ? config.glassBlur : 28
  );
  const [glassOpacity, setGlassOpacity] = useState(
    Number.isFinite(config.glassOpacity) ? config.glassOpacity : 0.72
  );
  const [windowWidth, setWindowWidth] = useState(config.windowWidth ?? 540);
  const [windowHeight, setWindowHeight] = useState(config.windowHeight ?? 720);
  const [systemPrompt, setSystemPrompt] = useState(config.systemPrompt ?? '');
  const [voiceMicDeviceId, setVoiceMicDeviceId] = useState(
    config.voiceMicDeviceId ?? ''
  );
  const [voiceSpeakerName, setVoiceSpeakerName] = useState(
    config.voiceSpeakerName ?? ''
  );
  const [voiceRate, setVoiceRate] = useState(
    Number.isFinite(config.voiceRate) ? config.voiceRate : 1
  );
  const [microphones, setMicrophones] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [voiceTestStatus, setVoiceTestStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [newMemory, setNewMemory] = useState('');

  useEffect(() => {
    window.malus
      ?.listMemories?.()
      .then(setMemories)
      .catch(() => {});

    window.malus
      ?.listVoices?.()
      .then(setVoices)
      .catch(() => {});

    navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((devices) => {
        const mics = devices
          .filter((d) => d.kind === 'audioinput')
          .map((d, idx) => ({
            id: d.deviceId,
            label: d.label || `Microphone ${idx + 1}`,
          }));
        setMicrophones(mics);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        activeProvider,
        voiceSttProvider,
        groqApiKey: groqApiKey.trim(),
        geminiApiKey: geminiApiKey.trim(),
        openaiApiKey: openaiApiKey.trim(),
        openaiBaseUrl: openaiBaseUrl.trim() || 'https://api.openai.com/v1',
        theme,
        glassBlur,
        glassOpacity,
        windowWidth: Number(windowWidth) || 540,
        windowHeight: Number(windowHeight) || 720,
        systemPrompt: systemPrompt.trim(),
        voiceMicDeviceId,
        voiceSpeakerName,
        voiceRate,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleAddMemory = async () => {
    const trimmed = newMemory.trim();
    if (!trimmed) return;
    setNewMemory('');
    const updated = await window.malus.addMemory(trimmed);
    setMemories(updated);
  };

  const handleUpdateMemory = async (id: string, content: string) => {
    const updated = await window.malus.updateMemory(id, content);
    setMemories(updated);
  };

  const handleDeleteMemory = async (id: string) => {
    const updated = await window.malus.deleteMemory(id);
    setMemories(updated);
  };

  return (
    <div
      className="settings-overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onDragStart(e);
      }}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
    >
      <form className="settings-card" onSubmit={handleSubmit}>
        <div
          className="settings-header"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
        >
          <div className="settings-tabs">
            <button
              type="button"
              className={`btn btn-sm ${tab === 'appearance' ? 'btn-primary' : ''}`}
              onClick={() => setTab('appearance')}
            >
              Appearance
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'voice' ? 'btn-primary' : ''}`}
              onClick={() => setTab('voice')}
            >
              Voice
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'keys' ? 'btn-primary' : ''}`}
              onClick={() => setTab('keys')}
            >
              API Keys
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'memories' ? 'btn-primary' : ''}`}
              onClick={() => setTab('memories')}
            >
              Memories
            </button>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            title="Close"
            aria-label="Close"
          >
            <svg
              width="14"
              height="14"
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

        <div className="settings-body">
          {tab === 'appearance' ? (
            <>
              <div className="field">
                <span>Theme</span>
                <div className="theme-row">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`theme-chip ${theme === t.id ? 'is-active' : ''}`}
                      onClick={() => {
                        setTheme(t.id);
                        onPreview({ theme: t.id });
                      }}
                    >
                      <span
                        className="theme-swatch"
                        style={{ background: t.color }}
                      />
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="field">
                <div className="field-label-row">
                  <span>Blur</span>
                  <span>{glassBlur}px</span>
                </div>
                <input
                  className="range-slider"
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={glassBlur}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setGlassBlur(val);
                    onPreview({ glassBlur: val });
                  }}
                />
              </label>

              <label className="field">
                <div className="field-label-row">
                  <span>Opacity</span>
                  <span>{Math.round(glassOpacity * 100)}%</span>
                </div>
                <input
                  className="range-slider"
                  type="range"
                  min={0.2}
                  max={0.96}
                  step={0.02}
                  value={glassOpacity}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setGlassOpacity(val);
                    onPreview({ glassOpacity: val });
                  }}
                />
              </label>

              <div className="field">
                <span>Window Size Presets</span>
                <div className="preset-row">
                  {SIZE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className={`btn btn-sm ${
                        windowWidth === preset.width &&
                        windowHeight === preset.height
                          ? 'btn-primary'
                          : ''
                      }`}
                      onClick={() => {
                        setWindowWidth(preset.width);
                        setWindowHeight(preset.height);
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label className="field">
                  <span>Width (px)</span>
                  <input
                    type="number"
                    min={380}
                    max={1400}
                    value={windowWidth}
                    onChange={(e) => setWindowWidth(Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  <span>Height (px)</span>
                  <input
                    type="number"
                    min={460}
                    max={1100}
                    value={windowHeight}
                    onChange={(e) => setWindowHeight(Number(e.target.value))}
                  />
                </label>
              </div>

              <label className="field">
                <span>System Prompt</span>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                />
              </label>
            </>
          ) : tab === 'voice' ? (
            <>
              <div className="field">
                <span>Microphone</span>
                <GlassSelect
                  value={voiceMicDeviceId}
                  onChange={setVoiceMicDeviceId}
                  options={[
                    { value: '', label: 'System Default Microphone' },
                    ...microphones.map((m) => ({
                      value: m.id,
                      label: m.label,
                    })),
                  ]}
                />
              </div>

              <div className="field">
                <span>Speaking Voice</span>
                <div className="memory-add-row">
                  <GlassSelect
                    value={voiceSpeakerName}
                    onChange={setVoiceSpeakerName}
                    options={[
                      { value: '', label: 'Aria Neural (Default)' },
                      ...voices.map((v) => ({
                        value: v,
                        label: v.replace('Neural', ' (Neural)'),
                      })),
                    ]}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      setVoiceTestStatus(null);
                      await onSave({ voiceSpeakerName, voiceRate });
                      const res = await speakWithNeuralVoice(
                        'Hello, this is Malus speaking with a natural neural voice.'
                      );
                      if (!res.ok && res.error) {
                        setVoiceTestStatus(res.error);
                      }
                    }}
                  >
                    Test
                  </button>
                </div>
                {voiceTestStatus && (
                  <span className="chat-error" style={{ margin: 0 }}>
                    {voiceTestStatus}
                  </span>
                )}
              </div>

              <label className="field">
                <div className="field-label-row">
                  <span>Speech Speed</span>
                  <span>{voiceRate > 0 ? `+${voiceRate}` : voiceRate}</span>
                </div>
                <input
                  className="range-slider"
                  type="range"
                  min={-4}
                  max={6}
                  step={1}
                  value={voiceRate}
                  onChange={(e) => setVoiceRate(Number(e.target.value))}
                />
              </label>

              <p className="memory-hint">
                Click the Mic button to start speaking, then click it again when
                you finish to send your message.
              </p>
            </>
          ) : tab === 'keys' ? (
            <>
              <div className="field">
                <span>Chat & Vision Brain</span>
                <div className="preset-row">
                  <button
                    type="button"
                    className={`btn btn-sm ${activeProvider === 'groq' ? 'btn-primary' : ''}`}
                    onClick={() => setActiveProvider('groq')}
                  >
                    Groq (Cloud)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${activeProvider === 'gemini' ? 'btn-primary' : ''}`}
                    onClick={() => setActiveProvider('gemini')}
                  >
                    Gemini (Chat + Vision)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${activeProvider === 'ollama' ? 'btn-primary' : ''}`}
                    onClick={() => setActiveProvider('ollama')}
                  >
                    Local (Ollama)
                  </button>
                </div>
              </div>

              <div className="field">
                <span>Voice-to-Text Engine</span>
                <div className="preset-row">
                  <button
                    type="button"
                    className={`btn btn-sm ${voiceSttProvider === 'groq' ? 'btn-primary' : ''}`}
                    onClick={() => setVoiceSttProvider('groq')}
                  >
                    Groq Whisper (Fast)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${voiceSttProvider === 'local' ? 'btn-primary' : ''}`}
                    onClick={() => setVoiceSttProvider('local')}
                  >
                    Local Whisper
                  </button>
                </div>
              </div>

              <label className="field">
                <span>Groq API Key — Chat, Tools & Voice-to-Text</span>
                <input
                  type="password"
                  value={groqApiKey}
                  onChange={(e) => setGroqApiKey(e.target.value)}
                  placeholder="gsk_..."
                />
              </label>

              <label className="field">
                <span>Google Gemini API Key — Chat, Tools & Native Vision</span>
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIza..."
                />
              </label>

              <div className="field-row">
                <label className="field">
                  <span>OpenAI / OpenRouter Key (Future)</span>
                  <input
                    type="password"
                    value={openaiApiKey}
                    onChange={(e) => setOpenaiApiKey(e.target.value)}
                    placeholder="sk-..."
                  />
                </label>
                <label className="field">
                  <span>Custom Base URL</span>
                  <input
                    type="text"
                    value={openaiBaseUrl}
                    onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                    placeholder="https://api.openai.com/v1"
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="memories-section">
              <p className="memory-hint">
                Malus automatically remembers facts you share about yourself,
                your work, and your preferences. You can edit or remove them
                here.
              </p>

              <div className="memory-add-row">
                <input
                  type="text"
                  value={newMemory}
                  onChange={(e) => setNewMemory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddMemory();
                    }
                  }}
                  placeholder="Add a memory (e.g. My name is...)"
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleAddMemory()}
                  disabled={!newMemory.trim()}
                >
                  Add
                </button>
              </div>

              <div className="memory-list">
                {memories.length === 0 ? (
                  <div className="drawer-empty">
                    No memories saved yet. Tell Malus about yourself!
                  </div>
                ) : (
                  memories.map((mem) => (
                    <div key={mem.id} className="memory-item">
                      <input
                        type="text"
                        defaultValue={mem.content}
                        onBlur={(e) => {
                          if (e.target.value.trim() !== mem.content) {
                            void handleUpdateMemory(mem.id, e.target.value);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-icon btn-danger"
                        onClick={() => void handleDeleteMemory(mem.id)}
                        title="Delete memory"
                        aria-label="Delete memory"
                      >
                        <svg
                          width="12"
                          height="12"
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
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="settings-footer">
          {tab === 'memories' ? (
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save'}
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
