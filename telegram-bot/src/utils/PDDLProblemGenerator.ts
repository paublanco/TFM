import { ProblemInfo } from "./TrelloTasks";
import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";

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

    public static solvePDDLProblem(
        problemContent: string,
        domainFileName: string,
        problemFileName: string = 'pau-trello-problem.pddl'
    ): string {
        const dirPath = __dirname;
        const problemPath = path.join(dirPath, problemFileName);
        const domainPath = path.join(dirPath, domainFileName);

        // Save the problem to file
        fs.writeFileSync(problemPath, problemContent, 'utf-8');

        // Execute the enhsp-20.jar
        const jarPath = path.join(dirPath, 'enhsp-20.jar');
        const command = `java -jar "${jarPath}" enhsp -o "${domainPath}" -f "${problemPath}"`;

        const output = execSync(command, { encoding: 'utf-8' });

        return output;
    }
}