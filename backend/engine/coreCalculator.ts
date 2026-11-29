import {
  ComputedModelResult,
  DepreciationBreakdownItem,
  FinancialProject,
  ModelKPIs,
  PERIODS,
  ScenarioModifier,
} from '../../shared/contracts/model';
import { shiftSchedule } from './diffApplier';
import { evaluateSafeFormula } from './safeFormula';

const Q_COUNT = PERIODS.length;

function getScalarParam(
  project: FinancialProject,
  overrides: Record<string, number | number[]>,
  id: string,
  fallback = 0
): number {
  const ov = overrides[id];
  if (typeof ov === 'number') return ov;
  const p = project.parameters.find((x) => x.id === id);
  if (!p) return fallback;
  return typeof p.value === 'number' ? p.value : p.value[0] ?? fallback;
}

function getQuarterlyParam(
  project: FinancialProject,
  overrides: Record<string, number | number[]>,
  id: string,
  fallback = 0
): number[] {
  const ov = overrides[id];
  if (Array.isArray(ov)) {
    return Array.from({ length: Q_COUNT }, (_, i) => ov[i] ?? ov[ov.length - 1] ?? fallback);
  }
  if (typeof ov === 'number') {
    return Array.from({ length: Q_COUNT }, () => ov);
  }
  const p = project.parameters.find((x) => x.id === id);
  if (!p) return Array.from({ length: Q_COUNT }, () => fallback);
  if (Array.isArray(p.value)) {
    const arr = p.value;
    return Array.from({ length: Q_COUNT }, (_, i) => arr[i] ?? arr[arr.length - 1] ?? fallback);
  }
  return Array.from({ length: Q_COUNT }, () => p.value as number);
}

