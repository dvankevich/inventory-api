import type { Request, Response } from "express";
import { sendError } from "./errors.js";

/**
 * Whether the request comes from our own web client. Otherwise it may be forged
 * by another site, and a 403 has been sent.
 */
export function checkOrigin(req: Request, res: Response, publicOrigin: string) {
  if (req.get("Origin") === publicOrigin) {
    return true;
  }
  sendError(res, 403, "invalid_origin", "Origin not allowed");
  return false;
}
