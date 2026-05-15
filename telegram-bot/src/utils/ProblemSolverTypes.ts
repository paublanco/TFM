import { Task } from './TrelloTasks';

export interface TaskAssignment {
  taskName: string;
  memberUsername: string;
  cost: number;
  lockedToMember: boolean;
}

export interface SprintPlan {
  sprintNumber: number;
  assignments: TaskAssignment[];
  memberLoad: Record<string, number>;
  totalCost: number;
}

export interface ProblemSolution {
  sprints: SprintPlan[];
  totalSprints: number;
  completedTaskNames: string[];
}

export interface SchedulerOptions {
  maxPath?: number;
  firstSprintMaxPath?: number;
  firstSprintMemberCapacities?: Record<string, number>;
  successorWeight: number;
  depthWeight: number;
  fitWeight: number;
  lockedTaskBonus: number;
}

export const DEFAULT_SCHEDULER_OPTIONS: SchedulerOptions = {
  successorWeight: 10,
  depthWeight: 4,
  fitWeight: 3,
  lockedTaskBonus: 6,
};

export interface TaskPriorityInfo {
  successorCount: number;
  longestDepthToLeaf: number;
}

export interface TaskGraphSummary {
  byName: Map<string, Task>;
  successors: Map<string, string[]>;
  predecessorCount: Map<string, number>;
}
