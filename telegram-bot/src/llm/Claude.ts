import Anthropic from '@anthropic-ai/sdk';
import { ILLMResponse, LLMProvider } from './LLM';
import { logger } from '../config/logger';
import { runAgenticLoop, IMCPProvider, mergeToolRegistries } from './MCPProvider';

export interface ClaudeConfig {
  apiKey: string;
  model?: string;
}

const DEFAULT_MAX_TOKENS = 8192;

/**
 * Claude LLM implementation using Anthropic's Messages API
 */
export class Claude implements LLMProvider {
  private static totalTokensAccumulated: number = 0;
  private client: Anthropic;
  private model: string;

  constructor(claudeConfig: ClaudeConfig) {
    this.client = new Anthropic({ apiKey: claudeConfig.apiKey });
    this.model = claudeConfig.model || 'claude-sonnet-5';
    logger.info('Claude LLM initialized successfully', { model: this.model });
  }

  /**
   * Send a request to the Claude API
   */
  async ask(prompt: string, systemPrompt: string, mcps?: IMCPProvider[]): Promise<ILLMResponse> {
    try {
      return await this.callClaudeAPI(prompt, systemPrompt, mcps);
    } catch (error) {
      logger.error('Error calling Claude API', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw new Error(`Failed to get response from Claude: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Call Claude API with system prompt, user prompt, and an MCP-backed tool loop
   */
  private async callClaudeAPI(userPrompt: string, systemPrompt: string, mcps?: IMCPProvider[]): Promise<ILLMResponse> {
    // Build tools array from MCP providers
    const claudeTools: Anthropic.Tool[] = (mcps ?? []).flatMap(mcp =>
      mcp.tools.map(tool => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.parameters as Anthropic.Tool.InputSchema
      }))
    );
    const toolRegistry = mergeToolRegistries(mcps ?? []);

    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: userPrompt }];

    let inputTokens = 0;
    let outputTokens = 0;

    logger.debug('Sending initial message to Claude');
    let response = await this.client.messages.create({
      model: this.model,
      max_tokens: DEFAULT_MAX_TOKENS,
      system: systemPrompt,
      messages,
      ...(claudeTools.length > 0 ? { tools: claudeTools } : {})
    });
    inputTokens += response.usage.input_tokens;
    outputTokens += response.usage.output_tokens;

    // Handle tool calls using the shared agentic loop driver
    response = await runAgenticLoop<Anthropic.Message, Anthropic.ToolUseBlock, Anthropic.ToolResultBlockParam>(
      'Claude',
      response,
      toolRegistry,
      {
        getToolRequests: (res) =>
          res.stop_reason === 'tool_use'
            ? res.content.filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
            : [],
        extractReq: (toolUse) => ({ name: toolUse.name, args: toolUse.input }),
        formatRes: (toolUse, output, isError) => ({
          type: 'tool_result',
          tool_use_id: toolUse.id,
          content: output,
          is_error: isError
        }),
        sendToolResponses: async (prevResponse, toolResults) => {
          messages.push({ role: 'assistant', content: prevResponse.content });
          messages.push({ role: 'user', content: toolResults });

          logger.debug('Sending tool results to Claude');
          const nextResponse = await this.client.messages.create({
            model: this.model,
            max_tokens: DEFAULT_MAX_TOKENS,
            system: systemPrompt,
            messages,
            ...(claudeTools.length > 0 ? { tools: claudeTools } : {})
          });

          inputTokens += nextResponse.usage.input_tokens;
          outputTokens += nextResponse.usage.output_tokens;
          return nextResponse;
        }
      }
    );

    const textBlock = response.content.find(
      (block): block is Anthropic.TextBlock => block.type === 'text'
    );

    const callTotalTokens = inputTokens + outputTokens;
    Claude.totalTokensAccumulated += callTotalTokens;

    logger.debug('Claude API response received', {
      inputTokens,
      outputTokens,
      callTotalTokens,
      totalTokensAccumulated: Claude.totalTokensAccumulated
    });

    return {
      content: textBlock?.text ?? '',
      inputTokens,
      outputTokens,
      totalTokens: callTotalTokens,
      totalTokensAccumulated: Claude.totalTokensAccumulated
    };
  }
}
