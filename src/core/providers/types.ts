import type {
  ChatMessage,
  MalusConfig,
  ModelInfo,
  ProviderId,
} from '../../shared/ai';

export interface ProviderChatRequest {
  model: string;
  messages: ChatMessage[];
  systemPrompt?: string;
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

export interface AIProvider {
  readonly id: ProviderId;
  readonly name: string;
  listModels(config: MalusConfig): Promise<ModelInfo[]>;
  streamChat(request: ProviderChatRequest, config: MalusConfig): Promise<void>;
}
