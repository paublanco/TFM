import { Context } from 'telegraf';
import { logger } from '../config/logger';
import { env } from '../config/environment';
import { ConfigAgent } from '../agents/ConfigAgent';
import { IntentionAgent } from '../agents/IntentionAgent';
import { PersistenceService } from './PersistenceService';
import { UserData, ProjectData } from './types';
import { validateUserInput } from '../utils/inputValidation';
import { randomUUID } from 'crypto';
import { PlanningAgent } from '../agents/PlanningAgent';
// import { PDDLExtractorAgent } from '../agents/PDDLExtractorAgent';
import { GeneralLanguageAgent } from '../agents/GeneralLanguageAgent';
import { TrelloTasks } from '../utils/TrelloTasks';
import { PDDLProblemGenerator } from '../utils/PDDLProblemGenerator';

export class Project {
  // Global configuration: chatId mapping shared across all bots
  private static chatIdProjects = new Map<number, Project>();

  // Instance properties
  private chatId: number;
  private activeUsers = new Map<number, UserData>(); // Map by telegram ID
  private configAgent: ConfigAgent | null = null;
  private intentionAgent: IntentionAgent | null = null;
  private planningAgent: PlanningAgent | null = null;
  // private pddlAgent: PDDLExtractorAgent | null = null;
  private languageAgent: GeneralLanguageAgent | null = null;
  private statement: string = '';

  private constructor(chatId: number) {
    this.chatId = chatId;

    // Initialize Gemini LLM if API key is provided
    if (env.GEMINI_API_KEY) {
      const config = {
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL
      };
      this.configAgent = new ConfigAgent(config);
      this.intentionAgent = new IntentionAgent(config);
      this.planningAgent = new PlanningAgent(config);
      // this.pddlAgent = new PDDLExtractorAgent(config);
      this.languageAgent = new GeneralLanguageAgent(config);
    }

    // Register this project instance globally
    Project.chatIdProjects.set(chatId, this);

    logger.info('Project created', { chatId });
  }

  /**
   * Initialize all projects from disk
   * Should be called at application startup
   */
  static async initialize(): Promise<void> {
    logger.info('Initializing projects from disk...');

    await PersistenceService.initialize();
    const index = await PersistenceService.loadProjectsIndex();

    for (const projectRef of index.projects) {
      const projectData = await PersistenceService.loadProjectData(projectRef.id);
      if (projectData) {
        const project = new Project(projectData.id);

        project.statement = projectData.statement ?? '';

        // Load users
        for (const user of projectData.users) {
          project.activeUsers.set(user.telegram.id, {
            uuid: user.uuid,
            registered: new Date(user.registered),
            last_seen: new Date(user.last_seen),
            telegram: user.telegram,
            trello: user.trello
          });
        }

        logger.info('Loaded project from disk', {
          projectId: projectData.id,
          userCount: projectData.users.length
        });
      }
    }

    logger.info('Projects initialized', { count: Project.chatIdProjects.size });
  }

  // TODO: Prevent race conditions when multiple instances are created for the same chatId 
  // (e.g. due to multiple messages arriving before initialization completes)
  static async getProject(chatId: number): Promise<Project> {
    let project = Project.chatIdProjects.get(chatId);
    if (!project) {
      project = new Project(chatId);

      // Try to load from disk
      const projectData = await PersistenceService.loadProjectData(chatId);
      if (projectData) {
        project.statement = projectData.statement ?? '';

        // Load users from disk
        for (const user of projectData.users) {
          project.activeUsers.set(user.telegram.id, {
            uuid: user.uuid,
            registered: new Date(user.registered),
            last_seen: new Date(user.last_seen),
            telegram: user.telegram,
            trello: user.trello
          });
        }
        logger.info('Loaded existing project', { chatId, userCount: projectData.users.length });
      } else {
        // New project - add to index and save
        await PersistenceService.addProjectToIndex(chatId);
        await project.save();
        logger.info('Created new project', { chatId });
      }
    }
    return project;
  }

