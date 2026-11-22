import winston from 'winston';

/**
 * Application logger using Winston
 * Outputs to console and log files with structured JSON format
 */
export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'code-review-system' },
  transports: [
    // Error logs
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error'
    }),
    // Combined logs
    new winston.transports.File({
      filename: 'logs/combined.log'
    })
  ]
});

// Console output for non-production
if (process.env.NODE_ENV !== 'production') {
  logger.add(new winston.transports.Console({
    format: winston.format.combine(
      winston.format.colorize(),
      winston.format.printf(({ level, message, timestamp, ...meta }) => {
        const metaStr = Object.keys(meta).length > 1
          ? `\n${JSON.stringify(meta, null, 2)}`
          : '';
        return `${timestamp} [${level}]: ${message}${metaStr}`;
      })
    )
  }));
}

/**
 * Log helper functions for common operations
 */
export const logReviewStart = (owner: string, repo: string, prNumber: number) => {
  const reviewContext = { owner, repo, prNumber };
  logger.info('Starting code review', reviewContext);
};

export const logReviewComplete = (
  owner: string,
  repo: string,
  prNumber: number,
  score: number,
  duration: number
) => {
  const completionStatus = 'success';
  const reviewMetrics = {
    owner,
    repo,
    prNumber,
    score,
    duration,
    status: completionStatus
  };
  logger.info('Code review completed', reviewMetrics);
};

export const logReviewError = (
  owner: string,
  repo: string,
  prNumber: number,
  error: Error
) => {
  const errorStatus = 'failed';
  const errorDetails = {
    owner,
    repo,
    prNumber,
    error: error.message,
    stack: error.stack,
    status: errorStatus
  };
  logger.error('Code review failed', errorDetails);
};

export const logAgentStart = (agentName: string, file: string) => {
  const agentStartContext = { agent: agentName, file };
  logger.debug('Subagent starting', agentStartContext);
};

export const logAgentComplete = (agentName: string, file: string, duration: number) => {
  const agentCompleteContext = { agent: agentName, file, duration };
  logger.debug('Subagent completed', agentCompleteContext);
};