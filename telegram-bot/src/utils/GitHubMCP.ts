import { env } from '../config/environment';
import { MCPTool } from '../llm/MCPProvider';
import { GitHubWatcher, GitHubWatcherCommit } from './GitHubWatcher';

interface MCPCallToolRequest {
  name: string;
  arguments?: unknown;
}

interface MCPTextContent {
  type: 'text';
  text: string;
}

interface MCPCallToolResponse {
  content: MCPTextContent[];
}

interface GitHubMCPArgs {
  repository: string;
  lastKnownCommitSha?: string | null;
  perPage?: number;
}

interface LocalMCPClient {
  callTool(request: MCPCallToolRequest): Promise<MCPCallToolResponse>;
  listTools(): Promise<{ tools: Array<{ name: string; description: string; inputSchema: unknown }> }>;
  close(): Promise<void>;
}

/**
 * Lightweight in-process MCP wrapper around GitHubWatcher.
 * Exposes a single tool so LLM agents can fetch new commits from GitHub.
 */
export class GitHubMCP {
  readonly name = 'github';
  readonly client: LocalMCPClient;
  readonly tools: MCPTool[];
  readonly toolRegistry: Map<string, { client: LocalMCPClient; toolName: string }>;

  private readonly token: string;
  private static readonly TOOL_NAME = 'get_commits';

  constructor(token?: string) {
    const resolvedToken = (token ?? env.GITHUB_TOKEN ?? '').trim();
    if (!resolvedToken) {
      throw new Error('GitHubMCP requires a GitHub token (pass it explicitly or set GITHUB_TOKEN).');
    }

    this.token = resolvedToken;

    const geminiToolName = `${this.name}__${GitHubMCP.TOOL_NAME}`;
    this.tools = [
      {
        name: geminiToolName,
        description: 'Return new commits for a GitHub repository using owner/repo format.',
        parameters: {
          type: 'object',
          properties: {
            repository: {
              type: 'string',
              description: 'Repository full name in owner/repo format.'
            },
            lastKnownCommitSha: {
              type: 'string',
              description: 'Last known commit SHA. Use null or omit on first call.'
            },
            perPage: {
              type: 'number',
              description: 'Optional GitHub page size (1-100). Defaults to 100.'
            }
          },
          required: ['repository']
        }
      }
    ];

    this.client = {
      callTool: async ({ name, arguments: args }: MCPCallToolRequest): Promise<MCPCallToolResponse> => {
        if (name !== GitHubMCP.TOOL_NAME) {
          return {
            content: [{ type: 'text', text: `Unknown tool: ${name}` }]
          };
        }

        try {
          const parsedArgs = this.parseArgs(args);
          const watcher = new GitHubWatcher(this.token, parsedArgs.repository, parsedArgs.perPage ?? 100);
          const commits = await watcher.getCommits(parsedArgs.lastKnownCommitSha ?? null);

          return {
            content: [{
              type: 'text',
              text: JSON.stringify(
                {
                  repository: parsedArgs.repository,
                  count: commits.length,
                  commits: this.toSerializableCommits(commits)
                },
                null,
                2
              )
            }]
          };
        } catch (error) {
          return {
            content: [{
              type: 'text',
              text: `GitHub MCP error: ${error instanceof Error ? error.message : String(error)}`
            }]
          };
        }
      },
      listTools: async () => ({
        tools: [{
          name: GitHubMCP.TOOL_NAME,
          description: 'Get new commits for a GitHub repository.',
          inputSchema: {
            type: 'object',
            properties: {
              repository: { type: 'string' },
              lastKnownCommitSha: { type: 'string' },
              perPage: { type: 'number' }
            },
            required: ['repository']
          }
        }]
      }),
      close: async () => undefined
    };

    this.toolRegistry = new Map([
      [geminiToolName, { client: this.client, toolName: GitHubMCP.TOOL_NAME }]
    ]);
  }

  async close(): Promise<void> {
    await this.client.close();
  }

  private parseArgs(raw: unknown): GitHubMCPArgs {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Arguments must be an object.');
    }

    const args = raw as Record<string, unknown>;
    const repository = typeof args.repository === 'string' ? args.repository.trim() : '';
    if (!repository) {
      throw new Error('repository is required.');
    }

    const lastKnownCommitSha = typeof args.lastKnownCommitSha === 'string'
      ? args.lastKnownCommitSha.trim()
      : null;

    const perPage = args.perPage === undefined
      ? undefined
      : Number.parseInt(String(args.perPage), 10);

    if (perPage !== undefined && (!Number.isInteger(perPage) || perPage < 1 || perPage > 100)) {
      throw new Error('perPage must be an integer between 1 and 100.');
    }

    return {
      repository,
      lastKnownCommitSha: lastKnownCommitSha || null,
      perPage
    };
  }

  private toSerializableCommits(commits: GitHubWatcherCommit[]): GitHubWatcherCommit[] {
    return commits.map((commit) => ({
      sha: commit.sha,
      subject: commit.subject,
      comments: commit.comments,
      author: {
        login: commit.author.login,
        name: commit.author.name,
        email: commit.author.email
      },
      committedAt: commit.committedAt
    }));
  }
}
