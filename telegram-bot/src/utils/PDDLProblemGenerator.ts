import { ProblemInfo } from "./TrelloTasks";
import * as fs from "fs";
import * as path from "path";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

export class PDDLProblemGenerator {
    public static generatePDDLProblem(problem: ProblemInfo): string {
        const tasks = problem.pendingTasks.map(task => task.name).join(' ');
        const students = problem.members.map(member => member.trelloUsername).join(' ');
        const non_started_tasks = problem.pendingTasks
            .filter(task => !task.dueComplete)
            .map(task => `(not-started ${task.name})`)
            .join('\n');
        const taskCosts = problem.pendingTasks.map(task => `(= (task-cost ${task.name}) ${task.estimate})`).join('\n'); 
        const studentCapacity = problem.members.map(member => `(= (student-capacity ${member.trelloUsername}) ${member.capacity})`).join('\n'); 
        const studentPointsSpent = problem.members.map(member => `(= (student-points-spent ${member.trelloUsername}) 0)`).join('\n');
        const predecessors = problem.pendingTasks
            .filter(task => task.predecessors.length > 0)
            .map(task => task.predecessors.map(pred => `(depends-on ${task.name} ${pred})`).join('\n'))
            .join('\n');
        const initiallyCompleted = problem.pendingTasks
            .filter(task => task.dueComplete)
            .map(task => `(completed ${task.name})`)
            .join('\n');
        const goalCompleted = problem.pendingTasks.map(task => `(completed ${task.name})`).join('\n');

        const templatePath = path.join(__dirname, 'problem_template.pddl_tmplt');
        let template = fs.readFileSync(templatePath, 'utf-8');
        template = template.replace('TASKS', tasks);
        template = template.replace('STUDENTS', students);
        template = template.replace('NON_STARTED_TASKS', non_started_tasks);
        template = template.replace('TASK_COSTS', taskCosts);
        template = template.replace('STUDENT_CAPACITY', studentCapacity);
        template = template.replace('STUDENT_POINTS_SPENT', studentPointsSpent);
        template = template.replace('PREDECESSORS', predecessors);
        template = template.replace('INITIALLY_COMPLETED', initiallyCompleted);
        template = template.replace('GOAL_COMPLETED', goalCompleted);

        return template;
    }

    public static async solvePDDLProblem(
        problemContent: string,
        domainFileName: string,
        problemFileName: string = 'pau-trello-problem.pddl',
        solutionFileName: string = 'plan.txt'
    ): Promise<string> {
        const dirPath = __dirname;
        const problemPath = path.join(dirPath, problemFileName);
        const domainPath = path.join(dirPath, domainFileName);
        const solutionPath = path.join(dirPath, solutionFileName);

        // Save the problem to file
        fs.writeFileSync(problemPath, problemContent, 'utf-8');

        // Execute the enhsp-20.jar
        const jarPath = path.join(dirPath, 'enhsp-20.jar');
        const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -sp "${solutionPath}" -h blind`;
        // const command = `java -Xmx4g -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -s WAStar -h hmrp -delta 1.0`; // -sp "${solutionPath}"`;
        // const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -s WAStar -wh 1.0 -h blind -d 1.0`; // -sp "${solutionPath}"`;

        await execAsync(command);

        return fs.readFileSync(solutionPath, 'utf-8');
    }

    public static async solvePDDLByFiles(
        problemFileName: string,
        domainFileName: string,
        resultFileName: string
    ): Promise<string> {
        const dirPath = __dirname;
        const problemPath = path.join(dirPath, problemFileName);
        const domainPath = path.join(dirPath, domainFileName);
        const resultPath = path.join(dirPath, resultFileName);

        // Execute the enhsp-20.jar
        const jarPath = path.join(dirPath, 'enhsp-20.jar');
        const command = `java -Xmx4g -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -sp "${resultPath}" -h blind`;
        // const command = `java -Xmx4g -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -s WAStar -h hmrp -delta 1.0 -sp "${resultPath}"`;
        // const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -s WAStar -wh 1.0 -h blind -d 1.0 -sp "${resultPath}"`;

        const { stdout, stderr } = await execAsync(command);

        if (stderr) {
            console.error('Error occurred while solving PDDL problem:', stderr);
        }

        return stdout;
    }

}

// Test function to run from command line
async function testPDDL() {
    // const res = await PDDLProblemGenerator.solvePDDLByFiles('full-problem.pddl', 'full-domain.pddl', "plan.txt");
    // Original
    // const res = await PDDLProblemGenerator.solvePDDLByFiles('pau-trello-problem.pddl', 'full-domain.pddl', "plan-test.txt");

    // const res = await PDDLProblemGenerator.solvePDDLByFiles('full-domain-global-capacity-no-process.pddl', 'full-problem-global-capacity-no-process.pddl', "plan-test.txt");
    // const res = await PDDLProblemGenerator.solvePDDLByFiles('full-domain-processes(v1).pddl', 'full-problem-processes.pddl', "plan-test.txt");
    const res = await PDDLProblemGenerator.solvePDDLByFiles('dom.pddl', 'dom-prob.pddl', "plan-test.txt");

    console.log(res);
}

// Run test if this file is executed directly
if (require.main === module) {
    testPDDL();
}