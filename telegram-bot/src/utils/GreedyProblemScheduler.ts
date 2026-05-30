import { Member, ProblemInfo, Task } from './TrelloTasks';
import {
  DEFAULT_SCHEDULER_OPTIONS,
  ProblemSolution,
  SchedulerOptions,
  SprintPlan,
  TaskAssignment,
  TaskPriorityInfo,
} from './ProblemSolverTypes';
import { TaskDependencyAnalyzer } from './TaskDependencyAnalyzer';
import { getTaskRemainingWork } from './TaskWork';

interface Candidate {
  task: Task;
  member: Member;
  score: number;
  sprintFinishTime: number;
}

export class GreedyProblemScheduler {
  private readonly tasks: Task[];
  private readonly members: Member[];
  private readonly options: SchedulerOptions;
  private readonly analyzer: TaskDependencyAnalyzer;
  private readonly priorityCache: Map<string, TaskPriorityInfo>;

  constructor(problem: ProblemInfo, options?: Partial<SchedulerOptions>) {
    const resolvedMaxPath = options?.maxPath ?? problem.maxPath;
    this.tasks = [...problem.pendingTasks];
    this.members = [...problem.members];
    this.options = {
      ...DEFAULT_SCHEDULER_OPTIONS,
      ...options,
      maxPath: resolvedMaxPath,
      firstSprintMaxPath: options?.firstSprintMaxPath ?? problem.firstSprintMaxPath ?? resolvedMaxPath,
      firstSprintMemberCapacities:
        options?.firstSprintMemberCapacities ?? problem.firstSprintMemberCapacities,
    };
    this.analyzer = new TaskDependencyAnalyzer(this.tasks);
    this.priorityCache = new Map();

    this.validateInput();
  }

  public solve(): ProblemSolution {
    const completed = new Set<string>();
    const remaining = new Set<string>();

    for (const task of this.tasks) {
      const taskName = this.requireTaskName(task);
      if (task.dueComplete || getTaskRemainingWork(task) <= 0) {
        completed.add(taskName);
      } else {
        remaining.add(taskName);
      }
    }

    const sprints: SprintPlan[] = [];

    while (remaining.size > 0) {
      const sprint = this.scheduleSprint(sprints.length + 1, completed, remaining);
      if (sprint.assignments.length === 0) {
        if (sprint.sprintNumber === 1) {
          sprints.push(sprint);
          continue;
        }

        const blockedTasks = this.analyzer
          .getReadyTasks(completed, remaining)
          .map((task) => task.name)
          .join(', ');
        throw new Error(
          `No assignable tasks found for sprint ${sprint.sprintNumber}. Ready tasks: ${blockedTasks || 'none'}`
        );
      }

      for (const assignment of sprint.assignments) {
        completed.add(assignment.taskName);
        remaining.delete(assignment.taskName);
      }

      sprints.push(sprint);
    }

    return {
      sprints,
      totalSprints: sprints.length,
      completedTaskNames: Array.from(completed),
    };
  }

  private scheduleSprint(
    sprintNumber: number,
    alreadyCompleted: Set<string>,
    remaining: Set<string>
  ): SprintPlan {
    const sprintMaxPath = this.getSprintMaxPath(sprintNumber);
    const sprintCompleted = new Set<string>();
    const memberLoad: Record<string, number> = {};
    const memberFinishTime: Record<string, number> = {};

    for (const member of this.members) {
      memberLoad[member.trelloUsername] = 0;
      memberFinishTime[member.trelloUsername] = 0;
    }

    const assignments: TaskAssignment[] = [];
    const sprintFinishTimeByTask = new Map<string, number>();

    while (true) {
      const completedForReadiness = new Set<string>([...alreadyCompleted, ...sprintCompleted]);
      const readyTasks = this.analyzer
        .getReadyTasks(completedForReadiness, remaining)
        .filter((task) => !sprintCompleted.has(this.requireTaskName(task)));

      const candidate = this.chooseBestCandidate(
        readyTasks,
        memberLoad,
        memberFinishTime,
        alreadyCompleted,
        sprintFinishTimeByTask,
        sprintNumber,
        sprintMaxPath
      );
      if (!candidate) {
        break;
      }

      const candidateTaskName = this.requireTaskName(candidate.task);
      const taskRemainingWork = getTaskRemainingWork(candidate.task);
      assignments.push({
        taskName: candidateTaskName,
        memberUsername: candidate.member.trelloUsername,
        cost: taskRemainingWork,
        lockedToMember: this.getLockedMemberUsername(candidate.task) !== null,
      });

      memberLoad[candidate.member.trelloUsername] += taskRemainingWork;
      memberFinishTime[candidate.member.trelloUsername] = candidate.sprintFinishTime;
      sprintCompleted.add(candidateTaskName);
      sprintFinishTimeByTask.set(candidateTaskName, candidate.sprintFinishTime);
    }

    const totalCost = assignments.reduce((sum, assignment) => sum + assignment.cost, 0);

    return {
      sprintNumber,
      assignments,
      memberLoad,
      totalCost,
    };
  }

