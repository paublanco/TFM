import { logger } from '../config/logger';
import { GeminiConfig } from '../llm/Gemini';
import { ILLMResponse, LLMAgent, LLMProvider, LLMThreadHistoryMessage } from '../llm/LLM';
import { IMCPProvider } from '../llm/MCPProvider';
import { TrelloMCPProvider } from '../llm/TrelloMCPProvider';
import { ProjectData, ProjectUserData, userDataToSafeLLMUserData } from '../project/types';



export class TasksAgent extends LLMAgent {
  private trelloMCP: IMCPProvider | null = null;
  private trelloInitialization: Promise<void>;

  constructor(_config: GeminiConfig, provider: LLMProvider, systemPrompt: string) {
    super({ systemPrompt }, provider);
    this.trelloInitialization = this.initializeTrello();
  }

  /**
   * Initialize Trello MCP for this agent
   */
  private async initializeTrello(): Promise<void> {
    try {
      this.trelloMCP = await TrelloMCPProvider.initialize();
      if (this.trelloMCP) {
        logger.info('TasksAgent initialized with Trello MCP');
      }
    } catch (error) {
      logger.warn('Failed to initialize Trello MCP in TasksAgent', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  async askPlanning(
    prompt: string,
    projectData: ProjectData,
    botUserName: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<ILLMResponse> {
    await this.trelloInitialization;

    const fullPrompt = this.buildPrompt(prompt, projectData, botUserName, askerUser, threadHistory);
    logger.debug('Asking PlanningAgent with prompt', { fullPrompt });

    // Use askWithMCPs if Trello MCP is available, otherwise use regular ask
    const mcps = this.trelloMCP ? [this.trelloMCP] : undefined;
    const response = await this.askWithMCPs(fullPrompt, mcps);
    logger.debug('PlanningAgent token usage', {
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    });

    // Parse the response to extract user message and Trello updates
    return this.parseResponse(response);
  }

  /**
   * Build an enhanced prompt with project info and question with asker identification
   */
  // TODO: unify with ConfigAgent
  private buildPrompt(
    prompt: string,
    projectData: ProjectData,
    botUserName: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): string {
    const projectInfo = {
      ...projectData,
      statement: projectData.statement || '',
      users: projectData.users.map(userDataToSafeLLMUserData)
    };
    let enhancedPrompt = `<project_info>\n${JSON.stringify(projectInfo, null, 2)}\n</project_info>`;

    const promptWithContext = this.buildThreadContextText(prompt, threadHistory);

    if (askerUser) {
      enhancedPrompt += `\n\n<user_question uuid_asker="${askerUser.uuid}" bot_name="${botUserName}">\n${promptWithContext}\n</user_question>`;
    } else {
      enhancedPrompt += `\n\n<user_question uuid_asker="unknown" bot_name="${botUserName}">\n${promptWithContext}\n</user_question>`;
    }

    return enhancedPrompt;
  }

  /**
   * Parse LLM response to extract intention and user message
   */
  private parseResponse(response: ILLMResponse): ILLMResponse {
    return {
      content: response.content,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    };
  }

  /**
   * Close Trello MCP connection (call before shutting down the application)
   */
  async closeTrello(): Promise<void> {
    await this.trelloInitialization;

    if (this.trelloMCP) {
      await this.trelloMCP.close();
      logger.info('Trello MCP connection closed');
    }
  }
}

