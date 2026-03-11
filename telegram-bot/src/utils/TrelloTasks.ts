import { TrelloMCPProvider } from '../llm/TrelloMCPProvider';
import { logger } from '../config/logger';
import * as fs from 'fs';
import * as path from 'path';
import { PDDLProblemGenerator } from './PDDLProblemGenerator';

export interface Task {
  trelloId: string;
  name: string;
  start?: Date | null;
  due?: Date | null;
  dueComplete?: boolean;
  assigned?: string | null;
  currentMemberIds: string[];
  predecessors: string[];
}

export interface Member {
  trelloId: string;
  trelloUsername: string;
}

export interface ProblemInfo {
  tasks: Task[];
  members: Member[];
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

  /**
   * Initialize the Trello MCP connection
   */
  async initialize(): Promise<void> {
    try {
      this.trelloMCP = await TrelloMCPProvider.initialize();
      if (!this.trelloMCP) {
        throw new Error('Failed to initialize Trello MCP');
      }
      logger.info('TrelloTasks initialized with Trello MCP');
    } catch (error) {
      logger.error('Failed to initialize TrelloTasks', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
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
      const boardId = process.env.TRELLO_BOARD_ID;
      if (!boardId) {
        throw new Error('TRELLO_BOARD_ID not configured');
      }

      // Step 1: Get all lists from the board
      const listsResult = await this.trelloMCP.client.callTool({
        name: 'get_lists',
        arguments: {} as any,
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
      const boardId = process.env.TRELLO_BOARD_ID;
      if (!boardId) {
        throw new Error('TRELLO_BOARD_ID not configured');
      }

      // Call the Trello MCP to get lists
      const result = await this.trelloMCP.client.callTool({
        name: 'get_lists',
        arguments: {} as any,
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
      const boardId = process.env.TRELLO_BOARD_ID;
      if (!boardId) {
        throw new Error('TRELLO_BOARD_ID not configured');
      }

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
  // protected async listAvailableTools(): Promise<void> {
  //   if (!this.trelloMCP) {
  //     throw new Error('Trello MCP not initialized. Call initialize() first.');
  //   }

  //   console.log('\n=== Available Trello MCP Tools ===\n');

  //   // List tools from the client
  //   const toolsList = await this.trelloMCP.client.listTools();
  //   console.log('Raw tools from MCP server:');
  //   toolsList.tools.forEach((tool: any) => {
  //     console.log(`  - ${tool.name}: ${tool.description}`);
  //   });

  //   console.log('\nProcessed tools (with prefix):');
  //   this.trelloMCP.tools.forEach(tool => {
  //     console.log(`  - ${tool.name}: ${tool.description}`);
  //   });
  //   console.log('\n');
  // }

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
    const tasks: Task[] = rawTasks.map((card) => {
      // Extract XX-N pattern from card name (e.g., "AB-123: Task description")
      const nameMatch = card.name.match(/^([A-Z]{2}-\d+):/);
      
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
        trelloId: card.id,
        name: nameMatch ? nameMatch[1] : card.name,
        start: card.start ? new Date(card.start) : null,
        due: card.due ? new Date(card.due) : null,
        dueComplete: card.dueComplete || false,
        assigned: trelloMembers.find(m => m.id === card.idMembers?.[0])?.username || null,
        currentMemberIds: card.idMembers || [],
        predecessors: metaData['Predecessor'] ? metaData['Predecessor'].split(',').map(p => p.trim()) : []
      };
      
      return t;
    });

    const members = trelloMembers.map(member => ({
      trelloId: member.id,
      trelloUsername: member.username
    }));

    return { tasks, members };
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
  async applyPlan(problemInfo: ProblemInfo, plannerOutput: string): Promise<void> {
    if (!this.trelloMCP) {
      throw new Error('Trello MCP not initialized. Call initialize() first.');
    }

    try {
      // Extract all assignments from the planner output using regex
      // Looking for patterns like (assign_task task_name username)
      const assignmentRegex = /\(assign_task\s+(\S+)\s+(\S+)\)/g;
      let match;
      const assignments: { taskName: string; username: string }[] = [];

      while ((match = assignmentRegex.exec(plannerOutput)) !== null) {
        assignments.push({
          taskName: match[1],
          username: match[2]
        });
      }

      logger.info(`Found ${assignments.length} assignments in planner output`);

      // Apply each assignment
      for (const assignment of assignments) {
        // Find the task in problemInfo by name
        const task = problemInfo.tasks.find(t => t.name === assignment.taskName);
        if (!task) {
          logger.warn(`Task not found: ${assignment.taskName}`);
          continue;
        }

        // Find the member in problemInfo by username
        const member = problemInfo.members.find(m => m.trelloUsername === assignment.username);
        if (!member) {
          logger.warn(`Member not found: ${assignment.username}`);
          continue;
        }

        // Step 1: Get current members of the card
        const currentMemberIds = task.currentMemberIds || [];
        logger.info(`Task ${assignment.taskName} currently has ${currentMemberIds.length} members assigned`);

        // Step 2: Remove all members that are not the target member
        for (const currentMemberId of currentMemberIds) {
          if (currentMemberId !== member.trelloId) {
            try {
              await this.trelloMCP.client.callTool({
                name: 'remove_member_from_card',
                arguments: {
                  cardId: task.trelloId,
                  memberId: currentMemberId
                } as any,
              });

              logger.info(`Removed member ${currentMemberId} from task ${assignment.taskName}`, {
                taskId: task.trelloId
              });
            } catch (error) {
              logger.error(`Failed to remove member ${currentMemberId} from task ${assignment.taskName}`, {
                error: error instanceof Error ? error.message : String(error),
                taskId: task.trelloId,
                memberId: currentMemberId
              });
            }
          }
        }

        // Step 3: Assign the task to the member if not already assigned
        if (!currentMemberIds.includes(member.trelloId)) {
          try {
            await this.trelloMCP.client.callTool({
              name: 'assign_member_to_card',
              arguments: {
                cardId: task.trelloId,
                memberId: member.trelloId
              } as any,
            });

            logger.info(`Assigned task ${assignment.taskName} to ${assignment.username}`, {
              taskId: task.trelloId,
              memberId: member.trelloId
            });
          } catch (error) {
            logger.error(`Failed to assign task ${assignment.taskName} to ${assignment.username}`, {
              error: error instanceof Error ? error.message : String(error),
              taskId: task.trelloId,
              memberId: member.trelloId
            });
          }
        } else {
          logger.info(`Member ${assignment.username} is already assigned to task ${assignment.taskName}`, {
            taskId: task.trelloId,
            memberId: member.trelloId
          });
        }
      }

      logger.info(`Plan application completed. ${assignments.length} assignments processed.`);
    } catch (error) {
      logger.error('Failed to apply plan to Trello', {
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
      await trelloTasks.initialize();
      console.log("Geting tasks...");
      const tasks = await trelloTasks.getTasks();
      console.log("Tasks: ", tasks);
      const problem = PDDLProblemGenerator.generatePDDLProblem(tasks);
      console.log("Domain:", problem);
      const plan = await PDDLProblemGenerator.solvePDDLProblem(problem, 'first-domain.pddl');
      console.log("Plan:", plan);
      await trelloTasks.applyPlan(tasks, plan);
      console.log("Plan applied");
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
      await trelloTasks.initialize();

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
}

// Run test if this file is executed directly
if (require.main === module) {
  TrelloTasks.test();
}
