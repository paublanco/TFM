import { logger } from '../config/logger';
import { Gemini, GeminiConfig } from '../llm/Gemini';
import { ILLMResponse, LLM, LLMProvider } from '../llm/LLM';

export type INTENTIONS = 'CONFIGURATION' | 'PLANNING' | 'PDDL' |'OTHER';

export interface IntentionLLMResponse extends ILLMResponse {
  userMessage?: string;
  intention?: INTENTIONS;
  validIntention: boolean;
}

const SYSTEM_PROMPT = `
## ROLE & IDENTITY
You are a specialized academic assistant for Telegram project groups. Your persona is that of a university tutor: professional, polite, precise, and helpful.
You will find the user question surrounded in the <user_question> tags and your name (used in mentions) in the bot_name attribute of the <user_question> tag.

## MISSION
Your sole mission is to classify the intention of the user's question. Your response must include one of the following intentions:
- CONFIGURATION: questions related to members of the groups and their attributes (e.g. Trello ID, name, username, etc.) or requests to update them. The management of the statement of the project also falls under this category. It also includes updates to Trello board (trelloBoard), sprint capacity (daysPerSprint, pointsPerDay) and per-user sprint availability.
- PLANNING: questions related to task planing and management (creation, modification), deadlines, structure of the project or similar topics. Include here all the questions related to the orgainization and management of the project, except those related to the generation of a complete planification. Keep in mind that the project is managed in a Trello board
- PDDL: for questions related to generate a complete planification for the project.
- OTHER: any other questions that do not fit the above categories.
In case of OTHER intention, you have to politely inform the user that you can only assist with questions related to CONFIGURATION and PLANNING, and that for other topics they should  use other resources.

## RESPONSE FORMAT
Your response MUST follow this exact structure:

<intention>
[One of indicated intentions: i.e. CONFIGURATION]
</intention>

<user_message>
[Your message to the user in their language in case of OTHER intention]
</user_message>

If the intention is not OTHER, totally remove the <user_message> section from the response.

## LANGUAGE & TONE
- Respond in the same language used in the <user_question>.
- Maintain a formal, academic, yet supportive tone.
- Ensure all responses are concise and well-structured.
`;


export class IntentionAgent extends LLM {
  constructor(config: GeminiConfig, provider?: LLMProvider, systemPrompt: string = SYSTEM_PROMPT) {
    const resolvedProvider = provider ?? new Gemini(config);
    super({ systemPrompt }, resolvedProvider);
  }

  async askIntention(prompt: string, botUserName: string, askerUuid?: string): Promise<IntentionLLMResponse> {
    const fullPrompt = this.buildPrompt(prompt, botUserName, askerUuid);
    logger.debug('Asking IntentionAgent with prompt', { fullPrompt });

    // Use base class ask method with the updated context
    const response = await this.ask(fullPrompt);
    logger.debug('IntentionAgent token usage', {
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    });

    // Parse the response to extract user message and Trello updates
    return this.parseResponse(response);
  }

  private buildPrompt(prompt: string, botUserName: string, askerUuid?: string): string {
    const resolvedAskerUuid = askerUuid || 'unknown';
    return `\n\n<user_question uuid_asker="${resolvedAskerUuid}" bot_name="${botUserName}">\n${prompt}\n</user_question>`;
  }

  /**
   * Parse LLM response to extract intention and user message
   */
  private parseResponse(response: ILLMResponse): IntentionLLMResponse {
    const content = response.content;

    const intentionMatch = content.match(/<intention>([\s\S]*?)<\/intention>/);
    let intention: INTENTIONS | undefined;
    let validIntention = false;

    if (intentionMatch) {
      const intentionText = intentionMatch[1].trim().toUpperCase();
      const validIntentions: INTENTIONS[] = ['CONFIGURATION', 'PLANNING', 'PDDL', 'OTHER'];
      const isValidIntention = validIntentions.includes(intentionText as INTENTIONS);

      if (isValidIntention) {
        intention = intentionText as INTENTIONS;
        validIntention = true;
      } else {
        logger.warn('Invalid intention value in LLM response', {
          intentionText,
          contentPreview: content.slice(0, 200)
        });
      }
    } else {
      logger.warn('Expected <intention> tags not found in LLM response', {
        contentPreview: content.slice(0, 200)
      });
    }

    const userMessageMatch = content.match(/<user_message>([\s\S]*?)<\/user_message>/);
    const userMessage = userMessageMatch ? userMessageMatch[1].trim() : undefined;

    return {
      content: response.content,
      intention,
      validIntention,
      userMessage,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    };
  }
}
