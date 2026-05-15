import { Task } from './TrelloTasks';

export function getTaskRemainingWork(task: Pick<Task, 'estimate' | 'completion'>): number {
  return Math.max(0, task.estimate - task.completion);
}
