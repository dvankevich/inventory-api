import type { Request, Response } from "express";
import {
  ipKeyGenerator,
  rateLimit,
  type RateLimitInfo,
} from "express-rate-limit";
import { normalizeUsername } from "./employees.js";
import { sendError } from "./errors.js";

const minute = 60_000;

/** Counting starts over this long after the first attempt, failed or not. */
const windowMs = 15 * minute;

/** An IPv6 client can change its address at will, so its /56 network counts. */
function addressKey(req: Request) {
  return ipKeyGenerator(req.ip ?? "");
}

/** Refuses attempts once `limit` logins with the same key have failed. */
function limitFailures(limit: number, keyGenerator: (req: Request) => string) {
  return rateLimit({
    windowMs,
    limit,
    keyGenerator,
    // Every attempt counts while it is being checked, so that parallel guesses
    // cannot exceed the limit. Unless it fails with 401, it is then taken back.
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    legacyHeaders: false,
    handler: sendTooManyAttempts,
  });
}

function sendTooManyAttempts(req: Request, res: Response) {
  const { rateLimit } = req as Request & { rateLimit: RateLimitInfo };
  const now = Date.now();
  const resetAt = rateLimit.resetTime?.getTime() ?? now + windowMs;
  const seconds = Math.ceil((resetAt - now) / 1000);
  res.set("Retry-After", String(Math.max(seconds, 1)));
  sendError(
    res,
    429,
    "too_many_attempts",
    "Too many failed login attempts, try again later",
  );
}

/**
 * Slows down password guessing. Only for requests whose body has been checked
 * to have a username.
 */
export function loginLimits() {
  return [
    // Comes first, so that an address that reached it adds no more usernames
    // to the counters in memory.
    limitFailures(100, addressKey),
    limitFailures(
      10,
      (req) => `${addressKey(req)} ${normalizeUsername(req.body.username)}`,
    ),
  ];
}
