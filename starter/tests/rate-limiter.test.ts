import { afterEach, describe, expect, it, vi } from 'vitest';
import { RateLimiter, withRateLimit } from '../src/utils/rate-limiter.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('RateLimiter', () => {
  it('should permit requests when capacity is available', () => {
    const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 5, maxTokensPerMinute: 10_000, maxConcurrent: 2 });
    expect(rateLimiter.canProceed(1000)).toBe(true);
  });

  it('should maintain accurate tracking of requests and tokens within sliding window', async () => {
    const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 10, maxTokensPerMinute: 10_000, maxConcurrent: 5 });
    await rateLimiter.acquire(1500);
    await rateLimiter.acquire(500);

    expect(rateLimiter.getStatus()).toEqual({
      activeRequests: 2,
      requestsInWindow: 2,
      tokensInWindow: 2000,
      availableRequests: 8,
      availableTokens: 8000
    });
  });

  it('should update token count with actual usage upon release', async () => {
    const rateLimiter = new RateLimiter();
    await rateLimiter.acquire(1000);
    rateLimiter.release(2500);
    expect(rateLimiter.getStatus()).toMatchObject({ activeRequests: 0, tokensInWindow: 2500 });
  });

  it('should enforce maximum concurrent request constraint', async () => {
    const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 100, maxTokensPerMinute: 1_000_000, maxConcurrent: 1 });
    await rateLimiter.acquire();
    expect(rateLimiter.canProceed()).toBe(false);

    let hasAcquired = false;
    const pendingRequest = rateLimiter.acquire().then(() => { hasAcquired = true; });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(hasAcquired).toBe(false);

    rateLimiter.release();
    await pendingRequest;
    expect(hasAcquired).toBe(true);
    expect(rateLimiter.getStatus().activeRequests).toBe(1);
  });

  it('should respect maxConcurrent limit even with simultaneous request bursts', async () => {
    const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 100, maxTokensPerMinute: 1_000_000, maxConcurrent: 2 });
    let currentlyActive = 0;
    let peakConcurrency = 0;
    const mockTask = async () => {
      currentlyActive++;
      peakConcurrency = Math.max(peakConcurrency, currentlyActive);
      await new Promise((resolve) => setTimeout(resolve, 5));
      currentlyActive--;
    };

    await Promise.all(Array.from({ length: 6 }, () => withRateLimit(rateLimiter, mockTask, 10)));
    expect(peakConcurrency).toBe(2);
    expect(rateLimiter.getStatus()).toMatchObject({ activeRequests: 0, requestsInWindow: 6 });
  });

  it('should block requests exceeding per-minute limit until window resets', async () => {
    vi.useFakeTimers();
    const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 2, maxTokensPerMinute: 1_000_000, maxConcurrent: 5 });
    await rateLimiter.acquire();
    rateLimiter.release();
    await rateLimiter.acquire();
    rateLimiter.release();
    expect(rateLimiter.canProceed()).toBe(false);

    let hasAcquired = false;
    const pendingAcquire = rateLimiter.acquire().then(() => { hasAcquired = true; });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(hasAcquired).toBe(false);

    await vi.advanceTimersByTimeAsync(31_000);
    await pendingAcquire;
    expect(hasAcquired).toBe(true);
    expect(rateLimiter.getStatus().requestsInWindow).toBe(1);
  });

  it('should enforce token-per-minute quota', async () => {
    const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 100, maxTokensPerMinute: 1000, maxConcurrent: 5 });
    await rateLimiter.acquire(800);
    rateLimiter.release();
    expect(rateLimiter.canProceed(200)).toBe(true);
    expect(rateLimiter.canProceed(201)).toBe(false);
  });

  it('should remove stale records after 60 second window', async () => {
    vi.useFakeTimers();
    const rateLimiter = new RateLimiter();
    await rateLimiter.acquire(300);
    rateLimiter.release();
    expect(rateLimiter.getStatus()).toMatchObject({ requestsInWindow: 1, tokensInWindow: 300 });

    vi.advanceTimersByTime(60_001);
    expect(rateLimiter.getStatus()).toMatchObject({ requestsInWindow: 0, tokensInWindow: 0 });
  });

  it('should allow oversized requests when window is clear', async () => {
    const rateLimiter = new RateLimiter({ maxTokensPerMinute: 1000 });
    await expect(rateLimiter.acquire(5000)).resolves.toBeUndefined();
    expect(rateLimiter.getStatus().tokensInWindow).toBe(5000);
  });
});

describe('withRateLimit', () => {
  it('should return operation result and release limiter slot', async () => {
    const rateLimiter = new RateLimiter({ maxConcurrent: 1 });
    await expect(withRateLimit(rateLimiter, async () => 'ok')).resolves.toBe('ok');
    expect(rateLimiter.getStatus().activeRequests).toBe(0);
  });

  it('should release limiter slot even when operation throws error', async () => {
    const rateLimiter = new RateLimiter({ maxConcurrent: 1 });
    await expect(withRateLimit(rateLimiter, async () => { throw new Error('failed'); })).rejects.toThrow('failed');
    expect(rateLimiter.getStatus().activeRequests).toBe(0);
  });
});