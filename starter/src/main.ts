// Environment configuration must be loaded first to ensure process.env is populated
import './config/env.js';

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CodeReviewOrchestrator } from './orchestrator.js';
import type { ReviewReport } from './types/report-types.js';
import { ErrorCodes, formatError, isReviewError } from './utils/error-handler.js';
import { ReportGenerator } from './utils/report-generator.js';

/**
 * CLI Entry Point - Multi-Agent Code Review Orchestration System
 *
 * Command structure: npm run dev <owner> <repo> <pr-number>
 * Test with public repository: npm run dev -- octocat Hello-World 1
 */

const CLI_USAGE_GUIDE = `Usage:   npm run dev -- <owner> <repo> <pr-number>
Example: npm run dev -- udacity cd14715-simple-todo-app 1`;

// Repository naming validation patterns (GitHub conventions)
const REPOSITORY_OWNER_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPOSITORY_NAME_REGEX = /^[A-Za-z0-9._-]{1,100}$/;

type AuthMethod = 'anthropic' | 'bedrock';

interface CliArguments {
  owner: string;
  repo: string;
  prNumber: number;
}

/**
 * Terminates the process with an error message
 */
function terminateWithError(errorMessage: string): never {
  console.error(`\n[ERROR] ${errorMessage}\n`);
  process.exit(1);
}

/**
 * Extracts and validates command-line arguments for PR review
 */
function extractCliArguments(commandArgs: string[]): CliArguments {
  const [ownerArg, repoArg, pullRequestId] = commandArgs;

  // Validate presence of required arguments
  if (!ownerArg || !repoArg || !pullRequestId) {
    terminateWithError(`Required arguments missing: owner, repo, and PR number must be provided.\n\n${CLI_USAGE_GUIDE}`);
  }

  // Validate owner format
  if (!REPOSITORY_OWNER_REGEX.test(ownerArg)) {
    terminateWithError(`Owner name "${ownerArg}" is invalid. Only alphanumeric characters and hyphens are allowed.\n\n${CLI_USAGE_GUIDE}`);
  }

  // Validate repository name format
  if (!REPOSITORY_NAME_REGEX.test(repoArg) || repoArg === '.' || repoArg === '..') {
    terminateWithError(`Repository name "${repoArg}" is invalid. Use alphanumeric characters, dots, hyphens, and underscores.\n\n${CLI_USAGE_GUIDE}`);
  }

  // Validate PR number format
  const prNumberValue = Number(pullRequestId);
  if (!/^\d+$/.test(pullRequestId) || !Number.isSafeInteger(prNumberValue) || prNumberValue < 1) {
    terminateWithError(`PR number "${pullRequestId}" is invalid. Must be a positive whole number.\n\n${CLI_USAGE_GUIDE}`);
  }

  return { owner: ownerArg, repo: repoArg, prNumber: prNumberValue };
}

/**
 * Determines and validates the authentication method (Anthropic API or AWS Bedrock)
 */
function determineAuthenticationMethod(): AuthMethod {
  const anthropicKeyExists = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const awsCredentialsExist = Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);

  // Prioritize AWS Bedrock if credentials are available
  if (awsCredentialsExist && (!anthropicKeyExists || process.env.CLAUDE_CODE_USE_BEDROCK === '1')) {
    if (!process.env.AWS_REGION) {
      terminateWithError('AWS_REGION must be specified when using AWS Bedrock (example: AWS_REGION=us-east-1).');
    }
    // Configure runtime to use Bedrock
    process.env.CLAUDE_CODE_USE_BEDROCK = '1';
    console.log('[AUTH] Connected via AWS Bedrock');
    return 'bedrock';
  }

  // Use Anthropic API if key is available
  if (anthropicKeyExists) {
    console.log('[AUTH] Connected via Anthropic API');
    return 'anthropic';
  }

  // No valid authentication found
  terminateWithError(`Authentication credentials not found. Configure ONE of these options in your .env file:

  Option A - Anthropic API:
    ANTHROPIC_API_KEY=sk-ant-your-key-here

  Option B - AWS Bedrock:
    AWS_ACCESS_KEY_ID=your-access-key-id
    AWS_SECRET_ACCESS_KEY=your-secret-access-key
    AWS_REGION=us-east-1`);
}

/**
 * Validates the AI model identifier matches the authentication method
 */
function verifyModelConfiguration(authMethod: AuthMethod): string {
  const modelIdentifier = process.env.ANTHROPIC_MODEL?.trim();
  const expectedFormats = `  - Anthropic API: ANTHROPIC_MODEL=claude-sonnet-4-5-20250929
  - AWS Bedrock:   ANTHROPIC_MODEL=us.anthropic.claude-sonnet-4-5-20250929-v1:0`;

  if (!modelIdentifier) {
    terminateWithError(`ANTHROPIC_MODEL must be set in your .env file. Expected formats:\n${expectedFormats}`);
  }

  const appearsToBeBedrockModel = modelIdentifier.includes('anthropic.');
  if ((authMethod === 'bedrock') !== appearsToBeBedrockModel) {
    console.warn(`[WARNING] Model ID "${modelIdentifier}" may not match ${authMethod === 'bedrock' ? 'Bedrock' : 'Anthropic API'} format.\nExpected:\n${expectedFormats}`);
  }
  return modelIdentifier;
}

/**
 * Verifies the project root directory contains required Claude configuration
 */
