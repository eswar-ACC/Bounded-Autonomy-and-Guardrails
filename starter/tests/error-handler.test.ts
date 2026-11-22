import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  ReviewError,
  formatError,
  isReviewError,
  withRetry,
  withTimeout
} from '../src/utils/error-handler.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('withRetry', () => {
  it('should return successful result on first attempt without retrying', async () => {
    const mockFunc = vi.fn().mockResolvedValue('ok');
    await expect(withRetry(mockFunc, 3, 1)).resolves.toBe('ok');
    expect(mockFunc).toHaveBeenCalledTimes(1);
  });

  it('should retry on failure until successful execution', async () => {
    const mockFunc = vi.fn()
      .mockRejectedValueOnce(new Error('first'))
      .mockRejectedValueOnce(new Error('second'))
      .mockResolvedValue('ok');
    await expect(withRetry(mockFunc, 3, 1)).resolves.toBe('ok');
    expect(mockFunc).toHaveBeenCalledTimes(3);
  });

  it('should throw RETRY_EXHAUSTED error when all retry attempts fail', async () => {
    const mockFunc = vi.fn().mockRejectedValue(new ReviewError('agent crashed', ErrorCodes.AGENT_FAILED));
    const caughtError = await withRetry(mockFunc, 3, 1).catch((e: unknown) => e);

    expect(caughtError).toBeInstanceOf(ReviewError);
    expect(caughtError).toMatchObject({
      code: ErrorCodes.RETRY_EXHAUSTED,
      metadata: { attempts: 3, lastError: '[AGENT_FAILED] agent crashed', lastErrorCode: ErrorCodes.AGENT_FAILED }
    });
    expect((caughtError as ReviewError).message).toContain('agent crashed');
    expect(mockFunc).toHaveBeenCalledTimes(3);
  });

  it('should apply exponential backoff with jitter between retry attempts', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // jitter = 50ms
    const mockFunc = vi.fn().mockRejectedValue(new Error('fail'));
    const retryPromise = withRetry(mockFunc, 3, 1000).catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(0);
    expect(mockFunc).toHaveBeenCalledTimes(1);

    // First backoff: 1000 * 2^0 + 50
    await vi.advanceTimersByTimeAsync(1049);
    expect(mockFunc).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockFunc).toHaveBeenCalledTimes(2);

    // Second backoff: 1000 * 2^1 + 50
    await vi.advanceTimersByTimeAsync(2049);
    expect(mockFunc).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockFunc).toHaveBeenCalledTimes(3);

    await expect(retryPromise).resolves.toMatchObject({ code: ErrorCodes.RETRY_EXHAUSTED });
  });
});

describe('withTimeout', () => {
  it('should resolve successfully when operation completes within timeout', async () => {
    await expect(withTimeout(async () => 'done', 1000)).resolves.toBe('done');
  });

  it('should reject with AGENT_TIMEOUT when operation exceeds time limit', async () => {
    vi.useFakeTimers();
    const slowOperation = () => new Promise<string>((resolve) => setTimeout(() => resolve('late'), 5000));
    const timeoutPromise = withTimeout(slowOperation, 1000, 'Review timed out').catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(1000);
    const timeoutError = await timeoutPromise;
    expect(timeoutError).toBeInstanceOf(ReviewError);
    expect(timeoutError).toMatchObject({
      message: 'Review timed out',
      code: ErrorCodes.AGENT_TIMEOUT,
      metadata: { timeoutMs: 1000 }
    });
  });

  it('should propagate any errors thrown during operation execution', async () => {
    await expect(withTimeout(async () => { throw new Error('inner failure'); }, 1000)).rejects.toThrow('inner failure');
  });

  it('should clean up timer after operation completes', async () => {
    vi.useFakeTimers();
    await withTimeout(async () => 'fast', 60_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('error helpers', () => {
  it('should correctly identify and format ReviewError instances', () => {
    const reviewErr = new ReviewError('PR not found', ErrorCodes.PR_NOT_FOUND, { prNumber: 99 });
    expect(isReviewError(reviewErr)).toBe(true);
    expect(isReviewError(new Error('plain'))).toBe(false);
    expect(formatError(reviewErr)).toBe('[PR_NOT_FOUND] PR not found');
    expect(formatError(new Error('plain'))).toBe('plain');
    expect(formatError('text')).toBe('text');
  });
});