function calculateAnnualizedIRR(quarterlyCashFlows: number[]): number | null {
  const hasNeg = quarterlyCashFlows.some((c) => c < -1e-6);
  const hasPos = quarterlyCashFlows.some((c) => c > 1e-6);
  if (!hasNeg || !hasPos) return null;

  const npvAt = (rQuarterly: number): number => {
    let sum = 0;
    for (let t = 0; t < quarterlyCashFlows.length; t++) {
      sum += quarterlyCashFlows[t] / Math.pow(1 + rQuarterly, t);
    }
    return sum;
  };

  let low = -0.45;
  let high = 2.0;
  let fLow = npvAt(low);
  let fHigh = npvAt(high);

  if (fLow * fHigh > 0) {
    high = 5.0;
    fHigh = npvAt(high);
    if (fLow * fHigh > 0) return null;
  }

  for (let iter = 0; iter < 80; iter++) {
    const mid = (low + high) / 2;
    const fMid = npvAt(mid);
    if (Math.abs(fMid) < 1e-7) {
      const annual = (Math.pow(1 + mid, 4) - 1) * 100;
      return Number.isFinite(annual) ? annual : null;
    }
    if (fLow * fMid <= 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }

  const rQ = (low + high) / 2;
  const annual = (Math.pow(1 + rQ, 4) - 1) * 100;
  return Number.isFinite(annual) ? annual : null;
}

function calculatePaybackQuarters(cumulativeCF: number[]): number | null {
  let wasNegative = false;
  for (let i = 0; i < cumulativeCF.length; i++) {
    if (cumulativeCF[i] < 0) {
      wasNegative = true;
    } else if (wasNegative && cumulativeCF[i] >= 0) {
      if (i === 0) return 0;
      const prev = cumulativeCF[i - 1];
      const curr = cumulativeCF[i];
      const fraction = curr - prev > 1e-9 ? Math.abs(prev) / (curr - prev) : 0;
      return i + fraction;
    }
  }
  return null;
}

/**
 * Deterministic Core Engine (Layer 3):
 * Takes Layer 1 (Parameters) + Layer 2 (CAPEX, OPEX) + Scenario Modifier
 * and deterministically calculates Revenue, EBITDA, Taxes, VAT, CashFlow, NPV, IRR, Payback.
 */
export function computeFinancialModel(
  project: FinancialProject,
  scenarioId?: string,
  extraOverrides?: {
    paramOverrides?: Record<string, number | number[]>;
    capexMultiplier?: number;
    revenueMultiplier?: number;
  }
): ComputedModelResult {
  const scenario: ScenarioModifier | undefined =
    project.scenarios.find((s) => s.id === scenarioId) ?? project.scenarios[0];

  const overrides: Record<string, number | number[]> = {
    ...(scenario?.parameterOverrides ?? {}),
    ...(extraOverrides?.paramOverrides ?? {}),
  };

  const capexMult = (scenario?.capexMultiplier ?? 1) * (extraOverrides?.capexMultiplier ?? 1);
  const capexDelay = scenario?.capexDelayQuarters ?? 0;
  const revMult = (scenario?.revenueMultiplier ?? 1) * (extraOverrides?.revenueMultiplier ?? 1);

  const discountRateAnnual = getScalarParam(project, overrides, 'discount_rate', 18);
  const vatRate = getScalarParam(project, overrides, 'vat_rate', 20);
  const profitTaxRate = getScalarParam(project, overrides, 'profit_tax_rate', 25);
  const inflationRate = getScalarParam(project, overrides, 'inflation_rate', 7);

  const hasRampUpParam = project.parameters.some((p) => p.id === 'ramp_up');
  let rampUp = hasRampUpParam
    ? getQuarterlyParam(project, overrides, 'ramp_up', 0)
    : Array<number>(Q_COUNT).fill(100);
  if (capexDelay > 0 && hasRampUpParam) {
    rampUp = shiftSchedule(rampUp, capexDelay);
  }

  const inflationFactor = Array.from({ length: Q_COUNT }, (_, q) => {
    const yearIndex = Math.floor(q / 4);
    return Math.pow(1 + inflationRate / 100, yearIndex);
  });

  const buildParamScope = (q: number): Record<string, number> => {
    const scope: Record<string, number> = {
      q,
      rampUp: rampUp[q],
      inflationFactor: inflationFactor[q],
    };
    for (const p of project.parameters) {
      const ov = overrides[p.id];
      const raw = ov !== undefined ? ov : p.value;
      if (Array.isArray(raw)) {
        const shifted =
          capexDelay > 0 && (p.id === 'ramp_up' || /ramp|load|util|osvoen/i.test(p.id))
            ? shiftSchedule(raw, capexDelay)
            : raw;
        scope[p.id] = shifted[q] ?? shifted[shifted.length - 1] ?? 0;
      } else {
        scope[p.id] = raw;
      }
    }
    return scope;
  };

  const volume = Array<number>(Q_COUNT).fill(0);
  const volumeByStream: Record<string, number[]> = {};
  const revenueByStream: Record<string, number[]> = {};
  const revenueExclVat = Array<number>(Q_COUNT).fill(0);
  const revenueInclVat = Array<number>(Q_COUNT).fill(0);
  const revenueOutputVat = Array<number>(Q_COUNT).fill(0);

  const streams = project.revenueStreams ?? [];
  if (streams.length > 0) {
    for (const stream of streams) {
      const sVol = Array<number>(Q_COUNT).fill(0);
      const sRev = Array<number>(Q_COUNT).fill(0);
      for (let q = 0; q < Q_COUNT; q++) {
        const scope = buildParamScope(q);
        const vq = stream.volumeFormula
          ? Math.max(0, evaluateSafeFormula(stream.volumeFormula, scope))
          : 0;
        sVol[q] = vq;
        scope.volume = vq;
        scope.streamVolume = vq;
        const rq = Math.max(0, evaluateSafeFormula(stream.formula, scope)) * revMult;
        sRev[q] = rq;

        volume[q] += vq;
        revenueExclVat[q] += rq;
        const outVat = rq * ((stream.vatRate ?? vatRate) / 100);
        revenueOutputVat[q] += outVat;
        revenueInclVat[q] += rq + outVat;
      }
      volumeByStream[stream.id] = sVol;
      revenueByStream[stream.id] = sRev;
    }
  } else {
    const linesCount = getScalarParam(project, overrides, 'lines_count', 0);
    const capacityPerLine = getScalarParam(project, overrides, 'capacity_per_line', 0);
    const unitPrice = getScalarParam(project, overrides, 'unit_price', 0);
    for (let q = 0; q < Q_COUNT; q++) {
      volume[q] = linesCount * capacityPerLine * (rampUp[q] / 100);
      revenueExclVat[q] = ((volume[q] * unitPrice) / 1000) * inflationFactor[q] * revMult;
      const outVat = revenueExclVat[q] * (vatRate / 100);
      revenueOutputVat[q] = outVat;
      revenueInclVat[q] = revenueExclVat[q] + outVat;
    }
  }

  const capexByItem: Record<string, number[]> = {};
  const capexTotalExclVat = Array<number>(Q_COUNT).fill(0);
  const capexCashOutInclVat = Array<number>(Q_COUNT).fill(0);
  const capexInputVat = Array<number>(Q_COUNT).fill(0);
  const depreciation = Array<number>(Q_COUNT).fill(0);
  const depreciationByItem: DepreciationBreakdownItem[] = [];

  for (const item of project.capex) {
    let sched = item.schedule.slice(0, Q_COUNT).map((v) => v * capexMult);
    while (sched.length < Q_COUNT) sched.push(0);
    if (capexDelay > 0) {
      sched = shiftSchedule(sched, capexDelay);
    }
    capexByItem[item.id] = sched;

    let lastSpendQ = -1;
    let totalItemCapex = 0;
    for (let q = 0; q < Q_COUNT; q++) {
      const amt = sched[q];
      capexTotalExclVat[q] += amt;
      totalItemCapex += amt;
      if (amt > 0) lastSpendQ = q;

      const vatAmt = amt * (item.vatRate / 100);
      capexInputVat[q] += vatAmt;

      const payQ = q + (item.paymentDelayQuarters ?? 0);
      if (payQ >= 0 && payQ < Q_COUNT) {
        capexCashOutInclVat[payQ] += amt + vatAmt;
      }
    }

    const itemDeprValues = Array<number>(Q_COUNT).fill(0);
    let startDeprQ: number = Q_COUNT;
    let deprPerQuarter = 0;
    if (totalItemCapex > 0 && item.depreciationYears > 0 && lastSpendQ >= 0) {
      startDeprQ = Math.min(lastSpendQ + 1, Q_COUNT);
      deprPerQuarter = totalItemCapex / (item.depreciationYears * 4);
      for (let q = startDeprQ; q < Q_COUNT; q++) {
        depreciation[q] += deprPerQuarter;
        itemDeprValues[q] = deprPerQuarter;
      }
    }
    depreciationByItem.push({
      itemId: item.id,
      name: item.name,
      totalCapexExclVat: totalItemCapex,
      depreciationYears: item.depreciationYears,
      startDeprQ,
      quarterlyDepr: deprPerQuarter,
      values: itemDeprValues,
    });
  }

  const opexByItem: Record<string, number[]> = {};
  const opexTotalExclVat = Array<number>(Q_COUNT).fill(0);
  const opexCashOutInclVat = Array<number>(Q_COUNT).fill(0);
  const opexInputVat = Array<number>(Q_COUNT).fill(0);

  for (const item of project.opex) {
    const rowVals = Array<number>(Q_COUNT).fill(0);
    for (let q = 0; q < Q_COUNT; q++) {
      let val = 0;
      if (item.fixedSchedule && item.fixedSchedule.length > 0 && !item.formula) {
        val = item.fixedSchedule[q] ?? 0;
      } else {
        const scope: Record<string, number> = {
          ...buildParamScope(q),
          volume: volume[q],
          revenue: revenueExclVat[q],
        };
        for (const sId of Object.keys(revenueByStream)) {
          scope[sId] = revenueByStream[sId][q];
        }
        val = Math.max(0, evaluateSafeFormula(item.formula, scope));
      }
      rowVals[q] = val;
      opexTotalExclVat[q] += val;
      const vatAmt = val * (item.vatRate / 100);
      opexInputVat[q] += vatAmt;
      opexCashOutInclVat[q] += val + vatAmt;
    }
    opexByItem[item.id] = rowVals;
  }

  const ebitda = Array<number>(Q_COUNT).fill(0);
  const ebitdaMargin = Array<number>(Q_COUNT).fill(0);
  const ebit = Array<number>(Q_COUNT).fill(0);
  const profitTax = Array<number>(Q_COUNT).fill(0);
  const vatBalance = Array<number>(Q_COUNT).fill(0);
  const operatingCashFlow = Array<number>(Q_COUNT).fill(0);
  const investingCashFlow = Array<number>(Q_COUNT).fill(0);
  const freeCashFlow = Array<number>(Q_COUNT).fill(0);
  const cumulativeCashFlow = Array<number>(Q_COUNT).fill(0);

  let accumulatedTaxLoss = 0;
  let runningCash = 0;

  for (let q = 0; q < Q_COUNT; q++) {
    ebitda[q] = revenueExclVat[q] - opexTotalExclVat[q];
    ebitdaMargin[q] = revenueExclVat[q] > 0.01 ? (ebitda[q] / revenueExclVat[q]) * 100 : 0;
    ebit[q] = ebitda[q] - depreciation[q];

    if (ebit[q] < 0) {
      accumulatedTaxLoss += Math.abs(ebit[q]);
      profitTax[q] = 0;
    } else {
      const offset = Math.min(accumulatedTaxLoss, ebit[q] * 0.5);
      accumulatedTaxLoss -= offset;
      const taxable = Math.max(0, ebit[q] - offset);
      profitTax[q] = taxable * (profitTaxRate / 100);
    }

    const outputVat = revenueOutputVat[q];
    const inputVat = opexInputVat[q] + capexInputVat[q];
    const netVatFlow = inputVat - outputVat;
    vatBalance[q] = netVatFlow;

    operatingCashFlow[q] =
      revenueInclVat[q] - opexCashOutInclVat[q] - profitTax[q] + vatBalance[q];

    investingCashFlow[q] = -capexCashOutInclVat[q];

    freeCashFlow[q] = operatingCashFlow[q] + investingCashFlow[q];
    runningCash += freeCashFlow[q];
    cumulativeCashFlow[q] = runningCash;
  }

  const quarterlyDiscount = Math.pow(1 + discountRateAnnual / 100, 1 / 4) - 1;
  const npv = freeCashFlow.reduce(
    (acc, cf, t) => acc + cf / Math.pow(1 + quarterlyDiscount, t),
    0
  );
  const irr = calculateAnnualizedIRR(freeCashFlow);
  const paybackQuarters = calculatePaybackQuarters(cumulativeCashFlow);

  let minCashBalance = Infinity;
  let minCashQuarter: string | null = null;
  cumulativeCashFlow.forEach((v, i) => {
    if (v < minCashBalance) {
      minCashBalance = v;
      minCashQuarter = PERIODS[i];
    }
  });
  if (!Number.isFinite(minCashBalance)) minCashBalance = 0;

  const totalCapex = capexTotalExclVat.reduce((a, b) => a + b, 0);
  const totalOpex = opexTotalExclVat.reduce((a, b) => a + b, 0);
  const totalRevenue = revenueExclVat.reduce((a, b) => a + b, 0);
  const totalEbitda = ebitda.reduce((a, b) => a + b, 0);
  const avgEbitdaMargin = totalRevenue > 0.01 ? (totalEbitda / totalRevenue) * 100 : 0;

  const kpis: ModelKPIs = {
    npv,
    irr,
    paybackQuarters,
    minCashBalance,
    minCashQuarter,
    totalCapex,
    totalOpex,
    totalRevenue,
    avgEbitdaMargin,
  };

  return {
    periods: PERIODS,
    volume,
    volumeByStream,
    rampUp,
    inflationFactor,
    revenueByStream,
    revenueExclVat,
    revenueInclVat,
    revenueOutputVat,
    capexByItem,
    capexTotalExclVat,
    capexCashOutInclVat,
    capexInputVat,
    depreciation,
    depreciationByItem,
    opexByItem,
    opexTotalExclVat,
    opexCashOutInclVat,
    opexInputVat,
    ebitda,
    ebitdaMargin,
    ebit,
    profitTax,
    vatBalance,
    operatingCashFlow,
    investingCashFlow,
    freeCashFlow,
    cumulativeCashFlow,
    kpis,
  };
}
