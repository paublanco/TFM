import { LLM, ILLMConfig, ILLMResponse } from './LLM';
import { logger } from '../config/logger';

export interface GeminiConfig {
  apiKey: string;
  model?: string;
}

/**
 * Gemini LLM implementation using Google's Generative AI API
 * 
 * Note: Requires '@google/generative-ai' package installed:
 * npm install @google/generative-ai
 */
export class Gemini extends LLM {
  private apiKey: string;
  private model: string;
  // Placeholder for the client - will be initialized when @google/generative-ai is installed
  private client: any = null;
  private initialized: boolean = false;

  constructor(geminiConfig: GeminiConfig, llmConfig: ILLMConfig) {
    super(llmConfig);
    this.apiKey = geminiConfig.apiKey;
    this.model = geminiConfig.model || 'gemini-pro';
    
    this.initializeClient();
  }

  /**
   * Initialize the Gemini client
   * This will require @google/generative-ai package
   */
  private initializeClient(): void {
    try {
      // Try to import and initialize the Gemini SDK
      // Uncomment and use when @google/generative-ai is installed
      const GoogleGenerativeAI = require('@google/generative-ai').GoogleGenerativeAI;
      this.client = new GoogleGenerativeAI(this.apiKey);
      this.initialized = true;
      logger.info('Gemini LLM initialized successfully', { model: this.model });
    } catch (error) {
      this.initialized = false;
      logger.warn('Gemini SDK not installed or initialization failed', {
        message: 'Install @google/generative-ai package: npm install @google/generative-ai',
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Send a request to Gemini API
   */
  async ask(prompt: string): Promise<ILLMResponse> {
    if (!this.initialized || !this.client) {
      logger.warn('Gemini LLM not initialized - returning placeholder response');
      return this.getPlaceholderResponse();
    }

    try {
      return await this.callGeminiAPI(prompt);
    } catch (error) {
      logger.error('Error calling Gemini API', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw new Error(`Failed to get response from Gemini: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Call Gemini API with system instruction and user prompt
   */
  private async callGeminiAPI(userPrompt: string): Promise<ILLMResponse> {
    try {
      // Get the generative model with system instruction
      const model = this.client.getGenerativeModel({ 
        model: this.model,
        systemInstruction: this.systemPrompt
      });

      // Generate content with user prompt only
      const result = await model.generateContent(userPrompt);
      const response = await result.response;

      // Extract token usage information
      const usageMetadata = response.usageMetadata || {};
      const inputTokens = usageMetadata.promptTokenCount || 0;
      const outputTokens = usageMetadata.candidatesTokenCount || 0;
      const callTotalTokens = inputTokens + outputTokens;

      // Update total tokens used
      this.totalTokensUsed += callTotalTokens;

      // Log token usage
      logger.debug('Gemini API response received', {
        inputTokens,
        outputTokens,
        callTotalTokens,
        totalTokensUsed: this.totalTokensUsed
      });

      return {
        content: response.text(),
        inputTokens,
        outputTokens,
        totalTokens: callTotalTokens
      };
    } catch (error) {
      logger.error('Gemini API call failed', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Return a placeholder response when Gemini is not properly configured
   */
  private getPlaceholderResponse(): ILLMResponse {
    logger.debug('Returning placeholder Gemini response');
    
    return {
      content: 'Gemini LLM is not properly configured. Please install @google/generative-ai package and set GEMINI_API_KEY environment variable.',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0
    };
  }

  /**
   * Check if Gemini is properly initialized
   */
  isInitialized(): boolean {
    return this.initialized && this.client !== null;
  }
}

