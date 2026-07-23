import { env } from '../config/environment';
import { logger } from '../config/logger';
import { LLMProvider } from './LLM';
import { Gemini } from './Gemini';
import { Claude } from './Claude';

export type LLMProviderName = 'gemini' | 'claude';

/**
 * Identifies each place in the app that instantiates an LLM-backed agent,
 * so a provider can be selected independently per agent.
 */
export type AgentKey =
  | 'config'
  | 'intention'
  | 'planning'
  | 'sprints'
  | 'github'
  | 'progress'
  | 'language'
  | 'sprintPlanner';

/**
 * Keeps track of which LLM provider (Gemini or Claude) each agent should use.
 * Agents fall back to a default provider unless an exception is registered for them.
 */
export class LLMProviderRegistry {
  private defaultProvider: LLMProviderName;
  private readonly exceptions: Map<AgentKey, LLMProviderName> = new Map();
  private readonly providerInstances: Map<LLMProviderName, LLMProvider> = new Map();
  private readonly unavailableProviders: Set<LLMProviderName> = new Set();

  constructor(defaultProvider: LLMProviderName = env.LLM_PROVIDER) {
    this.defaultProvider = defaultProvider;
  }

  getDefaultProvider(): LLMProviderName {
    return this.defaultProvider;
  }

  setDefaultProvider(provider: LLMProviderName): void {
    this.defaultProvider = provider;
  }

  setException(agentKey: AgentKey, provider: LLMProviderName): void {
    this.exceptions.set(agentKey, provider);
  }

  removeException(agentKey: AgentKey): void {
    this.exceptions.delete(agentKey);
  }

  getExceptions(): ReadonlyMap<AgentKey, LLMProviderName> {
    return this.exceptions;
  }

  getProviderNameFor(agentKey: AgentKey): LLMProviderName {
    return this.exceptions.get(agentKey) ?? this.defaultProvider;
  }

  /**
   * Get (and cache) the concrete provider instance for a given provider name,
   * regardless of the default/exception configuration.
   */
  getProvider(provider: LLMProviderName): LLMProvider | null {
    let instance = this.providerInstances.get(provider);
    if (instance) {
      return instance;
    }

    if (this.unavailableProviders.has(provider)) {
      return null;
    }

    instance = this.buildProvider(provider) ?? undefined;
    if (!instance) {
      logger.warn(`LLM provider "${provider}" is not configured (missing API key)`);
      this.unavailableProviders.add(provider);
      return null;
    }

    this.providerInstances.set(provider, instance);
    return instance;
  }

  /**
   * Resolve the provider instance an agent should use, applying its exception (if any)
   * or the default provider otherwise.
   */
  resolveProvider(agentKey: AgentKey): LLMProvider | null {
    return this.getProvider(this.getProviderNameFor(agentKey));
  }

  private buildProvider(provider: LLMProviderName): LLMProvider | null {
    if (provider === 'gemini') {
      if (!env.GEMINI_API_KEY) {
        return null;
      }
      return new Gemini({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL });
    }

    if (!env.CLAUDE_API_KEY) {
      return null;
    }
    return new Claude({ apiKey: env.CLAUDE_API_KEY, model: env.CLAUDE_MODEL });
  }
}

export const llmProviderRegistry = new LLMProviderRegistry();
