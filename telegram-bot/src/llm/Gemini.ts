import { EnhancedGenerateContentResponse, FunctionCall, FunctionResponsePart } from '@google/generative-ai';
import { ILLMResponse, LLMProvider } from './LLM';
import { logger } from '../config/logger';
import { runAgenticLoop, IMCPProvider, mergeToolRegistries, normalizeSchemaForGemini } from './MCPProvider';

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
export class Gemini implements LLMProvider {
  private static totalTokensAccumulated: number = 0;
  private apiKey: string;
  private model: string;
  // Placeholder for the client - will be initialized when @google/generative-ai is installed
  private client: any = null;
  private initialized: boolean = false;

  constructor(geminiConfig: GeminiConfig) {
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
  async ask(prompt: string, systemPrompt: string, mcps?: IMCPProvider[]): Promise<ILLMResponse> {
    if (!this.initialized || !this.client) {
      logger.warn('Gemini LLM not initialized - returning placeholder response');
      return this.getPlaceholderResponse();
    }

    try {
      return await this.callGeminiAPI(prompt, systemPrompt, mcps);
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
  private async callGeminiAPI(userPrompt: string, systemPrompt: string, mcps?: IMCPProvider[]): Promise<ILLMResponse> {
    try {
      // Build tools array from MCP providers, normalizing each tool's schema to what
      // Gemini's function calling supports (see normalizeSchemaForGemini)
      const geminiTools: any[] = (mcps ?? []).flatMap(mcp =>
        mcp.tools.map(tool => ({
          ...tool,
          parameters: normalizeSchemaForGemini(tool.parameters)
        }))
      );
      const toolRegistry = mergeToolRegistries(mcps ?? []);

      // Get the generative model with system instruction
      const modelConfig: any = { 
        model: this.model,
        systemInstruction: systemPrompt
      };

      if (geminiTools.length > 0) {
        modelConfig.tools = [{ functionDeclarations: geminiTools }];
      }

      const model = this.client.getGenerativeModel(modelConfig);

      // Start chat for potential tool handling
      let chat = model.startChat();

      // Send initial message
      logger.debug(`Sending initial message to Gemini`);
      let result = await chat.sendMessage(userPrompt);
      let response = result.response;

      // Handle tool calls using the shared agentic loop driver
      response = await runAgenticLoop<EnhancedGenerateContentResponse, FunctionCall, FunctionResponsePart>(
        'Gemini',
        response,
        toolRegistry,
        {
          getToolRequests: (res) => res.functionCalls() || [],
          extractReq: (call) => ({ name: call.name, args: call.args }),
          formatRes: (call, output) => ({
            functionResponse: {
              name: call.name,
              response: { output },
            },
          }),
          sendToolResponses: async (_prevResponse, functionResponses) => {
            logger.debug(`Sending result to Gemini`);
            const nextResult = await chat.sendMessage(functionResponses);
            return nextResult.response;
          }
        }
      );

      // Extract token usage information
      const usageMetadata = response.usageMetadata || {};
      const inputTokens = usageMetadata.promptTokenCount || 0;
      const outputTokens = usageMetadata.candidatesTokenCount || 0;
      const callTotalTokens = inputTokens + outputTokens;
      Gemini.totalTokensAccumulated += callTotalTokens;

      // Log token usage
      logger.debug('Gemini API response received', {
        inputTokens,
        outputTokens,
        callTotalTokens,
        totalTokensAccumulated: Gemini.totalTokensAccumulated
      });

      return {
        content: response.text(),
        inputTokens,
        outputTokens,
        totalTokens: callTotalTokens,
        totalTokensAccumulated: Gemini.totalTokensAccumulated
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
      totalTokens: 0,
      totalTokensAccumulated: Gemini.totalTokensAccumulated
    };
  }

  /**
   * Check if Gemini is properly initialized
   */
  isInitialized(): boolean {
    return this.initialized && this.client !== null;
  }
}

