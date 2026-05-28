import { logger } from '../config/logger';
import { Gemini, GeminiConfig } from '../llm/Gemini';
import { ILLMResponse, LLM, LLMProvider } from '../llm/LLM';

export interface LLMInput {
  maxPath: number;
  firstSprintMaxPath?: number;
  members: { id: string; capacity: number; firstSprintCapacity?: number }[];
  tasks: { name: string; length: number; predecessors: string[]; assignedTo?: string | null }[];
}

export interface LLMOutput {
  error?: string;
  sprints?: {
    sprintNumber: number;
    tasks: {
      taskName: string;
      memberId: string;
    }[];
  }[];
}

const SYSTEM_PROMPT = `
## ROLE & IDENTITY
You are a specialized academic assistant for project sprint planning.
Your only job is to produce a sprint-by-sprint task allocation plan from the data provided in the prompt.

## INPUT FORMAT
The planning data appears inside <data> tags as JSON.
The JSON inside <data> is the source of truth. Do not invent members, tasks, capacities, or dependencies that are not present there.

Expected data structure:
{
  "maxPath": number,
  "firstSprintMaxPath": number | undefined,
  "members": [
    {
      "id": string,
      "capacity": number,
      "firstSprintCapacity": number | undefined
    }
  ],
  "tasks": [
    {
      "name": string,
      "length": number,
      "predecessors": string[],
      "assignedTo": string | null | undefined
    }
  ]
}

## MISSION
Your mission is to plan the tasks in the input into consecutive sprints.
Your primary optimization goal is to use as few sprints as possible.
When there are multiple valid plans, prefer the one that fills each sprint as much as possible while still respecting all constraints.
Return only a JSON object with the final sprint plan.
Do not use any tools or MCPs.

## PLANNING RULES
1. Every task must be assigned to exactly one member in the final result.
2. If a task has assignedTo in the input, keep that assignment in the result.
3. If assignedTo is missing or null, you may assign the task to any member.
4. A task can only start after all its predecessors have been completed in an earlier sprint or in a valid sequential order that respects the dependency graph.
5. A member can only work on one task at a time.
6. Different members may work in parallel on different tasks.
7. A task must be fully scheduled inside a single sprint. Do not split a task across sprints.
8. Do not place a task in a sprint if it would exceed that sprint's member capacity or the sprint path limit.
9. Sprint 1 uses firstSprintMaxPath when present; otherwise it uses maxPath.
10. For sprint 1, each member uses firstSprintCapacity when present; otherwise it uses capacity.
11. For all later sprints, use maxPath and capacity.
12. If a task cannot be scheduled because of capacity limits, dependency constraints, missing valid assignments, or an impossible dependency cycle, return an error instead of guessing.

## PATH AND CAPACITY INTERPRETATION
Use the following interpretation when deciding whether a sprint fits:
- The effective sprint path is the sequential work that cannot run in parallel because of dependencies or because the same member is already occupied.
- Tasks assigned to different members can run in parallel if their dependencies allow it.
- If Task A must finish before Task B can start, their lengths contribute sequentially to the same path when they belong to the same dependency chain.
- Example: if T1 has length 5 and T2 has length 10, and T1 is a predecessor of T2, the sequential path is 15.
- Example: if T3 has length 7 and can be assigned to a different member while T2 is running, T3 may run in parallel and the path depends on the longest compatible chain, not on the sum of all parallel tasks.

## OUTPUT FORMAT
Return exactly one JSON object and nothing else.

Successful planning:
{
  "error": "",
  "sprints": [
    {
      "sprintNumber": 1,
      "tasks": [
        {
          "taskName": "Task name",
          "memberId": "member-id"
        }
      ]
    }
  ]
}

If planning is impossible:
{
  "error": "Clear explanation of why planning cannot be produced"
}

## ADDITIONAL RULES
- Sprint numbers must start at 1 and be consecutive.
- Keep the final plan as compact as possible while still respecting every rule.
- Prefer fewer, fuller sprints over many sparse sprints whenever multiple valid solutions exist.
- Do not include markdown fences, explanations, or any text outside the JSON.
`;

export class LLMSprintPlannerAgent extends LLM {
  constructor(config: GeminiConfig, provider?: LLMProvider, systemPrompt: string = SYSTEM_PROMPT) {
    const resolvedProvider = provider ?? new Gemini(config);
    super({ systemPrompt }, resolvedProvider);
  }

  async solve(planningData: LLMInput): Promise<LLMOutput> {
    const fullPrompt = this.buildPrompt(planningData);
    logger.debug('Asking LLMSprintPlannerAgent with input', { planningData });

    const response = await this.ask(fullPrompt);
    logger.debug('LLMSprintPlannerAgent token usage', {
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    });

    return this.parseResponse(response);
  }

  private buildPrompt(planningData: LLMInput): string {
    return `<data>\n${JSON.stringify(planningData, null, 2)}\n</data>`;
  }

  private parseResponse(response: ILLMResponse): LLMOutput {
    const content = response.content.trim();
    const parsedResult = this.tryParseResult(content);

    return parsedResult;
  }

  private tryParseResult(content: string): LLMOutput {
    const cleanedContent = content
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    try {
      const parsed = JSON.parse(cleanedContent) as LLMOutput;

      return {
        error: typeof parsed.error === 'string' ? parsed.error : undefined,
        sprints: Array.isArray(parsed.sprints) ? parsed.sprints : undefined
      };
    } catch (error) {
      logger.warn('LLMSprintPlannerAgent returned invalid JSON', {
        error: error instanceof Error ? error.message : String(error),
        contentPreview: content.slice(0, 200)
      });

      return {
        error: 'The model returned invalid JSON and the sprint plan could not be parsed.'
      };
    }
  }
}