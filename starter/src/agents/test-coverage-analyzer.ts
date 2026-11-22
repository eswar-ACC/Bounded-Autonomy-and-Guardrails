import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { TEST_COVERAGE_ANALYZER_PROMPT } from '../prompts/index.js';

/**
 * Test Coverage Analyzer subagent
 * Compares a PR source file with the repository's existing tests to find untested paths.
 * Returns a TestCoverageResult JSON object.
 */
export const testCoverageAnalyzer: AgentDefinition = {
  description:
    'Testing and coverage analysis specialist. Use this agent to examine ONE modified source file in a pull request by locating ' +
    'related test files, detecting functions/methods/branches and edge cases that lack sufficient test coverage, highlighting ' +
    'high-priority untested scenarios, recommending targeted test cases with effective assertions and estimating overall coverage. ' +
    'Produces a TestCoverageResult JSON object.',
  // GitHub MCP lists directories and loads source + test files; Skill loads testing-best-practices
  tools: ['Read', 'Grep', 'Glob', 'Skill', 'mcp__github__get_file_contents'],
  prompt: TEST_COVERAGE_ANALYZER_PROMPT,
  model: 'inherit'
};
