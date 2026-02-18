import { Context } from 'telegraf';
import { logger } from '../config/logger';

export class Project {
  // Global configuration: chatId mapping shared across all bots
  private static chatIdProjects = new Map<number, Project>();
  
  // Instance properties
  private chatId: number;
  private activeUsers = new Map<number, { 
    id: number; 
    username?: string; 
    first_name: string; 
    last_name?: string; 
    last_seen: Date 
  }>();

  constructor(chatId: number) {
    this.chatId = chatId;
    
    // Register this project instance globally
    Project.chatIdProjects.set(chatId, this);
    
    logger.info('Project created', { chatId });
  }

  static getProject(chatId: number): Project {
    let project = Project.chatIdProjects.get(chatId);
    if (!project) {
      project = new Project(chatId);
    }
    return project;
  }

  /**
   * Track user activity
   */
  private trackUser(ctx: Context): void {
    if (ctx.from) {
      this.activeUsers.set(ctx.from.id, {
        id: ctx.from.id,
        username: ctx.from.username,
        first_name: ctx.from.first_name,
        last_name: ctx.from.last_name,
        last_seen: new Date()
      });
    }
  }

  /**
   * Handle regular messages (not commands or mentions)
   */
  async onMessage(ctx: Context, text: string): Promise<void> {
    this.trackUser(ctx);
    
    // In groups, we don't respond to regular messages to avoid being invasive
    // Only track the user activity
    logger.debug('Message received in group', { 
      chatId: this.chatId, 
      userId: ctx.from?.id, 
      text 
    });
  }

  /**
   * Handle mentions of the bot
   */
  async onMention(ctx: Context, text: string): Promise<void> {
    this.trackUser(ctx);
    
    logger.debug('Bot mentioned', { 
      chatId: this.chatId, 
      userId: ctx.from?.id, 
      text 
    });
    
    // Respond to mentions
    await ctx.reply(`You mentioned me! You said: ${text}`);
  }

  /**
   * Handle commands
   */
  async onCommand(ctx: Context, command: string, text: string): Promise<void> {
    this.trackUser(ctx);
    
    logger.debug('Command received', { 
      chatId: this.chatId, 
      userId: ctx.from?.id, 
      command, 
      text 
    });

    switch (command) {
      case 'start':
        await this.handleStart(ctx);
        break;
      case 'help':
        await this.handleHelp(ctx);
        break;
      case 'echo':
        await this.handleEcho(ctx, text);
        break;
      case 'count':
        await this.handleCount(ctx);
        break;
      case 'admins':
        await this.handleAdmins(ctx);
        break;
      case 'active':
        await this.handleActive(ctx);
        break;
      default:
        logger.warn('Unknown command', { command, chatId: this.chatId });
    }
  }

  private async handleStart(ctx: Context): Promise<void> {
    await ctx.reply('Hello! I am a Telegram bot. What can I do for you?');
  }

  private async handleHelp(ctx: Context): Promise<void> {
    await ctx.reply(`
Available commands:
/start - Start the bot
/help - Show this help
/echo <text> - Repeat the text you send
/count - Count total members in the group (requires bot to be admin)
/admins - List group administrators
/active - List active users tracked by the bot
    `);
  }

  private async handleEcho(ctx: Context, text: string): Promise<void> {
    if (text) {
      await ctx.reply(`Echo: ${text}`);
    } else {
      await ctx.reply('Please send text after /echo');
    }
  }

  private async handleCount(ctx: Context): Promise<void> {
    try {
      const count = await ctx.getChatMembersCount();
      await ctx.reply(`Total members in this group: ${count}`);
    } catch (error) {
      logger.error('Failed to count members', { 
        error: error instanceof Error ? error.message : String(error),
        chatId: this.chatId,
        userId: ctx.from?.id
      });
      
      await ctx.reply('Error: I need to be an administrator to count members or this command only works in groups.');
    }
  }

  private async handleAdmins(ctx: Context): Promise<void> {
    try {
      const admins = await ctx.getChatAdministrators();
      const adminList = admins.map(admin => {
        const user = admin.user;
        return `- ${user.first_name}${user.last_name ? ' ' + user.last_name : ''}${user.username ? ' (@' + user.username + ')' : ''}`;
      }).join('\n');
      await ctx.reply(`Group administrators:\n${adminList}`);
    } catch (error) {
      logger.error('Failed to get administrators', {
        error: error instanceof Error ? error.message : String(error),
        chatId: this.chatId,
        userId: ctx.from?.id
      });
      await ctx.reply('Error: This command only works in groups.');
    }
  }

  private async handleActive(ctx: Context): Promise<void> {
    if (this.activeUsers.size === 0) {
      await ctx.reply('No active users tracked yet. Users will be tracked as they send messages.');
      return;
    }
    
    const userList = Array.from(this.activeUsers.values())
      .map(user => `- ${user.first_name}${user.last_name ? ' ' + user.last_name : ''}${user.username ? ' (@' + user.username + ')' : ''} (last seen: ${user.last_seen.toLocaleString()})`)
      .join('\n');
    
    await ctx.reply(`Active users (${this.activeUsers.size}):\n${userList}`);
  }
}
