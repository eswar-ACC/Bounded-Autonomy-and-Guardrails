import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { REFACTORING_SUGGESTER_PROMPT } from '../prompts/index.js';

/**
 * Refactoring Suggester subagent
 * Proposes structural improvements (design patterns, modernization, extract method/class, dead code removal).
 * Returns a RefactoringSuggestion JSON object.
 */
export const refactoringSuggester: AgentDefinition = {
  description:
'Code restructuring and design improvement specialist. Use this agent to review ONE modified source file in a pull request for ' +
'ways to introduce suitable design patterns, leverage modern language capabilities, improve function/class organization, ' +
'clarify ambiguous naming and eliminate unnecessary or duplicated code. Generates a RefactoringSuggestion JSON object containing ' +
'practical before/after code examples and corresponding impact assessments.',
  // Skill loads typescript-patterns / javascript-best-practices as the modernization catalogue
  tools: ['Read', 'Grep', 'Glob', 'Skill', 'mcp__github__get_file_contents'],
  prompt: REFACTORING_SUGGESTER_PROMPT,
  model: 'inherit'
};