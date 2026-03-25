import { Context } from 'telegraf';
import { logger } from '../config/logger';
import { env } from '../config/environment';
import { ConfigAgent, UserSprintAvailabilityUpdate } from '../agents/ConfigAgent';
import { IntentionAgent } from '../agents/IntentionAgent';
import { PersistenceService } from './PersistenceService';
import { ProjectData, ProjectUserData } from './types';
import { validateUserInput } from '../utils/inputValidation';
import { randomUUID } from 'crypto';
import { PlanningAgent } from '../agents/PlanningAgent';
// import { PDDLExtractorAgent } from '../agents/PDDLExtractorAgent';
import { GeneralLanguageAgent } from '../agents/GeneralLanguageAgent';
import { LLMThreadHistoryMessage } from '../llm/LLM';
import { ProblemInfo, Task, TrelloTasks } from '../utils/TrelloTasks';
import { Message } from '@telegraf/types';
import { ProblemSolver } from '../utils/ProblemSolver';
import { SprintsAgent } from '../agents/SprintsAgent';

export interface MentionThreadMessage {
  chat_id: number;
  msg_id: number;
  from: number;
  text: string | null;
  msg_timestamp: number;
  reply_to_id: number | null;
}

export class Project {
  // Global configuration: project instances indexed by project id
  private static projectsById = new Map<number, Project>();

  // Instance properties
  private projectData: ProjectData;
  private configAgent: ConfigAgent | null = null;
  private intentionAgent: IntentionAgent | null = null;
  private planningAgent: PlanningAgent | null = null;
  private sprintsAgent: SprintsAgent | null = null;
  // private pddlAgent: PDDLExtractorAgent | null = null;
  private languageAgent: GeneralLanguageAgent | null = null;

