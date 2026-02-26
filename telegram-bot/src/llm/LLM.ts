/**
 * Interface for Language Learning Model providers
 */
export interface ILLMConfig {
  systemPrompt: string;
}

export interface ILLMResponse {
  content: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalTokensAccumulated: number;
}

// Import type for MCPs (avoid circular dependency by using 'any' if needed)
export interface LLMProvider {
  ask(prompt: string, systemPrompt: string, mcps?: any[]): Promise<ILLMResponse>;
}

export class LLM {
  protected systemPrompt: string;
  protected totalTokensUsed: number = 0;
  protected provider: LLMProvider;

  constructor(config: ILLMConfig, provider: LLMProvider) {
    this.systemPrompt = config.systemPrompt;
    this.provider = provider;
  }

  /**
   * Ask the LLM a question
   * @param prompt User prompt to ask
   * @returns Response with content and token usage
   */
  async ask(prompt: string): Promise<ILLMResponse> {
    const response = await this.provider.ask(prompt, this.systemPrompt);
    this.totalTokensUsed += response.totalTokens;
    return response;
  }

  /**
   * Ask the LLM a question with optional MCP providers
   * @param prompt User prompt to ask
   * @param mcps Optional array of MCP providers
   * @returns Response with content and token usage
   */
  async askWithMCPs(prompt: string, mcps?: any[]): Promise<ILLMResponse> {
    const response = await this.provider.ask(prompt, this.systemPrompt, mcps);
    this.totalTokensUsed += response.totalTokens;
    return response;
  }

  /**
   * Replace the current provider
   */
  setProvider(provider: LLMProvider): void {
    this.provider = provider;
  }

  /**
   * Get the current provider
   */
  getProvider(): LLMProvider {
    return this.provider;
  }

  /**
   * Get total tokens used so far
   */
  getTotalTokensUsed(): number {
    return this.totalTokensUsed;
  }

  /**
   * Reset token counter
   */
  resetTokenCounter(): void {
    this.totalTokensUsed = 0;
  }
}
