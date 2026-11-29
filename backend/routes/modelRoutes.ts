import { Router } from 'express';
import {
  applyProposedChangesToProject,
  computeFinancialModel,
  evaluateModelBundle,
} from '../engine/calcEngine';
import { buildLiveExcelBuffer } from '../export/excelExport';
import {
  validateApplyDiffsRequest,
  validateEvaluateModelRequest,
  validateExportXlsxRequest,
} from '../validation/requestValidators';

export function createModelRouter(): Router {
  const router = Router();

  /**
   * POST /api/model/evaluate
   * Authoritative backend evaluation of active model, scenarios, waterfalls, tornado,
   * deterministic audit, and per-diff KPI impacts.
   */
  router.post('/model/evaluate', (req, res) => {
    try {
      const parsed = validateEvaluateModelRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const { project, activeScenarioId, pendingChanges, shockPct } = parsed.data;
      const bundle = evaluateModelBundle(
        project,
        activeScenarioId,
        pendingChanges,
        shockPct
      );
      res.json(bundle);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка расчётного ядра модели',
      });
    }
  });

  /**
   * POST /api/model/apply-diffs
   * Deterministically applies accepted/pending diffs to a project on the backend.
   */
  router.post('/model/apply-diffs', (req, res) => {
    try {
      const parsed = validateApplyDiffsRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const { project, changes, includePending } = parsed.data;
      const updated = applyProposedChangesToProject(project, changes, includePending ?? false);
      res.json({ project: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка применения правок к модели',
      });
    }
  });

  /**
   * POST /api/export/xlsx
   * Generates a live Excel (.xlsx) workbook with working formulas.
   */
  router.post('/export/xlsx', async (req, res) => {
    try {
      const parsed = validateExportXlsxRequest(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const { project, activeScenarioId } = parsed.data;
      const computed = computeFinancialModel(project, activeScenarioId);
      const scenarioName =
        project.scenarios.find((s) => s.id === activeScenarioId)?.name ?? 'Базовый';

      const buffer = await buildLiveExcelBuffer(project, computed, scenarioName);
      const safeName = encodeURIComponent(`${project.id}_${activeScenarioId}.xlsx`);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка формирования Excel-файла',
      });
    }
  });

  return router;
}
