import type { ErrorRequestHandler, RequestHandler, Response } from "express";

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
) {
  res.status(status).json({ error: { code, message } });
}

export const notFoundHandler: RequestHandler = (req, res) => {
  sendError(res, 404, "not_found", `Route ${req.method} ${req.path} not found`);
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  // Requests that Express or the body parser could not read. These errors can
  // quote the request body, passwords included, so they are never logged.
  if (!res.headersSent && err?.status >= 400 && err?.status < 500) {
    sendError(res, err.status, "invalid_input", "Malformed request");
    return;
  }
  console.error(err);
  if (res.headersSent) {
    // Too late to send a JSON body; let Express close the connection.
    next(err);
    return;
  }
  sendError(res, 500, "internal", "Internal Server Error");
};
