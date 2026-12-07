import type { NextFunction, Request, Response } from "express";

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  now?: () => number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

/**
 * Simple in-memory per-IP rate limiter middleware to protect free-tier LLM quotas.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, BucketEntry>();
  const getNow = options.now ?? (() => Date.now());

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = getNow();

    // Opportunistic cleanup to keep bucket map bounded
    if (buckets.size > 1000) {
      for (const [key, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
    const existing = buckets.get(clientIp);

    if (!existing || existing.resetAt <= now) {
      buckets.set(clientIp, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: `Rate limit exceeded. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
