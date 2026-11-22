import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query, type Query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  CodeReviewOrchestrator,
  SUBAGENTS,
  addLineNumbersToFileContents,
  calculateSummary
} from '../src/orchestrator.js';
import { ReviewReportJSONSchema, ReviewReportSchema } from '../src/types/index.js';
import { ErrorCodes, ReviewError } from '../src/utils/error-handler.js';
import { DEFAULT_RATE_LIMITS } from '../src/utils/rate-limiter.js';
import { createCodeQualityResult, createReviewReport, createTestCoverageResult } from './fixtures.js';

/**
 * Test suite for CodeReviewOrchestrator functionality
 *
 * SDK query methods are mocked to enable unit testing without requiring API credentials,
 * MCP server connections, or external network calls. Real SDK integration testing is
 * provided at the end of the suite.
 */

vi.mock('@anthropic-ai/claude-agent-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@anthropic-ai/claude-agent-sdk')>()),
  query: vi.fn()
}));

vi.mock('../src/utils/logger.js', () => {
  const noop = vi.fn();
  return {
    logger: { info: noop, warn: noop, error: noop, debug: noop },
    logReviewStart: noop,
    logReviewComplete: noop,
    logReviewError: noop
  };
});

const mockQuery = vi.mocked(query);
const SUBAGENT_NAMES = ['code-quality-analyzer', 'test-coverage-analyzer', 'refactoring-suggester'];

function createInitMessage(githubStatus = 'connected'): SDKMessage {
  return {
    type: 'system',
    subtype: 'init',
    apiKeySource: 'user',
    claude_code_version: 'test',
    cwd: '/tmp/project',
    tools: [],
    mcp_servers: [{ name: 'github', status: githubStatus }, { name: 'eslint', status: 'connected' }],
    model: 'claude-test-model',
    permissionMode: 'dontAsk',
    slash_commands: [],
    output_style: 'default',
    skills: ['javascript-best-practices', 'security-analysis'],
    plugins: [],
    agents: SUBAGENT_NAMES,
    uuid: '00000000-0000-0000-0000-000000000001',
    session_id: 'test-session'
  } as unknown as SDKMessage;
}

function createToolUseMessage(name: string, input: Record<string, unknown>, parentToolUseId: string | null = null): SDKMessage {
  return {
    type: 'assistant',
    parent_tool_use_id: parentToolUseId,
    message: { content: [{ type: 'tool_use', id: `tool-${name}`, name, input }] },
    uuid: '00000000-0000-0000-0000-000000000002',
    session_id: 'test-session'
  } as unknown as SDKMessage;
}

function createResultMessage(overrides: Record<string, unknown>): SDKMessage {
  return {
    type: 'result',
    subtype: 'success',
    duration_ms: 1000,
    duration_api_ms: 900,
    is_error: false,
    num_turns: 6,
    result: 'Review complete',
    total_cost_usd: 0.42,
    usage: { input_tokens: 1200, output_tokens: 800 },
    modelUsage: {},
    permission_denials: [],
    uuid: '00000000-0000-0000-0000-000000000003',
    session_id: 'test-session',
    ...overrides
  } as unknown as SDKMessage;
}

/** Configure next query() invocation to stream specified messages */
function setupMockQueryResponse(...messages: SDKMessage[]): void {
  mockQuery.mockImplementationOnce(() => (async function* () {
    yield* messages;
  })() as unknown as Query);
}

function getLastQueryInvocation() {
  const invocation = mockQuery.mock.calls.at(-1);
  if (!invocation) throw new Error('query() was not called');
  return invocation[0];
}

