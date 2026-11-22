import { ReviewReport } from '../types/report-types';

/**
 * Report Generator
 * Converts ReviewReport to various output formats (Markdown, HTML, JSON)
 */
export class ReportGenerator {
  /**
   * Generate a Markdown report for PR comments
   */
  generateMarkdownReport(report: ReviewReport): string {
    const { summary, recommendations, fileReviews } = report;

    const emojiMap: Record<string, string> = {
      'critical': '🚨',
      'high': '⚠️',
      'medium': '📝',
      'low': '💡'
    };

    const topRecommendations = recommendations.slice(0, 5);
    const formattedRecs = topRecommendations.map((rec, idx) => {
      const priorityEmoji = emojiMap[rec.priority] || '•';
      const recommendationNumber = idx + 1;
      const affectedFiles = rec.files.join(', ');

      return `${recommendationNumber}. ${priorityEmoji} **${rec.category}**: ${rec.description}\n   - Files: ${affectedFiles}`;
    }).join('\n\n');

    const formattedFiles = fileReviews.map(review => {
      const { file, codeQuality, testCoverage, refactorings } = review;

      const topIssues = codeQuality.issues.slice(0, 3);
      const issueList = topIssues.map(issue => {
        const lineNumber = issue.line;
        const severityLevel = issue.severity;
        const problemDescription = issue.description;
        return `  - Line ${lineNumber}: \`${severityLevel}\` ${problemDescription}`;
      }).join('\n');

      const topTestGaps = testCoverage.untestedPaths.slice(0, 2);
      const testList = topTestGaps.map(gap => {
        const gapLocation = gap.location;
        const gapPriority = gap.priority;
        return `  - \`${gapLocation}\` (${gapPriority} priority)`;
      }).join('\n');

      const topRefactorings = refactorings.suggestions.slice(0, 2);
      const refactorList = topRefactorings.map(suggestion => {
        const refactorType = suggestion.type;
        const refactorDesc = suggestion.description;
        return `  - **${refactorType}**: ${refactorDesc}`;
      }).join('\n');

      return `### 🔧 \`${file}\`

**Quality Score:** ${codeQuality.overallScore}/100 | **Coverage:** ~${testCoverage.coverageEstimate}%

#### Issues (${codeQuality.issues.length})
${issueList || '  None found'}
${codeQuality.issues.length > 3 ? `\n  *...and ${codeQuality.issues.length - 3} more*` : ''}

#### Test Gaps (${testCoverage.untestedPaths.length})
${testList || '  None found'}
${testCoverage.untestedPaths.length > 2 ? `\n  *...and ${testCoverage.untestedPaths.length - 2} more*` : ''}

#### Refactoring Opportunities (${refactorings.suggestions.length})
${refactorList || '  None found'}
${refactorings.suggestions.length > 2 ? `\n  *...and ${refactorings.suggestions.length - 2} more*` : ''}`;
    }).join('\n\n---\n\n');

    return `# ⚡ Code Review Report
> Comprehensive analysis and recommendations for code improvement

## 📊 Summary

| Metric | Value |
|--------|-------|
| **Overall Score** | ${summary.overallScore}/100 |
| **Files Reviewed** | ${summary.totalFiles} |
| **Critical Issues** | ${summary.criticalIssues} |
| **High Priority Tests** | ${summary.highPriorityTests} |
| **Refactoring Opportunities** | ${summary.refactoringOpportunities} |

## 💡 Top Recommendations

${formattedRecs || 'No recommendations at this time.'}

## 📂 File Details

${formattedFiles}

---

## ✨ Next Steps

Review the recommendations above and prioritize by severity level:
- **🚨 Critical** - Address immediately
- **⚠️ High** - Fix before next release
- **📝 Medium** - Plan for upcoming sprint
- **💡 Low** - Consider for refactoring

---

📅 **Generated at:** ${report.metadata.analyzedAt} | ⏱️ **Analysis Duration:** ${report.metadata.duration}ms | 🎯 **Status:** Complete
`;
  }

