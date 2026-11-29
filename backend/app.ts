import express from 'express';
import { BACKEND_CONFIG } from './config';
import { apiErrorHandler, apiNotFoundHandler } from './middleware/errorHandler';
import { createAgentRouter } from './routes/agentRoutes';
import { createKnowledgeRouter } from './routes/knowledgeRoutes';
import { createModelRouter } from './routes/modelRoutes';

/**
 * Creates the pure Backend Express application (Calculation Engine + AI Agents + Knowledge Layer).
 * Completely decoupled from Frontend/Vite; ready to be replaced 1:1 by another backend runtime.
 */
export function createBackendApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: BACKEND_CONFIG.jsonBodyLimit }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: BACKEND_CONFIG.serviceName });
  });

  app.use('/api', createModelRouter());
  app.use('/api', createAgentRouter());
  app.use('/api', createKnowledgeRouter());

  // Unmatched /api/* routes return structured JSON 404 rather than SPA HTML
  app.use('/api', apiNotFoundHandler);
  // Global JSON error handler for malformed payloads and unexpected errors
  app.use('/api', apiErrorHandler);

  return app;
}
