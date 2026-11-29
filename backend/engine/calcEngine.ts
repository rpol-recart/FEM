import type { EvaluateModelResponse } from '../../shared/contracts/api';
import type {
  DiffKpiImpact,
  FinancialProject,
  ProposedChange,
  ScenarioComparisonEntry,
} from '../../shared/contracts/model';
import {
  computeCashFlowWaterfallBridge,
  computeQuarterlyCashFlowWaterfall,
  computeTornadoSensitivity,
} from './analytics';
import { computeFinancialModel } from './coreCalculator';
import { runDeterministicAudit } from './deterministicAudit';
import { applyProposedChangesToProject } from './diffApplier';

export {
  applyProposedChangesToProject,
  computeCashFlowWaterfallBridge,
  computeFinancialModel,
  computeQuarterlyCashFlowWaterfall,
  computeTornadoSensitivity,
  runDeterministicAudit,
};

/**
 * Computes the complete server-authoritative evaluation bundle for a project:
 * Base + Active Scenario + Live Diff Preview + All Scenarios + Waterfalls + Tornado + Audit + Diff Impacts.
 */
export function evaluateModelBundle(
  project: FinancialProject,
  activeScenarioId: string,
  pendingChanges: ProposedChange[] = [],
  shockPct = 15
): EvaluateModelResponse {
  const baseScen = project.scenarios.find((s) => s.isBase) ?? project.scenarios[0];
  const baseComputed = computeFinancialModel(project, baseScen?.id ?? 'base');
  const computed = computeFinancialModel(project, activeScenarioId);

  const hasPending = pendingChanges.some((c) => c.status === 'pending');
  const previewProject = hasPending
    ? applyProposedChangesToProject(project, pendingChanges, true)
    : project;
  const previewComputed = hasPending
    ? computeFinancialModel(previewProject, activeScenarioId)
    : computed;

  const deterministicAudit = runDeterministicAudit(project, computed);

  const scenarioComparisons: ScenarioComparisonEntry[] = project.scenarios.map((sc) => {
    const calc = computeFinancialModel(project, sc.id);
    return {
      scenario: sc,
      calc,
      npvDelta: calc.kpis.npv - baseComputed.kpis.npv,
      irrDelta:
        calc.kpis.irr !== null && baseComputed.kpis.irr !== null
          ? calc.kpis.irr - baseComputed.kpis.irr
          : null,
      fcfTotal: calc.freeCashFlow.reduce((a, b) => a + b, 0),
      baseFcfTotal: baseComputed.freeCashFlow.reduce((a, b) => a + b, 0),
      baseNpv: baseComputed.kpis.npv,
    };
  });

  const waterfallQuarterly = computeQuarterlyCashFlowWaterfall(computed);
  const waterfallBridge = computeCashFlowWaterfallBridge(computed);
  const tornadoBars = computeTornadoSensitivity(project, activeScenarioId, shockPct);

  const diffImpacts: Record<string, DiffKpiImpact | null> = {};
  for (const diff of pendingChanges) {
    if (diff.status !== 'pending') continue;
    try {
      const simProject = applyProposedChangesToProject(
        project,
        [{ ...diff, status: 'accepted' }],
        false
      );
      const simScenarioId =
        diff.type === 'create_scenario' ? `sc_${diff.id}` : activeScenarioId;
      const simComputed = computeFinancialModel(simProject, simScenarioId);
      diffImpacts[diff.id] = {
        deltaNpv: simComputed.kpis.npv - computed.kpis.npv,
        deltaOpex: simComputed.kpis.totalOpex - computed.kpis.totalOpex,
        deltaCapex: simComputed.kpis.totalCapex - computed.kpis.totalCapex,
        deltaRevenue: simComputed.kpis.totalRevenue - computed.kpis.totalRevenue,
      };
    } catch {
      diffImpacts[diff.id] = null;
    }
  }

  return {
    baseComputed,
    computed,
    previewProject,
    previewComputed,
    deterministicAudit,
    scenarioComparisons,
    waterfallQuarterly,
    waterfallBridge,
    tornadoBars,
    diffImpacts,
  };
}
