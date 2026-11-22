import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  CodeQualityResultJSONSchema,
  CodeQualityResultSchema,
  RefactoringSuggestionJSONSchema,
  RefactoringSuggestionSchema,
  ReviewReportJSONSchema,
  ReviewReportSchema,
  TestCoverageResultJSONSchema,
  TestCoverageResultSchema
} from '../src/types/index.js';
import {
  createCodeQualityResult,
  createRefactoringSuggestion,
  createReviewReport,
  createTestCoverageResult
} from './fixtures.js';

type JsonSchemaNode = {
  type?: string;
  required?: string[];
  enum?: string[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, JsonSchemaNode>;
  items?: JsonSchemaNode;
};

describe('CodeQualityResultSchema', () => {
  const [sampleIssue] = createCodeQualityResult().issues;

  it('should validate well-formed code quality data', () => {
    expect(() => CodeQualityResultSchema.parse(createCodeQualityResult())).not.toThrow();
  });

  it('should accept all valid severity and category combinations', () => {
    for (const severity of ['critical', 'high', 'medium', 'low', 'info'] as const) {
      for (const category of ['security', 'performance', 'maintainability', 'style', 'bug-risk', 'best-practice'] as const) {
        const testData = { ...createCodeQualityResult(), issues: [{ ...sampleIssue, severity, category }] };
        expect(CodeQualityResultSchema.safeParse(testData).success).toBe(true);
      }
    }
  });

  it('should handle empty issues array for clean code', () => {
    const cleanCodeData = { ...createCodeQualityResult(), issues: [], overallScore: 100 };
    expect(CodeQualityResultSchema.parse(cleanCodeData).issues).toEqual([]);
  });

  it('should validate minimum and maximum score boundaries', () => {
    expect(CodeQualityResultSchema.safeParse({ ...createCodeQualityResult(), overallScore: 0 }).success).toBe(true);
    expect(CodeQualityResultSchema.safeParse({ ...createCodeQualityResult(), overallScore: 100 }).success).toBe(true);
  });

  it('should reject scores beyond valid range', () => {
    expect(() => CodeQualityResultSchema.parse({ ...createCodeQualityResult(), overallScore: -1 })).toThrow(ZodError);
    expect(() => CodeQualityResultSchema.parse({ ...createCodeQualityResult(), overallScore: 101 })).toThrow(ZodError);
  });

  it('should reject unrecognized enum values', () => {
    expect(() => CodeQualityResultSchema.parse({
      ...createCodeQualityResult(),
      issues: [{ ...sampleIssue, severity: 'blocker' }]
    })).toThrow(ZodError);
    expect(() => CodeQualityResultSchema.parse({
      ...createCodeQualityResult(),
      issues: [{ ...sampleIssue, category: 'typo' }]
    })).toThrow(ZodError);
  });

  it('should reject incorrect data types', () => {
    expect(() => CodeQualityResultSchema.parse({
      ...createCodeQualityResult(),
      issues: [{ ...sampleIssue, line: '121' }]
    })).toThrow(ZodError);
    expect(() => CodeQualityResultSchema.parse({ ...createCodeQualityResult(), issues: 'none' })).toThrow(ZodError);
  });

  it('should enforce presence of required fields', () => {
    const { summary: _summary, ...incompletData } = createCodeQualityResult();
    const validationResult = CodeQualityResultSchema.safeParse(incompletData);
    expect(validationResult.success).toBe(false);
    expect(validationResult.error?.issues[0]?.path).toEqual(['summary']);
  });
});

describe('TestCoverageResultSchema', () => {
  const [samplePath] = createTestCoverageResult().untestedPaths;

  it('should parse valid test coverage data', () => {
    expect(() => TestCoverageResultSchema.parse(createTestCoverageResult())).not.toThrow();
  });

  it('should handle files with no test coverage', () => {
    const noTestData = { ...createTestCoverageResult(), hasTests: false, testFiles: [], untestedPaths: [], coverageEstimate: 0 };
    expect(TestCoverageResultSchema.safeParse(noTestData).success).toBe(true);
  });

  it('should accept all valid untested path types and priorities', () => {
    for (const type of ['function', 'class', 'branch', 'edge-case'] as const) {
      for (const priority of ['critical', 'high', 'medium', 'low'] as const) {
        const pathData = { ...createTestCoverageResult(), untestedPaths: [{ ...samplePath, type, priority }] };
        expect(TestCoverageResultSchema.safeParse(pathData).success).toBe(true);
      }
    }
  });

  it('should validate coverage boundary values', () => {
    expect(TestCoverageResultSchema.safeParse({ ...createTestCoverageResult(), coverageEstimate: 0 }).success).toBe(true);
    expect(TestCoverageResultSchema.safeParse({ ...createTestCoverageResult(), coverageEstimate: 100 }).success).toBe(true);
  });

  it('should reject malformed coverage data', () => {
    expect(() => TestCoverageResultSchema.parse({ ...createTestCoverageResult(), coverageEstimate: 150 })).toThrow(ZodError);
    expect(() => TestCoverageResultSchema.parse({ ...createTestCoverageResult(), hasTests: 'yes' })).toThrow(ZodError);
    expect(() => TestCoverageResultSchema.parse({
      ...createTestCoverageResult(),
      untestedPaths: [{ ...samplePath, type: 'module' }]
    })).toThrow(ZodError);
    expect(() => TestCoverageResultSchema.parse({
      ...createTestCoverageResult(),
      untestedPaths: [{ ...samplePath, priority: 'urgent' }]
    })).toThrow(ZodError);
  });

  it('should require suggested test for untested paths', () => {
    const { suggestedTest: _suggestedTest, ...incompletePathData } = samplePath!;
    const invalidData = { ...createTestCoverageResult(), untestedPaths: [incompletePathData] };
    expect(TestCoverageResultSchema.safeParse(invalidData).success).toBe(false);
  });
});

describe('RefactoringSuggestionSchema', () => {
  const [sampleRefactoring] = createRefactoringSuggestion().suggestions;

  it('should validate properly formatted refactoring suggestions', () => {
    expect(() => RefactoringSuggestionSchema.parse(createRefactoringSuggestion())).not.toThrow();
  });

  it('should permit empty suggestions list', () => {
    expect(RefactoringSuggestionSchema.safeParse({ ...createRefactoringSuggestion(), suggestions: [] }).success).toBe(true);
  });

  it('should accept all valid refactoring types and impact levels', () => {
    for (const type of ['extract-function', 'rename', 'modernize', 'simplify', 'pattern-improvement'] as const) {
      for (const impact of ['low', 'medium', 'high'] as const) {
        const refactoringData = { ...createRefactoringSuggestion(), suggestions: [{ ...sampleRefactoring, type, impact }] };
        expect(RefactoringSuggestionSchema.safeParse(refactoringData).success).toBe(true);
      }
    }
  });

  it('should reject unrecognized refactoring types and impacts', () => {
    expect(() => RefactoringSuggestionSchema.parse({
      ...createRefactoringSuggestion(),
      suggestions: [{ ...sampleRefactoring, type: 'extract-class' }]
    })).toThrow(ZodError);
    expect(() => RefactoringSuggestionSchema.parse({
      ...createRefactoringSuggestion(),
      suggestions: [{ ...sampleRefactoring, impact: 'critical' }]
    })).toThrow(ZodError);
  });

  it('should enforce presence of code examples', () => {
    const { before: _before, after: _after, ...missingCodeExamples } = sampleRefactoring!;
    const incompleteData = { ...createRefactoringSuggestion(), suggestions: [missingCodeExamples] };
    expect(RefactoringSuggestionSchema.safeParse(incompleteData).success).toBe(false);
  });
});

describe('ReviewReportSchema', () => {
  it('should parse complete and valid review report', () => {
    expect(() => ReviewReportSchema.parse(createReviewReport())).not.toThrow();
  });

  it('should handle reports with empty collections', () => {
    const minimalReport = {
      ...createReviewReport(),
      fileReviews: [],
      recommendations: [],
      metadata: { analyzedAt: '2026-01-01T00:00:00.000Z', duration: 0, agentVersions: {} }
    };
    expect(ReviewReportSchema.safeParse(minimalReport).success).toBe(true);
  });

  it('should remove extraneous properties from parsed output', () => {
    const parsedReport = ReviewReportSchema.parse({ ...createReviewReport(), extra: 'ignored' });
    expect(parsedReport).not.toHaveProperty('extra');
  });

  it('should validate nested file review structures', () => {
    const baseReport = createReviewReport();
    const [fileReview] = baseReport.fileReviews;
    const corruptedReport = {
      ...baseReport,
      fileReviews: [{ ...fileReview, codeQuality: { ...fileReview!.codeQuality, overallScore: 101 } }]
    };
    const validationResult = ReviewReportSchema.safeParse(corruptedReport);
    expect(validationResult.success).toBe(false);
    expect(validationResult.error?.issues[0]?.path).toEqual(['fileReviews', 0, 'codeQuality', 'overallScore']);
  });

  it('should reject invalid priority levels in recommendations', () => {
    const baseReport = createReviewReport();
    const badPriorityReport = { ...baseReport, recommendations: [{ ...baseReport.recommendations[0], priority: 'info' }] };
    expect(() => ReviewReportSchema.parse(badPriorityReport)).toThrow(ZodError);
  });

  it('should enforce correct types and required sections', () => {
    const baseReport = createReviewReport();
    expect(() => ReviewReportSchema.parse({ ...baseReport, pullRequest: { ...baseReport.pullRequest, number: '2' } })).toThrow(ZodError);
    expect(() => ReviewReportSchema.parse({
      ...baseReport,
      metadata: { ...baseReport.metadata, agentVersions: { orchestrator: 1 } }
    })).toThrow(ZodError);
    const { metadata: _metadata, ...incompleteReport } = baseReport;
    expect(() => ReviewReportSchema.parse(incompleteReport)).toThrow(ZodError);
  });
});

describe('JSON Schema export for SDK structured outputs', () => {
  const exportedSchema = ReviewReportJSONSchema as JsonSchemaNode;

  it('should generate object schema with mandatory top-level fields', () => {
    expect(exportedSchema.type).toBe('object');
    expect(exportedSchema.required).toEqual(
      expect.arrayContaining(['pullRequest', 'fileReviews', 'summary', 'recommendations', 'metadata'])
    );
  });

  it('should produce output consistent with zodToJsonSchema utility', () => {
    expect(ReviewReportJSONSchema).toEqual(zodToJsonSchema(ReviewReportSchema, { $refStrategy: 'root' }));
  });

  it('should inline all nested schemas without reference pointers', () => {
    expect(JSON.stringify(ReviewReportJSONSchema)).not.toContain('$ref');
    const reviewItemSchema = exportedSchema.properties?.fileReviews?.items;
    expect(reviewItemSchema?.required).toEqual(expect.arrayContaining(['file', 'codeQuality', 'testCoverage', 'refactorings']));
  });

  it('should preserve field requirements and validation rules for subagents', () => {
    const qualitySchema = CodeQualityResultJSONSchema as JsonSchemaNode;
    expect(qualitySchema.required).toEqual(expect.arrayContaining(['file', 'issues', 'overallScore', 'summary']));
    expect(qualitySchema.properties?.overallScore).toMatchObject({ type: 'number', minimum: 0, maximum: 100 });
    expect(qualitySchema.properties?.issues?.items?.properties?.severity?.enum)
      .toEqual(['critical', 'high', 'medium', 'low', 'info']);

    const coverageSchema = TestCoverageResultJSONSchema as JsonSchemaNode;
    expect(coverageSchema.required).toEqual(
      expect.arrayContaining(['file', 'hasTests', 'testFiles', 'untestedPaths', 'coverageEstimate', 'summary'])
    );

    const refactoringSchema = RefactoringSuggestionJSONSchema as JsonSchemaNode;
    expect(refactoringSchema.properties?.suggestions?.items?.required)
      .toEqual(expect.arrayContaining(['type', 'location', 'impact', 'description', 'before', 'after', 'benefits']));
  });

  it('should maintain JSON serializability for SDK integration', () => {
    expect(JSON.parse(JSON.stringify(ReviewReportJSONSchema))).toEqual(ReviewReportJSONSchema);
  });
});