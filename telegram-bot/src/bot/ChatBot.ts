import { Telegraf, Context } from 'telegraf';
import { message } from 'telegraf/filters';
import { logger } from '../config/logger';
import { env } from '../config/environment';
import { MentionThreadMessage, Project } from '../project/Project';
import { MessageRecord, MsgHistory } from './MsgHistory';

export class ChatBot {
  private static readonly TELEGRAM_MAX_MESSAGE_LENGTH = 4096;
  private static readonly TELEGRAM_SAFE_CHUNK_LENGTH = 3900;

  private bot: Telegraf;
  private botUsername: string | undefined;
  private readonly msgHistory: MsgHistory;

  constructor(token: string) {
    this.bot = new Telegraf(token, {
      handlerTimeout: env.TELEGRAM_HANDLER_TIMEOUT_SECONDS * 1000
    });
    this.msgHistory = new MsgHistory();
    this.setupHandlers();
  }

  /**
   * Get the bot username
   * Returns undefined if not yet fetched
   */
  getBotUsername(): string | undefined {
    return this.botUsername;
  }

  private setupHandlers(): void {
    this.bot.catch((error, ctx) => {
      logger.error('Unhandled Telegraf error while processing update', {
        error: error instanceof Error ? error.message : String(error),
        updateType: ctx.updateType,
        chatId: ctx.chat?.id,
        userId: ctx.from?.id
      });
    });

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
      const botUsername = this.getBotUsername() || 'unknown_bot';

      // Handle private chats - only respond that bot works in groups
      if (chatType === 'private') {
        await ctx.reply('This bot is primarily designed for group chats. Some commands may still work here, but normal messages are ignored.');
        return;
      }

      // Handle group chats
      const chatId = ctx.chat.id;
      const project = await Project.getProject(chatId);
      const currentMessageRecord = this.toMessageRecord(ctx.message, chatId);

      let botRepliedToCurrentMessage = false;
      const originalSendMessage = ctx.telegram.sendMessage.bind(ctx.telegram);
      ctx.telegram.sendMessage = async (...args) => {
        const [targetChatId, textArg, extraArg] = args;

        if (typeof textArg === 'string' && textArg.length > ChatBot.TELEGRAM_MAX_MESSAGE_LENGTH) {
          const chunks = this.splitMessageForTelegram(textArg);

          let firstResult: Awaited<ReturnType<typeof originalSendMessage>> | undefined;
          let lastResult: Awaited<ReturnType<typeof originalSendMessage>> | undefined;

          for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            const chunkExtra = this.buildChunkExtra(extraArg, i > 0);
            const sent = await originalSendMessage(targetChatId as any, chunk, chunkExtra as any);

            if (!firstResult) {
              firstResult = sent;
            }

            lastResult = sent;
          }

          const result = firstResult ?? await originalSendMessage(...args);

          if (targetChatId === chatId) {
            botRepliedToCurrentMessage = true;

            const replyToId = this.extractReplyToMessageIdFromSendMessageArgs(args, result);
            this.ensureMessageExists(chatId, replyToId, currentMessageRecord, ctx);

            if (firstResult) {
              this.msgHistory.addMessage(this.toMessageRecord(firstResult, chatId, replyToId));
            }

            if (lastResult && firstResult && lastResult.message_id !== firstResult.message_id) {
              this.msgHistory.addMessage(this.toMessageRecord(lastResult, chatId));
            }
          }

          return result;
        }

        const result = await originalSendMessage(...args);

        if (targetChatId === chatId) {
          botRepliedToCurrentMessage = true;

          const replyToId = this.extractReplyToMessageIdFromSendMessageArgs(args, result);
          this.ensureMessageExists(chatId, replyToId, currentMessageRecord, ctx);
          this.msgHistory.addMessage(this.toMessageRecord(result, chatId, replyToId));
        }

        return result;
      };

