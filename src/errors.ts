import type { ErrorRequestHandler, RequestHandler } from "express";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: {
      code: "not_found",
      message: `Route ${req.method} ${req.path} not found`,
    },
  });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  console.error(err);
  if (res.headersSent) {
    // Too late to send a JSON body; let Express close the connection.
    next(err);
    return;
  }
  res.status(500).json({
    error: { code: "internal", message: "Internal Server Error" },
  });
};
