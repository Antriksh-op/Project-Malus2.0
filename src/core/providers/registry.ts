import type { MalusConfig, ModelInfo, ProviderId } from '../../shared/ai';
import { geminiProvider } from './geminiProvider';
import { ollamaProvider } from './ollamaProvider';
import { openaiProvider } from './openaiProvider';
import type { AIProvider } from './types';

const providers = new Map<ProviderId, AIProvider>([
  [ollamaProvider.id, ollamaProvider],
  [geminiProvider.id, geminiProvider],
  [openaiProvider.id, openaiProvider],
]);

export function getProvider(id: ProviderId): AIProvider {
  const provider = providers.get(id);
  if (!provider) {
    throw new Error(`Unknown AI provider: ${id}`);
  }
  return provider;
}

export async function listAllModels(
  config: MalusConfig,
  providerId?: ProviderId
): Promise<ModelInfo[]> {
  if (providerId) {
    return getProvider(providerId).listModels(config);
  }
  const results = await Promise.all(
    Array.from(providers.values()).map((p) => p.listModels(config))
  );
  return results.flat();
}
