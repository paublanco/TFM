import { logger } from '../config/logger';

export interface PlanningResult {
  success: boolean;
  plan?: string[];
  rawOutput?: string;
  error?: string;
  plannerOutput?: string;
}

/**
 * Class to invoke planning.domains solver API
 */
export class PDDLPlanner {
//   private static readonly SOLVER_API_URL = 'http://solver.planning.domains/solve';
  private static readonly SOLVER_API_URL = 'https://solver.planning.domains:5001/package/enhsp/solve'
  /**
   * Solve a PDDL problem using planning.domains API
   * 
   * @param domain - PDDL domain as string
   * @param problem - PDDL problem as string
   * @param planner - Planner name (e.g., 'enhsp', 'lama-first', 'fast-downward')
   * @returns Planning result with plan or error
   */
  static async solve(
    domain: string,
    problem: string,
    planner: string = 'enhsp'
  ): Promise<PlanningResult> {
    try {
      logger.info('Invoking planning.domains solver', { planner });

      const requestBody = {
        domain,
        problem,
        planner
      };

      const response = await fetch(this.SOLVER_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger.error('Planning.domains API error', { 
          status: response.status, 
          error: errorText 
        });
        return {
          success: false,
          error: `API request failed with status ${response.status}: ${errorText}`
        };
      }

        const result = await response.json();
        console.log("Result", result);
        return {
            success: false,
            rawOutput: JSON.stringify(result)
        };
      
    //   // Parse the result based on planning.domains response format
    //   if (result.status === 'ok' && result.result) {
    //     const plannerOutput = result.result.output || '';
    //     const plan = this.extractPlan(plannerOutput);
        
    //     logger.info('Planning completed successfully', { 
    //       planSteps: plan.length 
    //     });

    //     return {
    //       success: true,
    //       plan,
    //       rawOutput: plannerOutput,
    //       plannerOutput
    //     };
    //   } else if (result.status === 'error') {
    //     logger.error('Planner returned error', { error: result.result });
    //     return {
    //       success: false,
    //       error: result.result?.error || 'Unknown planner error',
    //       rawOutput: result.result?.output
    //     };
    //   } else {
    //     logger.warn('Unexpected planner response', { result });
    //     return {
    //       success: false,
    //       error: 'Unexpected response format from planner',
    //       rawOutput: JSON.stringify(result)
    //     };
    //   }

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Failed to invoke planning.domains', { error: errorMessage });
      
      return {
        success: false,
        error: `Failed to invoke planner: ${errorMessage}`
      };
    }
  }

  /**
   * Extract plan actions from planner output
   * Supports common PDDL planner output formats
   */
  protected static extractPlan(output: string): string[] {
    const plan: string[] = [];
    const lines = output.split('\n');
    
    for (const line of lines) {
      const trimmed = line.trim();
      
      // Match numbered steps like "0: (action param1 param2)"
      const numberedMatch = trimmed.match(/^\d+:\s*\((.+?)\)$/);
      if (numberedMatch) {
        plan.push(numberedMatch[1].trim());
        continue;
      }
      
      // Match lines starting with parentheses "(action param1 param2)"
      const parenMatch = trimmed.match(/^\((.+?)\)$/);
      if (parenMatch && !trimmed.toLowerCase().includes('cost') && 
          !trimmed.toLowerCase().includes('plan')) {
        plan.push(parenMatch[1].trim());
        continue;
      }
      
      // Match semicolon prefixed actions "; (action param1 param2)"
      const semicolonMatch = trimmed.match(/^;\s*\((.+?)\)$/);
      if (semicolonMatch) {
        plan.push(semicolonMatch[1].trim());
      }
    }
    
    return plan;
  }

  /**
   * Test method to demonstrate usage
   */
  static async test(): Promise<void> {
    const domain = `(define (domain simple)
  (:requirements :strips)
  (:predicates (at ?x) (goal-reached))
  
  (:action move
    :parameters (?from ?to)
    :precondition (at ?from)
    :effect (and (not (at ?from)) (at ?to)))
    
  (:action reach-goal
    :parameters ()
    :precondition (at b)
    :effect (goal-reached))
)`;

    const problem = `(define (problem simple-problem)
  (:domain simple)
  (:objects a b)
  (:init (at a))
  (:goal (goal-reached))
)`;

    console.log('Testing PDDL Planner with planning.domains...\n');
    console.log('Domain:', domain);
    console.log('\nProblem:', problem);
    console.log('\nInvoking planner: enhsp\n');

    const result = await PDDLPlanner.solve(domain, problem, 'enhsp');
    
    if (result.success) {
      console.log('✓ Planning succeeded!');
      console.log(`\nPlan (${result.plan?.length} steps):`);
      result.plan?.forEach((action, idx) => {
        console.log(`  ${idx + 1}. ${action}`);
      });
    } else {
      console.log('✗ Planning failed:');
      console.log(result.error);
      if (result.rawOutput) {
        console.log('\nRaw output:', result.rawOutput);
      }
    }
  }
}

// Run test if this file is executed directly
if (require.main === module) {
  PDDLPlanner.test();
}
