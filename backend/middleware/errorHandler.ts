import type { ErrorRequestHandler, RequestHandler } from 'express';

interface BodyParserError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

/**
 * Ensures unmatched /api/* routes always return a structured JSON 404
 * instead of falling through to the frontend SPA index.html.
 */
export const apiNotFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: `Маршрут API не найден: ${req.method} ${req.originalUrl}`,
  });
};

/**
 * Global JSON error handler for Express /api routes.
 * Translates malformed JSON payloads, oversized bodies, and unexpected errors into JSON responses.
 */
export const apiErrorHandler: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const bpErr = err as BodyParserError | undefined;
  if (bpErr?.type === 'entity.too.large' || bpErr?.status === 413) {
    res.status(413).json({
      error: 'Размер передаваемого файла или запроса превышает допустимый лимит (15 МБ).',
    });
    return;
  }

  if (err instanceof SyntaxError && (bpErr?.status === 400 || bpErr?.statusCode === 400)) {
    res.status(400).json({
      error: 'Некорректный формат JSON в теле запроса.',
    });
    return;
  }

  const status =
    typeof bpErr?.status === 'number' && bpErr.status >= 400 && bpErr.status < 600
      ? bpErr.status
      : 500;
  const message =
    err instanceof Error && err.message ? err.message : 'Внутренняя ошибка сервера';

  res.status(status).json({ error: message });
};
