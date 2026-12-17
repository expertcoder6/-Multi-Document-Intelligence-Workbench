import rateLimit from "express-rate-limit";

export const apiRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_request, response) => {
    response.status(429).json({
      error: { code: "RATE_LIMITED", message: "Too many requests; try again shortly" },
      requestId: response.locals.requestId,
    });
  },
});

export const uploadRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (request, response) => {
    response.status(429).json({
      error: { code: "RATE_LIMITED", message: "Too many upload requests; try again shortly" },
      requestId: response.locals.requestId,
    });
  },
});

export const processingRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_request, response) => {
    response.status(429).json({
      error: { code: "RATE_LIMITED", message: "Too many document processing requests; try again shortly" },
      requestId: response.locals.requestId,
    });
  },
});
