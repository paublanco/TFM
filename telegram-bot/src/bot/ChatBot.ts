import { Telegraf, Context } from 'telegraf';
import { message } from 'telegraf/filters';
import { logger } from '../config/logger';
import { Project } from '../project/Project';

export class ChatBot {
  private bot: Telegraf;
  private botUsername: string | undefined;

  constructor(token: string) {
    this.bot = new Telegraf(token);
    this.setupHandlers();
  }

  private setupHandlers(): void {
    // Log all updates for debugging
    this.bot.use((ctx, next) => {
      logger.debug('Received update', { 
        type: ctx.updateType,
        userId: ctx.from?.id,
        chatId: ctx.chat?.id,
        chatType: ctx.chat?.type,
        content: ctx.message ? (ctx.message as any).text : JSON.stringify(ctx.update)
      });
      return next();
    });

    // Handle commands
    this.bot.on(message('text'), async (ctx) => {
      const text = ctx.message.text;
      const chatType = ctx.chat.type;

      // Handle private chats - only respond that bot works in groups
      if (chatType === 'private') {
        await ctx.reply('This bot is primarily designed for group chats. Some commands may still work here, but normal messages are ignored.');
        return;
      }

      // Handle group chats
      const chatId = ctx.chat.id;
      const project = await Project.getProject(chatId);

      try {
        // Check if it's a command
        if (text.startsWith('/')) {
          const parts = text.split(' ');
          const commandPart = parts[0].substring(1); // Remove '/'
        
          // Handle command with bot username (e.g., /start@botname)
          const [command] = commandPart.split('@');
          const restText = parts.slice(1).join(' ');
        
          await project.onCommand(ctx, command, restText);
          return;
        }

        // Check if it's a mention
        if (await this.isMentioned(ctx, text)) {
          await project.onMention(ctx, text);
          return;
        }

        // Regular message
        await project.onMessage(ctx, text);
      } catch (error) {
        logger.error('Error handling message', {
          error: error instanceof Error ? error.message : String(error),
          chatId,
          text
        });
      }
    });
  }

  /**
   * Check if the bot is mentioned in the message
   */
  private async isMentioned(ctx: Context, text: string): Promise<boolean> {
    // Get bot username if not already cached
    if (!this.botUsername) {
      try {
        const me = await this.bot.telegram.getMe();
        this.botUsername = me.username;
      } catch (error) {
        logger.error('Failed to get bot info', { 
          error: error instanceof Error ? error.message : String(error) 
        });
        return false;
      }
    }

    // Check if message contains @botusername
    if (this.botUsername && text.includes(`@${this.botUsername}`)) {
      return true;
    }

    // Check if message has entities with mentions of the bot
    if (ctx.message && 'entities' in ctx.message && ctx.message.entities) {
      for (const entity of ctx.message.entities) {
        if (entity.type === 'mention' || entity.type === 'text_mention') {
          // Extract the mentioned username from the text
          const mentionText = text.substring(entity.offset, entity.offset + entity.length);
          if (mentionText === `@${this.botUsername}`) {
            return true;
          }
        }
      }
    }

    return false;
  }

  /**
   * Start the bot
   */
  async launch(): Promise<void> {
    await this.bot.launch();
    logger.info('Bot started successfully');
    
    // Get bot info
    try {
      const me = await this.bot.telegram.getMe();
      this.botUsername = me.username;
      logger.info('Bot info', { username: me.username, id: me.id });
    } catch (error) {
      logger.error('Failed to get bot info', { 
        error: error instanceof Error ? error.message : String(error) 
      });
    }
  }

  /**
   * Stop the bot
   */
  stop(reason?: string): void {
    this.bot.stop(reason);
    logger.info('Bot stopped', { reason });
  }

  /**
   * Get the Telegraf bot instance (for advanced use cases)
   */
  getBot(): Telegraf {
    return this.bot;
  }
}
