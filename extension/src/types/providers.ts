export type AIProviderId = 'deepseek' | 'openai' | 'gemini' | 'anthropic';

export type AIMode = 'managed';

export interface ProviderConfig {
  id: AIProviderId;
  name: string;
  models: string[];
  default_model: string;
}
