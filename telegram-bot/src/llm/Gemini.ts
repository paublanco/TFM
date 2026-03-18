import { ILLMResponse, LLMProvider } from './LLM';
import { logger } from '../config/logger';
import { IMCPProvider } from './MCPProvider';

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
      // Build tools array from MCP providers
      const geminiTools: any[] = [];
      const toolRegistry = new Map<string, { client: any; toolName: string }>();

      if (mcps && mcps.length > 0) {
        for (const mcp of mcps) {
          geminiTools.push(...mcp.tools);
          for (const [toolName, toolRef] of mcp.toolRegistry.entries()) {
            toolRegistry.set(toolName, toolRef);
          }
        }
      }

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

      // Handle tool calls in a loop
      let functionCalls = response.functionCalls();
      while (functionCalls && functionCalls.length > 0) {
        logger.debug(`Pending functionCalls: ${functionCalls.length}`);

        // Process all function calls and collect responses
        const functionResponses: any[] = [];
        
        for (const functionCall of functionCalls) {
          const { name, args } = functionCall;

          logger.debug(`Gemini requested tool: ${name}`, { args });

          const target = toolRegistry.get(name);
          if (!target) {
            logger.warn(`Unknown tool requested: ${name}`);
            functionResponses.push({
              functionResponse: {
                name,
                response: {
                  output: `Unknown tool: ${name}`,
                },
              },
            });
            continue;
          }

          // Call the MCP tool
          const mcpResult = await target.client.callTool({
            name: target.toolName,
            arguments: args as any,
          });

          const toolOutput = mcpResult.content
            .map((c: any) => (c.type === "text" ? c.text : ""))
            .join("\n");
          
          // logger.debug(`Tool response: ${name}`, toolOutput);

          functionResponses.push({
            functionResponse: {
              name,
              response: { output: toolOutput },
            },
          });
        }

        // Send all tool responses back to the chat in a single message
        logger.debug(`Sending result to Gemini`); 
        result = await chat.sendMessage(functionResponses);

        response = result.response;
        functionCalls = response.functionCalls();
      }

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

