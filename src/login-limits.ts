import type { Request, Response } from "express";
import {
  ipKeyGenerator,
  rateLimit,
  type RateLimitInfo,
} from "express-rate-limit";
import { currentEmployee } from "./authentication.js";
import { normalizeUsername } from "./employees.js";
import { sendError } from "./errors.js";

const minute = 60_000;

/** Counting starts over this long after the first attempt, failed or not. */
const windowMs = 15 * minute;

/** An IPv6 client can change its address at will, so its /56 network counts. */
function addressKey(req: Request) {
  return ipKeyGenerator(req.ip ?? "");
}

interface FailureLimit {
  limit: number;
  /** The status of the responses that count. */
  failureStatus: number;
  /** Tells the client why it is refused. */
  message: string;
  keyGenerator: (req: Request, res: Response) => string;
}

/** Refuses attempts once `limit` of them with the same key have failed. */
function limitFailures({
  limit,
  failureStatus,
  message,
  keyGenerator,
}: FailureLimit) {
  return rateLimit({
    windowMs,
    limit,
    keyGenerator,
    // Every attempt counts while it is being checked, so that parallel guesses
    // cannot exceed the limit. Unless it fails, it is then taken back.
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== failureStatus,
    legacyHeaders: false,
    handler: (req, res) => sendTooManyAttempts(req, res, message),
  });
}

function sendTooManyAttempts(req: Request, res: Response, message: string) {
  const { rateLimit } = req as Request & { rateLimit: RateLimitInfo };
  const now = Date.now();
  const resetAt = rateLimit.resetTime?.getTime() ?? now + windowMs;
  const seconds = Math.ceil((resetAt - now) / 1000);
  res.set("Retry-After", String(Math.max(seconds, 1)));
  sendError(res, 429, "too_many_attempts", message);
}

function limitLogins(limit: number, keyGenerator: (req: Request) => string) {
  return limitFailures({
    limit,
    failureStatus: 401,
    message: "Too many failed login attempts, try again later",
    keyGenerator,
  });
}

/**
 * Slows down password guessing. Only for requests whose body has been checked
 * to have a username.
 */
export function loginLimits() {
  return [
    // Comes first, so that an address that reached it adds no more usernames
    // to the counters in memory.
    limitLogins(100, addressKey),
    limitLogins(
      10,
      (req) => `${addressKey(req)} ${normalizeUsername(req.body.username)}`,
    ),
  ];
}

/**
 * Slows down guessing the current password with somebody else's session. Only
 * for routes behind `requireAuthentication` that answer a wrong password, and
 * nothing else, with 403.
 */
export function passwordChangeLimit() {
  return limitFailures({
    limit: 10,
    failureStatus: 403,
    message: "Too many wrong passwords, try again later",
    // Not the session or the address: a guesser could change either.
    keyGenerator: (_req, res) => String(currentEmployee(res).id),
  });
}
