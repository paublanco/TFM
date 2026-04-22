import { Task } from './TrelloTasks';
import { TaskGraphSummary, TaskPriorityInfo } from './ProblemSolverTypes';
import { getTaskRemainingWork } from './TaskWork';

export class TaskDependencyAnalyzer {
  private readonly byName: Map<string, Task>;
  private readonly successors: Map<string, string[]>;
  private readonly predecessorCount: Map<string, number>;

  constructor(tasks: Task[]) {
    this.byName = new Map();
    this.successors = new Map();
    this.predecessorCount = new Map();

    for (const task of tasks) {
      const taskName = this.requireTaskName(task);
      if (this.byName.has(taskName)) {
        throw new Error(`Duplicate task name found: ${taskName}`);
      }
      this.byName.set(taskName, task);
      this.successors.set(taskName, []);
      this.predecessorCount.set(taskName, 0);
    }

    for (const task of tasks) {
      const taskName = this.requireTaskName(task);
      for (const predecessorName of task.predecessors) {
        const predecessor = this.byName.get(predecessorName);
        if (!predecessor) {
          throw new Error(`Task ${taskName} depends on unknown predecessor ${predecessorName}`);
        }

        const predecessorNameSafe = this.requireTaskName(predecessor);
        this.successors.get(predecessorNameSafe)?.push(taskName);
        this.predecessorCount.set(taskName, (this.predecessorCount.get(taskName) ?? 0) + 1);
      }
    }

    this.assertAcyclic();
  }

  public getGraphSummary(): TaskGraphSummary {
    return {
      byName: this.byName,
      successors: this.successors,
      predecessorCount: this.predecessorCount,
    };
  }

  public computePriorityInfo(taskName: string): TaskPriorityInfo {
    return {
      successorCount: this.countTransitiveSuccessors(taskName),
      longestDepthToLeaf: this.computeDepthToLeaf(taskName),
    };
  }

  public getReadyTasks(completedTaskNames: Set<string>, remainingTaskNames: Set<string>): Task[] {
    const ready: Task[] = [];

    for (const taskName of remainingTaskNames) {
      const task = this.byName.get(taskName);
      if (!task) {
        continue;
      }

      const isReady = task.predecessors.every((predecessorName) => completedTaskNames.has(predecessorName));
      if (isReady) {
        ready.push(task);
      }
    }

    return ready;
  }

  public validateMaxPath(maxPath: number): void {
    const memo = new Map<string, number>();

    const longestPathEndingAt = (taskName: string): number => {
      const cached = memo.get(taskName);
      if (cached !== undefined) {
        return cached;
      }

      const task = this.byName.get(taskName);
      if (!task) {
        throw new Error(`Unknown task ${taskName}`);
      }

      if (task.predecessors.length === 0) {
        const taskRemainingWork = getTaskRemainingWork(task);
        memo.set(taskName, taskRemainingWork);
        return taskRemainingWork;
      }

      let bestPredecessorPath = 0;
      for (const predecessorName of task.predecessors) {
        const predecessorPath = longestPathEndingAt(predecessorName);
        if (predecessorPath > bestPredecessorPath) {
          bestPredecessorPath = predecessorPath;
        }
      }

      const result = getTaskRemainingWork(task) + bestPredecessorPath;
      memo.set(taskName, result);
      return result;
    };

    for (const taskName of this.byName.keys()) {
      const longest = longestPathEndingAt(taskName);
      if (longest > maxPath) {
        throw new Error(
          `Task graph violates maxPath=${maxPath}. Longest predecessor chain ending at ${taskName} has cost ${longest}`
        );
      }
    }
  }

  private assertAcyclic(): void {
    const color = new Map<string, number>();

    const visit = (taskName: string): void => {
      const currentColor = color.get(taskName) ?? 0;
      if (currentColor === 1) {
        throw new Error(`Cycle detected in task dependency graph around task ${taskName}`);
      }
      if (currentColor === 2) {
        return;
      }

      color.set(taskName, 1);
      const next = this.successors.get(taskName) ?? [];
      for (const successor of next) {
        visit(successor);
      }
      color.set(taskName, 2);
    };

    for (const taskName of this.byName.keys()) {
      visit(taskName);
    }
  }

  private countTransitiveSuccessors(taskName: string): number {
    const visited = new Set<string>();
    const stack = [...(this.successors.get(taskName) ?? [])];

    while (stack.length > 0) {
      const current = stack.pop();
      if (!current || visited.has(current)) {
        continue;
      }
      visited.add(current);
      const next = this.successors.get(current) ?? [];
      for (const value of next) {
        if (!visited.has(value)) {
          stack.push(value);
        }
      }
    }

    return visited.size;
  }

  private computeDepthToLeaf(taskName: string): number {
    const memo = new Map<string, number>();

    const depth = (name: string): number => {
      const cached = memo.get(name);
      if (cached !== undefined) {
        return cached;
      }

      const next = this.successors.get(name) ?? [];
      if (next.length === 0) {
        memo.set(name, 0);
        return 0;
      }

      let maxDepth = 0;
      for (const successor of next) {
        const successorDepth = depth(successor);
        if (successorDepth > maxDepth) {
          maxDepth = successorDepth;
        }
      }

      const result = 1 + maxDepth;
      memo.set(name, result);
      return result;
    };

    return depth(taskName);
  }

  private requireTaskName(task: Task): string {
    if (!task.name) {
      throw new Error(`Task has no valid name: ${task.fullName}`);
    }
    return task.name;
  }
}
