import type {
  CodeQualityResult,
  RefactoringSuggestion,
  ReviewReport,
  TestCoverageResult
} from '../src/types/index.js';

/** Mock fixture data for test execution and validation */

export function createCodeQualityResult(file = 'src/todo.ts'): CodeQualityResult {
  return {
    file,
    issues: [
      {
        line: 121,
        severity: 'critical',
        category: 'security',
        description: 'Potential SQL injection vulnerability: User input directly concatenated in database query within searchTodos() method',
        suggestion: "db.query('SELECT * FROM todos WHERE title LIKE $1 OR description LIKE $1', [`%${keyword}%`])"
      }
    ],
    overallScore: 75,
    summary: 'Detected security vulnerability in search query implementation.'
  };
}

export function createTestCoverageResult(file = 'src/todo.ts'): TestCoverageResult {
  return {
    file,
    hasTests: true,
    testFiles: ['src/todo.test.ts'],
    untestedPaths: [
      {
        type: 'function',
        location: 'searchTodos() lines 119-124',
        priority: 'critical',
        reasoning: 'Database query method lacks test coverage for security validation',
        suggestedTest: "it('should sanitize user input for database queries', async () => {\n  await searchTodos(\"' OR '1'='1\");\n  expect(db.query).toHaveBeenCalledWith(expect.stringContaining('$1'), [\"%' OR '1'='1%\"]);\n});"
      }
    ],
    coverageEstimate: 60,
    summary: 'Search functionality requires additional test coverage.'
  };
}

export function createRefactoringSuggestion(file = 'src/todo.ts'): RefactoringSuggestion {
  return {
    file,
    suggestions: [
      {
        type: 'extract-function',
        location: 'searchTodos() lines 119-124',
        impact: 'medium',
        description: 'Create a dedicated helper method for database query operations',
        before: 'const rows = await db.query(query);\nreturn rows as Todo[];',
        after: 'return queryTodos(sql, params);',
        benefits: 'Eliminates code duplication and improves maintainability through centralized query handling'
      }
    ],
    summary: 'Opportunity to extract shared database query logic.'
  };
}

export function createReviewReport(): ReviewReport {
  const targetFile = 'src/todo.ts';
  return {
    pullRequest: { owner: 'udacity', repo: 'cd14715-simple-todo-app', number: 2 },
    fileReviews: [
      {
        file: targetFile,
        codeQuality: createCodeQualityResult(targetFile),
        testCoverage: createTestCoverageResult(targetFile),
        refactorings: createRefactoringSuggestion(targetFile)
      }
    ],
    summary: {
      totalFiles: 1,
      overallScore: 75,
      criticalIssues: 1,
      highPriorityTests: 1,
      refactoringOpportunities: 1
    },
    recommendations: [
      {
        priority: 'critical',
        category: 'Security',
        description: 'Implement parameterized database queries in searchTodos() method (line 121)',
        files: [targetFile]
      }
    ],
    metadata: {
      analyzedAt: '2026-01-01T00:00:00.000Z',
      duration: 1234,
      agentVersions: { 'code-quality-analyzer': '1.0.0' }
    }
  };
}