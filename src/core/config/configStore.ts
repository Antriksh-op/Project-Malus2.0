import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import type { MalusConfig, ThemeId } from '../../shared/ai';

export const DEFAULT_WINDOW_WIDTH = 540;
export const DEFAULT_WINDOW_HEIGHT = 720;
export const DEFAULT_GLASS_BLUR = 28;
export const DEFAULT_GLASS_OPACITY = 0.72;
export const DEFAULT_THEME: ThemeId = 'aurora';
export const DEFAULT_VOICE_RATE = 1;

const VALID_THEMES: ThemeId[] = [
  'aurora',
  'obsidian',
  'midnight',
  'emerald',
  'crimson',
];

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
  windowWidth: DEFAULT_WINDOW_WIDTH,
  windowHeight: DEFAULT_WINDOW_HEIGHT,
  glassBlur: DEFAULT_GLASS_BLUR,
  glassOpacity: DEFAULT_GLASS_OPACITY,
  theme: DEFAULT_THEME,
  voiceMicDeviceId: '',
  voiceSpeakerName: '',
  voiceRate: DEFAULT_VOICE_RATE,
  voiceSttProvider: 'groq',
};

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'malus-config.json');
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(value, max));
}

function normalizeTheme(value: unknown): ThemeId {
  return VALID_THEMES.includes(value as ThemeId)
    ? (value as ThemeId)
    : DEFAULT_THEME;
}

export function loadConfig(): MalusConfig {
  const configPath = getConfigPath();
  try {
    if (!fs.existsSync(configPath)) {
      return { ...DEFAULT_CONFIG };
    }
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<MalusConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      windowWidth: Math.round(
        clampNumber(parsed.windowWidth, 380, 1400, DEFAULT_WINDOW_WIDTH)
      ),
      windowHeight: Math.round(
        clampNumber(parsed.windowHeight, 460, 1100, DEFAULT_WINDOW_HEIGHT)
      ),
      glassBlur: Math.round(
        clampNumber(parsed.glassBlur, 0, 60, DEFAULT_GLASS_BLUR)
      ),
      glassOpacity: Number(
        clampNumber(parsed.glassOpacity, 0.2, 0.96, DEFAULT_GLASS_OPACITY).toFixed(2)
      ),
      theme: normalizeTheme(parsed.theme),
      voiceRate: Math.round(
        clampNumber(parsed.voiceRate, -4, 6, DEFAULT_VOICE_RATE)
      ),
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(partial: Partial<MalusConfig>): MalusConfig {
  const current = loadConfig();
  const next: MalusConfig = {
    ...current,
    ...partial,
    windowWidth: Math.round(
      clampNumber(
        partial.windowWidth ?? current.windowWidth,
        380,
        1400,
        DEFAULT_WINDOW_WIDTH
      )
    ),
    windowHeight: Math.round(
      clampNumber(
        partial.windowHeight ?? current.windowHeight,
        460,
        1100,
        DEFAULT_WINDOW_HEIGHT
      )
    ),
    glassBlur: Math.round(
      clampNumber(
        partial.glassBlur ?? current.glassBlur,
        0,
        60,
        DEFAULT_GLASS_BLUR
      )
    ),
    glassOpacity: Number(
      clampNumber(
        partial.glassOpacity ?? current.glassOpacity,
        0.2,
        0.96,
        DEFAULT_GLASS_OPACITY
      ).toFixed(2)
    ),
    theme: normalizeTheme(partial.theme ?? current.theme),
    voiceRate: Math.round(
      clampNumber(partial.voiceRate ?? current.voiceRate, -4, 6, DEFAULT_VOICE_RATE)
    ),
  };
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}
