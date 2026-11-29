import { Router } from 'express';
import { runAuditAgent } from '../ai/auditAgent';
import { runChatAgent } from '../ai/chatAgent';
import { extractGeminiErrorMessage } from '../ai/geminiClient';
import { runIngestAgent } from '../ai/ingestAgent';
import {
  validateAgentAuditRequest,
  validateAgentChatRequest,
  validateAgentIngestRequest,
} from '../validation/requestValidators';

export function createAgentRouter(): Router {
  const router = Router();

  router.post('/agent/chat', async (req, res) => {
    try {
      const parsed = validateAgentChatRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await runChatAgent(parsed.data);
      res.json(result);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  router.post('/agent/ingest', async (req, res) => {
    try {
      const parsed = validateAgentIngestRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await runIngestAgent(parsed.data);
      res.json(result);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  router.post('/agent/audit', async (req, res) => {
    try {
      const parsed = validateAgentAuditRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await runAuditAgent(parsed.data);
      res.json(result);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  return router;
}
