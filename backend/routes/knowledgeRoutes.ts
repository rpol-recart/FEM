import { Router } from 'express';
import { extractGeminiErrorMessage } from '../ai/geminiClient';
import {
  addManualOntologyEntity,
  addManualOntologyRelation,
  analyzeExcelProjectDraft,
  commitExcelProjectDraft,
  deleteKnowledgeDocument,
  deleteOntologyRelation,
  getPublicKnowledgeView,
  ingestKnowledgeDocument,
  reconcileStoreTimelines,
  refineExcelProjectDraft,
  retrieveHybridKnowledge,
  updateKnowledgeDocumentMetadata,
} from '../knowledge/knowledgeEngine';
import { DEMO_KNOWLEDGE_TEMPLATES } from '../knowledge/knowledgeSeed';
import {
  validateCreateEntityRequest,
  validateCreateRelationRequest,
  validateExcelAnalyzeRequest,
  validateExcelCommitRequest,
  validateExcelRefineRequest,
  validateKnowledgeIngestRequest,
  validateKnowledgeQueryRequest,
  validateUpdateKnowledgeDocumentRequest,
} from '../validation/requestValidators';

export function createKnowledgeRouter(): Router {
  const router = Router();

  router.get('/knowledge', (_req, res) => {
    try {
      res.json({
        store: getPublicKnowledgeView(),
        demoTemplates: DEMO_KNOWLEDGE_TEMPLATES,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка загрузки базы знаний',
      });
    }
  });

  router.post('/knowledge/ingest', async (req, res) => {
    try {
      const parsed = validateKnowledgeIngestRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await ingestKnowledgeDocument(parsed.data);
      res.json({
        ...result,
        store: getPublicKnowledgeView(),
      });
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  router.post('/knowledge/reconcile', (_req, res) => {
    try {
      const summary = reconcileStoreTimelines();
      res.json({
        summary,
        store: getPublicKnowledgeView(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка пересчёта сроков действия',
      });
    }
  });

  router.post('/knowledge/query', async (req, res) => {
    try {
      const parsed = validateKnowledgeQueryRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const retrieved = await retrieveHybridKnowledge(
        parsed.data.query,
        parsed.data.project,
        6,
        {
          asOfDate: parsed.data.asOfDate,
          includeArchived: parsed.data.includeArchived,
        }
      );
      res.json(retrieved.searchResult);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  router.post('/knowledge/ontology/entity', (req, res) => {
    try {
      const parsed = validateCreateEntityRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const entity = addManualOntologyEntity(parsed.data);
      res.json({ entity, store: getPublicKnowledgeView() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка добавления сущности',
      });
    }
  });

  router.post('/knowledge/ontology/relation', (req, res) => {
    try {
      const parsed = validateCreateRelationRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const relation = addManualOntologyRelation(parsed.data);
      res.json({ relation, store: getPublicKnowledgeView() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка добавления связи',
      });
    }
  });

  router.patch('/knowledge/document/:id', (req, res) => {
    try {
      const parsed = validateUpdateKnowledgeDocumentRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const updated = updateKnowledgeDocumentMetadata(req.params.id, parsed.data);
      if (!updated) {
        res.status(404).json({ error: 'Документ не найден в базе знаний.' });
        return;
      }
      res.json({ document: updated, store: getPublicKnowledgeView() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка обновления метаданных документа',
      });
    }
  });

  router.delete('/knowledge/document/:id', (req, res) => {
    try {
      const deleted = deleteKnowledgeDocument(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Документ не найден в базе знаний.' });
        return;
      }
      res.json({ ok: true, store: getPublicKnowledgeView() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка удаления документа',
      });
    }
  });

  router.delete('/knowledge/ontology/relation/:id', (req, res) => {
    try {
      const deleted = deleteOntologyRelation(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Связь онтологии не найдена.' });
        return;
      }
      res.json({ ok: true, store: getPublicKnowledgeView() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка удаления связи онтологии',
      });
    }
  });

  router.post('/knowledge/excel/analyze', async (req, res) => {
    try {
      const parsed = validateExcelAnalyzeRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await analyzeExcelProjectDraft(parsed.data);
      res.json(result);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  router.post('/knowledge/excel/refine', async (req, res) => {
    try {
      const parsed = validateExcelRefineRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await refineExcelProjectDraft(parsed.data);
      res.json(result);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  router.post('/knowledge/excel/commit', async (req, res) => {
    try {
      const parsed = validateExcelCommitRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await commitExcelProjectDraft(parsed.data.draft);
      res.json({
        ...result,
        store: getPublicKnowledgeView(),
      });
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  return router;
}
