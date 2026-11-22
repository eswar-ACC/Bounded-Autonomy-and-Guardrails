import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { CODE_QUALITY_ANALYZER_PROMPT } from '../prompts/index.js';

/**
 * Code Quality Analyzer subagent
 * Reviews a single PR file for security, performance and best-practice issues.
 * Returns a CodeQualityResult JSON object.
 */
export const codeQualityAnalyzer: AgentDefinition = {
  description:
    'Software quality and security analysis specialist. Use this agent to inspect ONE modified source file in a pull request for ' +
    'potential security threats (OWASP Top 10, injection attacks, data leaks), performance bottlenecks, possible defects and ' +
    'coding standard/maintainability concerns. Produces a CodeQualityResult JSON object containing line-specific findings, ' +
    'severity classifications and an overall quality score ranging from 0-100.',
  // Read/Grep/Glob for local code, Skill for javascript-best-practices / typescript-patterns / security-analysis,
  // GitHub MCP to load the PR version of the file
  tools: ['Read', 'Grep', 'Glob', 'Skill', 'mcp__github__get_file_contents'],
  prompt: CODE_QUALITY_ANALYZER_PROMPT,
  model: 'inherit'
};