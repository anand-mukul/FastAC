/**
 * FastAC — Dynamic AI Provider Registry & Model Catalog
 * 
 * Central registry of all supported AI providers, adapters, and model profiles.
 * Frontend components must consume this registry rather than hardcoding provider logic.
 */

import { AIProviderId, ProviderConfig, ModelOption } from '../types/providers';

export const PROVIDER_REGISTRY: Record<AIProviderId, ProviderConfig> = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    enabled: true,
    adapter: 'openai',
    keyRequired: true,
    badge: 'Available',
    docUrl: 'https://developers.openai.com/api/docs',
    models: [
      {
        id: 'gpt-5.4-mini',
        name: 'GPT-5.4 Mini',
        provider: 'openai',
        profile: 'fast',
        description: 'Fast, low-cost reasoning model tuned for everyday coding and debugging.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'gpt-6.2-sol',
        name: 'GPT-6.2 Sol',
        provider: 'openai',
        profile: 'advanced',
        description: 'Flagship GPT-6 coding model with deep competitive programming & architecture reasoning.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'gpt-6.3-astra',
        name: 'GPT-6.3 Astra',
        provider: 'openai',
        profile: 'balanced',
        description: 'Frontier balanced intelligence for complex multi-file synthesis.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'gpt-4o-mini',
        name: 'GPT-4o Mini',
        provider: 'openai',
        profile: 'fast',
        description: 'Affordable lightweight GPT-4o model for everyday coding tasks.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 4096 }
      },
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        provider: 'openai',
        profile: 'balanced',
        description: 'Omni model with strong coding and algorithmic analysis.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 4096 }
      },
      {
        id: 'o3-mini',
        name: 'o3-mini',
        provider: 'openai',
        profile: 'advanced',
        description: 'High-reasoning STEM model specialized for competitive programming and math.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      }
    ]
  },

  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    enabled: true,
    adapter: 'gemini',
    keyRequired: true,
    badge: 'Available',
    docUrl: 'https://ai.google.dev/gemini-api/docs/get-started',
    models: [
      {
        id: 'gemini-3.8-flash',
        name: 'Gemini 3.8 Flash',
        provider: 'gemini',
        profile: 'fast',
        description: 'Google’s fast, high-quota coding and agent workflow model.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'gemini-4-hydrogen',
        name: 'Gemini 4 Hydrogen',
        provider: 'gemini',
        profile: 'fast',
        description: 'Gemini 4 high-speed, high-efficiency model for everyday coding & agentic tasks (Free-tier eligible).',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'gemini-4-neon',
        name: 'Gemini 4 Neon',
        provider: 'gemini',
        profile: 'balanced',
        description: 'Frontier intelligence with fast end-to-end engineering and scientific reasoning.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'gemini-4-carbon',
        name: 'Gemini 4 Carbon',
        provider: 'gemini',
        profile: 'advanced',
        description: 'Google’s strongest Gemini 4 reasoning model for complex architecture & hard algorithms.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'gemini-3.5-flash-lite',
        name: 'Gemini 3.5 Flash-Lite',
        provider: 'gemini',
        profile: 'fast',
        description: 'Ultra-low-latency model for quick explanations and lightweight completions.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      }
    ]
  },

  anthropic: {
    id: 'anthropic',
    name: 'Claude',
    enabled: true,
    adapter: 'anthropic',
    keyRequired: true,
    badge: 'Available',
    docUrl: 'https://platform.claude.com/docs/en/home',
    models: [
      {
        id: 'claude-sonnet-5-5',
        name: 'Claude Sonnet 5.5',
        provider: 'anthropic',
        profile: 'advanced',
        description: 'Latest Anthropic coding flagship with top-tier architecture, refactoring, and algorithm depth.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'claude-opus-5-5',
        name: 'Claude Opus 5.5',
        provider: 'anthropic',
        profile: 'advanced',
        description: 'Maximum reasoning depth for complex multi-file systems and hard algorithms.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'claude-haiku-5-5',
        name: 'Claude Haiku 5.5',
        provider: 'anthropic',
        profile: 'fast',
        description: 'High-speed coding model for instant code fixes and explanations.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'claude-fable-5-2',
        name: 'Claude Fable 5.2',
        provider: 'anthropic',
        profile: 'balanced',
        description: 'Balanced Anthropic Claude model for structured synthesis and clear explanations.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      }
    ]
  },

  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    enabled: true,
    adapter: 'deepseek',
    keyRequired: true,
    badge: 'Available',
    docUrl: 'https://api-docs.deepseek.com/',
    models: [
      {
        id: 'deepseek-flash',
        name: 'DeepSeek V4.1 Flash',
        provider: 'deepseek',
        profile: 'fast',
        description: 'Latest V4.1 Flash (1M context) with high-speed coding & optional reasoning control.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'deepseek-v4-pro',
        name: 'DeepSeek V4 Pro',
        provider: 'deepseek',
        profile: 'advanced',
        description: 'DeepSeek frontier reasoning & software engineering model (1M context).',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat',
        provider: 'deepseek',
        profile: 'balanced',
        description: 'High-performance DeepSeek coding model with strong algorithmic depth.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'deepseek-reasoner',
        name: 'DeepSeek Reasoner',
        provider: 'deepseek',
        profile: 'advanced',
        description: 'Native chain-of-thought reasoning model for hard algorithmic problems.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
    ]
  },

  xai: {
    id: 'xai',
    name: 'Grok',
    enabled: true,
    adapter: 'xai',
    keyRequired: true,
    badge: 'Available',
    docUrl: 'https://docs.x.ai/overview',
    models: [
      {
        id: 'grok-4-1-fast',
        name: 'Grok 4.1 Fast',
        provider: 'xai',
        profile: 'fast',
        description: 'Ultra-fast xAI coding and reasoning model with low latency.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'grok-4.7',
        name: 'Grok 4.7',
        provider: 'xai',
        profile: 'advanced',
        description: 'Frontier xAI model for complex engineering & problem solving.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'grok-4',
        name: 'Grok 4',
        provider: 'xai',
        profile: 'balanced',
        description: 'Flagship xAI foundation model.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      }
    ]
  },

  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    enabled: true,
    adapter: 'openrouter',
    keyRequired: true,
    badge: 'Available',
    docUrl: 'https://openrouter.ai/docs/quickstart',
    models: [
      {
        id: 'anthropic/claude-sonnet-5.5',
        name: 'Claude Sonnet 5.5 (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'Flagship Anthropic Claude coding model on OpenRouter with deep architectural reasoning.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'anthropic/claude-sonnet-4.6',
        name: 'Claude Sonnet 4.6 (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'Fast, reliable Anthropic Claude coding model on OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'openai/gpt-5.4-mini',
        name: 'OpenAI GPT-5.4 Mini (BYOK)',
        provider: 'openrouter',
        profile: 'fast',
        description: 'Fast, cost-effective OpenAI coding model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'openai/gpt-6.3-astra',
        name: 'OpenAI GPT-6.3 Astra (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'Frontier OpenAI coding and multi-file synthesis model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'openai/gpt-4o',
        name: 'OpenAI GPT-4o (BYOK)',
        provider: 'openrouter',
        profile: 'balanced',
        description: 'Proven omni model with strong coding and debugging accuracy.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 4096 }
      },
      {
        id: 'openai/gpt-4o-mini',
        name: 'OpenAI GPT-4o Mini (BYOK)',
        provider: 'openrouter',
        profile: 'fast',
        description: 'Ultra-fast, cost-effective coding model on OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 4096 }
      },
      {
        id: 'deepseek/deepseek-v4.1-flash',
        name: 'DeepSeek V4.1 Flash (BYOK)',
        provider: 'openrouter',
        profile: 'fast',
        description: 'Latest ultra-fast DeepSeek coding model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'deepseek/deepseek-v4-pro',
        name: 'DeepSeek V4 Pro (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'High-reasoning DeepSeek coding model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'deepseek/deepseek-r1-0528',
        name: 'DeepSeek R1-0528 (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'Frontier chain-of-thought reasoning model for hard algorithms.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'deepseek/deepseek-chat',
        name: 'DeepSeek Chat (BYOK)',
        provider: 'openrouter',
        profile: 'balanced',
        description: 'Reliable open-weights coding model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'google/gemini-3.8-flash',
        name: 'Gemini 3.8 Flash (BYOK)',
        provider: 'openrouter',
        profile: 'fast',
        description: 'High-speed Google Gemini coding model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'google/gemini-4-hydrogen',
        name: 'Gemini 4 Hydrogen (BYOK)',
        provider: 'openrouter',
        profile: 'fast',
        description: 'Gemini 4 fast engineering model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'x-ai/grok-4.7',
        name: 'Grok 4.7 (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'Frontier xAI Grok coding model via OpenRouter.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 16384 }
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct',
        name: 'Llama 3.3 70B Instruct (BYOK)',
        provider: 'openrouter',
        profile: 'balanced',
        description: 'Flagship open-weight 70B model with strong coding and reasoning.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 4096 }
      },
      {
        id: 'qwen/qwen-2.5-coder-32b-instruct',
        name: 'Qwen 2.5 Coder 32B (BYOK)',
        provider: 'openrouter',
        profile: 'advanced',
        description: 'Dedicated competitive coding open-weights model by Alibaba Cloud.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'openrouter/free',
        name: 'OpenRouter Auto Free Router (Recommended)',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 200000,
        description: 'Automatically routes to active zero-cost models on OpenRouter supporting structured JSON.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'recursive/flint-v1.1:free',
        name: 'Recursive Flint 1.1 (Coding)',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 262144,
        description: 'Open-weight MoE built for coding agents and multi-turn code generation. 262K context.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'z-ai/glm-5.3:free',
        name: 'Z.ai GLM 5.3 (Engineering)',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 1048576,
        description: 'Large-scale reasoning model built for complex software engineering and long-horizon tasks. 1M context.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'nvidia/nemotron-3.5-super-vl:free',
        name: 'NVIDIA Nemotron 3.5 Super VL',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 1000000,
        description: '120B MoE (12B active) multimodal and coding model with structured JSON support. 1M context.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
        name: 'NVIDIA Nemotron 3 Ultra (550B)',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 1000000,
        description: 'Frontier 550B MoE reasoning and orchestration model. 1M context.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: false, maxOutputTokens: 8192 }
      },
      {
        id: 'google/gemma-4-31b-it:free',
        name: 'Google Gemma 4 31B',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 262144,
        description: 'Google DeepMind 30.7B dense model with configurable reasoning and structured JSON. 262K context.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      },
      {
        id: 'nvidia/nemotron-3.5-lightning:free',
        name: 'NVIDIA Nemotron 3.5 Lightning (Fast)',
        provider: 'openrouter',
        profile: 'free',
        isFree: true,
        contextWindow: 262144,
        description: 'Ultra-low-latency free coding and quick problem solving model.',
        capabilities: { codeGeneration: true, codeExplanation: true, projectAnalysis: true, structuredJson: true, maxOutputTokens: 8192 }
      }
    ]
  }
};