      try {
        // Check if this is a reply to a bot message
        let isReplyToBot = false;
        if (ctx.message && 'reply_to_message' in ctx.message && ctx.message.reply_to_message) {
          const replyToMessage = ctx.message.reply_to_message;
          const isBotMessage = replyToMessage.from?.id === ctx.botInfo.id;
          
          if (isBotMessage) {
            isReplyToBot = true;

            if (this.getMessageFromHistory(chatId, replyToMessage.message_id) === null) {
              this.msgHistory.addMessage(this.toMessageRecord(replyToMessage, chatId));
            }

            this.msgHistory.addMessage(currentMessageRecord);

        //   // Build message history chain
        //   const messageHistory: Array<{
        //     text: string | null;
        //     from: string;
        //     messageId: number;
        //     date: number;
        //   }> = [];
          
        //   // Start from the current reply and go backwards
        //   let currentMsg: any = replyToMessage;
        //   while (currentMsg) {
        //     const msgText = 'text' in currentMsg ? currentMsg.text : null;
        //     const fromInfo = currentMsg.from?.id === ctx.botInfo.id ? 'bot' : 
        //                    (currentMsg.from?.username || currentMsg.from?.first_name || 'unknown');
            
        //     messageHistory.push({
        //       text: msgText,
        //       from: fromInfo,
        //       messageId: currentMsg.message_id,
        //       date: currentMsg.date
        //     });
            
        //     // Move to the previous message in the chain
        //     currentMsg = ('reply_to_message' in currentMsg && currentMsg.reply_to_message) 
        //                 ? currentMsg.reply_to_message 
        //                 : null;
        //   }
          
        //   logger.info('Reply to bot message detected with history', {
        //     chatId,
        //     userId: ctx.from?.id,
        //     username: ctx.from?.username,
        //     userReply: text,
        //     messageHistory: messageHistory,
        //     historyLength: messageHistory.length
        //   });
          }
        }

        // Check if it's a command
        if (text.startsWith('/')) {
          const parts = text.split(' ');
          const commandPart = parts[0].substring(1); // Remove '/'
        
          // Handle command with bot username (e.g., /start@botname)
          const [command] = commandPart.split('@');
          const restText = parts.slice(1).join(' ');
        
          await project.onCommand(ctx, command, restText);

          if (botRepliedToCurrentMessage) {
            this.msgHistory.addMessage(currentMessageRecord);
          }

          return;
        }

        // If it's a reply to bot, treat as mention
        if (isReplyToBot) {
          const threadHistory = this.getThreadHistory(chatId, currentMessageRecord.msg_id);
          await project.onMention(ctx, text, botUsername, threadHistory);

          if (botRepliedToCurrentMessage) {
            this.msgHistory.addMessage(currentMessageRecord);
          }

          return;
        }

        // Check if it's a mention
        if (await this.isMentioned(ctx, text)) {
          await project.onMention(ctx, text, botUsername);

          if (botRepliedToCurrentMessage) {
            this.msgHistory.addMessage(currentMessageRecord);
          }

          return;
        }

        // Regular message
        await project.onMessage(ctx, text);

        if (botRepliedToCurrentMessage) {
          this.msgHistory.addMessage(currentMessageRecord);
        }
      } catch (error) {
        logger.error('Error handling message', {
          error: error instanceof Error ? error.message : String(error),
          chatId,
          text
        });
      } finally {
        ctx.telegram.sendMessage = originalSendMessage;
      }
    });

    this.bot.on('callback_query', async (ctx) => {
      try {
        const callbackMessage = 'message' in ctx.callbackQuery ? ctx.callbackQuery.message : undefined;
        if (!callbackMessage || !('chat' in callbackMessage)) {
          await ctx.answerCbQuery('Unsupported callback context.');
          return;
        }

        const chatId = callbackMessage.chat.id;
        const project = await Project.getProject(chatId);
        await project.onCallbackQuery(ctx);
      } catch (error) {
        logger.error('Error handling callback query', {
          error: error instanceof Error ? error.message : String(error),
          chatId: ctx.chat?.id,
          userId: ctx.from?.id
        });

        await ctx.answerCbQuery('Failed to process action. Please try again.').catch(() => undefined);
      }
    });
  }

  private toMessageRecord(
    message: {
      message_id: number;
      from?: { id: number };
      text?: string;
      date?: number;
      reply_to_message?: { message_id: number };
    },
    chatId: number,
    forcedReplyToId?: number | null
  ): MessageRecord {
    return {
      chat_id: chatId,
      msg_id: message.message_id,
      from: message.from?.id ?? 0,
      text: typeof message.text === 'string' ? message.text : null,
      msg_timestamp: message.date ?? Math.floor(Date.now() / 1000),
      reply_to_id: forcedReplyToId ?? message.reply_to_message?.message_id ?? null
    };
  }

  private extractReplyToMessageIdFromSendMessageArgs(
    args: unknown[],
    sentMessage: { reply_to_message?: { message_id: number } }
  ): number | null {
    const extra = args.length > 2 && typeof args[2] === 'object' && args[2] !== null
      ? args[2] as {
        reply_parameters?: { message_id?: unknown };
        reply_to_message_id?: unknown;
      }
      : undefined;

    const fromReplyParameters = extra?.reply_parameters?.message_id;
    if (typeof fromReplyParameters === 'number') {
      return fromReplyParameters;
    }

    const fromReplyToMessageId = extra?.reply_to_message_id;
    if (typeof fromReplyToMessageId === 'number') {
      return fromReplyToMessageId;
    }

    const fromMessage = sentMessage.reply_to_message?.message_id;
    return typeof fromMessage === 'number' ? fromMessage : null;
  }

  private splitMessageForTelegram(text: string): string[] {
    const chunks: string[] = [];
    let remaining = text;

    while (remaining.length > ChatBot.TELEGRAM_MAX_MESSAGE_LENGTH) {
      const splitIndex = this.findBestSplitIndex(remaining, ChatBot.TELEGRAM_SAFE_CHUNK_LENGTH);
      chunks.push(remaining.slice(0, splitIndex));
      remaining = remaining.slice(splitIndex);
    }

    if (remaining.length > 0) {
      chunks.push(remaining);
    }

    return chunks.length > 0 ? chunks : [''];
  }

  private findBestSplitIndex(text: string, preferredLimit: number): number {
    const hardLimit = Math.min(ChatBot.TELEGRAM_MAX_MESSAGE_LENGTH, text.length);
    const initial = Math.min(preferredLimit, hardLimit);

    const newlineIndex = text.lastIndexOf('\n', initial);
    if (newlineIndex > 0) {
      return newlineIndex + 1;
    }

    const spaceIndex = text.lastIndexOf(' ', initial);
    if (spaceIndex > 0) {
      return spaceIndex + 1;
    }

    return initial;
  }

  private buildChunkExtra(extraArg: unknown, isFollowUpChunk: boolean): unknown {
    if (!extraArg || typeof extraArg !== 'object') {
      return extraArg;
    }

    if (!isFollowUpChunk) {
      return extraArg;
    }

    const base = { ...(extraArg as Record<string, unknown>) };
    delete base.reply_parameters;
    delete base.reply_to_message_id;
    return base;
  }

  private getMessageFromHistory(chatId: number, msgId: number): MessageRecord | null {
    return this.msgHistory.getMessage(chatId, msgId);
  }

  private getThreadHistory(chatId: number, msgId: number): MentionThreadMessage[] {
    return this.msgHistory.getMessageWithAncestors(chatId, msgId);
  }

  private ensureMessageExists(
    chatId: number,
    msgId: number | null,
    currentMessageRecord: MessageRecord,
    ctx: Context
  ): void {
    if (msgId === null) {
      return;
    }

    if (this.getMessageFromHistory(chatId, msgId) !== null) {
      return;
    }

    if (msgId === currentMessageRecord.msg_id) {
      this.msgHistory.addMessage(currentMessageRecord);
      return;
    }

    if (ctx.message && 'reply_to_message' in ctx.message && ctx.message.reply_to_message) {
      const replyToMessage = ctx.message.reply_to_message;
      if (replyToMessage.message_id === msgId) {
        this.msgHistory.addMessage(this.toMessageRecord(replyToMessage, chatId));
      }
    }
  }

  /**
   * Check if the bot is mentioned in the message
   */
  private async isMentioned(ctx: Context, text: string): Promise<boolean> {
    // botUsername should always be set from launch() - if not, bot is misconfigured
    if (!this.botUsername) {
      logger.warn('isMentioned called but botUsername not set - bot may not have launched properly');
      return false;
    }

    // Check if message contains @botusername
    if (text.includes(`@${this.botUsername}`)) {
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
    // Get bot info BEFORE launching
    try {
      const me = await this.bot.telegram.getMe();
      this.botUsername = me.username;
      logger.info('Bot info', { username: me.username, id: me.id });
    } catch (error) {
      logger.error('Failed to get bot info', { 
        error: error instanceof Error ? error.message : String(error) 
      });
      throw error; // Throw so we know initialization failed
    }
    
    // NOW launch the bot with botUsername already set
    await this.bot.launch();
    logger.info('Bot started successfully');
  }

  /**
   * Stop the bot
   */
  stop(reason?: string): void {
    this.msgHistory.close();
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
