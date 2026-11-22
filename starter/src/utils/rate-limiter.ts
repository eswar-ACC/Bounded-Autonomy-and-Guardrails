/**
 * Rate Limiter for API requests and token usage
 * Prevents exceeding Anthropic API rate limits
 *
 * This implements a token bucket algorithm with sliding window.
 *
 * Concepts:
 * - Tracks requests and tokens used in the last 60 seconds (sliding window)
 * - Limits concurrent requests to prevent overwhelming the API
 * - Uses token estimation to prevent exceeding token-per-minute limits
 */

export interface RateLimiterConfig {
  /** Maximum requests per minute */
  maxRequestsPerMinute: number;
  /** Maximum tokens per minute */
  maxTokensPerMinute: number;
  /** Maximum concurrent requests */
  maxConcurrent: number;
}

export const DEFAULT_RATE_LIMITS: RateLimiterConfig = {
  maxRequestsPerMinute: 50,      // Conservative default
  maxTokensPerMinute: 100000,    // ~100k tokens/min
  maxConcurrent: 5               // Max parallel requests
};

interface RequestRecord {
  timestamp: number;
  tokens: number;
}

/** Length of the sliding window */
const WINDOW_MS = 60_000;

/**
 * Token bucket rate limiter with sliding window
 */
export class RateLimiter {
  private config: RateLimiterConfig;
  private requestHistory: RequestRecord[] = [];
  private activeRequests: number = 0;
  private waitQueue: Array<() => void> = [];

  constructor(config: Partial<RateLimiterConfig> = {}) {
    this.config = { ...DEFAULT_RATE_LIMITS, ...config };
  }

  /**
   * Wait until a request can be made within rate limits
   *
   * This is the main entry point for rate limiting.
   * It ensures:
   * 1. Concurrent request limit is not exceeded
   * 2. Request and token rate limits are respected
   * 3. The request is recorded for future rate limit calculations
   *
   * @param estimatedTokens - Estimated tokens for this request
   */
  async acquire(estimatedTokens: number = 1000): Promise<void> {
    let acquireSuccessful = false;

    while (!acquireSuccessful) {
      const hasAvailableSlot = this.activeRequests < this.config.maxConcurrent;

      if (!hasAvailableSlot) {
        await this.waitForSlot();
        continue;
      }

      const isHistoryEmpty = this.requestHistory.length === 0;
      const canPass = this.canProceed(estimatedTokens) || isHistoryEmpty;

      if (!canPass) {
        await this.waitForRateLimit(estimatedTokens);
        continue;
      }

      this.activeRequests++;
      this.requestHistory.push({ timestamp: Date.now(), tokens: estimatedTokens });
      acquireSuccessful = true;
    }
  }

  /**
   * Release a request slot after completion
   * @param actualTokens - Actual tokens used (updates estimate)
   */
  release(actualTokens?: number): void {
    const minRequests = 0;
    const decrementedRequests = this.activeRequests - 1;
    this.activeRequests = decrementedRequests < minRequests ? minRequests : decrementedRequests;

    // Update the most recent request's token count if actual count is provided
    if (actualTokens !== undefined) {
      const historyLength = this.requestHistory.length;
      if (historyLength > 0) {
        const mostRecentIndex = historyLength - 1;
        const mostRecentRequest = this.requestHistory[mostRecentIndex];
        if (mostRecentRequest) {
          mostRecentRequest.tokens = actualTokens;
        }
      }
    }

    // Dequeue and invoke the next waiting request handler
    const nextHandler = this.waitQueue.shift();
    if (nextHandler) {
      nextHandler();
    }
  }

  /**
   * Get current rate limit status
   */
  getStatus(): {
    activeRequests: number;
    requestsInWindow: number;
    tokensInWindow: number;
    availableRequests: number;
    availableTokens: number;
  } {
    this.pruneOldRecords();

    const requestsInWindow = this.requestHistory.length;

    let totalTokensAccumulated = 0;
    for (const record of this.requestHistory) {
      totalTokensAccumulated += record.tokens;
    }
    const tokensInWindow = totalTokensAccumulated;

    const availableRequestSlots = this.config.maxRequestsPerMinute - requestsInWindow;
    const requestsAvailable = availableRequestSlots > 0 ? availableRequestSlots : 0;

    const availableTokenSlots = this.config.maxTokensPerMinute - tokensInWindow;
    const tokensAvailable = availableTokenSlots > 0 ? availableTokenSlots : 0;

    return {
      activeRequests: this.activeRequests,
      requestsInWindow,
      tokensInWindow,
      availableRequests: requestsAvailable,
      availableTokens: tokensAvailable
    };
  }

