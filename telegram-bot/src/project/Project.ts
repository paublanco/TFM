import { Context, Telegram } from 'telegraf';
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
import { getTaskRemainingWork } from '../utils/TaskWork';
import { SprintsAgent } from '../agents/SprintsAgent';
import { GitHubAgent } from '../agents/GitHubAgent';
import { ProgressAgent } from '../agents/ProgressAgent';
import { llmProviderRegistry } from '../llm/ProviderRegistry';

export interface MentionThreadMessage {
  chat_id: number;
  msg_id: number;
  from: number;
  text: string | null;
  msg_timestamp: number;
  reply_to_id: number | null;
}

interface PendingGreedyPlanConfirmation {
  token: string;
  chatId: number;
  messageId?: number;
  sanitizedText: string;
  solver: 'greedy' | 'llm';
  requesterId?: number;
  expiresAt: number;
  preparedProblem: ProblemInfo;
  progressMessage: Message.TextMessage;
}

export interface ProjectProgress {
  currentSprint: number;
  daysPerSprint: number;
  currentDayInSprint: number;
  maxSprints: number;
  currentSprintTotalTasks: number;
  currentSprintCompletedTasks: number;
  currentSprintTotalPoints: number;
  currentSprintCompletedPoints: number;
  remainingTasksInPreviousSprints: number;
  remainingPointsInPreviousSprints: number;

  currentSprintFeasible: boolean;
  currentSprintFeasibleWithReassignments?: boolean;
  sprintsNeededToFinish?: number;
}

type PlanningState = 'idle' | 'running' | 'awaiting_confirmation';
type SchedulerResult = 'completed' | 'awaiting_confirmation';

export class Project {
  private static readonly GREEDY_CONFIRMATION_TIMEOUT_MS = 5 * 60 * 1000;
  private static telegramClient: Telegram | null = null;

  // Global configuration: project instances indexed by project id
  private static projectsById = new Map<number, Project>();

  // Instance properties
  private projectData: ProjectData;
  private configAgent: ConfigAgent | null = null;
  private intentionAgent: IntentionAgent | null = null;
  private planningAgent: PlanningAgent | null = null;
  private sprintsAgent: SprintsAgent | null = null;
  private githubAgent: GitHubAgent | null = null;
  private progressAgent: ProgressAgent | null = null;
  // private pddlAgent: PDDLExtractorAgent | null = null;
  private languageAgent: GeneralLanguageAgent | null = null;
  private pendingGreedyPlanConfirmation: PendingGreedyPlanConfirmation | null = null;
  private greedyPlanningState: PlanningState = 'idle';

