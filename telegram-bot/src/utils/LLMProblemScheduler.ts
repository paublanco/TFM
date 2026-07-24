import { env } from '../config/environment';
import { LLMSprintPlannerAgent, type LLMInput, type LLMOutput } from '../agents/SprintPlanningAgent';
import { ProblemSolution, SprintPlan, TaskAssignment } from "./ProblemSolverTypes";
import { ProblemInfo } from "./TrelloTasks";
import { llmProviderRegistry } from '../llm/ProviderRegistry';

export class LLMScheduler {
    problem: LLMInput;

    constructor(problem: ProblemInfo) {
        if (problem.maxPath === undefined) {
            throw new Error("maxPath is required for LLMProblemScheduler");
        }

        this.problem = {
            maxPath: problem.maxPath,
            firstSprintMaxPath: problem.firstSprintMaxPath,
            members: problem.members.map(m => ({
                id: m.trelloUsername,
                capacity: m.capacity,
                firstSprintCapacity: problem.firstSprintMemberCapacities ? problem.firstSprintMemberCapacities[m.trelloUsername] : undefined,
            })),
            tasks: problem.pendingTasks.map(t => ({
                name: t.name!,
                length: t.estimate - (t.completion ?? 0),
                predecessors: t.predecessors,
                assignedTo: t.assigned
            }))
        };

        console.log(JSON.stringify(this.problem, null, 2));
    }

    public async solve(): Promise<ProblemSolution> {
        const provider = llmProviderRegistry.resolveProvider('sprintPlanner');
        if (!provider) {
            throw new Error('No LLM provider is configured to use the LLM problem scheduler');
        }

        const agent = new LLMSprintPlannerAgent(
            { apiKey: env.GEMINI_API_KEY ?? '', model: env.GEMINI_MODEL },
            provider
        );

        const startTime = Date.now();
        const response: LLMOutput = await agent.solve(this.problem);
        const endTime = Date.now();
        const duration = endTime - startTime;
        console.log(`LLM solver execution time: ${duration}ms (${(duration / 1000).toFixed(3)}s)`);            

        if (response.error) {
            throw new Error(response.error);
        }

        const sprints: SprintPlan[] = (response.sprints ?? []).map((sprint) => {
            const assignments: TaskAssignment[] = sprint.tasks.map((task) => ({
                taskName: task.taskName,
                memberUsername: task.memberId,
                cost: this.getTaskLength(task.taskName),
                lockedToMember: false,
            }));

            const memberLoad = assignments.reduce<Record<string, number>>((load, assignment) => {
                load[assignment.memberUsername] = (load[assignment.memberUsername] ?? 0) + assignment.cost;
                return load;
            }, {});

            return {
                sprintNumber: sprint.sprintNumber,
                assignments,
                memberLoad,
                totalCost: assignments.reduce((sum, assignment) => sum + assignment.cost, 0),
            };
        });

        return {
            sprints,
            totalSprints: sprints.length,
            completedTaskNames: [],
        };
    }

    private getTaskLength(taskName: string): number {
        const task = this.problem.tasks.find(currentTask => currentTask.name === taskName);
        return task?.length ?? 0;
    }
}
 