export class ProviderRegistryService {
  public static getAllProviders(): ProviderConfig[] {
    return Object.values(PROVIDER_REGISTRY);
  }

  public static getEnabledProviders(): ProviderConfig[] {
    return Object.values(PROVIDER_REGISTRY).filter((p) => p.enabled);
  }

  public static getProvider(id: AIProviderId): ProviderConfig | undefined {
    return PROVIDER_REGISTRY[id];
  }

  public static getFreeModels(): ModelOption[] {
    const freeModels: ModelOption[] = [];
    for (const provider of Object.values(PROVIDER_REGISTRY)) {
      for (const model of provider.models) {
        if (model.isFree || model.profile === 'free') {
          freeModels.push(model);
        }
      }
    }
    return freeModels;
  }

  public static getByokModels(providerId: AIProviderId): ModelOption[] {
    const provider = PROVIDER_REGISTRY[providerId];
    if (!provider) return [];
    const byok = provider.models.filter((m) => !m.isFree && m.profile !== 'free');
    return byok.length > 0 ? byok : provider.models;
  }

  public static getModelsByProfile(profile: 'fast' | 'balanced' | 'advanced' | 'free'): ModelOption[] {
    const list: ModelOption[] = [];
    for (const provider of Object.values(PROVIDER_REGISTRY)) {
      if (provider.enabled) {
        for (const model of provider.models) {
          if (model.profile === profile) {
            list.push(model);
          }
        }
      }
    }
    return list;
  }