  private constructor(projectData: ProjectData) {
    this.projectData = {
      ...projectData,
      phase: projectData.phase ?? 'config',
      currentSprint: projectData.currentSprint,
      currentDayInSprint: projectData.currentDayInSprint
    };

    // Instantiate each agent with the provider resolved by the LLM provider registry
    // (per-agent default/exception configuration). The legacy Gemini config below is
    // only used as a fallback shape when no explicit provider is passed to an agent -
    // it is never read here since a provider is always resolved explicitly. The apiKey
    // is intentionally left invalid (rather than env.GEMINI_API_KEY) so that if a future
    // call site ever omits the resolved provider, the accidental fallback to Gemini fails
    // loudly instead of silently succeeding with a real key.
    const legacyConfig = { apiKey: '', model: env.GEMINI_MODEL };

    const configProvider = llmProviderRegistry.resolveProvider('config');
    this.configAgent = configProvider ? new ConfigAgent(legacyConfig, configProvider) : null;

    const intentionProvider = llmProviderRegistry.resolveProvider('intention');
    this.intentionAgent = intentionProvider ? new IntentionAgent(legacyConfig, intentionProvider) : null;

    const planningProvider = llmProviderRegistry.resolveProvider('planning');
    this.planningAgent = planningProvider ? new PlanningAgent(legacyConfig, planningProvider) : null;

    const sprintsProvider = llmProviderRegistry.resolveProvider('sprints');
    this.sprintsAgent = sprintsProvider ? new SprintsAgent(legacyConfig, sprintsProvider) : null;

    const githubProvider = llmProviderRegistry.resolveProvider('github');
    this.githubAgent = githubProvider ? new GitHubAgent(legacyConfig, githubProvider) : null;

    const progressProvider = llmProviderRegistry.resolveProvider('progress');
    this.progressAgent = progressProvider ? new ProgressAgent(legacyConfig, progressProvider) : null;

    // this.pddlAgent = new PDDLExtractorAgent(legacyConfig);

    const languageProvider = llmProviderRegistry.resolveProvider('language');
    this.languageAgent = languageProvider ? new GeneralLanguageAgent(legacyConfig, languageProvider) : null;

    logger.debug('Project agents initialized', {
      projectId: projectData.id,
      hasGitHubAgent: this.githubAgent !== null,
      hasProgressAgent: this.progressAgent !== null
    });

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
          maxSprints: undefined,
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
   * Configure Telegram client so project logic can send proactive messages
   * without depending on a request Context (e.g. cron jobs).
   */
  static setTelegramClient(telegramClient: Telegram): void {
    Project.telegramClient = telegramClient;
  }

  /**
   * Trigger progress check for a chat from background jobs where no ctx exists.
   */
  static async checkProgressForChat(chatId: number): Promise<void> {
    const project = await Project.getProject(chatId);
    await project.checkProgress();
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
   * Send proactive message to the project chat (requires Telegram client setup).
   */
  async sendProactiveMessage(message: string): Promise<Message.TextMessage> {
    if (!Project.telegramClient) {
      throw new Error('Telegram client not configured in Project. Call Project.setTelegramClient first.');
    }

    return await Project.telegramClient.sendMessage(this.projectData.id, message);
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
        await ctx.telegram.sendMessage(chatId, 'The core assistant is not configured for this project.', {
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
      const sanitizedThreadHistory = this.sanitizeMentionThreadHistory(
        threadHistory,
        botUserName,
        ctx.botInfo?.id
      );
      const askerUser = ctx.from
        ? this.projectData.users.find(user => user.telegram.id === ctx.from!.id)
        : undefined;
      const askerDisplayName = this.resolveAskerDisplayName(ctx);
      const intentionResponse = await this.intentionAgent.askIntention(
        sanitizedText,
        botUserName,
        askerUser?.uuid,
        askerDisplayName,
        sanitizedThreadHistory
      );

      const fallbackCourtesyMessage = `${askerDisplayName}, comenco a treballar en la teva peticio. Aixo pot trigar una estona en funcio de la complexitat, si us plau, tingues paciencia.`;
      const courtesyMessage = intentionResponse.courtesyMessage?.trim() || fallbackCourtesyMessage;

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
            courtesyMessage,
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
              courtesyMessage,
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
              courtesyMessage,
              askerUser,
              sanitizedThreadHistory
            );
          }
          break;
        case 'GITHUB':
          await this.handleGitHubIntention(
            ctx,
            chatId,
            messageId,
            sanitizedText,
            courtesyMessage,
            sanitizedThreadHistory
          );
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

  private sanitizeMentionThreadHistory(
    threadHistory?: MentionThreadMessage[],
    botUserName?: string,
    botTelegramId?: number
  ): LLMThreadHistoryMessage[] | undefined {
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
        from_uuid: this.resolveTelegramUserUuid(message.from, botUserName, botTelegramId),
        text: sanitizedText,
        msg_timestamp: message.msg_timestamp,
        reply_to_id: message.reply_to_id
      };
    });
  }

  private resolveTelegramUserUuid(telegramId: number, botUserName?: string, botTelegramId?: number): string {
    if (typeof botTelegramId === 'number' && telegramId === botTelegramId && botUserName) {
      return botUserName;
    }

    const user = this.projectData.users.find(projectUser => projectUser.telegram.id === telegramId);
    if (user?.uuid) {
      return user.uuid;
    }

    return 'unknown';
  }

  private resolveAskerDisplayName(ctx: Context): string {
    const firstName = ctx.from?.first_name?.trim();
    if (firstName) {
      return firstName;
    }

    const userName = ctx.from?.username?.trim();
    if (userName) {
      return userName;
    }

    return 'there';
  }

  private async sendWorkingCourtesyMessage(
    ctx: Context,
    chatId: number,
    messageId: number,
    courtesyMessage: string
  ): Promise<Message.TextMessage | null> {
    try {
      const sent = await ctx.telegram.sendMessage(chatId, `⏳ ${courtesyMessage}`, {
        reply_parameters: { message_id: messageId }
      });

      return sent;
    } catch (error) {
      logger.debug('Failed to send working courtesy message', {
        error: error instanceof Error ? error.message : String(error),
        chatId,
        messageId
      });
      return null;
    }
  }

  private async deleteMessageSafe(ctx: Context, chatId: number, messageId: number): Promise<void> {
    try {
      await ctx.telegram.deleteMessage(chatId, messageId);
    } catch (error) {
      logger.debug('Failed to delete courtesy message', {
        error: error instanceof Error ? error.message : String(error),
        chatId,
        messageId
      });
    }
  }