  private chooseBestCandidate(
    readyTasks: Task[],
    memberLoad: Record<string, number>,
    memberFinishTime: Record<string, number>,
    alreadyCompleted: Set<string>,
    sprintFinishTimeByTask: Map<string, number>,
    sprintNumber: number,
    sprintMaxPath: number | undefined
  ): Candidate | null {
    // First, compute a member-independent score for each task and collect feasible members.
    type TaskFeasible = {
      task: Task;
      score: number;
      feasibleMembers: Member[];
    };

    const candidates: TaskFeasible[] = [];

    for (const task of readyTasks) {
      const lockedMemberUsername = this.getLockedMemberUsername(task);
      const taskRemainingWork = getTaskRemainingWork(task);

      const candidateMembers = lockedMemberUsername
        ? this.members.filter((member) => member.trelloUsername === lockedMemberUsername)
        : this.members;

      const feasibleMembers: Member[] = [];
      for (const member of candidateMembers) {
        const capacityLimit = this.getMemberEffectiveSprintLimit(member, sprintNumber, sprintMaxPath);
        const used = memberLoad[member.trelloUsername] ?? 0;
        if (used + taskRemainingWork > capacityLimit) {
          continue;
        }

        const sprintFinishTime = this.computeSprintFinishTime(
          task,
          member,
          memberFinishTime,
          alreadyCompleted,
          sprintFinishTimeByTask
        );
        if (sprintMaxPath !== undefined && sprintFinishTime > sprintMaxPath) {
          continue;
        }

        feasibleMembers.push(member);
      }

      if (feasibleMembers.length === 0) {
        continue; // no member can take this task in this sprint
      }

      // Compute task-level score (member-independent). Exclude fitScore and lockedTaskBonus.
      const priority = this.getTaskPriority(this.requireTaskName(task));
      let score = 0;
      score += priority.successorCount * this.options.successorWeight;
      score += priority.longestDepthToLeaf * this.options.depthWeight;
      score += getTaskRemainingWork(task) / 1000;

      candidates.push({ task, score, feasibleMembers });
    }

    if (candidates.length === 0) {
      return null;
    }

    // Choose best task by score. Use existing tie-breakers: smaller remaining work, then name.
    candidates.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      const aWork = getTaskRemainingWork(a.task);
      const bWork = getTaskRemainingWork(b.task);
      if (aWork !== bWork) return aWork - bWork;
      const nameCmp = this.requireTaskName(b.task).localeCompare(this.requireTaskName(a.task));
      if (nameCmp !== 0) return nameCmp;
      return 0;
    });

    const bestTaskFeasible = candidates[candidates.length - 1];

    // For the chosen task, pick the member who can start earlier. Tie-breaker: lower memberLoad, then username.
    const task = bestTaskFeasible.task;
    const taskRemainingWork = getTaskRemainingWork(task);
    let bestMember: Member | null = null;
    let bestStartTime = Number.POSITIVE_INFINITY;
    let bestMemberLoad = Number.POSITIVE_INFINITY;

    for (const member of bestTaskFeasible.feasibleMembers) {
      const finish = this.computeSprintFinishTime(
        task,
        member,
        memberFinishTime,
        alreadyCompleted,
        sprintFinishTimeByTask
      );
      const start = finish - taskRemainingWork;
      const load = memberLoad[member.trelloUsername] ?? 0;

      if (start < bestStartTime) {
        bestStartTime = start;
        bestMember = member;
        bestMemberLoad = load;
      } else if (start === bestStartTime) {
        if (load < bestMemberLoad) {
          bestMember = member;
          bestMemberLoad = load;
        } else if (load === bestMemberLoad) {
          // tie-break by username
          if (bestMember && member.trelloUsername.localeCompare(bestMember.trelloUsername) < 0) {
            bestMember = member;
            bestMemberLoad = load;
          }
        }
      }
    }

    if (!bestMember) return null;

    const bestFinish = this.computeSprintFinishTime(
      task,
      bestMember,
      memberFinishTime,
      alreadyCompleted,
      sprintFinishTimeByTask
    );

    return { task, member: bestMember, score: bestTaskFeasible.score, sprintFinishTime: bestFinish };
  }

  

  private requireTaskName(task: Task): string {
    if (!task.name) {
      throw new Error(`Task has no valid name: ${task.fullName}`);
    }
    return task.name;
  }

  private getTaskPriority(taskName: string): TaskPriorityInfo {
    const cached = this.priorityCache.get(taskName);
    if (cached) {
      return cached;
    }

    const computed = this.analyzer.computePriorityInfo(taskName);
    this.priorityCache.set(taskName, computed);
    return computed;
  }

  private getLockedMemberUsername(task: Task): string | null {
    if (!task.assigned) {
      return null;
    }

    const username = task.assigned.trim();
    return username.length === 0 ? null : username;
  }

  private getMemberEffectiveSprintLimit(member: Member, sprintNumber: number, maxPath: number | undefined): number {
    const sprintCapacity = this.getSprintMemberCapacity(member, sprintNumber);
    if (maxPath === undefined) {
      return sprintCapacity;
    }
    return Math.min(sprintCapacity, maxPath);
  }

  private getSprintMemberCapacity(member: Member, sprintNumber: number): number {
    if (sprintNumber === 1) {
      return this.options.firstSprintMemberCapacities?.[member.trelloUsername] ?? member.capacity;
    }

    return member.capacity;
  }

  private getSprintMaxPath(sprintNumber: number): number | undefined {
    return sprintNumber === 1 ? this.options.firstSprintMaxPath : this.options.maxPath;
  }

  private getMaxMemberLimitAcrossSprints(member: Member): number {
    const firstSprintLimit = this.getMemberEffectiveSprintLimit(member, 1, this.options.firstSprintMaxPath);
    const regularSprintLimit = this.getMemberEffectiveSprintLimit(member, 2, this.options.maxPath);
    return Math.max(firstSprintLimit, regularSprintLimit);
  }

  private computeSprintFinishTime(
    task: Task,
    member: Member,
    memberFinishTime: Record<string, number>,
    alreadyCompleted: Set<string>,
    sprintFinishTimeByTask: Map<string, number>
  ): number {
    let bestPredecessorFinishTime = 0;

    for (const predecessorName of task.predecessors) {
      if (alreadyCompleted.has(predecessorName)) {
        continue;
      }

      const predecessorFinishTime = sprintFinishTimeByTask.get(predecessorName) ?? 0;
      if (predecessorFinishTime > bestPredecessorFinishTime) {
        bestPredecessorFinishTime = predecessorFinishTime;
      }
    }

    const memberAvailableTime = memberFinishTime[member.trelloUsername] ?? 0;
    const taskStartTime = Math.max(memberAvailableTime, bestPredecessorFinishTime);

    return taskStartTime + getTaskRemainingWork(task);
  }

  private validateInput(): void {
    if (this.members.length === 0) {
      throw new Error('At least one member is required to build a schedule');
    }

    const memberByUsername = new Map<string, Member>();
    for (const member of this.members) {
      if (memberByUsername.has(member.trelloUsername)) {
        throw new Error(`Duplicate member username: ${member.trelloUsername}`);
      }
      memberByUsername.set(member.trelloUsername, member);
    }

    const maxPath = this.options.maxPath;
    if (maxPath !== undefined && maxPath <= 0) {
      throw new Error(`Invalid maxPath value: ${maxPath}`);
    }

    const firstSprintMaxPath = this.options.firstSprintMaxPath;
    if (firstSprintMaxPath !== undefined && firstSprintMaxPath <= 0) {
      throw new Error(`Invalid firstSprintMaxPath value: ${firstSprintMaxPath}`);
    }

    const firstSprintMemberCapacities = this.options.firstSprintMemberCapacities;
    if (firstSprintMemberCapacities) {
      for (const [memberUsername, capacity] of Object.entries(firstSprintMemberCapacities)) {
        if (!memberByUsername.has(memberUsername)) {
          throw new Error(
            `Invalid firstSprintMemberCapacities entry for unknown member ${memberUsername}`
          );
        }

        if (capacity < 0) {
          throw new Error(
            `Invalid firstSprintMemberCapacities value for member ${memberUsername}: ${capacity}`
          );
        }
      }
    }

    for (const task of this.tasks) {
      if (task.estimate <= 0) {
        throw new Error(`Task ${task.name} has non-positive estimate (${task.estimate})`);
      }

      const taskRemainingWork = getTaskRemainingWork(task);
      if (taskRemainingWork <= 0) {
        continue;
      }

      const lockedMemberUsername = this.getLockedMemberUsername(task);
      if (lockedMemberUsername) {
        const member = memberByUsername.get(lockedMemberUsername);
        if (!member) {
          throw new Error(
            `Task ${task.name} is locked to unknown member ${lockedMemberUsername}. Check task.assigned values.`
          );
        }

        const limit = this.getMaxMemberLimitAcrossSprints(member);
        if (taskRemainingWork > limit) {
          throw new Error(
            `Task ${task.name} (remainingWork=${taskRemainingWork}) cannot be assigned to locked member ${lockedMemberUsername} (max available sprint limit=${limit})`
          );
        }
        continue;
      }

      const anyMemberCanHandleTask = this.members.some(
        (member) => taskRemainingWork <= this.getMaxMemberLimitAcrossSprints(member)
      );

      if (!anyMemberCanHandleTask) {
        throw new Error(`Task ${task.name} (remainingWork=${taskRemainingWork}) does not fit any member capacity/maxPath limit`);
      }
    }
  }
}