  public static getDefaultModelForProvider(providerId: AIProviderId, mode: 'managed' | 'byok' | 'free' = 'byok'): string {
    const provider = PROVIDER_REGISTRY[providerId];
    if (!provider || provider.models.length === 0) {
      return 'gemini-3.8-flash';
    }
    if (mode === 'free') {
      const free = provider.models.find((m) => m.isFree || m.profile === 'free');
      return free ? free.id : provider.models[0].id;
    }
    const byok = provider.models.find((m) => !m.isFree && m.profile !== 'free');
    return byok ? byok.id : provider.models[0].id;
  }

  /**
   * Applies Over-The-Air (OTA) remote catalog updates fetched from /api/extension/config.
   * Merges live remote models into PROVIDER_REGISTRY without requiring an extension binary update.
   */
  public static applyRemoteCatalog(
    remoteProviders: Record<string, { name?: string; enabled?: boolean; default_model?: string; models?: string[] }>
  ): void {
    for (const [pid, remoteCfg] of Object.entries(remoteProviders)) {
      const key = pid as AIProviderId;
      const existing = PROVIDER_REGISTRY[key];
      if (!existing || !Array.isArray(remoteCfg?.models) || remoteCfg.models.length === 0) {
        continue;
      }
      if (typeof remoteCfg.enabled === 'boolean') {
        existing.enabled = remoteCfg.enabled;
      }
      const existingMap = new Map(existing.models.map((m) => [m.id, m]));
      const mergedModels: ModelOption[] = [];
      for (const modelId of remoteCfg.models) {
        if (typeof modelId !== 'string' || !modelId.trim()) continue;
        const known = existingMap.get(modelId);
        if (known) {
          mergedModels.push(known);
        } else {
          const isFree = modelId === 'openrouter/free' || modelId.includes(':free');
          mergedModels.push({
            id: modelId,
            name: modelId,
            provider: key,
            profile: isFree ? 'free' : 'balanced',
            isFree,
            description: `Live ${existing.name} model (${modelId}) synced via FastAC OTA.`,
            capabilities: {
              codeGeneration: true,
              codeExplanation: true,
              projectAnalysis: true,
              structuredJson: true,
              maxOutputTokens: 8192,
            },
          });
        }
      }
      if (mergedModels.length > 0) {
        existing.models = mergedModels;
      }
    }
  }
}