function verifyProjectStructure(): string {
  const projectRootPath = process.env.PROJECT_ROOT?.trim();

  if (!projectRootPath) {
    terminateWithError(`PROJECT_ROOT environment variable is required. Set it to the project/starter absolute path, example:\n  PROJECT_ROOT=${process.cwd()}`);
  }

  const claudeSkillsPath = path.join(projectRootPath, '.claude', 'skills');
  if (!existsSync(claudeSkillsPath)) {
    terminateWithError(`PROJECT_ROOT "${projectRootPath}" is missing .claude/skills directory. Ensure it points to project/starter, example:\n  PROJECT_ROOT=${process.cwd()}`);
  }

  return projectRootPath;
}

/**
 * Persists review report in multiple formats (JSON, Markdown, HTML)
 */
async function persistReviewReports(reviewData: ReviewReport, fileBaseName: string): Promise<string[]> {
  const reportGenerator = new ReportGenerator();
  const outputDirectory = path.resolve('reports');

  // Ensure output directory exists
  await mkdir(outputDirectory, { recursive: true });

  // Prepare all report formats
  const reportFormats: Array<[fileName: string, content: string]> = [
    [`${fileBaseName}.json`, reportGenerator.generateJSONReport(reviewData)],
    [`${fileBaseName}.md`, reportGenerator.generateMarkdownReport(reviewData)],
    [`${fileBaseName}.html`, reportGenerator.generateHTMLReport(reviewData)]
  ];

  // Write all reports concurrently
  const writtenFilePaths = await Promise.all(
    reportFormats.map(async ([filename, reportContent]) => {
      const fullPath = path.join(outputDirectory, filename);
      await writeFile(fullPath, reportContent, 'utf8');
      return fullPath;
    })
  );

  return writtenFilePaths;
}

/**
 * Provides contextual troubleshooting guidance based on error type
 */
function generateTroubleshootingGuidance(error: unknown): string {
  const errorMessage = formatError(error);

  // Check for various error patterns and provide specific guidance
  if (/credit balance/i.test(errorMessage)) {
    return 'Insufficient API credits. Add more credits in the Anthropic Console or switch to a different API key.';
  }
  if (/authenticat|api key|401/i.test(errorMessage)) {
    return 'Authentication failed. Verify your ANTHROPIC_API_KEY or AWS credentials and ANTHROPIC_BASE_URL configuration.';
  }
  if (/rate.?limit|429|403/i.test(errorMessage)) {
    return 'Rate limit exceeded (GitHub or Anthropic API). Wait briefly before retrying. Configure GITHUB_TOKEN to increase GitHub rate limits.';
  }
  if (/not found|404/i.test(errorMessage)) {
    return 'Resource not found. Verify the repository and PR exist and are accessible with your GITHUB_TOKEN credentials.';
  }
  if (isReviewError(error) && error.metadata?.lastErrorCode === ErrorCodes.AGENT_TIMEOUT) {
    return 'Review operation timed out. Retry the request. Large PRs require extended processing time.';
  }

  // Generic troubleshooting
  return 'Enable detailed logging with LOG_LEVEL=debug and check logs/combined.log for more information.';
}

/**
 * Primary orchestration function - coordinates the entire review workflow
 */
async function main(): Promise<void> {
  // Extract and validate command-line inputs
  const { owner, repo, prNumber } = extractCliArguments(process.argv.slice(2));

  // Verify authentication and configuration
  const authenticationMethod = determineAuthenticationMethod();
  const modelIdentifier = verifyModelConfiguration(authenticationMethod);
  const projectRootDirectory = verifyProjectStructure();

  // Clear empty ANTHROPIC_BASE_URL to use default endpoint
  if (process.env.ANTHROPIC_BASE_URL === '') delete process.env.ANTHROPIC_BASE_URL;

  // Warn if GitHub token is not configured
  if (!process.env.GITHUB_TOKEN) {
    console.warn('[WARNING] GITHUB_TOKEN not configured. Using unauthenticated access (public repositories only, 60 requests/hour limit).');
  }

  console.log(`\n[INITIATING REVIEW] Target: ${owner}/${repo}#${prNumber} | Model: ${modelIdentifier}`);
  console.log('[INFO] Review process may take several minutes depending on PR size...\n');

  try {
    // Initialize orchestrator and execute review
    const reviewOrchestrator = new CodeReviewOrchestrator({
      model: modelIdentifier,
      projectRoot: projectRootDirectory
    });

    const reviewReport = await reviewOrchestrator.reviewPullRequest(owner, repo, prNumber);
    const savedReportPaths = await persistReviewReports(reviewReport, `${owner}_${repo}_${prNumber}`);

    // Display summary results
    const { summary } = reviewReport;
    console.log(`\n[SUCCESS] Review completed for ${owner}/${repo}#${prNumber}`);
    console.log(`[METRICS] Quality Score: ${summary.overallScore}/100 | Files Analyzed: ${summary.totalFiles} | Critical Issues: ${summary.criticalIssues} | Test Gaps: ${summary.highPriorityTests} | Refactoring Opportunities: ${summary.refactoringOpportunities}`);

    // List generated report files
    console.log('\n[OUTPUT] Generated reports:');
    for (const reportPath of savedReportPaths) {
      console.log(`  > ${path.relative(process.cwd(), reportPath)}`);
    }
  } catch (error) {
    // Handle and report errors
    console.error(`\n[FAILURE] Review process failed: ${formatError(error)}`);
    console.error(`[GUIDANCE] ${generateTroubleshootingGuidance(error)}\n`);
    process.exitCode = 1;
  }
}

// Execute main function with top-level error handling
main().catch((error: unknown) => {
  console.error(`\n[CRITICAL] Unhandled exception occurred: ${formatError(error)}\n`);
  process.exitCode = 1;
});