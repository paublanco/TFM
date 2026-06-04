import { ProblemInfo, Task } from './TrelloTasks';
import { GreedyProblemScheduler } from './GreedyProblemScheduler';
import { ProblemSolution, SchedulerOptions, SprintPlan, TaskAssignment } from './ProblemSolverTypes';
import { LLMProblemScheduler } from './LLMProblemScheduler';

export interface Sprint {
    sprintNumber: number;
    tasks: Task[];
    assignments: TaskAssignment[];
    memberLoad: Record<string, number>;
    totalCost: number;
}

export interface SolverSolution {
    sprints: Sprint[];
    totalSprints: number;
}

export class ProblemSolver {
    public static async solveProblem(problem: ProblemInfo, solver: 'greedy' | 'llm' = 'greedy', options?: Partial<SchedulerOptions>): Promise<SolverSolution> {
        if (solver === 'greedy') {
            const scheduler = new GreedyProblemScheduler(problem, options);

            const startTime = Date.now();
            const solution = scheduler.solve();
            const endTime = Date.now();
            const duration = endTime - startTime;
            console.log(`Eager solver execution time: ${duration}ms (${(duration / 1000).toFixed(3)}s)`);            

            return this.toLegacySolution(problem, solution);
        }
        
        const scheduler = new LLMProblemScheduler(problem);
        const solution = await scheduler.solve();
        return this.toLegacySolution(problem, solution);
    }

    public static solveProblemDetailed(
        problem: ProblemInfo,
        options?: Partial<SchedulerOptions>
    ): ProblemSolution {
        const scheduler = new GreedyProblemScheduler(problem, options);
        return scheduler.solve();
    }

    private static toLegacySolution(problem: ProblemInfo, solution: ProblemSolution): SolverSolution {
        const taskByName = new Map(problem.pendingTasks.map((task) => [task.name, task]));

        const sprints: Sprint[] = solution.sprints.map((sprintPlan: SprintPlan) => {
            const tasks = sprintPlan.assignments
                .map((assignment) => taskByName.get(assignment.taskName))
                .filter((task): task is Task => task !== undefined);

            return {
                sprintNumber: sprintPlan.sprintNumber,
                tasks,
                assignments: sprintPlan.assignments,
                memberLoad: sprintPlan.memberLoad,
                totalCost: sprintPlan.totalCost,
            };
        });

        return {
            sprints,
            totalSprints: solution.totalSprints,
        };
    }
}