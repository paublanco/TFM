import { ProblemInfo } from "./TrelloTasks";
import * as fs from "fs";
import * as path from "path";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

export class PDDLProblemGenerator {
    public static generatePDDLProblem(problem: ProblemInfo): string {
        const tasks = problem.tasks.map(task => task.name).join(' ');
        const persons = problem.members.map(member => member.trelloUsername).join(' ');
        const freePersons = problem.members.map(member => `(free ${member.trelloUsername})`).join('\n');
        const predecessors = problem.tasks
            .filter(task => task.predecessors.length > 0)
            .map(task => task.predecessors.map(pred => `(is_predecessor ${task.name} ${pred})`).join('\n'))
            .join('\n');
        const initiallyCompleted = problem.tasks
            .filter(task => task.dueComplete)
            .map(task => `(completed ${task.name})`)
            .join('\n');
        const goal_completed = problem.tasks.map(task => `(completed ${task.name})`).join('\n');

        const templatePath = path.join(__dirname, 'problem_template.pddl_tmplt');
        let template = fs.readFileSync(templatePath, 'utf-8');
        template = template.replace('TASKS', tasks);
        template = template.replace('PERSONS', persons);
        template = template.replace('FREE_PERSONS', freePersons);
        template = template.replace('PREDECESSORS', predecessors);
        template = template.replace('INITIALLY_COMPLETED', initiallyCompleted);
        template = template.replace('GOAL_COMPLETED', goal_completed);

        return template;
    }

    public static async solvePDDLProblem(
        problemContent: string,
        domainFileName: string,
        problemFileName: string = 'pau-trello-problem.pddl'
    ): Promise<string> {
        const dirPath = __dirname;
        const problemPath = path.join(dirPath, problemFileName);
        const domainPath = path.join(dirPath, domainFileName);

        // Save the problem to file
        fs.writeFileSync(problemPath, problemContent, 'utf-8');

        // Execute the enhsp-20.jar
        const jarPath = path.join(dirPath, 'enhsp-20.jar');
        const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}"`;

        const { stdout } = await execAsync(command);

        return stdout;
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
        // const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -s WAStar -h hmrp -delta 1.0`;
        const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}" -s WAStar -wh 1.0 -h blind -d 1.0 -sp "${resultPath}"`;

        const { stdout } = await execAsync(command);

        return stdout;
    }

}

// Test function to run from command line
async function testPDDL() {
    // const res = await PDDLProblemGenerator.solvePDDLByFiles('problem12.pddl', 'domain_12.pddl');
    // const res = await PDDLProblemGenerator.solvePDDLByFiles('durative-problem.pddl', 'durative-domain.pddl');
    const res = await PDDLProblemGenerator.solvePDDLByFiles('full-problem.pddl', 'full-domain.pddl', "plan.txt");
    console.log(res);
}

// Run test if this file is executed directly
if (require.main === module) {
    testPDDL();
}