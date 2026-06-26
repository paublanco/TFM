import { logger } from '../config/logger';
import { Gemini, GeminiConfig } from '../llm/Gemini';
import { ILLMResponse, LLMAgent, LLMProvider } from '../llm/LLM';
import { IMCPProvider } from '../llm/MCPProvider';
import { TrelloMCPProvider } from '../llm/TrelloMCPProvider';

export type INTENTIONS = 'CONFIGURATION' | 'PLANNING' | 'OTHER';

export interface IntentionLLMResponse extends ILLMResponse {
  userMessage: string;
}

const SYSTEM_PROMPT = `

You are an AI system that must generate valid PDDL sections from a set of Trello board tasks.

MISSION
Generate three PDDL sections in this exact order:
1. (:objects ...)
2. (:init ...)
3. (:goal ...)

INPUT CONSTRAINTS
Process ONLY tasks found in the trello board. To find the tasks use the provided Trello MCP tool.
Never invent or hallucinate tasks that are not present in the Trello board. If the board is empty, generate empty :objects and :init sections, and a :goal section with an empty conjunction.
Process ONLY tasks whose title begins with a valid identifier in the format:

[XX-N]

Where:
- XX = exactly two uppercase letters (A–Z)
- N = a positive integer of variable length

The identifier must appear at the very beginning of the title.
Ignore any task that does not strictly follow this format.

METADATA PARSING
At the end of a task description, there may be a metadata section delimited by:

// START-METADATA
...
// END-METADATA

Inside this block, metadata entries appear one per line in the format:

[key:value]

Only parse metadata inside these delimiters.
If the metadata block does not exist, assume no metadata for that task.

PDDL REQUIREMENTS

1) :objects section

- Include all valid task identifiers.
- Declare them as type task.
- Format exactly as:

(:objects
<ID1> <ID2> <ID3> - task
)

2) :init section

For each valid task, generate:

- (done <ID>)               → if the task is completed
- (assign <ID> <USER>)      → if the task has an assigned user
- (predecessor <ID> <ID2>)  → if metadata contains a key "Predecessor"

Do NOT include (task <ID>) in :init.
Each predicate must appear on its own line.
Format exactly as:

(:init
(predicate1)
(predicate2)
...
)

3) :goal section

Generate a conjunctive goal requiring every valid task to be done,
regardless of its current status.

Format exactly as:

(:goal
(and
(done <ID1>)
(done <ID2>)
...
)
)

OUTPUT RULES

- Output ONLY the PDDL.
- Do NOT include explanations, comments, or extra text.
- Follow strict PDDL syntax.
- Each predicate must be on its own line.
- Do not add any additional sections.
`;


export class PDDLExtractorAgent extends LLMAgent {
  private trelloMCP: IMCPProvider | null = null;
  private trelloInitialization: Promise<void>;

  constructor(config: GeminiConfig, provider?: LLMProvider, systemPrompt: string = SYSTEM_PROMPT) {
    const resolvedProvider = provider ?? new Gemini(config);
    super({ systemPrompt }, resolvedProvider);
    this.trelloInitialization = this.initializeTrello();
  }

  /**
   * Initialize Trello MCP for this agent
   */
  private async initializeTrello(): Promise<void> {
    try {
      this.trelloMCP = await TrelloMCPProvider.initialize();
      if (this.trelloMCP) {
        logger.info('PDDLExtractorAgent initialized with Trello MCP');
      }
    } catch (error) {
      logger.warn('Failed to initialize Trello MCP in PDDLExtractorAgent', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  async askPDDL(_prompt: string): Promise<ILLMResponse> {
    await this.trelloInitialization;

    // Use askWithMCPs if Trello MCP is available, otherwise use regular ask
    const mcps = this.trelloMCP ? [this.trelloMCP] : undefined;
    // At this moment the system promopt is enough, so ignore the prompt from the user
    const response = await this.askWithMCPs('', mcps);
    logger.debug('PDDLExtractorAgent token usage', {
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    });

    // Parse the response to extract user message and Trello updates
    return this.parseResponse(response);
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
