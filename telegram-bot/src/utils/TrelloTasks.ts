import { TrelloMCPProvider } from '../llm/TrelloMCPProvider';
import { logger } from '../config/logger';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import { URL } from 'url';
import { PDDLProblemGenerator } from './PDDLProblemGenerator';
import { ProblemSolver, SolverSolution } from './ProblemSolver';

export interface Task {
  trelloId: string;
  name: string | null;
  fullName: string;
  currentSprint: number | null;
  start?: Date | null;
  due?: Date | null;
  dueComplete?: boolean;
  assigned?: string | null;
  currentMemberIds: string[];
  predecessors: string[];
  estimate: number;
  completion: number;
}

export interface Member {
  trelloId: string;
  trelloUsername: string;
  capacity: number;
}

export interface ProblemInfo {
  pendingTasks: Task[];
  completedTasks: Task[];
  allTasks: Task[];
  members: Member[];
  maxPath?: number;
  firstSprintMaxPath?: number;
  firstSprintMemberCapacities?: Record<string, number>;
}

/**
 * Parses a metadata string value as an integer.
 * Returns `defaultValue` when the string is absent, empty, or produces a non-finite result
 * (e.g. "abc", "", or NaN/Infinity) so that downstream capacity/load math is never
 * corrupted by a bad `parseInt` result.
 */
