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
  sprintStartTime: number;
  sprintFinishTime: number;
}

interface Placement {
  member: Member;
  startTime: number;
  finishTime: number;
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
    const projectLoad: Record<string, number> = {};

    for (const member of this.members) {
      projectLoad[member.trelloUsername] = 0;
    }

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
      const sprint = this.scheduleSprint(sprints.length + 1, completed, remaining, projectLoad);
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
        projectLoad[assignment.memberUsername] = (projectLoad[assignment.memberUsername] ?? 0) + assignment.cost;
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
    remaining: Set<string>,
    projectLoad: Record<string, number>
  ): SprintPlan {
    const sprintMaxPath = this.getSprintMaxPath(sprintNumber);
    const sprintCompleted = new Set<string>();
    const memberLoad: Record<string, number> = {};
    const memberTimelines: Record<string, Array<string | null>> = {};
    const taskFinishTimeByTask = new Map<string, number>();
    const sprintTimelineLength = this.getSprintTimelineLength(sprintNumber);

    for (const member of this.members) {
      memberLoad[member.trelloUsername] = 0;
      memberTimelines[member.trelloUsername] = Array.from({ length: sprintTimelineLength }, () => null);
    }

    const assignments: TaskAssignment[] = [];

    while (true) {
      const completedForReadiness = new Set<string>([...alreadyCompleted, ...sprintCompleted]);
      const readyTasks = this.analyzer
        .getReadyTasks(completedForReadiness, remaining)
        .filter((task) => !sprintCompleted.has(this.requireTaskName(task)));

      const candidate = this.chooseBestCandidate(
        readyTasks,
        memberLoad,
        memberTimelines,
        projectLoad,
        alreadyCompleted,
        taskFinishTimeByTask,
        sprintNumber,
        sprintMaxPath,
        sprintTimelineLength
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
      this.reserveTimelineSlots(
        memberTimelines[candidate.member.trelloUsername],
        candidate.sprintStartTime,
        candidate.sprintFinishTime,
        candidateTaskName
      );
      sprintCompleted.add(candidateTaskName);
      taskFinishTimeByTask.set(candidateTaskName, candidate.sprintFinishTime);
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
    memberTimelines: Record<string, Array<string | null>>,
    projectLoad: Record<string, number>,
    alreadyCompleted: Set<string>,
    taskFinishTimeByTask: Map<string, number>,
    sprintNumber: number,
    sprintMaxPath: number | undefined,
    sprintTimelineLength: number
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

        const placement = this.findEarliestPlacement(
          task,
          member,
          memberTimelines[member.trelloUsername],
          alreadyCompleted,
          taskFinishTimeByTask,
          sprintTimelineLength
        );
        if (!placement) {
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

    // For the chosen task, pick the member who can start earlier. Tie-breakers: lower memberLoad,
    // then lower accumulated project load, then username.
    const task = bestTaskFeasible.task;
    let bestStartTime = Number.POSITIVE_INFINITY;
    let bestMemberLoad = Number.POSITIVE_INFINITY;
    let bestProjectLoad = Number.POSITIVE_INFINITY;
    const bestMembers: Member[] = [];

    for (const member of bestTaskFeasible.feasibleMembers) {
      const placement = this.findEarliestPlacement(
        task,
        member,
        memberTimelines[member.trelloUsername],
        alreadyCompleted,
        taskFinishTimeByTask,
        sprintTimelineLength
      );
      if (!placement) {
        continue;
      }

      const { startTime: start } = placement;
      const load = memberLoad[member.trelloUsername] ?? 0;
      const candidateProjectLoad = projectLoad[member.trelloUsername] ?? 0;

      if (start < bestStartTime) {
        bestStartTime = start;
        bestMemberLoad = load;
        bestProjectLoad = candidateProjectLoad;
        bestMembers.length = 0;
        bestMembers.push(member);
      } else if (start === bestStartTime) {
        if (load < bestMemberLoad) {
          bestMemberLoad = load;
          bestProjectLoad = candidateProjectLoad;
          bestMembers.length = 0;
          bestMembers.push(member);
        } else if (load === bestMemberLoad) {
          if (candidateProjectLoad < bestProjectLoad) {
            bestMemberLoad = load;
            bestProjectLoad = candidateProjectLoad;
            bestMembers.length = 0;
            bestMembers.push(member);
          } else if (candidateProjectLoad === bestProjectLoad) {
            bestMembers.push(member);
          }
        }
      }
    }

    if (bestMembers.length === 0) return null;

    const bestMember = bestMembers[Math.floor(Math.random() * bestMembers.length)];

    const bestPlacement = this.findEarliestPlacement(
      task,
      bestMember,
      memberTimelines[bestMember.trelloUsername],
      alreadyCompleted,
      taskFinishTimeByTask,
      sprintTimelineLength
    );

    if (!bestPlacement) {
      return null;
    }

    return {
      task,
      member: bestMember,
      score: bestTaskFeasible.score,
      sprintStartTime: bestPlacement.startTime,
      sprintFinishTime: bestPlacement.finishTime,
    };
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

  private getSprintTimelineLength(sprintNumber: number): number {
    const sprintMaxPath = this.getSprintMaxPath(sprintNumber);
    if (sprintMaxPath !== undefined) {
      return sprintMaxPath;
    }

    return Math.max(
      ...this.members.map((member) => this.getMemberEffectiveSprintLimit(member, sprintNumber, sprintMaxPath))
    );
  }

  private getMaxMemberLimitAcrossSprints(member: Member): number {
    const firstSprintLimit = this.getMemberEffectiveSprintLimit(member, 1, this.options.firstSprintMaxPath);
    const regularSprintLimit = this.getMemberEffectiveSprintLimit(member, 2, this.options.maxPath);
    return Math.max(firstSprintLimit, regularSprintLimit);
  }

  private findEarliestPlacement(
    task: Task,
    member: Member,
    memberTimeline: Array<string | null>,
    alreadyCompleted: Set<string>,
    taskFinishTimeByTask: Map<string, number>,
    sprintTimelineLength: number
  ): Placement | null {
    const taskRemainingWork = getTaskRemainingWork(task);
    if (taskRemainingWork > sprintTimelineLength) {
      return null;
    }

    let earliestStart = 0;

    for (const predecessorName of task.predecessors) {
      if (alreadyCompleted.has(predecessorName)) {
        continue;
      }

      const predecessorFinishTime = taskFinishTimeByTask.get(predecessorName);
      if (predecessorFinishTime === undefined) {
        return null;
      }

      if (predecessorFinishTime > earliestStart) {
        earliestStart = predecessorFinishTime;
      }
    }

    for (let startTime = earliestStart; startTime <= sprintTimelineLength - taskRemainingWork; startTime++) {
      const finishTime = startTime + taskRemainingWork;
      let fits = true;

      for (let slot = startTime; slot < finishTime; slot++) {
        if (memberTimeline[slot] !== null) {
          fits = false;
          break;
        }
      }

      if (fits) {
        return { member, startTime, finishTime };
      }
    }

    return null;
  }

  private reserveTimelineSlots(
    memberTimeline: Array<string | null>,
    startTime: number,
    finishTime: number,
    taskName: string
  ): void {
    for (let slot = startTime; slot < finishTime; slot++) {
      memberTimeline[slot] = taskName;
    }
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