  private async handleConfigurationIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
    botUserName: string,
    courtesyMessage: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.configAgent) {
      await ctx.telegram.sendMessage(chatId, 'The configuration assistant is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const workingMessage = await this.sendWorkingCourtesyMessage(ctx, chatId, messageId, courtesyMessage);
    let response: Awaited<ReturnType<ConfigAgent['askProject']>>;

    try {
      response = await this.configAgent.askProject(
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
        const { trelloBoard, githubRepository, maxSprints, daysPerSprint, pointsPerDay, userSprintAvailability } = response.configurationUpdates;

        if (trelloBoard !== undefined && trelloBoard !== this.projectData.trelloBoard) {
          this.projectData.trelloBoard = trelloBoard;
          configurationUpdated = true;
        }

        if (githubRepository !== undefined && githubRepository !== this.projectData.githubRepository) {
          this.projectData.githubRepository = githubRepository;
          configurationUpdated = true;
        }

        if (maxSprints !== undefined && maxSprints !== this.projectData.maxSprints) {
          this.projectData.maxSprints = maxSprints;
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
            // Initialize agents if API key is provided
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
    } finally {
      if (workingMessage) {
        await this.deleteMessageSafe(ctx, chatId, workingMessage.message_id);
      }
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
    courtesyMessage: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.planningAgent) {
      await ctx.telegram.sendMessage(chatId, 'The planning assistant is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const workingMessage = await this.sendWorkingCourtesyMessage(ctx, chatId, messageId, courtesyMessage);
    let response: Awaited<ReturnType<PlanningAgent['askPlanning']>>;

    try {
      response = await this.planningAgent.askPlanning(
        sanitizedText,
        this.projectData,
        botUserName,
        askerUser,
        threadHistory
      );
    } finally {
      if (workingMessage) {
        await this.deleteMessageSafe(ctx, chatId, workingMessage.message_id);
      }
    }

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
    courtesyMessage: string,
    askerUser?: ProjectUserData,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.sprintsAgent) {
      await ctx.telegram.sendMessage(chatId, 'The sprints assistant is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const workingMessage = await this.sendWorkingCourtesyMessage(ctx, chatId, messageId, courtesyMessage);
    let response: Awaited<ReturnType<SprintsAgent['askPlanning']>>;

    try {
      response = await this.sprintsAgent.askPlanning(
        sanitizedText,
        this.projectData,
        botUserName,
        askerUser,
        threadHistory
      );
    } finally {
      if (workingMessage) {
        await this.deleteMessageSafe(ctx, chatId, workingMessage.message_id);
      }
    }

    // Send the user message to Telegram
    await ctx.telegram.sendMessage(chatId, response.content, {
      reply_parameters: { message_id: messageId }
    });
  }

  private buildThreadContextTextForPrompt(prompt: string, threadHistory?: LLMThreadHistoryMessage[]): string {
    if (!threadHistory || threadHistory.length === 0) {
      return prompt;
    }

    const serializedHistory = threadHistory
      .map(message => {
        const compactText = message.text.replace(/\n/g, ' ').trim();
        return `[msg_id=${message.msg_id} from_uuid=${message.from_uuid} ts=${message.msg_timestamp}] ${compactText}`;
      })
      .join('\n');

    return `<thread_history>\n${serializedHistory}\n</thread_history>\n\n<current_message>\n${prompt}\n</current_message>`;
  }

  private async saveGitHubLastCommitSha(lastCommitSha: string | undefined, source: string): Promise<void> {
    if (!lastCommitSha || lastCommitSha === this.projectData.githubLastCommitSha) {
      return;
    }

    this.projectData.githubLastCommitSha = lastCommitSha;
    await this.save();
    logger.info(`Updated githubLastCommitSha from ${source}`, {
      chatId: this.projectData.id,
      githubLastCommitSha: lastCommitSha
    });
  }

  private async handleGitHubIntention(
    ctx: Context,
    chatId: number,
    messageId: number,
    sanitizedText: string,
    courtesyMessage: string,
    threadHistory?: LLMThreadHistoryMessage[]
  ): Promise<void> {
    if (!this.githubAgent) {
      await ctx.telegram.sendMessage(chatId, 'The GitHub assistant is not configured for this project.', {
        reply_parameters: { message_id: messageId }
      });
      return;
    }

    const workingMessage = await this.sendWorkingCourtesyMessage(ctx, chatId, messageId, courtesyMessage);
    let response: Awaited<ReturnType<GitHubAgent['ask']>>;

    try {
      const promptWithContext = this.buildThreadContextTextForPrompt(sanitizedText, threadHistory);
      response = await this.githubAgent.ask(promptWithContext, this.projectData);
      await this.saveGitHubLastCommitSha(response.githubLastCommitSha, 'GitHub intention response');
    } finally {
      if (workingMessage) {
        await this.deleteMessageSafe(ctx, chatId, workingMessage.message_id);
      }
    }

    await ctx.telegram.sendMessage(chatId, response.userMessage, {
      reply_parameters: { message_id: messageId }
    });
  }

  private async prepareScheduling(
    ctx: Context,
    chatId: number,
    messageId: number | undefined,
    sanitizedText: string,
    solver: 'greedy' | 'llm' = 'greedy',
    assignmentDecision?: 'keep' | 'ignore'
  ): Promise<SchedulerResult> {
    if (!this.languageAgent) {
      await ctx.telegram.sendMessage(chatId, 'The language assistant is not configured for this project.', messageId ? { reply_parameters: { message_id: messageId } } : {});
      return 'completed';
    }

    const configuredBoardName = this.projectData.trelloBoard?.trim();
    if (!configuredBoardName) {
      await this.sayInChat('I cannot plan tasks because the project has no Trello board configured. Please set it up first.', sanitizedText, ctx, chatId);
      return 'completed';
    }

    let msg = await this.sayInChat("ok, I'll work on a planification for the project. This can take a while, so please be patient.", sanitizedText, ctx, chatId);    
    const trelloTasks = new TrelloTasks();
    try {
      await trelloTasks.initialize(configuredBoardName);
      msg = await this.sayInChat("Firstly, I'll check that the tasks have the required structure.", sanitizedText, ctx, chatId, msg);
      const tasks = await trelloTasks.getTasks();
      const suitability = this.checkSuitabilityForPlanning(tasks);
      if (suitability.withError.length > 0) {
        msg = await this.sayInChat(
          "I've found some problems that must be fixed before I can generate a plan: \n" + suitability.withError.map(e => `- Task "${e.task}": ${e.error}`).join('\n') +
          "\n\nPlease fix these issues in Trello and run the planification again.\nYou can answer this message to provide the fixings.",
          sanitizedText, ctx, chatId, msg);
        return 'completed';
      } else {
        msg = await this.sayInChat(`Great! I've found ${suitability.suitable.length} suitable tasks for planning, and ${tasks.completedTasks?.length ?? 0} completed tasks that will be ignored. I'll proceed with the planification.`, sanitizedText, ctx, chatId, msg);
      }

      // Collect the names of completed tasks so that predecessor references to them can be dropped.
      // Completed tasks are already done and must not be passed to the scheduler: they may lack a
      // valid name or a positive estimate, both of which would cause GreedyProblemScheduler to throw.
      const completedTaskNames = new Set(
        (tasks.completedTasks ?? [])
          .map(t => t.name)
          .filter((name): name is string => name !== null)
      );
      // Replace the task list with only the suitable tasks, stripping any predecessor references
      // that point to completed tasks (since those dependencies are already satisfied).
      tasks.pendingTasks = suitability.suitable.map(task => ({
        ...task,
        predecessors: task.predecessors.filter(p => !completedTaskNames.has(p))
      }));

      if (suitability.existing_assignments && !assignmentDecision) {
        msg = await this.askExistingAssignmentsDecision(
          ctx,
          chatId,
          messageId,
          sanitizedText,
          this.cloneProblemInfo(tasks),
          msg!,
          solver
        );
        return 'awaiting_confirmation';
      }

      msg = await this.continueScheduling(
        ctx,
        chatId,
        sanitizedText,
        tasks,
        msg!,
        solver,
        assignmentDecision,
        trelloTasks
      );
      return 'completed';
    } finally {
      await trelloTasks.close();
    }
  }

  private async askExistingAssignmentsDecision(
    ctx: Context,
    chatId: number,
    messageId: number | undefined,
    sanitizedText: string,
    preparedProblem: ProblemInfo,
    progressMessage: Message.TextMessage,
    solver: 'greedy' | 'llm' = 'greedy'
  ): Promise<Message.TextMessage> {
    const token = randomUUID();
    const expiresAt = Date.now() + Project.GREEDY_CONFIRMATION_TIMEOUT_MS;
    this.pendingGreedyPlanConfirmation = {
      token,
      chatId,
      messageId,
      sanitizedText,
      solver,
      requesterId: ctx.from?.id,
      expiresAt,
      preparedProblem,
      progressMessage
    };
    this.greedyPlanningState = 'awaiting_confirmation';

    const confirmationMessage = progressMessage.text + "\n\n" + "I've found existing task assignments. Do you want to keep them for planning? (This confirmation expires in 5 minutes)";
    const replyMarkup = {
      inline_keyboard: [[
        { text: 'Yes', callback_data: `greedy_assignments:yes:${token}` },
        { text: 'No', callback_data: `greedy_assignments:no:${token}` },
        { text: 'Cancel', callback_data: `greedy_assignments:cancel:${token}` }
      ]]
    };

    try {
      const ret = await ctx.telegram.editMessageText(
        chatId,
        progressMessage.message_id,
        undefined,
        confirmationMessage,
        { reply_markup: replyMarkup }
      );
      return ret as Message.TextMessage;
    } catch (error) {
      logger.debug('Could not edit progress message for assignment confirmation, falling back to a new message', {
        error: error instanceof Error ? error.message : String(error),
        chatId,
        progressMessage
      });
    }

    const ret = await ctx.telegram.sendMessage(chatId, confirmationMessage, {
      ...(messageId ? { reply_parameters: { message_id: messageId } } : {}),
      reply_markup: replyMarkup
    });
    return ret;
  }

  async onCallbackQuery(ctx: Context): Promise<void> {
    await this.trackUser(ctx);

    if (!ctx.callbackQuery || !('data' in ctx.callbackQuery) || typeof ctx.callbackQuery.data !== 'string') {
      return;
    }

    const callbackData = ctx.callbackQuery.data;
    if (!callbackData.startsWith('greedy_assignments:')) {
      return;
    }

    const pending = this.pendingGreedyPlanConfirmation;
    if (!pending) {
      await ctx.answerCbQuery('No pending planning confirmation was found.');
      return;
    }

    if (Date.now() > pending.expiresAt) {
      this.pendingGreedyPlanConfirmation = null;
      this.greedyPlanningState = 'idle';
      await ctx.answerCbQuery('This confirmation has expired. Please run planning again.', {
        show_alert: true
      });

      await ctx.telegram.sendMessage(
        pending.chatId,
        'The planning confirmation has expired. Please run /plan again to restart the process.'
      ).catch(() => undefined);

      const callbackMessage = 'message' in ctx.callbackQuery ? ctx.callbackQuery.message : undefined;
      if (callbackMessage && 'message_id' in callbackMessage && 'chat' in callbackMessage) {
        await ctx.telegram.editMessageReplyMarkup(
          callbackMessage.chat.id,
          callbackMessage.message_id,
          undefined,
          {
            inline_keyboard: []
          }
        ).catch(() => undefined);
      }

      return;
    }

    const [prefix, decision, token] = callbackData.split(':');
    if (prefix !== 'greedy_assignments' || (decision !== 'yes' && decision !== 'no' && decision !== 'cancel') || !token) {
      await ctx.answerCbQuery('Invalid confirmation option.');
      return;
    }

    if (token !== pending.token) {
      await ctx.answerCbQuery('This confirmation is outdated.');
      return;
    }

    if (pending.requesterId && pending.requesterId !== ctx.from?.id) {
      await ctx.answerCbQuery('Only the user who started the planning can answer this.', {
        show_alert: true
      });
      return;
    }

    const callbackMessage = 'message' in ctx.callbackQuery ? ctx.callbackQuery.message : undefined;
    if (callbackMessage && 'message_id' in callbackMessage && 'chat' in callbackMessage) {
      await ctx.telegram.editMessageReplyMarkup(
        callbackMessage.chat.id,
        callbackMessage.message_id,
        undefined,
        {
          inline_keyboard: []
        }
      ).catch(error => {
        logger.debug('Could not clear inline keyboard after confirmation', {
          error: error instanceof Error ? error.message : String(error),
          chatId: callbackMessage.chat.id
        });
      });
    }

    if (decision === 'cancel') {
      this.pendingGreedyPlanConfirmation = null;
      this.greedyPlanningState = 'idle';
      await ctx.answerCbQuery('Planning cancelled.');
      await ctx.telegram.sendMessage(
        pending.chatId,
        'Planning has been cancelled. You can run /plan again whenever you want.'
      ).catch(() => undefined);
      return;
    }

    await ctx.answerCbQuery('Received. Continuing planning...');

    const decisionToApply = decision === 'yes' ? 'keep' : 'ignore';
    const preparedProblem = this.cloneProblemInfo(pending.preparedProblem);
    const progressMessage = pending.progressMessage;
    this.pendingGreedyPlanConfirmation = null;
    this.greedyPlanningState = 'running';

    try {
      const configuredBoardName = this.projectData.trelloBoard?.trim();
      if (!configuredBoardName) {
        await ctx.telegram.sendMessage(
          pending.chatId,
          'I cannot continue planning because the project has no Trello board configured. Please set it up first.'
        );
        this.greedyPlanningState = 'idle';
        return;
      }

      const trelloTasks = new TrelloTasks();
      try {
        await trelloTasks.initialize(configuredBoardName);
        await this.continueScheduling(
          ctx,
          pending.chatId,
          pending.sanitizedText,
          preparedProblem,
          progressMessage,
          pending.solver,
          decisionToApply,
          trelloTasks
        );
      } finally {
        await trelloTasks.close();
      }

      this.greedyPlanningState = 'idle';
      this.projectData.phase = 'execution';
      await this.save();
    } catch (error) {
      this.greedyPlanningState = 'idle';
      throw error;
    }
  }

  private cloneProblemInfo(problem: ProblemInfo): ProblemInfo {
    return {
      maxPath: problem.maxPath,
      firstSprintMaxPath: problem.firstSprintMaxPath,
      firstSprintMemberCapacities: problem.firstSprintMemberCapacities
        ? { ...problem.firstSprintMemberCapacities }
        : undefined,
      members: problem.members.map(member => ({ ...member })),
      completedTasks: problem.completedTasks?.map(task => ({
        ...task,
        predecessors: [...task.predecessors],
        currentMemberIds: [...task.currentMemberIds]
      })),
      pendingTasks: problem.pendingTasks.map(task => ({
        ...task,
        predecessors: [...task.predecessors],
        currentMemberIds: [...task.currentMemberIds]
      })),
      allTasks: problem.allTasks.map(task => ({
        ...task,
        predecessors: [...task.predecessors],
        currentMemberIds: [...task.currentMemberIds]
      }))
    };
  }

  private async continueScheduling(
    ctx: Context,
    chatId: number,
    sanitizedText: string,
    tasks: ProblemInfo,
    progressMessage: Message.TextMessage,
    solver: 'greedy' | 'llm' = 'greedy',
    assignmentDecision: 'keep' | 'ignore' | undefined,
    trelloTasks: TrelloTasks
  ): Promise<Message.TextMessage> {
    if (assignmentDecision === 'ignore') {
      tasks.pendingTasks.forEach(task => task.assigned = null);
      await this.sayInChat("I'll ignore the existing assignments and generate a new plan from scratch.", sanitizedText, ctx, chatId, progressMessage);
    } else if (assignmentDecision === 'keep') {
      await this.sayInChat("Perfect, I'll keep existing assignments and complete the remaining planning.", sanitizedText, ctx, chatId, progressMessage);
    }

    tasks.firstSprintMemberCapacities = await this.getFirstSprintCapacities(tasks);

    let msg = await this.sayInChat(`Everything looks ok. I've found ${tasks.pendingTasks.length} tasks. I'll try to compute a plan for them.`, sanitizedText, ctx, chatId, progressMessage);
    tasks.maxPath = (this.projectData.daysPerSprint ?? 7) * (this.projectData.pointsPerDay ?? 8);
    if (this.projectData.currentDayInSprint && this.projectData.currentDayInSprint > 1) {
      const remainingDays = (this.projectData.daysPerSprint ?? 7) - (this.projectData.currentDayInSprint - 1);
      tasks.firstSprintMaxPath = remainingDays * (this.projectData.pointsPerDay ?? 8);
    }
    // console.log(JSON.stringify(tasks, null, 2));
    const res = await ProblemSolver.solveProblem(tasks, solver);
    // console.log(JSON.stringify(res, null, 2));
    msg = await this.sayInChat("The plan has been computed. I'm going to reflect it in the Trello board.", sanitizedText, ctx, chatId, msg);
    const sprintsCreated = await trelloTasks.applyScheduledPlan(res, this.projectData.currentSprint ?? 1);
    await trelloTasks.cleanLists();
    msg = await this.sayInChat(`I've finished the planification and updated the Trello board. Created ${sprintsCreated} sprint(s) with assigned tasks. Please review them in Trello.`, sanitizedText, ctx, chatId, msg);
    return msg;
  }

  protected checkSuitabilityForPlanning(tasks: ProblemInfo): { suitable: Task[], withError: { task: string, error: string }[], existing_assignments: boolean} {
    const suitable: Task[] = [];
    const withError: { task: string, error: string }[] = [];
    let existingAssignments = false;
    tasks.pendingTasks.forEach(task => { 
      // Completed tasks can be ignored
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
        if (!tasks.allTasks.find(t => t.name === predecessor)) {
          withError.push({ task: task.name ?? task.fullName, error: `Predecessor ${predecessor} not found` });
          exclude = true;
        }
      }
      if (!exclude) {
        existingAssignments ||= (task.assigned != null);
        suitable.push(task);
      }
    });
    return { suitable, withError, existing_assignments: existingAssignments };
  }
  
  private async sayInChat(message: string, sanitizedText: string = '', ctx?: Context, chatId?: number, edit_msg?: Message.TextMessage): Promise<Message.TextMessage> {
    const response = await this.languageAgent!.askMessage(
      message,
      sanitizedText
    );

    if (edit_msg) {
      const res = await ctx!.telegram.editMessageText(chatId, edit_msg.message_id, undefined, edit_msg.text + '\n\n' + response.content);
      return res as Message.TextMessage;
    }

    if (ctx && chatId) {
      return await ctx.telegram.sendMessage(chatId, response.content);
    }
    return await this.sendProactiveMessage(response.content);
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
      case 'llm_planning':
        await this.handlePlanning(ctx, this.projectData.id, 'llm');
        break;
      case 'current':
        await this.handleCurrent(ctx, text);
        break;
      case 'commits':
        await this.handleCommits(ctx, text);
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
/plan - Generate a greedy plan for the project
/llm_planning - Generate a plan for the project using the LLM solver
/current sprint day - Set current sprint and current day in sprint
/commits - Show new commits.
    `);
  }

  private async handleCommits(ctx?: Context, text?: string): Promise<string> {
    const userPrompt = (text ?? '').trim().length > 0
      ? text!
      : "Analyze GitHub commits since the last reviewed commit (githubLastCommitSha) and propose follow-up actions for Trello tasks. Return a clear and concise output with exactly these sections: 1) Commits: a bullet list of relevant commits, each including at least the commit message. 2) Modified tasks (proposal): a bullet list of tasks to update, each including only current points, proposed points, and completion status (completed or not completed). If any changes are proposed, finish with a final message saying the user can modify the tasks in Trello or ask the bot to perform the changes by replying to the current message. If no task changes are needed, omit that final message.";

    if (!this.githubAgent) {
      if (ctx) {
        await ctx.reply("The GitHub assistant is not configured");
      }
      return '';
    }

    const response = await this.githubAgent.ask(userPrompt, this.projectData);
    await this.saveGitHubLastCommitSha(response.githubLastCommitSha, '/commits response');

    if (ctx) {
      await ctx.reply(response.userMessage);
    }

    return response.userMessage;
  }


  private parseCurrentCommand(text: string): { sprint: number; day: number } | null {
    const tokens = text.trim().split(/\s+/).filter(Boolean);
    if (tokens.length !== 2) {
      return null;
    }

    const sprint = this.parsePositiveIntegerToken(tokens[0]);
    const day = this.parsePositiveIntegerToken(tokens[1]);

    if (sprint === null || day === null) {
      return null;
    }

    return { sprint, day };
  }

  private parsePositiveIntegerToken(token: string): number | null {
    if (!/^\d+$/.test(token)) {
      return null;
    }

    const parsed = Number.parseInt(token, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return null;
    }

    return parsed;
  }

  private async handleCurrent(ctx: Context, text: string): Promise<void> {
    const parsed = this.parseCurrentCommand(text);
    if (!parsed) {
      await ctx.reply('Usage: /current sprint day (example: /current 3 5)');
      return;
    }

    const { sprint, day } = parsed;
    if (typeof this.projectData.daysPerSprint === 'number' && day > this.projectData.daysPerSprint) {
      await ctx.reply(`Invalid day: ${day}. It must be <= daysPerSprint (${this.projectData.daysPerSprint}).`);
      return;
    }

    const hasChanges = this.projectData.currentSprint !== sprint
      || this.projectData.currentDayInSprint !== day;

    this.projectData.currentSprint = sprint;
    this.projectData.currentDayInSprint = day;

    if (hasChanges) {
      await this.save();
      logger.info('Updated current sprint info', {
        chatId: this.projectData.id,
        currentSprint: sprint,
        currentDayInSprint: day,
        updatedBy: ctx.from?.id
      });
    }
    await ctx.reply(`Current progress updated: sprint ${sprint}, day ${day}. The progress will be checked in a few moments.`);
    setTimeout(() => this.checkProgress(), 100);
  }

  private async handlePlanning(
    ctx: Context,
    chatId: number,
    solver: 'greedy' | 'llm' = 'greedy'
  ): Promise<void> {
    if (this.greedyPlanningState !== 'idle') {
      await ctx.reply('I cannot start a new plan right now because another planning is already in progress.');
      return;
    }

    // await this.handlePDDLIntention(ctx, chatId, undefined, "I want to generate a plan for the project, feedback in english");
    this.greedyPlanningState = 'running';

    try {
      const result = await this.prepareScheduling(
        ctx,
        chatId,
        undefined,
        "I want to generate a plan for the project, feedback in english",
        solver
      );
      if (result === 'completed') {
        this.greedyPlanningState = 'idle';
        this.projectData.phase = 'execution';
        await this.save();
      }
    } catch (error) {
      this.greedyPlanningState = 'idle';
      throw error;
    }
  }

  async checkProgress(): Promise<void> {
    // First check for new commits
    const commitPrompt = "Analyze GitHub commits since the last reviewed commit (githubLastCommitSha) and update progress of the Trello Tasks accordingly. Return a clear and concise output indicating how many new commits have been found and what changes have been made in the Trello board.";
    const commitMsg = await this.handleCommits(undefined, commitPrompt);
    // Then inform about the progress
    if (!this.progressAgent || !this.languageAgent) {
      await this.sendProactiveMessage('The progress assistant is not configured for this project.');
      return;
    }

    const configuredBoardName = this.projectData.trelloBoard?.trim();
    if (!configuredBoardName) {
      await this.sendProactiveMessage('The project has no Trello board configured. Please set it up first.');
      return;
    }

    const trelloTasks = new TrelloTasks();
    try {
      await trelloTasks.initialize(configuredBoardName);
      const tasks = await trelloTasks.getTasks();
      const suitability = this.checkSuitabilityForPlanning(tasks);
      if (suitability.withError.length > 0) {
        await this.sayInChat(
          "I've found some problems that must be fixed before I can generate a plan: \n" + suitability.withError.map(e => `- Task "${e.task}": ${e.error}`).join('\n') +
          "\n\nPlease fix these issues in Trello and run the planification again.\nYou can answer this message to provide the fixings.");
        return;
      }

      // Collect the names of completed tasks so that predecessor references to them can be dropped.
      // Completed tasks are already done and must not be passed to the scheduler: they may lack a
      // valid name or a positive estimate, both of which would cause GreedyProblemScheduler to throw.
      const completedTaskNames = new Set(
        (tasks.completedTasks ?? [])
          .map(t => t.name)
          .filter((name): name is string => name !== null)
      );
      // Replace the task list with only the suitable tasks, stripping any predecessor references
      // that point to completed tasks (since those dependencies are already satisfied).
      tasks.pendingTasks = suitability.suitable.map(task => ({
        ...task,
        predecessors: task.predecessors.filter(p => !completedTaskNames.has(p))
      }));
      // Setup general info
      tasks.firstSprintMemberCapacities = await this.getFirstSprintCapacities(tasks);
      tasks.maxPath = (this.projectData.daysPerSprint ?? 7) * (this.projectData.pointsPerDay ?? 8);
      if (this.projectData.currentDayInSprint && this.projectData.currentDayInSprint > 1) {
        const remainingDays = (this.projectData.daysPerSprint ?? 7) - (this.projectData.currentDayInSprint - 1);
        tasks.firstSprintMaxPath = remainingDays * (this.projectData.pointsPerDay ?? 8);
      }

      const progress: ProjectProgress = {
        currentSprint: this.projectData.currentSprint ?? 1,
        daysPerSprint: this.projectData.daysPerSprint ?? 7,
        currentDayInSprint: this.projectData.currentDayInSprint ?? 1,
        maxSprints: this.projectData.maxSprints ?? 10,
        currentSprintTotalTasks: tasks.allTasks.filter(t => (t.currentSprint ?? 0) === (this.projectData.currentSprint ?? 0)).length,
        currentSprintCompletedTasks: tasks.completedTasks.filter(t => (t.currentSprint ?? 0) === (this.projectData.currentSprint ?? 0)).length,
        currentSprintTotalPoints: tasks.allTasks.filter(t => (t.currentSprint ?? 0) === (this.projectData.currentSprint ?? 0)).reduce((sum, t) => sum + t.estimate, 0),
        currentSprintCompletedPoints: tasks.allTasks.filter(t => (t.currentSprint ?? 0) === (this.projectData.currentSprint ?? 0)).reduce((sum, t) => sum + t.completion, 0),
        remainingTasksInPreviousSprints: tasks.pendingTasks.filter(t => (t.currentSprint ?? 0) < (this.projectData.currentSprint ?? 0)).length,
        remainingPointsInPreviousSprints: tasks.pendingTasks.filter(t => (t.currentSprint ?? 0) < (this.projectData.currentSprint ?? 0)).reduce((sum, t) => sum + getTaskRemainingWork(t), 0),
        currentSprintFeasible: true
      }

      console.log('Project progress info:', progress);

      // First check if the current sprint is enough to finish the remaining work and the ones from previous sprints (if any)
      const p1 = this.cloneProblemInfo(tasks)
      p1.pendingTasks = p1.pendingTasks.filter(t => (t.currentSprint ?? 0) <= (this.projectData.currentSprint ?? 0));
      let res = await ProblemSolver.solveProblem(p1);
      if (res.totalSprints <= 1) { 
        const progressMessage = await this.progressAgent.askProgress(progress, commitMsg);
        await this.sayInChat(progressMessage.content);
        return;
      }
      progress.currentSprintFeasible = false;
      // If not possible, check if doing reassignments a single sprint is feasible
      p1.pendingTasks.forEach(task => task.assigned = null);
      res = await ProblemSolver.solveProblem(p1);
      if (res.totalSprints == 1) {
        progress.currentSprintFeasibleWithReassignments = true;
        const progressMessage = await this.progressAgent.askProgress(progress, commitMsg);
        await this.sayInChat(progressMessage.content);
        return;
      }
      progress.currentSprintFeasibleWithReassignments = false;
      // If not possible, check how many sprints are needed at minimum
      tasks.pendingTasks.forEach(task => task.assigned = null);
      res = await ProblemSolver.solveProblem(tasks);
      progress.sprintsNeededToFinish = res.totalSprints;
      const progressMessage = await this.progressAgent.askProgress(progress, commitMsg);
      await this.sayInChat(progressMessage.content);
    } finally {
      await trelloTasks.close();
    }
  }

  private async getFirstSprintCapacities(tasks: ProblemInfo): Promise<Record<string, number>> {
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

    const currentSprint = this.projectData.currentSprint ?? 1;
    const firstSprintMemberCapacities: Record<string, number> = Object.fromEntries(
      tasks.members.map(member => [member.trelloUsername, member.capacity])
    );

    const applyCompletedPointsToFirstSprintCapacities = (task: Task): void => {
      if (task.currentSprint !== currentSprint || task.completion <= 0) {
        return;
      }

      const assignedMemberUsername = task.assigned?.trim();
      if (!assignedMemberUsername || !(assignedMemberUsername in firstSprintMemberCapacities)) {
        return;
      }

      firstSprintMemberCapacities[assignedMemberUsername] = Math.max(
        0,
        firstSprintMemberCapacities[assignedMemberUsername] - task.completion
      );
    };

    for (const task of tasks.pendingTasks) {
      applyCompletedPointsToFirstSprintCapacities(task);
    }

    for (const task of tasks.completedTasks ?? []) {
      applyCompletedPointsToFirstSprintCapacities(task);
    }
    return firstSprintMemberCapacities;
  }
}