  /**
   * Generate an HTML report for web display
   */
  generateHTMLReport(report: ReviewReport): string {
    const { summary, recommendations, metadata } = report;
    // Report text is model output derived from untrusted PR content: escape it before embedding in HTML
    const esc = (value: string) => {
      let escaped = value;
      escaped = escaped.replace(/&/g, '&amp;');
      escaped = escaped.replace(/</g, '&lt;');
      escaped = escaped.replace(/>/g, '&gt;');
      escaped = escaped.replace(/"/g, '&quot;');
      escaped = escaped.replace(/'/g, '&#039;');
      return escaped;
    };

    const topRecommendations = recommendations.slice(0, 5);
    const recList = topRecommendations.map(recommendation => {
      const priorityClass = recommendation.priority;
      const priorityLabel = recommendation.priority.toUpperCase();
      const categoryName = esc(recommendation.category);
      const descriptionText = esc(recommendation.description);
      const affectedFiles = esc(recommendation.files.join(', '));

      const listItem = `      <li class="rec-${priorityClass}">
        <span class="priority">[${priorityLabel}]</span>
        <strong>${categoryName}</strong>: ${descriptionText}
        <br><small>Files: ${affectedFiles}</small>
      </li>`;

      return listItem;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Code Review Report</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      max-width: 1000px;
      margin: 0 auto;
      padding: 24px;
      background: #f8f9fa;
      color: #212529;
    }
    h1 { color: #2c3e50; border-bottom: 3px solid #3498db; padding-bottom: 12px; }
    .summary {
      background: white;
      padding: 24px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      margin: 24px 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px;
    }
    .metric { text-align: center; }
    .metric-value { font-size: 2em; font-weight: bold; color: #3498db; }
    .metric-label { color: #6c757d; font-size: 0.9em; }
    ul { list-style: none; padding: 0; }
    li { padding: 12px; margin: 8px 0; border-radius: 4px; background: white; }
    .rec-critical { border-left: 4px solid #e74c3c; }
    .rec-high { border-left: 4px solid #f39c12; }
    .rec-medium { border-left: 4px solid #3498db; }
    .rec-low { border-left: 4px solid #27ae60; }
    .priority { font-weight: bold; margin-right: 8px; }
    .rec-critical .priority { color: #e74c3c; }
    .rec-high .priority { color: #f39c12; }
    .rec-medium .priority { color: #3498db; }
    .rec-low .priority { color: #27ae60; }
    footer {
      text-align: center;
      color: #6c757d;
      margin-top: 48px;
      padding-top: 24px;
      border-top: 2px solid #e9ecef;
      font-size: 0.9em;
    }
    .footer-content { margin: 12px 0; }
    .status-badge {
      display: inline-block;
      background: #27ae60;
      color: white;
      padding: 4px 12px;
      border-radius: 20px;
      font-weight: bold;
      margin-top: 8px;
    }
  </style>
</head>
<body>
  <h1>⚡ Code Review Report</h1>
  <p style="text-align: center; color: #6c757d; margin: 8px 0 24px 0;">Comprehensive analysis and recommendations for code improvement</p>

  <div class="summary">
    <div class="metric">
      <div class="metric-value">${summary.overallScore}</div>
      <div class="metric-label">Overall Score</div>
    </div>
    <div class="metric">
      <div class="metric-value">${summary.totalFiles}</div>
      <div class="metric-label">Files Reviewed</div>
    </div>
    <div class="metric">
      <div class="metric-value">${summary.criticalIssues}</div>
      <div class="metric-label">Critical Issues</div>
    </div>
    <div class="metric">
      <div class="metric-value">${summary.highPriorityTests}</div>
      <div class="metric-label">Tests Needed</div>
    </div>
    <div class="metric">
      <div class="metric-value">${summary.refactoringOpportunities}</div>
      <div class="metric-label">Refactorings</div>
    </div>
  </div>

  <h2>💡 Top Recommendations</h2>
  <ul>${recList || '<li>No recommendations at this time.</li>'}</ul>

  <footer>
    <div class="footer-content">
      <strong>📋 Report Details</strong><br>
      📅 Generated: ${esc(metadata.analyzedAt)}<br>
      ⏱️ Analysis Time: ${metadata.duration}ms<br>
      <span class="status-badge">✓ Complete</span>
    </div>
  </footer>
</body>
</html>`;
  }

  /**
   * Generate formatted JSON report
   */
  generateJSONReport(report: ReviewReport): string {
    return JSON.stringify(report, null, 2);
  }
}