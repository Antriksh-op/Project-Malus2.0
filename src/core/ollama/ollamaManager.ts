import { spawn } from 'child_process';
import type { ModelRole } from '../../shared/ai';

const ROLE_PREFERENCES: Record<ModelRole, string[]> = {
  chat: [
    'llama3.2:latest',
    'qwen3.5:2b',
    'qwen3.5:4b',
    'gemma4:latest',
    'qwen2.5vl:7b',
  ],
  vision: [
    'llava-phi3:latest',
    'moondream:1.8b',
    'qwen2.5vl:7b',
    'qwen3-vl:2b',
  ],
  embed: ['nomic-embed-text:latest'],
};

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export async function fetchInstalledOllamaModels(
  ollamaUrl: string
): Promise<string[] | null> {
  const baseUrl = trimSlash(ollamaUrl || 'http://localhost:11434');
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      models?: Array<{ name: string }>;
    };
    return (data.models ?? []).map((m) => m.name);
  } catch {
    return null;
  }
}

export async function ensureOllamaRunning(
  ollamaUrl: string
): Promise<string[]> {
  const initial = await fetchInstalledOllamaModels(ollamaUrl);
  if (initial !== null) {
    return initial;
  }

  // Try starting Ollama server silently in the background.
  try {
    const child = spawn('ollama', ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {
    throw new Error(
      'Could not start Ollama automatically. Make sure Ollama is installed and on PATH.'
    );
  }

  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const models = await fetchInstalledOllamaModels(ollamaUrl);
    if (models !== null) {
      return models;
    }
  }

  throw new Error(
    'Ollama did not respond in time. Please check if Ollama is running.'
  );
}

export function selectModelForRole(
  role: ModelRole,
  installedModels: string[]
): string {
  const prefs = ROLE_PREFERENCES[role];
  for (const preferred of prefs) {
    if (installedModels.includes(preferred)) {
      return preferred;
    }
  }

  const nonEmbed = installedModels.find((m) => !m.includes('embed'));
  if (role !== 'embed' && nonEmbed) {
    return nonEmbed;
  }

  if (installedModels.length > 0) {
    return installedModels[0];
  }

  throw new Error(
    'No Ollama models are installed. Pull a model (e.g. `ollama pull qwen3.5:4b`) first.'
  );
}