  private constructor(projectData: ProjectData) {
    this.projectData = {
      ...projectData,
      phase: projectData.phase ?? 'config'
    };

    // Initialize Gemini LLM if API key is provided
    if (env.GEMINI_API_KEY) {
      const config = {
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL
      };
      this.configAgent = new ConfigAgent(config);
      this.intentionAgent = new IntentionAgent(config);
      this.planningAgent = new PlanningAgent(config);
      this.sprintsAgent = new SprintsAgent(config);
      // this.pddlAgent = new PDDLExtractorAgent(config);
      this.languageAgent = new GeneralLanguageAgent(config);
    }

    // Register this project instance globally
    Project.projectsById.set(projectData.id, this);

    logger.info('Project created', { projectId: projectData.id });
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
        new Project(projectData);

        logger.info('Loaded project from disk', {
          projectId: projectData.id,
          userCount: projectData.users.length
        });
      }
    }

    logger.info('Projects initialized', { count: Project.projectsById.size });
  }

  // TODO: Prevent race conditions when multiple instances are created for the same chatId 
  // (e.g. due to multiple messages arriving before initialization completes)
  static async getProject(chatId: number): Promise<Project> {
    let project = Project.projectsById.get(chatId);
    if (!project) {
      // Try to load from disk
      const projectData = await PersistenceService.loadProjectData(chatId);
      if (projectData) {
        project = new Project(projectData);
        logger.info('Loaded existing project', { chatId, userCount: projectData.users.length });
      } else {
        const newProjectData: ProjectData = {
          id: chatId,
          phase: 'config',
          users: []
        };
        project = new Project(newProjectData);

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
    logger.info('Cleaning up projects...', { count: Project.projectsById.size });

    const savePromises = Array.from(Project.projectsById.values()).map(project =>
      project.save().catch(error => {
        logger.error('Failed to save project during cleanup', {
          error: error instanceof Error ? error.message : String(error),
          chatId: project.projectData.id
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
    logger.debug('Saving project data', {
      chatId: this.projectData.id,
      userCount: this.projectData.users.length
    });

    await PersistenceService.saveProjectData(this.projectData);
  }

  /**
   * Track user activity
   */
  private async trackUser(ctx: Context): Promise<void> {
    if (ctx.from) {
      const telegramId = ctx.from.id;
      const existingUserIndex = this.projectData.users.findIndex(user => user.telegram.id === telegramId);
      const existingUser = existingUserIndex >= 0 ? this.projectData.users[existingUserIndex] : undefined;

      const nowIso = new Date().toISOString();
      const userData: ProjectUserData = existingUser ? {
        ...existingUser,
        // Existing user: keep UUID, registered date, update telegram data and last_seen
        last_seen: nowIso,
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
        registered: nowIso,
        last_seen: nowIso,
        telegram: {
          id: ctx.from.id,
          username: ctx.from.username,
          first_name: ctx.from.first_name,
          last_name: ctx.from.last_name
        },
        trello: {
        }
      };

      if (existingUserIndex >= 0) {
        this.projectData.users[existingUserIndex] = userData;
      } else {
        this.projectData.users.push(userData);
      }

      // Save if user is new or telegram data has changed
      if (!existingUser ||
        existingUser.telegram.username !== userData.telegram.username ||
        existingUser.telegram.first_name !== userData.telegram.first_name ||
        existingUser.telegram.last_name !== userData.telegram.last_name) {
        logger.debug('User added or updated', { telegramId, chatId: this.projectData.id, isNew: !existingUser });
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
      chatId: this.projectData.id,
      userId: ctx.from?.id,
      text
    });
  }

  /**
   * Handle mentions of the bot
   */
  async onMention(
    ctx: Context,
    text: string,
    botUserName: string,
    threadHistory?: MentionThreadMessage[]
  ): Promise<void> {
    await this.trackUser(ctx);

    logger.debug('Bot mentioned', {
      chatId: this.projectData.id,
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

      if (!this.configAgent || !this.intentionAgent) {
        await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
          reply_parameters: { message_id: messageId }
        });
        return;
      }

      // Validate and sanitize user input before passing to LLM
      const validationResult = validateUserInput(text, {
        chatId: this.projectData.id,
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
      const sanitizedThreadHistory = this.sanitizeMentionThreadHistory(threadHistory);
      const askerUser = ctx.from
        ? this.projectData.users.find(user => user.telegram.id === ctx.from!.id)
        : undefined;
      const intentionResponse = await this.intentionAgent.askIntention(
        sanitizedText,
        botUserName,
        askerUser?.uuid,
        sanitizedThreadHistory
      );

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
            botUserName,
            askerUser,
            sanitizedThreadHistory
          );
          break;
        // TODO: temporary: separate agents or remove PDDL intention
        case 'PLANNING':
          if (this.projectData.phase === 'config' || this.projectData.phase === 'planning') {
            await this.handlePlanningIntention(
              ctx,
              chatId,
              messageId,
              sanitizedText,
              botUserName,
              askerUser,
              sanitizedThreadHistory
            );
          } else {
            await this.handleSprintsIntention(
              ctx,
              chatId,
              messageId,
              sanitizedText,
              botUserName,
              askerUser,
              sanitizedThreadHistory
            );
          }
          break;
        // case 'PDDL':
        //   await this.handlePDDLIntention(
        //     ctx,
        //     chatId,
        //     messageId,
        //     sanitizedText
        //   );
        //   break;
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

  private sanitizeMentionThreadHistory(threadHistory?: MentionThreadMessage[]): LLMThreadHistoryMessage[] | undefined {
    if (!threadHistory || threadHistory.length === 0) {
      return undefined;
    }

    return threadHistory.map(message => {
      const rawText = message.text ?? '';
      let sanitizedText = '';

      if (rawText.length > 0) {
        const sanitizedResult = validateUserInput(rawText, {
          chatId: this.projectData.id
        });

        sanitizedText = sanitizedResult.isValid
          ? (sanitizedResult.sanitizedText || '')
          : rawText.replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4000);
      }

      return {
        msg_id: message.msg_id,
        from_uuid: this.resolveTelegramUserUuid(message.from),
        text: sanitizedText,
        msg_timestamp: message.msg_timestamp,
        reply_to_id: message.reply_to_id
      };
    });
  }

  private resolveTelegramUserUuid(telegramId: number): string {
    const user = this.projectData.users.find(projectUser => projectUser.telegram.id === telegramId);
    return user?.uuid || 'unknown';
  }

  private async handleConfigurationIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
    botUserName: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.configAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const response = await this.configAgent.askProject(
      sanitizedText,
      this.projectData,
      botUserName,
      askerUser,
      threadHistory
    );

    // Apply Trello updates if any
    // TODO: Possible race conditions if multiple mentions trigger updates at the same time - consider queuing updates or using locks if this becomes an issue
    let updatesApplied = false;
    if (response.trelloUpdates && response.trelloUpdates.length > 0) {

      for (const update of response.trelloUpdates) {
        // Find user by UUID and update immutably in the projectData users array
        let userFound = false;
        for (let i = 0; i < this.projectData.users.length; i++) {
          const userData = this.projectData.users[i];
          if (userData.uuid === update.uuid) {
            const updatedUser: ProjectUserData = {
              ...userData,
              trello: {
                ...userData.trello,
                id: update.trelloId
              }
            };
            this.projectData.users[i] = updatedUser;
            updatesApplied = true;
            userFound = true;
            break;
          }
        }
        if (!userFound) {
          logger.warn('User not found for Trello update', {
            uuid: update.uuid,
            chatId: this.projectData.id
          });
        }
      }

    }

    let statementUpdated = false;
    if (response.statementUpdate !== undefined && response.statementUpdate !== this.projectData.statement) {
      this.projectData.statement = response.statementUpdate;
      statementUpdated = true;
    }

    let configurationUpdated = false;
    if (response.configurationUpdates) {
      const { trelloBoard, daysPerSprint, pointsPerDay, userSprintAvailability } = response.configurationUpdates;

      if (trelloBoard !== undefined && trelloBoard !== this.projectData.trelloBoard) {
        this.projectData.trelloBoard = trelloBoard;
        configurationUpdated = true;
      }

      if (daysPerSprint !== undefined && daysPerSprint !== this.projectData.daysPerSprint) {
        this.projectData.daysPerSprint = daysPerSprint;
        configurationUpdated = true;
      }

      if (pointsPerDay !== undefined && pointsPerDay !== this.projectData.pointsPerDay) {
        this.projectData.pointsPerDay = pointsPerDay;
        configurationUpdated = true;
      }

      if (Array.isArray(userSprintAvailability) && userSprintAvailability.length > 0) {
        const updatesByUuid = new Map<string, UserSprintAvailabilityUpdate>(
          userSprintAvailability.map(update => [update.uuid, update])
        );

        for (let i = 0; i < this.projectData.users.length; i++) {
          const userData = this.projectData.users[i];
          const update = updatesByUuid.get(userData.uuid);
          if (!update) {
            continue;
          }

          const currentAvailability = userData.sprint_availability;
          if (currentAvailability === update.availability) {
            continue;
          }

          this.projectData.users[i] = {
            ...userData,
            sprint_availability: update.availability
          };
          configurationUpdated = true;
          updatesByUuid.delete(userData.uuid);
        }

        for (const missingUuid of updatesByUuid.keys()) {
          logger.warn('User not found for sprint availability update', {
            uuid: missingUuid,
            chatId: this.projectData.id
          });
        }
      }
    }

    // Save changes if any updates were applied
    if (updatesApplied || statementUpdated || configurationUpdated) {
      await this.save();
      logger.debug('Project saved after updates', {
        chatId: this.projectData.id,
        trelloUpdateCount: response.trelloUpdates.length,
        statementUpdated,
        configurationUpdated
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
    botUserName: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.planningAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const response = await this.planningAgent.askPlanning(
      sanitizedText,
      this.projectData,
      botUserName,
      askerUser,
      threadHistory
    );

    // Send the user message to Telegram
    await ctx.telegram.sendMessage(chatId, response.content, {
      reply_parameters: { message_id: messageId }
    });
  }

  private async handleSprintsIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
    botUserName: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.sprintsAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const response = await this.sprintsAgent.askPlanning(
      sanitizedText,
      this.projectData,
      botUserName,
      askerUser,
      threadHistory
    );

    // Send the user message to Telegram
    await ctx.telegram.sendMessage(chatId, response.content, {
      reply_parameters: { message_id: messageId }
    });
  }

  private async solvePlanGreedy(
    ctx: Context,
    chatId: number,
    messageId: number | undefined,
    sanitizedText: string
  ): Promise<void> {
    if (!this.languageAgent) {
      await ctx.telegram.sendMessage(chatId, 'LLM is not configured for this project.', messageId ? { reply_parameters: { message_id: messageId } } : {});
      return;
    }

    const configuredBoardName = this.projectData.trelloBoard?.trim();
    if (!configuredBoardName) {
      await this.sayInChat('I cannot plan tasks because the project has no Trello board configured. Please set it up first.', sanitizedText, ctx, chatId);
      return;
    }

    const msg = await this.sayInChat("ok, I'll work on a planification for the project. This can take a while, so please be patient.", sanitizedText, ctx, chatId);    
    const trelloTasks = new TrelloTasks();
    try {
      await trelloTasks.initialize(configuredBoardName);
      await this.sayInChat("Firstly, I'll check that the tasks have the required structure.", sanitizedText, ctx, chatId, msg!.message_id);
      const tasks = await trelloTasks.getTasks();
      const suitability = this.checkSuitabilityForPlanning(tasks);
      if (suitability.withError.length > 0) {
        await this.sayInChat(
          "I've found some problems that must be fixed before I can generate a plan: \n" + suitability.withError.map(e => `- Task "${e.task}": ${e.error}`).join('\n') +
          "\n\nPlease fix these issues in Trello and run the planification again.\nYou can answer this message to provide the fixings.",
          sanitizedText, ctx, chatId, msg!.message_id);
        return;
      } else {
        await this.sayInChat(`Great! I've found ${suitability.suitable.length} suitable tasks for planning, and ${suitability.completed.length} completed tasks that will be ignored. I'll proceed with the planification.`, sanitizedText, ctx, chatId, msg!.message_id);
      }
      // TODO: ask if the current assignments must be kept or ignored for the planning
      if (suitability.existing_assignments) {
        await this.sayInChat("I've found existing task assignments. Would you like to keep them or ignore them for the planning?", sanitizedText, ctx, chatId, msg!.message_id);
      }
      tasks.tasks.forEach(task => task.assigned = null); // ignore current assignments for testing
      const projectMemberTrelloIds = new Set(
        this.projectData.users
          .map(user => user.trello?.id)
          .filter((id): id is string => Boolean(id))
      );
      const capacityByMemberId = new Map<string, number>();
      for (const user of this.projectData.users) {
        if (user.trello?.id && typeof user.sprint_availability === 'number') {
          capacityByMemberId.set(user.trello.id, user.sprint_availability);
        }
      }
      tasks.members = tasks.members
        .filter(member => projectMemberTrelloIds.has(member.trelloUsername))
        .map(member => {
          const configuredCapacity = capacityByMemberId.get(member.trelloUsername);
          return configuredCapacity !== undefined
            ? { ...member, capacity: configuredCapacity }
            : member;
        });
      await this.sayInChat(`Everything looks ok. I've found ${tasks.tasks.length} tasks. I'll try to compute a plan for them.`, sanitizedText, ctx, chatId, msg!.message_id);
      tasks.maxPath = (this.projectData.daysPerSprint ?? 7) * (this.projectData.pointsPerDay ?? 8);
      const res = ProblemSolver.solveProblem(tasks);
      await this.sayInChat("The plan has been computed. I'm going to reflect it in the Trello board.", sanitizedText, ctx, chatId, msg!.message_id);
      const sprintsCreated = await trelloTasks.applyGreedyPlan(res);
      await trelloTasks.cleanLists();
      await this.sayInChat(`I've finished the planification and updated the Trello board. Created ${sprintsCreated} sprint(s) with assigned tasks. Please review them in Trello.`, sanitizedText, ctx, chatId, msg!.message_id);
    } finally {
      await trelloTasks.close();
    }
  }

  protected checkSuitabilityForPlanning(tasks: ProblemInfo): { suitable: Task[], completed: Task[], withError: { task: string, error: string }[], existing_assignments: boolean} {
    const suitable: Task[] = [];
    const completed: Task[] = [];
    const withError: { task: string, error: string }[] = [];
    let existingAssignments = false;
    tasks.tasks.forEach(task => { 
      // Completed tasks can be ignored
      if (task.dueComplete) {
        completed.push(task);
        return;
      }

      let exclude = false;
      // All tasks must have a suitable prefix
      if (!task.name) {
        withError.push({ task: task.fullName, error: 'Incorrect prefix' });
        exclude = true;
      }
      // All tasks must have an estimate 
      if (task.estimate <= 0) {
        withError.push({ task: task.name ?? task.fullName, error: 'Missing or invalid estimate' });
        exclude = true;
      }
      // All predecessors must exist in the list
      for (const predecessor of task.predecessors) {
        if (!tasks.tasks.find(t => t.name === predecessor)) {
          withError.push({ task: task.name ?? task.fullName, error: `Predecessor ${predecessor} not found` });
          exclude = true;
        }
      }
      if (!exclude) {
        existingAssignments ||= (task.assigned !== undefined);
        suitable.push(task);
      }
    });
    return { suitable, completed, withError, existing_assignments: existingAssignments };
  }
  
  private async sayInChat(message: string, sanitizedText: string, ctx: Context, chatId: number, edit_msgId?: number): Promise<Message.TextMessage | undefined> {
    const response = await this.languageAgent!.askMessage(
      message,
      sanitizedText
    );

    if (edit_msgId) {
      await ctx.telegram.editMessageText(chatId, edit_msgId, undefined, response.content);
      return undefined;
    }

    return await ctx.telegram.sendMessage(chatId, response.content);
  }

  /**
   * Handle commands
   */
  async onCommand(ctx: Context, command: string, text: string): Promise<void> {
    await this.trackUser(ctx);

    logger.debug('Command received', {
      chatId: this.projectData.id,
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
      case 'plan':
        await this.handlePlanning(ctx, this.projectData.id);
        break;
      default:
        logger.warn('Unknown command', { command, chatId: this.projectData.id });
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
/plan - Generate a plan for the project
    `);
  }

  private async handlePlanning(ctx: Context, chatId: number,): Promise<void> {
    // await this.handlePDDLIntention(ctx, chatId, undefined, "I want to generate a plan for the project, feedback in english");
    await this.solvePlanGreedy(ctx, chatId, undefined, "I want to generate a plan for the project, feedback in english");
    this.projectData.phase = 'execution';
    await this.save();
  }

}