describe('CodeReviewOrchestrator', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_MODEL', 'claude-test-model');
    vi.stubEnv('PROJECT_ROOT', '/tmp/project');
    mockQuery.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('Configuration', () => {
    it('should construct orchestrator with default configuration values', () => {
      const orchestratorConfig = new CodeReviewOrchestrator().getConfig();

      expect(orchestratorConfig.model).toBe('claude-test-model');
      expect(orchestratorConfig.projectRoot).toBe('/tmp/project');
      expect(orchestratorConfig.maxTurns).toBeGreaterThan(0);
      expect(orchestratorConfig.timeoutMs).toBeGreaterThan(0);
      expect(orchestratorConfig.maxRetries).toBeGreaterThanOrEqual(1);
      expect(orchestratorConfig.rateLimits).toEqual(DEFAULT_RATE_LIMITS);
    });

    it('should allow custom rate limiting parameters', () => {
      const customLimits = { maxRequestsPerMinute: 10, maxTokensPerMinute: 20_000, maxConcurrent: 2 };
      const reviewOrchestrator = new CodeReviewOrchestrator({ rateLimits: customLimits });

      expect(reviewOrchestrator.getConfig().rateLimits).toEqual(customLimits);
      expect(reviewOrchestrator.getRateLimitStatus()).toMatchObject({ availableRequests: 10, availableTokens: 20_000 });
    });

    it('should validate presence of required environment variables', () => {
      vi.stubEnv('ANTHROPIC_MODEL', '');
      expect(() => new CodeReviewOrchestrator()).toThrow(/ANTHROPIC_MODEL/);

      vi.stubEnv('ANTHROPIC_MODEL', 'claude-test-model');
      vi.stubEnv('PROJECT_ROOT', '');
      expect(() => new CodeReviewOrchestrator()).toThrow(/PROJECT_ROOT/);
    });
  });

  describe('reviewPullRequest', () => {
    it('should retrieve pull request data via GitHub MCP server', async () => {
      setupMockQueryResponse(
        createInitMessage(),
        createToolUseMessage('mcp__github__get_pull_request', { owner: 'udacity', repo: 'cd14715-simple-todo-app', pull_number: 2 }),
        createToolUseMessage('mcp__github__get_pull_request_files', { owner: 'udacity', repo: 'cd14715-simple-todo-app', pull_number: 2 }),
        createResultMessage({ structured_output: createReviewReport() })
      );

      await new CodeReviewOrchestrator().reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2);

      const { prompt, options } = getLastQueryInvocation();
      expect(prompt).toContain('udacity/cd14715-simple-todo-app#2');
      expect(prompt).toContain('mcp__github__get_pull_request');
      expect(prompt).toContain('mcp__github__get_pull_request_files');
      expect(options?.mcpServers?.github).toMatchObject({
        type: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github']
      });
      expect(options?.mcpServers?.eslint).toMatchObject({ type: 'stdio', command: 'npx', args: ['-y', '@eslint/mcp@latest'] });
      expect(options?.allowedTools).toEqual(expect.arrayContaining([
        'mcp__github__get_pull_request',
        'mcp__github__get_pull_request_files',
        'mcp__github__get_file_contents',
        'mcp__eslint__lint-files'
      ]));
      expect(options?.disallowedTools).toEqual(expect.arrayContaining(['Bash', 'Write', 'mcp__github__merge_pull_request']));
      expect(options?.cwd).toBe('/tmp/project');
      expect(options?.settingSources).toEqual(['project']);
      expect(options?.model).toBe('claude-test-model');
    });

    it('should execute three analysis subagents concurrently', async () => {
      setupMockQueryResponse(
        createInitMessage(),
        createToolUseMessage('Task', { subagent_type: 'code-quality-analyzer', description: 'Analyze src/todo.ts', prompt: '...' }),
        createResultMessage({ structured_output: createReviewReport() })
      );

      await new CodeReviewOrchestrator().reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2);

      const { prompt, options } = getLastQueryInvocation();
      expect(Object.keys(options?.agents ?? {})).toEqual(SUBAGENT_NAMES);
      for (const agentConfig of Object.values(options?.agents ?? {})) {
        expect(agentConfig.model).toBe('inherit');
        expect(agentConfig.tools).toContain('Skill');
        expect(agentConfig.description.length).toBeGreaterThan(50);
        expect(agentConfig.prompt).toMatch(/Skill/);
      }
      expect(options?.allowedTools).toEqual(expect.arrayContaining(['Task', 'Skill']));
      for (const agentName of SUBAGENT_NAMES) {
        expect(prompt).toContain(`Use the ${agentName} agent`);
      }
      expect(prompt).toContain('SINGLE message so they run in parallel');
    });

    it('should compile subagent outputs into unified ReviewReport', async () => {
      const secondFile = 'src/clean.ts';
      const mockReport = createReviewReport();
      mockReport.fileReviews.push({
        file: secondFile,
        codeQuality: { ...createCodeQualityResult(secondFile), issues: [], overallScore: 96 },
        testCoverage: { ...createTestCoverageResult(secondFile), untestedPaths: [] },
        refactorings: { file: secondFile, suggestions: [], summary: 'Already well structured.' }
      });
      // Model output may contain incorrect values; orchestrator recalculates
      mockReport.pullRequest = { owner: 'someone', repo: 'else', number: 0 };
      mockReport.summary = { totalFiles: 9, overallScore: 1, criticalIssues: 0, highPriorityTests: 0, refactoringOpportunities: 0 };
      setupMockQueryResponse(createInitMessage(), createResultMessage({ structured_output: mockReport }));

      const finalReport = await new CodeReviewOrchestrator().reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2);

      expect(finalReport.pullRequest).toEqual({ owner: 'udacity', repo: 'cd14715-simple-todo-app', number: 2 });
      expect(finalReport.fileReviews.map((review) => review.file)).toEqual(['src/todo.ts', secondFile]);
      expect(finalReport.summary).toEqual({
        totalFiles: 2,
        overallScore: 86, // mean of 75 and 96, rounded
        criticalIssues: 1,
        highPriorityTests: 1,
        refactoringOpportunities: 1
      });
      expect(finalReport.recommendations).toEqual(mockReport.recommendations);
      expect(finalReport.metadata.duration).toBeGreaterThanOrEqual(0);
      expect(Number.isNaN(Date.parse(finalReport.metadata.analyzedAt))).toBe(false);
      expect(finalReport.metadata.agentVersions).toMatchObject({
        orchestrator: '1.0.0',
        'code-quality-analyzer': '1.0.0',
        'test-coverage-analyzer': '1.0.0',
        'refactoring-suggester': '1.0.0',
        model: 'claude-test-model'
      });
      expect(() => ReviewReportSchema.parse(finalReport)).not.toThrow();
    });

    it('should validate output with Zod schema', async () => {
      setupMockQueryResponse(createInitMessage(), createResultMessage({ structured_output: { pullRequest: { owner: 'udacity' } } }));

      const orchestrator = new CodeReviewOrchestrator({ maxRetries: 1, retryDelayMs: 1 });
      const error = await orchestrator.reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ReviewError);
      expect(error).toMatchObject({
        code: ErrorCodes.RETRY_EXHAUSTED,
        metadata: { lastErrorCode: ErrorCodes.STRUCTURED_OUTPUT_FAILED }
      });
      expect((error as ReviewError).message).toContain('ReviewReport schema');
    });

    it('should request structured output with the ReviewReport JSON schema', async () => {
      setupMockQueryResponse(createInitMessage(), createResultMessage({ structured_output: createReviewReport() }));

      await new CodeReviewOrchestrator().reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2);

      expect(getLastQueryInvocation().options?.outputFormat).toEqual({ type: 'json_schema', schema: ReviewReportJSONSchema });
    });

    it('should retry a failed attempt and then succeed', async () => {
      mockQuery.mockImplementationOnce(() => {
        throw new Error('Claude Code process exited with code 1');
      });
      setupMockQueryResponse(createInitMessage(), createResultMessage({ structured_output: createReviewReport() }));

      const report = await new CodeReviewOrchestrator({ maxRetries: 2, retryDelayMs: 1 })
        .reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2);

      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(report.fileReviews).toHaveLength(1);
    });

    it('should fail with a clear error when the orchestrator agent fails', async () => {
      setupMockQueryResponse(createInitMessage(), createResultMessage({ subtype: 'error_max_turns', errors: ['Reached maximum number of turns'] }));

      const error = await new CodeReviewOrchestrator({ maxRetries: 1, retryDelayMs: 1 })
        .reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2)
        .catch((e: unknown) => e);

      expect(error).toMatchObject({ code: ErrorCodes.RETRY_EXHAUSTED, metadata: { lastErrorCode: ErrorCodes.AGENT_FAILED } });
      expect((error as ReviewError).message).toContain('error_max_turns');
    });

    it('should stop early when the GitHub MCP server fails to start', async () => {
      setupMockQueryResponse(createInitMessage('failed'), createResultMessage({ structured_output: createReviewReport() }));

      const error = await new CodeReviewOrchestrator({ maxRetries: 1, retryDelayMs: 1 })
        .reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2)
        .catch((e: unknown) => e);

      expect(error).toMatchObject({ metadata: { lastErrorCode: ErrorCodes.GITHUB_API_ERROR } });
    });

    it('should release the rate limiter slot with the actual token usage', async () => {
      setupMockQueryResponse(createInitMessage(), createResultMessage({ structured_output: createReviewReport() }));
      const orchestrator = new CodeReviewOrchestrator();

      await orchestrator.reviewPullRequest('udacity', 'cd14715-simple-todo-app', 2);

      expect(orchestrator.getRateLimitStatus()).toMatchObject({
        activeRequests: 0,
        requestsInWindow: 1,
        tokensInWindow: 2000
      });
    });
  });

  describe('Helpers', () => {
    it('calculateSummary handles a review without files', () => {
      expect(calculateSummary([])).toEqual({
        totalFiles: 0,
        overallScore: 100,
        criticalIssues: 0,
        highPriorityTests: 0,
        refactoringOpportunities: 0
      });
    });

    it('registers every subagent under the name used in the orchestrator prompt', () => {
      expect(Object.keys(SUBAGENTS)).toEqual(SUBAGENT_NAMES);
    });

    it('renders GitHub file contents with line numbers', async () => {
      const content = 'export const a = 1;\nexport const b = 2;\n';
      const output = await addLineNumbersToFileContents(
        {
          hook_event_name: 'PostToolUse',
          tool_name: 'mcp__github__get_file_contents',
          tool_input: { owner: 'udacity', repo: 'todo', path: 'src/a.ts', branch: 'abc123' },
          tool_response: [{ type: 'text', text: JSON.stringify({ type: 'file', path: 'src/a.ts', content }) }],
          tool_use_id: 'tool-1',
          session_id: 'test-session',
          transcript_path: '',
          cwd: '/tmp/project'
        },
        'tool-1',
        { signal: new AbortController().signal }
      );

      expect(output).toEqual({
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          updatedMCPToolOutput: [{
            type: 'text',
            text: 'File: src/a.ts @ abc123 (2 lines, 1-based line numbers)\n     1\texport const a = 1;\n     2\texport const b = 2;'
          }]
        }
      });
    });

    it('leaves directory listings unchanged', async () => {
      const output = await addLineNumbersToFileContents(
        {
          hook_event_name: 'PostToolUse',
          tool_name: 'mcp__github__get_file_contents',
          tool_input: { owner: 'udacity', repo: 'todo', path: 'src' },
          tool_response: [{ type: 'text', text: JSON.stringify([{ type: 'file', path: 'src/a.ts' }]) }],
          tool_use_id: 'tool-2',
          session_id: 'test-session',
          transcript_path: '',
          cwd: '/tmp/project'
        },
        'tool-2',
        { signal: new AbortController().signal }
      );

      expect(output).toEqual({});
    });
  });

  describe('Integration', () => {
    // Uses the real SDK, GitHub and Anthropic APIs. Run manually with valid credentials in .env:
    //   RUN_INTEGRATION_TESTS=true npm test -- orchestrator.test.ts
    // Equivalent CLI check: npm run dev -- octocat Hello-World 1
    it.runIf(process.env.RUN_INTEGRATION_TESTS === 'true')('should review a real small PR', async () => {
      const actual = await vi.importActual<typeof import('@anthropic-ai/claude-agent-sdk')>('@anthropic-ai/claude-agent-sdk');
      mockQuery.mockImplementation(actual.query);
      vi.unstubAllEnvs();
      await import('../src/config/env.js');

      const report = await new CodeReviewOrchestrator().reviewPullRequest('octocat', 'Hello-World', 1);

      expect(ReviewReportSchema.safeParse(report).success).toBe(true);
      expect(report.pullRequest).toEqual({ owner: 'octocat', repo: 'Hello-World', number: 1 });
      expect(report.fileReviews.length).toBeGreaterThan(0);
    }, 20 * 60 * 1000);
  });
});