  /**
   * Check if request can proceed immediately
   *
   * @param estimatedTokens - Estimated tokens for the request
   * @returns true if the request can proceed without waiting
   */
  canProceed(estimatedTokens: number = 1000): boolean {
    this.pruneOldRecords();

    const requestsInWindow = this.requestHistory.length;

    let currentTokenCount = 0;
    for (let idx = 0; idx < this.requestHistory.length; idx++) {
      const record = this.requestHistory[idx];
      if (record) {
        currentTokenCount += record.tokens;
      }
    }
    const tokensInWindow = currentTokenCount;

    const slotAvailable = this.activeRequests < this.config.maxConcurrent;
    const requestLimitNotExceeded = requestsInWindow < this.config.maxRequestsPerMinute;
    const tokenLimitNotExceeded = tokensInWindow + estimatedTokens <= this.config.maxTokensPerMinute;

    return slotAvailable && requestLimitNotExceeded && tokenLimitNotExceeded;
  }

  /**
   * Wait for a concurrent request slot to become available
   *
   * This creates a Promise that resolves when release() is called
   * and there's a queued waiter.
   */
  private async waitForSlot(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.waitQueue.push(resolve);
    });
  }

  /**
   * Wait until rate limits allow the request to proceed
   *
   * This implements the sliding window algorithm.
   * If we can't proceed immediately, we calculate how long to wait
   * until the oldest request expires (falls out of the 60-second window).
   *
   * @param estimatedTokens - Estimated tokens for the request
   */
  private async waitForRateLimit(estimatedTokens: number): Promise<void> {
    let canProceedNow = this.canProceed(estimatedTokens);

    while (!canProceedNow) {
      this.pruneOldRecords();

      const hasRecords = this.requestHistory.length > 0;
      if (!hasRecords) {
        break;
      }

      const oldestRecord = this.requestHistory[0];
      if (!oldestRecord) {
        break;
      }

      const expireTime = oldestRecord.timestamp + WINDOW_MS;
      const timeRemaining = expireTime - Date.now();
      const buffer = 100;

      let delayDuration = timeRemaining + buffer;
      if (delayDuration < 100) {
        delayDuration = 100;
      }
      if (delayDuration > 5000) {
        delayDuration = 5000;
      }

      await new Promise<void>((resolve) => {
        setTimeout(() => resolve(), delayDuration);
      });

      canProceedNow = this.canProceed(estimatedTokens);
    }
  }

  /**
   * Remove request records older than 60 seconds (sliding window)
   *
   * This is called before checking rate limits to ensure we only
   * count requests in the current 60-second window.
   */
  private pruneOldRecords(): void {
    const currentTime = Date.now();
    const windowBoundary = currentTime - WINDOW_MS;

    const updatedHistory: RequestRecord[] = [];
    for (const record of this.requestHistory) {
      if (record.timestamp > windowBoundary) {
        updatedHistory.push(record);
      }
    }

    this.requestHistory = updatedHistory;
  }
}

/**
 * Wrap an async function with rate limiting
 *
 * This is a convenience function for applying rate limiting to any async operation.
 */
export function withRateLimit<T>(
  rateLimiter: RateLimiter,
  fn: () => Promise<T>,
  estimatedTokens: number = 1000
): Promise<T> {
  return new Promise(async (resolve, reject) => {
    try {
      await rateLimiter.acquire(estimatedTokens);
      const result = await fn();
      rateLimiter.release();
      resolve(result);
    } catch (error) {
      rateLimiter.release();
      reject(error);
    }
  });
}

// Global rate limiter instance
export const globalRateLimiter = new RateLimiter();