import { logger } from '../config/logger';
import { Gemini, GeminiConfig } from '../llm/Gemini';
import { ILLMResponse, LLM, LLMProvider } from '../llm/LLM';
import { IMCPProvider } from '../llm/MCPProvider';
import { TrelloMCPProvider } from '../llm/TrelloMCPProvider';
import { GitHubMCP } from '../utils/GitHubMCP';
import { ProjectData, userDataToSafeLLMUserData } from '../project/types';

const SYSTEM_PROMPT = `
You are an assistant that can answer questions about GitHub and Trello.
Use the available tools when needed to fetch up-to-date information.
If information is unavailable through the tools, clearly say so.
Keep responses concise and accurate.

You will receive two input blocks:
- <project_info_format>: schema of project data.
- <project_info>: actual project data in JSON.

Important fields:
- trelloBoard: Trello board configured for the project.
- githubRepository: GitHub repository in owner/repo format configured for the project.

When using tools, prioritize trelloBoard and githubRepository from project_info unless the user explicitly asks to use other values.
`;

export class GitHubAgent extends LLM {
  private trelloMCP: IMCPProvider | null = null;
  private githubMCP: GitHubMCP | null = null;
  private readonly mcpInitialization: Promise<void>;

  constructor(config: GeminiConfig, provider?: LLMProvider, systemPrompt: string = SYSTEM_PROMPT) {
    const resolvedProvider = provider ?? new Gemini(config);
    super({ systemPrompt }, resolvedProvider);
    this.mcpInitialization = this.initializeMCPs();
  }

  private async initializeMCPs(): Promise<void> {
    try {
      this.trelloMCP = await TrelloMCPProvider.initialize();
      if (this.trelloMCP) {
        logger.info('GitHubAgent initialized with Trello MCP');
      }
    } catch (error) {
      logger.warn('Failed to initialize Trello MCP in GitHubAgent', {
        error: error instanceof Error ? error.message : String(error)
      });
    }

    try {
      this.githubMCP = new GitHubMCP();
      logger.info('GitHubAgent initialized with GitHub MCP');
    } catch (error) {
      logger.warn('Failed to initialize GitHub MCP in GitHubAgent', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  async ask(prompt: string, projectData?: ProjectData): Promise<ILLMResponse> {
    await this.mcpInitialization;

    const mcps: unknown[] = [];
    if (this.githubMCP) {
      mcps.push(this.githubMCP);
    }
    if (this.trelloMCP) {
      mcps.push(this.trelloMCP);
    }

    const fullPrompt = projectData ? this.buildPrompt(prompt, projectData) : prompt;

    if (mcps.length === 0) {
      return super.ask(fullPrompt);
    }

    return this.askWithMCPs(fullPrompt, mcps);
  }

  private buildPrompt(prompt: string, projectData: ProjectData): string {
    const projectInfo = {
      ...projectData,
      statement: projectData.statement || '',
      users: projectData.users.map(userDataToSafeLLMUserData)
    };

    const projectInfoFormat = `{
  "id": number,
  "statement": string,
  "trelloBoard": string | null,
  "githubRepository": string | null,
  "githubLastCommitSha": string | null,
  "phase": "config" | "planning" | "execution" | null,
  "daysPerSprint": number | null,
  "pointsPerDay": number | null,
  "currentSprint": number | null,
  "currentDayInSprint": number | null,
  "users": [
    {
      "uuid": string,
      "registered": ISODate,
      "last_seen": ISODate,
      "sprint_availability": number | null,
      "telegram": {
        "username": string | null,
        "first_name": string,
        "last_name": string | null
      },
      "trello": {
        "id": string | null
      }
    }
  ]
}`;

    return [
      `<project_info_format>\n${projectInfoFormat}\n</project_info_format>`,
      `<project_info>\n${JSON.stringify(projectInfo, null, 2)}\n</project_info>`,
      `<user_question>\n${prompt}\n</user_question>`
    ].join('\n\n');
  }

  async closeMCPs(): Promise<void> {
    await this.mcpInitialization;

    if (this.trelloMCP) {
      await this.trelloMCP.close();
    }

    if (this.githubMCP) {
      await this.githubMCP.close();
    }
  }
}