function parseMetaInt(raw: string | undefined, defaultValue: number): number {
  const parsed = parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

export interface RawTrelloCard {
  id: string;
  name: string;
  desc?: string;
  idList?: string;
  listName?: string;
  labels?: { name?: string, color?: string }[];
  start?: string | null;
  due?: string | null;
  dueComplete?: boolean;
  url: string;
  idMembers?: string[];
}

export interface TrelloMember {
  id: string;
  fullName?: string;
  username: string;
  [key: string]: any;
}

export interface TrelloList {
  id: string;
  name: string;
  closed?: boolean;
  pos?: number;
  [key: string]: any;
}

export class TrelloTasks {

  private trelloMCP: TrelloMCPProvider | null = null;
  private boardId: string | null = null;
  private boardName: string | null = null;

  /**
   * Initialize the Trello MCP connection
   */
  async initialize(boardName: string): Promise<void> {
    try {
      if (!boardName || !boardName.trim()) {
        throw new Error('Trello board name is required to initialize TrelloTasks');
      }

      const resolvedBoardId = await this.resolveBoardIdByName(boardName.trim());
      this.boardId = resolvedBoardId;
      this.boardName = boardName.trim();

      this.trelloMCP = await TrelloMCPProvider.initialize();
      if (!this.trelloMCP) {
        throw new Error('Failed to initialize Trello MCP');
      }
      logger.info('TrelloTasks initialized with Trello MCP', {
        boardName: this.boardName,
        boardId: this.boardId
      });
    } catch (error) {
      logger.error('Failed to initialize TrelloTasks', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  private ensureBoardId(): string {
    if (!this.boardId) {
      throw new Error('Trello board not initialized. Call initialize(boardName) first.');
    }
    return this.boardId;
  }

  /**
   * Close the Trello MCP connection
   */
  async close(): Promise<void> {
    if (this.trelloMCP) {
      await this.trelloMCP.close();
      logger.info('TrelloTasks MCP connection closed');
    }
  }

  /**
   * Get all cards from the Trello board
   * @returns JSON object with all cards
   */
  protected async getAllTrelloTasks(): Promise<RawTrelloCard[]> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      const boardId = this.ensureBoardId();

      // Step 1: Get all lists from the board
      const listsResult = await this.trelloMCP.client.callTool({
        name: 'get_lists',
        arguments: { boardId } as any,
      });

      const listsContent = listsResult.content as any[];
      const listsText = listsContent
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');

      logger.debug('Trello lists retrieved', { content: listsText });
      const lists = JSON.parse(listsText);

      // Step 2: Get cards from each list
      const allCards: RawTrelloCard[] = [];

      for (const list of lists) {
        try {
          const cardsResult = await this.trelloMCP.client.callTool({
            name: 'get_cards_by_list_id',
            arguments: {
              listId: list.id
            } as any,
          });

          const cardsContent = cardsResult.content as any[];
          const cardsText = cardsContent
            .filter((c: any) => c.type === 'text')
            .map((c: any) => c.text)
            .join('\n');

          if (cardsText.trim()) {
            const cards = JSON.parse(cardsText);
            // Add list name to each card for reference
            const cardsWithListName = cards.map((card: RawTrelloCard) => ({
              ...card,
              listName: list.name,
              idList: list.id
            }));
            allCards.push(...cardsWithListName);
          }
        } catch (error) {
          logger.warn(`Failed to get cards from list ${list.name}`, {
            listId: list.id,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }

      logger.info(`Retrieved ${allCards.length} cards from ${lists.length} lists`);
      return allCards;
    } catch (error) {
      logger.error('Failed to get tasks from Trello', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get all tasks as a formatted JSON string
   * @returns JSON string with all tasks
   */
  // async getAllTasksJSON(): Promise<string> {
  //   const tasks = await this.getAllTrelloTasks();
  //   return JSON.stringify(tasks, null, 2);
  // }

  /**
   * Get all lists from the Trello board
   * @returns JSON object with all lists
   */
  protected async getAllLists(): Promise<TrelloList[]> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      const boardId = this.ensureBoardId();

      // Call the Trello MCP to get lists
      const result = await this.trelloMCP.client.callTool({
        name: 'get_lists',
        arguments: { boardId } as any,
      });

      // Extract the text content from the result
      const content = result.content as any[];
      const textContent = content
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');

      logger.debug('Trello lists retrieved', { content: textContent });

      // Parse the JSON response
      const lists: TrelloList[] = JSON.parse(textContent);
      logger.info(`Retrieved ${lists.length} lists from Trello board`);

      return lists;
    } catch (error) {
      logger.error('Failed to get lists from Trello', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get all members from the Trello board
   * @returns JSON object with all members
   */
  protected async getAllMembers(): Promise<TrelloMember[]> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      const boardId = this.ensureBoardId();

      // Call the Trello MCP to get board members
      const result = await this.trelloMCP.client.callTool({
        name: 'get_board_members',
        arguments: { boardId } as any,
      });

      // Extract the text content from the result
      const content = result.content as any[];
      const textContent = content
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');

      logger.debug('Trello members retrieved', { content: textContent });

      // Parse the JSON response
      const members: TrelloMember[] = JSON.parse(textContent);
      logger.info(`Retrieved ${members.length} members from Trello board`);

      return members;
    } catch (error) {
      logger.error('Failed to get members from Trello', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  
  /**
   * List all available Trello MCP tools
   */
  public async listAvailableTools(): Promise<void> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    console.log('\n=== Available Trello MCP Tools ===\n');

    // List tools from the client
    const toolsList = await this.trelloMCP.client.listTools();
    console.log('Raw tools from MCP server:');
    toolsList.tools.forEach((tool: any) => {
      console.log(`  - ${tool.name}: ${tool.description}`);
    });

    console.log('\nProcessed tools (with prefix):');
    this.trelloMCP.tools.forEach(tool => {
      console.log(`  - ${tool.name}: ${tool.description}`);
    });
    console.log('\n');
  }

  async getTasks(): Promise<ProblemInfo> {
    console.log('Fetching all tasks from Trello board...');
    const rawTasks = await this.getAllTrelloTasks();
    console.log(`\n✓ Retrieved ${rawTasks.length} tasks from Trello`);

    // console.log('\nFetching all lists from Trello board...');
    // const trelloLists = await this.getAllLists();
    // console.log(`✓ Retrieved ${trelloLists.length} lists from Trello`);

    console.log('\nFetching all members from Trello board...');
    const trelloMembers = await this.getAllMembers();
    console.log(`✓ Retrieved ${trelloMembers.length} members from Trello`);

    // TODO: filter tasks with the incorrect name
    const tasks: Task[] = rawTasks
      .map((card): Task | null => {
        // Extract [X-id] pattern from card name (e.g., "[ANA-1] Task description")
        const nameMatch = card.name.match(/^\[([A-Za-z]+-\d+)\]/);
        
        // Extract metadata from card description between // START-METADATA and // END-METADATA
        const metaData: { [key: string]: string } = {};
        if (card.desc) {
          const metadataMatch = card.desc.match(/\/\/\s*START-METADATA\s*([\s\S]*?)\/\/\s*END-METADATA/);
          if (metadataMatch) {
            const metadataContent = metadataMatch[1];
            const lines = metadataContent.split('\n');
            lines.forEach(line => {
              const trimmedLine = line.trim();
              if (trimmedLine) {
                const [key, ...valueParts] = trimmedLine.split(':');
                if (key) {
                  metaData[key.trim()] = valueParts.join(':').trim();
                }
              }
            });
          }
        }

        const t = {
          currentSprint: (() => {
            const sprintMatch = card.listName?.trim().match(/^Sprint\s+(\d+)$/i);
            if (!sprintMatch) {
              return null;
            }

            const sprintNumber = parseInt(sprintMatch[1], 10);
            return Number.isFinite(sprintNumber) ? sprintNumber : null;
          })(),
          trelloId: card.id,
          name: nameMatch ? nameMatch[0].slice(1, -1) : null,
          fullName: card.name,
          start: card.start ? new Date(card.start) : null,
          due: card.due ? new Date(card.due) : null,
          dueComplete: card.dueComplete || false,
          assigned: trelloMembers.find(m => m.id === card.idMembers?.[0])?.username || null,
          currentMemberIds: card.idMembers || [],
          predecessors: metaData['Predecessors'] ? metaData['Predecessors'].split(',').map(p => p.trim()) : [],
          estimate: parseMetaInt(metaData['Estimated points'], 0),
          completion: parseMetaInt(metaData['Completed points'], 0),
        };
        
        return t;
      })
      .filter((task): task is Task => task !== null);

    const members = trelloMembers.map(member => ({
      trelloId: member.id,
      trelloUsername: member.username,
      capacity: 0
    }));

    return {
      allTasks: tasks,
      pendingTasks: tasks.filter(t => !t.dueComplete),
      completedTasks: tasks.filter(t => t.dueComplete),
      members
    };
  }

  /**
   * Apply the planner's output to assign tasks on Trello
   * Parses assignments of the form (assign_task t u) from the planner output
   * For each assignment:
   * - Removes all members that are not the target member
   * - Assigns the target member if not already assigned
   * @param problemInfo - The problem information containing tasks and members
   * @param plannerOutput - The output from the PDDL planner
   */
  async applyPlan(problemInfo: ProblemInfo, plannerOutput: string): Promise<number> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      const boardId = this.ensureBoardId();

      let sprintCounter = 1;
      let currentListId: string | null = null;

      // Obtenir totes les llistes una sola vegada amb una crida MCP estil callTool
      const listsResult = await this.trelloMCP.client.callTool({
        name: 'get_lists',
        arguments: { boardId } as any,
      });
      const listsContent = listsResult.content as any[];
      const listsText = listsContent
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');
      const allLists: any[] = JSON.parse(listsText);

      const lines = plannerOutput.split('\n');

      for (const line of lines) {
        const trimmed = line.trim();

        // (start-sprint) → create a new Sprint list
        if (trimmed === '(start-sprint)') {
          const listName = `Sprint ${sprintCounter}`;
          sprintCounter++;

          // Buscar si la llista ja existeix entre totes les llistes obtingudes
          let existingList = allLists.find((l: any) => l.name === listName);

          if (existingList) {
            currentListId = existingList.id;
            logger.info(`Using existing Trello list: ${listName}`, { listId: currentListId });
          } else {
            const result = await this.trelloMCP.client.callTool({
              name: 'add_list_to_board',
              arguments: { name: listName, boardId } as any,
            });
            const content = result.content as any[];
            const text = content
              .filter((c: any) => c.type === 'text')
              .map((c: any) => c.text)
              .join('\n');
            const newList = JSON.parse(text);
            currentListId = newList.id;
            logger.info(`Created Trello list: ${listName}`, { listId: currentListId });
            // Afegir la nova llista a allLists per futures iteracions
            allLists.push(newList);
          }
          continue;
        }

        // (perform-task t_id mem_id) → assign member and move task to current list
        const performMatch = trimmed.match(/^\(perform-task\s+(\S+)\s+(\S+)\)$/);
        if (performMatch) {
          const taskName = performMatch[1];
          const memberUsername = performMatch[2];

          const task = problemInfo.pendingTasks.find(t => t.name === taskName);
          if (!task) {
            logger.warn(`Task not found: ${taskName}`);
            continue;
          }

          const member = problemInfo.members.find(m => m.trelloUsername === memberUsername);
          if (!member) {
            logger.warn(`Member not found: ${memberUsername}`);
            continue;
          }

          // Remove all members that are not the target member
          for (const currentMemberId of task.currentMemberIds) {
            if (currentMemberId !== member.trelloId) {
              try {
                await this.trelloMCP.client.callTool({
                  name: 'remove_member_from_card',
                  arguments: { cardId: task.trelloId, memberId: currentMemberId } as any,
                });
                logger.info(`Removed member ${currentMemberId} from task ${taskName}`);
              } catch (error) {
                logger.error(`Failed to remove member ${currentMemberId} from task ${taskName}`, {
                  error: error instanceof Error ? error.message : String(error)
                });
              }
            }
          }

          // Assign the target member if not already assigned
          if (!task.currentMemberIds.includes(member.trelloId)) {
            try {
              await this.trelloMCP.client.callTool({
                name: 'assign_member_to_card',
                arguments: { cardId: task.trelloId, memberId: member.trelloId } as any,
              });
              logger.info(`Assigned task ${taskName} to ${memberUsername}`, {
                taskId: task.trelloId,
                memberId: member.trelloId
              });
            } catch (error) {
              logger.error(`Failed to assign task ${taskName} to ${memberUsername}`, {
                error: error instanceof Error ? error.message : String(error)
              });
            }
          }

          // Move card to current sprint list
          if (currentListId) {
            try {
              await this.trelloMCP.client.callTool({
                name: 'move_card',
                arguments: { cardId: task.trelloId, listId: currentListId } as any,
              });
              logger.info(`Moved task ${taskName} to list ${currentListId}`);
            } catch (error) {
              logger.error(`Failed to move task ${taskName} to current sprint list`, {
                error: error instanceof Error ? error.message : String(error)
              });
            }
          } else {
            logger.warn(`No current sprint list when processing perform-task for ${taskName}`);
          }
        }
      }

      const sprintsCreated = sprintCounter - 1;
      logger.info(`Plan application completed. ${sprintsCreated} sprints created.`);
      return sprintsCreated;
    } catch (error) {
      logger.error('Failed to apply plan to Trello', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  async applyScheduledPlan(res: SolverSolution, firstSprint = 1): Promise<number> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      const boardId = this.ensureBoardId();

      const listsResult = await this.trelloMCP.client.callTool({
        name: 'get_lists',
        arguments: { boardId } as any,
      });
      const listsContent = listsResult.content as any[];
      const listsText = listsContent
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');
      const allLists: any[] = JSON.parse(listsText);

      const boardMembers = await this.getAllMembers();
      const memberIdByUsername = new Map(boardMembers.map(member => [member.username, member.id]));

      const allTaskByName = new Map<string, Task>();
      for (const sprint of res.sprints) {
        for (const task of sprint.tasks) {
          if (!task.name) {
            logger.warn(`Skipping task without valid name in greedy solution payload: ${task.fullName}`);
            continue;
          }
          allTaskByName.set(task.name, task);
        }
      }

      const orderedSprints = [...res.sprints].sort((a, b) => a.sprintNumber - b.sprintNumber);

      for (const sprint of orderedSprints) {
        const listName = `Sprint ${sprint.sprintNumber + firstSprint - 1}`;
        let currentList = allLists.find((l: any) => l.name === listName);

        if (!currentList) {
          const result = await this.trelloMCP.client.callTool({
            name: 'add_list_to_board',
            arguments: { name: listName, boardId } as any,
          });
          const content = result.content as any[];
          const text = content
            .filter((c: any) => c.type === 'text')
            .map((c: any) => c.text)
            .join('\n');
          currentList = JSON.parse(text);
          allLists.push(currentList);
          logger.info(`Created Trello list: ${listName}`, { listId: currentList.id });
        } else {
          logger.info(`Using existing Trello list: ${listName}`, { listId: currentList.id });
        }

        for (const assignment of sprint.assignments) {
          const task = allTaskByName.get(assignment.taskName);
          if (!task) {
            logger.warn(`Task not found in greedy solution payload: ${assignment.taskName}`);
            continue;
          }

          const targetMemberId = memberIdByUsername.get(assignment.memberUsername);
          if (!targetMemberId) {
            logger.warn(`Member not found in board members: ${assignment.memberUsername}`);
            continue;
          }

          for (const currentMemberId of task.currentMemberIds) {
            if (currentMemberId === targetMemberId) {
              continue;
            }

            try {
              await this.trelloMCP.client.callTool({
                name: 'remove_member_from_card',
                arguments: { cardId: task.trelloId, memberId: currentMemberId } as any,
              });
              logger.info(`Removed member ${currentMemberId} from task ${task.name}`);
            } catch (error) {
              logger.error(`Failed to remove member ${currentMemberId} from task ${task.name}`, {
                error: error instanceof Error ? error.message : String(error)
              });
            }
          }

          if (!task.currentMemberIds.includes(targetMemberId)) {
            try {
              await this.trelloMCP.client.callTool({
                name: 'assign_member_to_card',
                arguments: { cardId: task.trelloId, memberId: targetMemberId } as any,
              });
              logger.info(`Assigned task ${task.name} to ${assignment.memberUsername}`, {
                taskId: task.trelloId,
                memberId: targetMemberId
              });
              task.currentMemberIds = [targetMemberId];
            } catch (error) {
              logger.error(`Failed to assign task ${task.name} to ${assignment.memberUsername}`, {
                error: error instanceof Error ? error.message : String(error)
              });
            }
          } else {
            task.currentMemberIds = [targetMemberId];
          }

          try {
            await this.trelloMCP.client.callTool({
              name: 'move_card',
              arguments: { cardId: task.trelloId, listId: currentList.id } as any,
            });
            logger.info(`Moved task ${task.name} to list ${listName}`);
          } catch (error) {
            logger.error(`Failed to move task ${task.name} to list ${listName}`, {
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }
      }

      logger.info(`Greedy plan application completed. ${orderedSprints.length} sprints processed.`);
      return orderedSprints.length;
    } catch (error) {
      logger.error('Failed to apply greedy plan to Trello', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  // async applyGreeedyPlan(res: SolverSolution): Promise<number> {
  //   return this.applyGreedyPlan(res);
  // }

  private async resolveBoardIdByName(boardName: string): Promise<string> {
    const boards = await this.callTrelloRest<Array<{ id: string; name: string }>>('members/me/boards', {
      fields: 'name'
    });

    const normalizedName = boardName.toLowerCase();
    const match = boards.find(board => board.name?.toLowerCase() === normalizedName);
    if (!match) {
      throw new Error(`Trello board "${boardName}" not found for the configured credentials.`);
    }
    return match.id;
  }

  private async callTrelloRest<T>(endpoint: string, queryParams: Record<string, string> = {}): Promise<T> {
    const apiKey = process.env.TRELLO_API_KEY;
    const token = process.env.TRELLO_TOKEN;
    if (!apiKey || !token) {
      throw new Error('Trello credentials are not configured (missing TRELLO_API_KEY or TRELLO_TOKEN)');
    }

    const url = new URL(`https://api.trello.com/1/${endpoint}`);
    url.searchParams.set('key', apiKey);
    url.searchParams.set('token', token);
    for (const [key, value] of Object.entries(queryParams)) {
      url.searchParams.set(key, value);
    }

    return new Promise<T>((resolve, reject) => {
      https
        .get(url, res => {
          const { statusCode } = res;
          let rawData = '';

          res.on('data', chunk => {
            rawData += chunk;
          });

          res.on('end', () => {
            if (statusCode && statusCode >= 200 && statusCode < 300) {
              try {
                resolve(JSON.parse(rawData));
              } catch (parseError) {
                reject(new Error(`Failed to parse Trello response for ${endpoint}: ${parseError instanceof Error ? parseError.message : String(parseError)}`));
              }
            } else {
              reject(new Error(`Trello API request failed for ${endpoint} with status ${statusCode}: ${rawData}`));
            }
          });
        })
        .on('error', reject);
    });
  }
  
  /**
   * Clean up empty lists from the Trello board
   * Removes all lists that don't contain any tasks
   */
  async cleanLists(): Promise<number> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      this.ensureBoardId();
      let deletedCount = 0;

      // Step 1: Get all lists from the board
      const allLists = await this.getAllLists();
      logger.info(`Scanning ${allLists.length} lists for cleanup...`);

      // Step 2: Check each list and delete if empty
      for (const list of allLists) {
        try {
          // Get cards in this list
          const cardsResult = await this.trelloMCP.client.callTool({
            name: 'get_cards_by_list_id',
            arguments: { listId: list.id } as any,
          });

          const cardsContent = cardsResult.content as any[];
          const cardsText = cardsContent
            .filter((c: any) => c.type === 'text')
            .map((c: any) => c.text)
            .join('\n');

          let cards: any[] = [];
          if (cardsText.trim()) {
            cards = JSON.parse(cardsText);
          }

          // If list is empty, delete it
          if (cards.length === 0) {
            try {
              await this.trelloMCP.client.callTool({
                name: 'archive_list',
                arguments: { listId: list.id } as any,
              });
              logger.info(`Deleted empty list: "${list.name}" (ID: ${list.id})`);
              deletedCount++;
            } catch (deleteError) {
              logger.error(`Failed to delete empty list "${list.name}"`, {
                listId: list.id,
                error: deleteError instanceof Error ? deleteError.message : String(deleteError)
              });
            }
          } else {
            logger.debug(`List "${list.name}" has ${cards.length} card(s), keeping it.`);
          }
        } catch (error) {
          logger.warn(`Failed to check cards in list "${list.name}"`, {
            listId: list.id,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }

      logger.info(`Clean up completed. Deleted ${deletedCount} empty lists from ${allLists.length} total lists.`);
      return deletedCount;
    } catch (error) {
      logger.error('Failed to clean up lists from Trello', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
 * Test method to extract relevant information
 */
  static async test(): Promise<void> {
    // Load environment variables when running as standalone script
    const dotenv = await import('dotenv');
    dotenv.config();

    const trelloTasks = new TrelloTasks();

    try {
      console.log('Initializing Trello connection...');
      const boardName = "Grup Proves";  // process.env.TRELLO_BOARD_NAME;
      if (!boardName) {
        throw new Error('TRELLO_BOARD_NAME env variable is required for TrelloTasks.test');
      }
      await trelloTasks.initialize(boardName);
      console.log("Geting tasks...");
      const tasks = await trelloTasks.getTasks();
      console.log("Tasks: ", tasks);
      const problem = PDDLProblemGenerator.generatePDDLProblem(tasks);
      console.log("Domain:", problem);
      const plan = await PDDLProblemGenerator.solvePDDLProblem(problem, 'full-domain.pddl');
      console.log("Plan:", plan);
      const sprintsCreated = await trelloTasks.applyPlan(tasks, plan);
      console.log(`Plan applied. ${sprintsCreated} sprints created.`);
    } catch (error) {
      console.error('Error during test:', error instanceof Error ? error.message : String(error));
      process.exit(1);
    } finally {
      await trelloTasks.close();
      console.log('Trello connection closed.');
      // Force exit to close MCP subprocess
      process.exit(0);
    }
  }

  /**
     * Test method to extract tasks, lists, and members from Trello and save them to JSON files
     */
  static async testFile(): Promise<void> {
    // Load environment variables when running as standalone script
    const dotenv = await import('dotenv');
    dotenv.config();

    const trelloTasks = new TrelloTasks();

    try {
      console.log('Initializing Trello connection...');
      const boardName = process.env.TRELLO_BOARD_NAME;
      if (!boardName) {
        throw new Error('TRELLO_BOARD_NAME env variable is required for TrelloTasks.testFile');
      }
      await trelloTasks.initialize(boardName);

      console.log('Fetching all tasks from Trello board...');
      const tasks = await trelloTasks.getAllTrelloTasks();

      console.log(`\n✓ Retrieved ${tasks.length} tasks from Trello`);

      // Save tasks to JSON file
      const tasksPath = path.join(__dirname, 'tasks.json');
      fs.writeFileSync(tasksPath, JSON.stringify(tasks, null, 2), 'utf-8');
      console.log(`✓ Tasks saved to: ${tasksPath}`);

      console.log('\nFetching all lists from Trello board...');
      const lists = await trelloTasks.getAllLists();

      console.log(`✓ Retrieved ${lists.length} lists from Trello`);

      // Save lists to JSON file
      const listsPath = path.join(__dirname, 'lists.json');
      fs.writeFileSync(listsPath, JSON.stringify(lists, null, 2), 'utf-8');
      console.log(`✓ Lists saved to: ${listsPath}`);

      console.log('\nFetching all members from Trello board...');
      const members = await trelloTasks.getAllMembers();

      console.log(`✓ Retrieved ${members.length} members from Trello`);

      // Save members to JSON file
      const membersPath = path.join(__dirname, 'members.json');
      fs.writeFileSync(membersPath, JSON.stringify(members, null, 2), 'utf-8');
      console.log(`✓ Members saved to: ${membersPath}\n`);

    } catch (error) {
      console.error('Error during test:', error instanceof Error ? error.message : String(error));
      process.exit(1);
    } finally {
      await trelloTasks.close();
      console.log('Trello connection closed.');
      // Force exit to close MCP subprocess
      process.exit(0);
    }
  }

  static async testGreedy(): Promise<void> {
    // Load environment variables when running as standalone script
    const dotenv = await import('dotenv');
    dotenv.config();

    const trelloTasks = new TrelloTasks();

    try {
      console.log('Initializing Trello connection...');
      const boardName = process.env.TRELLO_BOARD_NAME;
      if (!boardName) {
        throw new Error('TRELLO_BOARD_NAME env variable is required for TrelloTasks.testGreedy');
      }
      await trelloTasks.initialize(boardName);
      console.log("Geting tasks...");
      const tasks = await trelloTasks.getTasks();
      tasks.pendingTasks.forEach(task => task.assigned = null); // ignore current assignments for testing
      tasks.maxPath = 16;
      console.log("Tasks: ", tasks);
      const res = await ProblemSolver.solveProblem(tasks);
      console.log("Solution: ", res);
    } catch (error) {
      console.error('Error during test:', error instanceof Error ? error.message : String(error));
      process.exit(1);
    } finally {
      await trelloTasks.close();
      console.log('Trello connection closed.');
      // Force exit to close MCP subprocess
      process.exit(0);
    }
  }

}

// Run test if this file is executed directly
if (require.main === module) {
  TrelloTasks.test();
}