  /**
   * Cleanup all projects before shutdown
   * Saves all project data to ensure no data loss
   */
  static async cleanup(): Promise<void> {
    logger.info('Cleaning up projects...', { count: Project.chatIdProjects.size });

    const savePromises = Array.from(Project.chatIdProjects.values()).map(project =>
      project.save().catch(error => {
        logger.error('Failed to save project during cleanup', {
          error: error instanceof Error ? error.message : String(error),
          chatId: project.chatId
        });
        throw error; // Re-throw to ensure we know about failures
      })
    );

    try {
      await Promise.all(savePromises);
      logger.info('Projects cleanup completed successfully');
    } catch (error) {
      logger.error('Cleanup encountered errors, but attempting to continue', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Save the project data to disk
   */
  private async save(): Promise<void> {
    if (this.activeUsers.size === 0 && !this.statement) {
      logger.debug('No users or statement to save, skipping save', { chatId: this.chatId });
      return;
    }

    const projectData: ProjectData = {
      id: this.chatId,
      statement: this.statement || undefined,
      users: Array.from(this.activeUsers.values()).map(user => ({
        uuid: user.uuid,
        registered: user.registered.toISOString(),
        last_seen: user.last_seen.toISOString(),
        telegram: user.telegram,
        trello: user.trello
      }))
    };

    logger.debug('Saving project data', {
      chatId: this.chatId,
      userCount: projectData.users.length
    });

    await PersistenceService.saveProjectData(projectData);
  }

  /**
   * Track user activity
   */
  private async trackUser(ctx: Context): Promise<void> {
    if (ctx.from) {
      const telegramId = ctx.from.id;
      const existingUser = this.activeUsers.get(telegramId);

      const now = new Date();
      const userData: UserData = existingUser ? {
        // Existing user: keep UUID, registered date, update telegram data and last_seen
        uuid: existingUser.uuid,
        registered: existingUser.registered,
        last_seen: now,
        telegram: {
          id: ctx.from.id,
          username: ctx.from.username,
          first_name: ctx.from.first_name,
          last_name: ctx.from.last_name
        },
        trello: existingUser.trello
      } : {
        // New user: generate UUID, set registered and last_seen to now
        uuid: randomUUID(),
        registered: now,
        last_seen: now,
        telegram: {
          id: ctx.from.id,
          username: ctx.from.username,
          first_name: ctx.from.first_name,
          last_name: ctx.from.last_name
        },
        trello: {
        }
      };

      this.activeUsers.set(telegramId, userData);

      // Save if user is new or telegram data has changed
      if (!existingUser ||
        existingUser.telegram.username !== userData.telegram.username ||
        existingUser.telegram.first_name !== userData.telegram.first_name ||
        existingUser.telegram.last_name !== userData.telegram.last_name) {
        logger.debug('User added or updated', { telegramId, chatId: this.chatId, isNew: !existingUser });
        await this.save();
      }
    }
  }

  /**
   * Handle regular messages (not commands or mentions)
   */
  async onMessage(ctx: Context, text: string): Promise<void> {
    await this.trackUser(ctx);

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
  async onMention(ctx: Context, text: string, botUserName: string): Promise<void> {
    await this.trackUser(ctx);

    logger.debug('Bot mentioned', {
      chatId: this.chatId,
      userId: ctx.from?.id,
      text
    });

    const chatId = ctx.chat?.id;
    const messageId = ctx.message?.message_id;
    if (chatId === undefined || messageId === undefined) {
      return;
    }

    let typingInterval: NodeJS.Timeout | null = null;

    try {
      await ctx.telegram.sendChatAction(chatId, 'typing');
      typingInterval = setInterval(() => {
        ctx.telegram.sendChatAction(chatId, 'typing').catch(error => {
          logger.debug('Failed to send typing action', {
            error: error instanceof Error ? error.message : String(error),
            chatId
          });
        });
      }, 6000);

      const users: UserData[] = Array.from(this.activeUsers.values());
      if (!this.configAgent || !this.intentionAgent) {
        await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
          reply_parameters: { message_id: messageId }
        });
        return;
      }

      // Validate and sanitize user input before passing to LLM
      const validationResult = validateUserInput(text, {
        chatId: this.chatId,
        userId: ctx.from?.id
      });

      if (!validationResult.isValid) {
        await ctx.telegram.sendMessage(
          chatId,
          `Sorry, your message could not be processed: ${validationResult.error}`,
          { reply_parameters: { message_id: messageId } }
        );
        return;
      }

      const sanitizedText = validationResult.sanitizedText || text;
      const askerUser = ctx.from ? this.activeUsers.get(ctx.from.id) : undefined;
      const intentionResponse = await this.intentionAgent.askIntention(sanitizedText, botUserName);

      if (!intentionResponse.validIntention || intentionResponse.intention === 'OTHER') {
        const fallbackMessage = 'Sorry, I could not process your message.';
        await ctx.telegram.sendMessage(chatId, intentionResponse.userMessage || fallbackMessage, {
          reply_parameters: { message_id: messageId }
        });
        return;
      }

      switch (intentionResponse.intention) {
        case 'CONFIGURATION':
          await this.handleConfigurationIntention(
            ctx,
            chatId,
            messageId,
            sanitizedText,
            users,
            botUserName,
            askerUser
          );
          break;
        case 'PLANNING':
          await this.handlePlanningIntention(
            ctx,
            chatId,
            messageId,
            sanitizedText,
            users,
            botUserName,
            askerUser
          );
          break;
        case 'PDDL':
          await this.handlePDDLIntention(
            ctx,
            chatId,
            messageId,
            sanitizedText
          );
          break;
        default: {
          const fallbackMessage = 'Sorry, I could not process your message.';
          await ctx.telegram.sendMessage(chatId, fallbackMessage, {
            reply_parameters: { message_id: messageId }
          });
        }
      }
    } catch (error) {
      logger.error('Failed to answer mention', {
        error: error instanceof Error ? error.message : String(error),
        chatId,
        userId: ctx.from?.id
      });
      await ctx.telegram.sendMessage(chatId, 'Sorry, I had trouble generating a response.', {
        reply_parameters: { message_id: messageId }
      });
    } finally {
      if (typingInterval) {
        clearInterval(typingInterval);
      }
    }

  }

  private async handleConfigurationIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
    users: UserData[],
    botUserName: string,
    askerUser?: UserData
  ): Promise<void> {
    if (!this.configAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const response = await this.configAgent.askProject(
      sanitizedText,
      users,
      this.statement,
      botUserName,
      askerUser
    );

    // Apply Trello updates if any
    // TODO: Possible race conditions if multiple mentions trigger updates at the same time - consider queuing updates or using locks if this becomes an issue
    let updatesApplied = false;
    if (response.trelloUpdates && response.trelloUpdates.length > 0) {

      for (const update of response.trelloUpdates) {
        // Find user by UUID and update immutably in the activeUsers map
        let userFound = false;
        for (const [userId, userData] of this.activeUsers.entries()) {
          if (userData.uuid === update.uuid) {
            const updatedUser: UserData = {
              ...userData,
              trello: {
                ...userData.trello,
                id: update.trelloId
              }
            };
            this.activeUsers.set(userId, updatedUser);
            updatesApplied = true;
            userFound = true;
            break;
          }
        }
        if (!userFound) {
          logger.warn('User not found for Trello update', {
            uuid: update.uuid,
            chatId: this.chatId
          });
        }
      }

    }

    let statementUpdated = false;
    if (response.statementUpdate !== undefined && response.statementUpdate !== this.statement) {
      this.statement = response.statementUpdate;
      statementUpdated = true;
    }

    // Save changes if any updates were applied
    if (updatesApplied || statementUpdated) {
      await this.save();
      logger.debug('Project saved after updates', {
        chatId: this.chatId,
        trelloUpdateCount: response.trelloUpdates.length,
        statementUpdated
      });
    }

    // Send only the user message to Telegram
    await ctx.telegram.sendMessage(chatId, response.userMessage, {
      // parse_mode: 'Markdown',
      reply_parameters: { message_id: messageId }
    });
  }

  private async handlePlanningIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
    users: UserData[],
    botUserName: string,
    askerUser?: UserData
  ): Promise<void> {
    if (!this.planningAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const response = await this.planningAgent.askPlanning(
      sanitizedText,
      users,
      this.statement,
      botUserName,
      askerUser
    );

    // Send the user message to Telegram
    await ctx.telegram.sendMessage(chatId, response.content, {
      reply_parameters: { message_id: messageId }
    });
  }

  private async handlePDDLIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
  ): Promise<void> {
    if (!this.languageAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    await this.sayInChat("ok, I'll work on a planification for the project. This can take a while, so please be patient.", sanitizedText, ctx, chatId);    
    const trelloTasks = new TrelloTasks();
    try {
      await trelloTasks.initialize();
      await this.sayInChat("Firstly, let's check the tasks have the required structure.", sanitizedText, ctx, chatId);
      const tasks = await trelloTasks.getTasks();
      await this.sayInChat(`Everything looks ok. I've found ${tasks.tasks.length} tasks. I'll try to compute a plan for them.`, sanitizedText, ctx, chatId);
      const problem = PDDLProblemGenerator.generatePDDLProblem(tasks);
      const plan = await PDDLProblemGenerator.solvePDDLProblem(problem, '../utils/first-domain.pddl');
      await this.sayInChat("The plan has been computed. Let's reflect it in the Trello board.", sanitizedText, ctx, chatId);
      await trelloTasks.applyPlan(tasks, plan);
      await this.sayInChat("I've finished the planification and updated the Trello board. For the moment I'm only able to assign users to tasks. Please review them in Trello.", sanitizedText, ctx, chatId);
    } finally {
      await trelloTasks.close();
    }
  }

  private async sayInChat(message: string, sanitizedText: string, ctx: Context, chatId: number) {
    const response = await this.languageAgent!.askMessage(
      message,
      sanitizedText
    );

    await ctx.telegram.sendMessage(chatId, response.content);
  }

  /**
   * Handle commands
   */
  async onCommand(ctx: Context, command: string, text: string): Promise<void> {
    await this.trackUser(ctx);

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
      case 'echo-me':
        await this.handleEchoMe(ctx, text);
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
/echo-me <text> - Send the text to your private chat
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

  private async handleEchoMe(ctx: Context, text: string): Promise<void> {
    if (!text) {
      await ctx.reply('Please send text after /echo-me');
      return;
    }

    const userId = ctx.from?.id;
    if (!userId) {
      logger.warn('Failed to send private echo: missing user ID', {
        chatId: this.chatId
      });
      return;
    }

    try {
      await ctx.telegram.sendMessage(userId, `Echo: ${text}`);
      await ctx.reply('Sent to your private chat if available.');
    } catch (error) {
      logger.warn('Failed to send private echo', {
        error: error instanceof Error ? error.message : String(error),
        chatId: this.chatId,
        userId
      });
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
      .map(user => `- ${user.telegram.first_name}${user.telegram.last_name ? ' ' + user.telegram.last_name : ''}${user.telegram.username ? ' (@' + user.telegram.username + ')' : ''} (last seen: ${user.last_seen.toLocaleString()})`)
      .join('\n');

    await ctx.reply(`Active users (${this.activeUsers.size}):\n${userList}`);
  }
}
