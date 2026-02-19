import { Gemini, GeminiConfig } from './Gemini';
import { logger } from '../config/logger';
import { UserData } from '../project/types';
import { ILLMResponse } from './LLM';

// TODO: Parametrize somehow the bot name
const SYSTEM_PROMPT = `
You are a helpful assistant in a Telegram group. Your name is @tfm_pau_bot.
Your mission is to answer ONLY questions related to the information related to the members of a project.
You will find the information of the members in a JSON surrounded by <project_info> tags.
The specific question of the user will be surrounded by <user_question> tags.
Answer the question using ONLY the information provided in the project info. If you don't know the answer, say you don't know.
Use the language that an academic tutor would use. If possible use the same language as the user question. Always be polite and helpful.
`;


// export interface ProjectInfo {
//     chatId: number;
//     userCount: number;
//     activeUserNames?: string[];
// }

/**
 * GeminiProject extends Gemini with project-specific functionality
 * Provides methods to ask questions with project context
 */
export class GeminiProject extends Gemini {

    constructor(config: GeminiConfig) {
        // Initialize with project-aware system prompt
        super(config, {systemPrompt: SYSTEM_PROMPT});
    }

    /**
     * Ask a question with project context
     * @param prompt User prompt to ask
     * @param users Updated project information
     * @returns Response with content and token usage
     */
    async askProject(prompt: string, users: UserData[]): Promise<ILLMResponse> {
        const fullPrompt = this.buildPrompt(prompt, users);
        logger.debug('Asking GeminiProject with prompt', { fullPrompt });
        // Use parent class ask method with the updated context
        return this.ask(fullPrompt);
    }

    /**
     * Build an enhanced system prompt (static version for use in constructor)
     */
    private buildPrompt(prompt: string, users: UserData[]): string {
        let enhancedPrompt = `<project_info>\n${JSON.stringify(users, null, 2)}\n</project_info>\n\n<user_question>\n${prompt}\n</user_question>`;
        return enhancedPrompt;
    }
}
