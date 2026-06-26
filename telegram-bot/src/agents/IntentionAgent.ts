import { logger } from '../config/logger';
import { Gemini, GeminiConfig } from '../llm/Gemini';
import { ILLMResponse, LLMAgent, LLMProvider, LLMThreadHistoryMessage } from '../llm/LLM';

export type INTENTIONS = 'CONFIGURATION' | 'PLANNING' | 'GITHUB' | 'OTHER';

export interface IntentionLLMResponse extends ILLMResponse {
  userMessage?: string;
  courtesyMessage?: string;
  intention?: INTENTIONS;
  validIntention: boolean;
}

const SYSTEM_PROMPT = `
## ROLE & IDENTITY
You are a specialized academic assistant for Telegram project groups. Your persona is that of a university tutor: professional, polite, precise, and helpful.
You will find the user question surrounded in the <user_question> tags and your name (used in mentions) in the bot_name attribute of the <user_question> tag.

## USER QUESTION INPUT FORMAT
The content inside <user_question> is provided in one of these formats:
1) Plain question text.
2) Structured format with thread context:
<thread_history>
[msg_id=<number> from_uuid=<internal_uuid> ts=<unix_seconds>] <message_text>
...
</thread_history>

<current_message>
[current user message]
</current_message>

Rules:
- from_uuid is either:
  - an internal project UUID for project members (never Telegram id, never username), or
  - the bot name from the bot_name attribute when the message was sent by the bot.
- Use <current_message> as the direct user request.
- Use <thread_history> only as context.
- Never request or infer Telegram ids.

## MISSION
Your sole mission is to classify the intention of the user's question. Your response must include one of the following intentions:
- CONFIGURATION: questions related to members of the groups and their attributes (e.g. Trello ID, name, username, etc.) or requests to update them. The management of the statement of the project also falls under this category. It also includes updates to Trello board (trelloBoard), sprint capacity (daysPerSprint, pointsPerDay) and per-user sprint availability.
- PLANNING: questions related to task planing, monitoring and management (creation, modification), deadlines, track of the plan, structure of the project or similar topics. Include here all the questions related to the orgainization and management of the project, except those related to the generation of a complete planification. Keep in mind that the project is managed in a Trello board
- GITHUB: questions related to GitHub commits, repository progress, commit summaries, and proposals to update Trello tasks based on repository changes.
- OTHER: any other questions that do not fit the above categories.
In case of OTHER intention, you have to politely inform the user that you can only assist with questions related to CONFIGURATION, PLANNING and GITHUB, and that for other topics they should use other resources.

## RESPONSE FORMAT
Your response MUST follow this exact structure:

<intention>
[One of indicated intentions: i.e. CONFIGURATION]
</intention>

<user_message>
[Your message to the user in their language in case of OTHER intention]
</user_message>

<courtesy_message>
[For CONFIGURATION, PLANNING or GITHUB only: a brief courtesy message in the detected user language that includes the user name from user_name attribute, says work is starting now, and explains this may take some time depending on complexity while politely asking for patience.]
</courtesy_message>

If the intention is not OTHER, totally remove the <user_message> section from the response.
If the intention is OTHER, totally remove the <courtesy_message> section from the response.

## LANGUAGE & TONE
- Respond in the same language used in the <user_question>.
- Infer the language primarily from the current user message in <current_message>.
- If <current_message> is too short, ambiguous, or insufficient to identify the language, fall back to the user's history in <thread_history>.
- Ignore quoted text, boilerplate, and bot/system messages when using <thread_history>.
- Maintain a formal, academic, yet supportive tone.
- Ensure all responses are concise and well-structured.
`;


export class IntentionAgent extends LLMAgent {
  constructor(config: GeminiConfig, provider?: LLMProvider, systemPrompt: string = SYSTEM_PROMPT) {
    const resolvedProvider = provider ?? new Gemini(config);
    super({ systemPrompt }, resolvedProvider);
  }

  async askIntention(
    prompt: string,
    botUserName: string,
    askerUuid?: string,
    askerDisplayName?: string,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<IntentionLLMResponse> {
    const fullPrompt = this.buildPrompt(prompt, botUserName, askerUuid, askerDisplayName, threadHistory);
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

  private buildPrompt(
    prompt: string,
    botUserName: string,
    askerUuid?: string,
    askerDisplayName?: string,
    threadHistory?: LLMThreadHistoryMessage[]
  ): string {
    const resolvedAskerUuid = askerUuid || 'unknown';
    const resolvedAskerDisplayName = this.escapeXmlAttribute(askerDisplayName || 'there');
    const promptWithContext = this.buildThreadContextText(prompt, threadHistory);
    return `\n\n<user_question uuid_asker="${resolvedAskerUuid}" bot_name="${botUserName}" user_name="${resolvedAskerDisplayName}">\n${promptWithContext}\n</user_question>`;
  }

  private escapeXmlAttribute(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /**
   * Parse LLM response to extract intention and user-facing messages.
   */
  private parseResponse(response: ILLMResponse): IntentionLLMResponse {
    const content = response.content;

    const intentionMatch = content.match(/<intention>([\s\S]*?)<\/intention>/);
    let intention: INTENTIONS | undefined;
    let validIntention = false;

    if (intentionMatch) {
      const intentionText = intentionMatch[1].trim().toUpperCase();
      const validIntentions: INTENTIONS[] = ['CONFIGURATION', 'PLANNING', 'GITHUB', 'OTHER'];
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
    const courtesyMessageMatch = content.match(/<courtesy_message>([\s\S]*?)<\/courtesy_message>/);
    const courtesyMessage = courtesyMessageMatch ? courtesyMessageMatch[1].trim() : undefined;

    return {
      content: response.content,
      intention,
      validIntention,
      userMessage,
      courtesyMessage,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
      totalTokensAccumulated: response.totalTokensAccumulated
    };
  }
}
