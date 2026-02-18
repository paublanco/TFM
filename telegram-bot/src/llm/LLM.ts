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
}

export abstract class LLM {
  protected systemPrompt: string;
  protected totalTokensUsed: number = 0;

  constructor(config: ILLMConfig) {
    this.systemPrompt = config.systemPrompt;
  }

  /**
   * Ask the LLM a question
   * @param prompt User prompt to ask
   * @returns Response with content and token usage
   */
  abstract ask(prompt: string): Promise<ILLMResponse>;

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
