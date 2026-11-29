import {
  AuditFinding,
  ComputedModelResult,
  FinancialProject,
  ModelKPIs,
  PERIODS,
  ProposedChange,
  ScenarioModifier,
  TornadoBar,
  WaterfallStep,
} from '../types/model';
import { evaluateSafeFormula, extractFormulaIdentifiers } from './safeFormula';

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

function shiftSchedule(arr: number[], shift: number): number[] {
  if (!shift || shift === 0) return [...arr];
  const out = Array(Q_COUNT).fill(0);
  for (let i = 0; i < Q_COUNT; i++) {
    const target = i + shift;
    if (target >= 0 && target < Q_COUNT) {
      out[target] += arr[i];
    }
  }
  return out;
}

/**
 * Computes annualized IRR from quarterly cash flows using bisection + Newton refinement.
 */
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

  // Search bracket for quarterly rate r in [-0.45, 2.0]
  let low = -0.45;
  let high = 2.0;
  let fLow = npvAt(low);
  let fHigh = npvAt(high);

  if (fLow * fHigh > 0) {
    // Try expanding upper bound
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
  // Find first quarter where cumulative CF becomes >= 0 after being negative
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
 * Apply pending or accepted AI diffs onto a cloned FinancialProject so we can compute live preview deltas.
 */
export function applyProposedChangesToProject(
  project: FinancialProject,
  changes: ProposedChange[],
  includePending = true
): FinancialProject {
  const clone: FinancialProject = JSON.parse(JSON.stringify(project));

  const active = changes.filter((c) =>
    includePending ? c.status === 'pending' || c.status === 'accepted' : c.status === 'accepted'
  );

  for (const ch of active) {
    if (ch.type === 'update_parameter' && ch.targetId && ch.newValue !== undefined) {
      const param = clone.parameters.find((p) => p.id === ch.targetId);
      if (param) {
        param.value = ch.newValue;
        param.origin = ch.status === 'pending' ? 'ai_proposed' : 'input';
        if (ch.sourceRef) param.sourceRef = ch.sourceRef;
      }
    } else if (ch.type === 'add_parameter' && ch.newParameter) {
      const exists = clone.parameters.find((p) => p.id === ch.newParameter!.id);
      if (!exists) {
        clone.parameters.push({
          ...ch.newParameter,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'input',
          sourceRef: ch.sourceRef ?? ch.newParameter.sourceRef,
        });
      }
    } else if (ch.type === 'update_capex_schedule' && ch.targetId && Array.isArray(ch.newValue)) {
      const item = clone.capex.find((c) => c.id === ch.targetId);
      if (item) {
        item.schedule = ch.newValue.slice(0, Q_COUNT);
        while (item.schedule.length < Q_COUNT) item.schedule.push(0);
        item.origin = ch.status === 'pending' ? 'ai_proposed' : 'input';
        if (ch.sourceRef) item.sourceRef = ch.sourceRef;
      }
    } else if (ch.type === 'add_capex' && ch.newCapexItem) {
      const exists = clone.capex.some((c) => c.id === ch.newCapexItem!.id);
      if (!exists) {
        const sched = (ch.newCapexItem.schedule ?? []).slice(0, Q_COUNT);
        while (sched.length < Q_COUNT) sched.push(0);
        clone.capex.push({
          ...ch.newCapexItem,
          schedule: sched,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'input',
          sourceRef: ch.sourceRef ?? ch.newCapexItem.sourceRef,
        });
      }
    } else if (ch.type === 'add_opex' && ch.newOpexItem) {
      const exists = clone.opex.some((o) => o.id === ch.newOpexItem!.id);
      if (!exists) {
        clone.opex.push({
          ...ch.newOpexItem,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'link',
          sourceRef: ch.sourceRef ?? ch.newOpexItem.sourceRef,
        });
      }
    } else if (ch.type === 'update_opex_formula' && ch.targetId && ch.newFormula) {
      const op = clone.opex.find((o) => o.id === ch.targetId);
      if (op) {
        op.formula = ch.newFormula;
        op.origin = ch.status === 'pending' ? 'ai_proposed' : 'link';
        if (ch.sourceRef) op.sourceRef = ch.sourceRef;
      }
    } else if (ch.type === 'shift_capex_quarters' && typeof ch.shiftQuarters === 'number') {
      const shift = Math.round(ch.shiftQuarters);
      clone.capex.forEach((c) => {
        c.schedule = shiftSchedule(c.schedule, shift);
        if (ch.status === 'pending') c.origin = 'ai_proposed';
      });
      // Also shift ramp_up schedule by the same construction delay
      const rampParam = clone.parameters.find((p) => p.id === 'ramp_up');
      if (rampParam && Array.isArray(rampParam.value)) {
        rampParam.value = shiftSchedule(rampParam.value, shift);
        if (ch.status === 'pending') rampParam.origin = 'ai_proposed';
      }
    } else if (ch.type === 'scale_capex_percent' && typeof ch.scalePercent === 'number') {
      const factor = 1 + ch.scalePercent / 100;
      clone.capex.forEach((c) => {
        if (!ch.targetId || c.id === ch.targetId) {
          c.schedule = c.schedule.map((v) => Math.round(v * factor * 100) / 100);
          if (ch.status === 'pending') c.origin = 'ai_proposed';
        }
      });
    } else if (ch.type === 'create_scenario' && ch.newScenario) {
      const id = `sc_${ch.id}`;
      if (!clone.scenarios.some((s) => s.id === id)) {
        clone.scenarios.push({ id, ...ch.newScenario });
      }
    }
  }

  return clone;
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

  // Macro & production parameters
  const linesCount = getScalarParam(project, overrides, 'lines_count', 3);
  const capacityPerLine = getScalarParam(project, overrides, 'capacity_per_line', 45);
  const unitPrice = getScalarParam(project, overrides, 'unit_price', 1150);
  const discountRateAnnual = getScalarParam(project, overrides, 'discount_rate', 18);
  const vatRate = getScalarParam(project, overrides, 'vat_rate', 20);
  const profitTaxRate = getScalarParam(project, overrides, 'profit_tax_rate', 25);
  const inflationRate = getScalarParam(project, overrides, 'inflation_rate', 7);

  let rampUp = getQuarterlyParam(project, overrides, 'ramp_up', 0);
  if (capexDelay > 0) {
    rampUp = shiftSchedule(rampUp, capexDelay);
  }

  const inflationFactor = Array.from({ length: Q_COUNT }, (_, q) => {
    const yearIndex = Math.floor(q / 4);
    return Math.pow(1 + inflationRate / 100, yearIndex);
  });

  // Volume (тыс. ед.) & Revenue (млн ₽)
  const volume = Array.from({ length: Q_COUNT }, (_, q) => {
    return linesCount * capacityPerLine * (rampUp[q] / 100);
  });

  const revenueExclVat = Array.from({ length: Q_COUNT }, (_, q) => {
    // volume (тыс. ед.) * unitPrice (руб./ед.) / 1000 => млн руб.
    return ((volume[q] * unitPrice) / 1000) * inflationFactor[q] * revMult;
  });

  const revenueInclVat = revenueExclVat.map((r) => r * (1 + vatRate / 100));

  // CAPEX schedule, Cash Outflow (with VAT + payment delay) & Straight-Line Depreciation
  const capexByItem: Record<string, number[]> = {};
  const capexTotalExclVat = Array(Q_COUNT).fill(0);
  const capexCashOutInclVat = Array(Q_COUNT).fill(0);
  const capexInputVat = Array(Q_COUNT).fill(0);
  const depreciation = Array(Q_COUNT).fill(0);

  for (const item of project.capex) {
    let sched = item.schedule.slice(0, Q_COUNT).map((v) => v * capexMult);
    while (sched.length < Q_COUNT) sched.push(0);
    if (capexDelay > 0) {
      sched = shiftSchedule(sched, capexDelay);
    }
    capexByItem[item.id] = sched;

    // Commissioning quarter: quarter after last positive spend (or first positive spend + 1)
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

    if (totalItemCapex > 0 && item.depreciationYears > 0 && lastSpendQ >= 0) {
      const startDeprQ = Math.min(lastSpendQ + 1, Q_COUNT);
      const deprPerQuarter = totalItemCapex / (item.depreciationYears * 4);
      for (let q = startDeprQ; q < Q_COUNT; q++) {
        depreciation[q] += deprPerQuarter;
      }
    }
  }

  // OPEX evaluation via Safe Deterministic Formula Engine
  const opexByItem: Record<string, number[]> = {};
  const opexTotalExclVat = Array(Q_COUNT).fill(0);
  const opexCashOutInclVat = Array(Q_COUNT).fill(0);
  const opexInputVat = Array(Q_COUNT).fill(0);

  for (const item of project.opex) {
    const rowVals = Array(Q_COUNT).fill(0);
    for (let q = 0; q < Q_COUNT; q++) {
      let val = 0;
      if (item.fixedSchedule && item.fixedSchedule.length > 0 && !item.formula) {
        val = item.fixedSchedule[q] ?? 0;
      } else {
        // Build variable scope for quarter q
        const scope: Record<string, number> = {
          q,
          volume: volume[q],
          revenue: revenueExclVat[q],
          rampUp: rampUp[q],
          inflationFactor: inflationFactor[q],
        };
        for (const p of project.parameters) {
          const ov = overrides[p.id];
          const raw = ov !== undefined ? ov : p.value;
          scope[p.id] = Array.isArray(raw) ? raw[q] ?? raw[raw.length - 1] ?? 0 : raw;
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

  // EBITDA, EBIT, Profit Tax (with tax loss carry-forward), VAT Balance
  const ebitda = Array(Q_COUNT).fill(0);
  const ebitdaMargin = Array(Q_COUNT).fill(0);
  const ebit = Array(Q_COUNT).fill(0);
  const profitTax = Array(Q_COUNT).fill(0);
  const vatBalance = Array(Q_COUNT).fill(0);
  const operatingCashFlow = Array(Q_COUNT).fill(0);
  const investingCashFlow = Array(Q_COUNT).fill(0);
  const freeCashFlow = Array(Q_COUNT).fill(0);
  const cumulativeCashFlow = Array(Q_COUNT).fill(0);

  let accumulatedTaxLoss = 0;
  let runningCash = 0;

  for (let q = 0; q < Q_COUNT; q++) {
    ebitda[q] = revenueExclVat[q] - opexTotalExclVat[q];
    ebitdaMargin[q] = revenueExclVat[q] > 0.01 ? (ebitda[q] / revenueExclVat[q]) * 100 : 0;
    ebit[q] = ebitda[q] - depreciation[q];

    // Tax with loss carry-forward (Russian NK RF simplified rule: up to 50% taxable base offset)
    if (ebit[q] < 0) {
      accumulatedTaxLoss += Math.abs(ebit[q]);
      profitTax[q] = 0;
    } else {
      const offset = Math.min(accumulatedTaxLoss, ebit[q] * 0.5);
      accumulatedTaxLoss -= offset;
      const taxable = Math.max(0, ebit[q] - offset);
      profitTax[q] = taxable * (profitTaxRate / 100);
    }

    // VAT: Output VAT minus Input VAT (from OPEX + CAPEX)
    // Positive netVatToPay means cash outflow to tax authority -> negative in CashFlow
    const outputVat = revenueExclVat[q] * (vatRate / 100);
    const inputVat = opexInputVat[q] + capexInputVat[q];
    const netVatFlow = inputVat - outputVat; // positive = VAT refund inflow, negative = VAT payment outflow
    vatBalance[q] = netVatFlow;

    // Operating Cash Flow = Revenue (incl VAT) - OPEX (incl VAT) - Profit Tax + VAT Balance
    operatingCashFlow[q] =
      revenueInclVat[q] - opexCashOutInclVat[q] - profitTax[q] + vatBalance[q];

    // Investing Cash Flow = -CAPEX (incl VAT, payment schedule)
    investingCashFlow[q] = -capexCashOutInclVat[q];

    freeCashFlow[q] = operatingCashFlow[q] + investingCashFlow[q];
    runningCash += freeCashFlow[q];
    cumulativeCashFlow[q] = runningCash;
  }

  // KPIs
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
    rampUp,
    inflationFactor,
    revenueExclVat,
    revenueInclVat,
    capexByItem,
    capexTotalExclVat,
    capexCashOutInclVat,
    depreciation,
    opexByItem,
    opexTotalExclVat,
    opexCashOutInclVat,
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

/**
 * Deterministic Sensitivity Analysis (Tornado Chart data).
 * Perturbs key project drivers and measures exact NPV delta.
 */
export function computeTornadoSensitivity(
  project: FinancialProject,
  scenarioId?: string,
  shockPct = 15
): TornadoBar[] {
  const baseResult = computeFinancialModel(project, scenarioId);
  const baseNpv = baseResult.kpis.npv;

  const scenario = project.scenarios.find((s) => s.id === scenarioId) ?? project.scenarios[0];
  const baseOverrides = scenario?.parameterOverrides ?? {};

  const getBaseNum = (id: string, fallback: number): number => {
    const ov = baseOverrides[id];
    if (typeof ov === 'number') return ov;
    const p = project.parameters.find((x) => x.id === id);
    return p && typeof p.value === 'number' ? p.value : fallback;
  };

  const downFactor = 1 - shockPct / 100;
  const upFactor = 1 + shockPct / 100;
  const waccShift = Math.max(1, Math.round(shockPct / 5));

  const unitPriceBase = getBaseNum('unit_price', 1150);
  const rawCostBase = getBaseNum('raw_cost_per_unit', 460);
  const capPerLineBase = getBaseNum('capacity_per_line', 45);
  const avgSalaryBase = getBaseNum('avg_salary', 110);
  const waccBase = getBaseNum('discount_rate', 18);
  const baseCapexTotal = baseResult.kpis.totalCapex;

  const pctLabel = `±${shockPct}%`;

  const tests: Array<{
    driverId: string;
    driverName: string;
    deltaLabel: string;
    lowParamLabel: string;
    highParamLabel: string;
    lowRun: () => number;
    highRun: () => number;
  }> = [
    {
      driverId: 'unit_price',
      driverName: 'Отпускная цена',
      deltaLabel: pctLabel,
      lowParamLabel: `${formatNumberRu(unitPriceBase * downFactor, 0)} ₽/ед.`,
      highParamLabel: `${formatNumberRu(unitPriceBase * upFactor, 0)} ₽/ед.`,
      lowRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { unit_price: unitPriceBase * downFactor },
        }).kpis.npv,
      highRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { unit_price: unitPriceBase * upFactor },
        }).kpis.npv,
    },
    {
      driverId: 'raw_cost_per_unit',
      driverName: 'Цена сырья на ед.',
      deltaLabel: pctLabel,
      lowParamLabel: `${formatNumberRu(rawCostBase * upFactor, 0)} ₽/ед.`,
      highParamLabel: `${formatNumberRu(rawCostBase * downFactor, 0)} ₽/ед.`,
      lowRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { raw_cost_per_unit: rawCostBase * upFactor },
        }).kpis.npv,
      highRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { raw_cost_per_unit: rawCostBase * downFactor },
        }).kpis.npv,
    },
    {
      driverId: 'capex_total',
      driverName: 'Бюджет CAPEX',
      deltaLabel: pctLabel,
      lowParamLabel: `${formatNumberRu(baseCapexTotal * upFactor, 1)} млн ₽`,
      highParamLabel: `${formatNumberRu(baseCapexTotal * downFactor, 1)} млн ₽`,
      lowRun: () =>
        computeFinancialModel(project, scenarioId, { capexMultiplier: upFactor }).kpis.npv,
      highRun: () =>
        computeFinancialModel(project, scenarioId, { capexMultiplier: downFactor }).kpis.npv,
    },
    {
      driverId: 'capacity_per_line',
      driverName: 'Мощность / загрузка',
      deltaLabel: pctLabel,
      lowParamLabel: `${formatNumberRu(capPerLineBase * downFactor, 1)} тыс.`,
      highParamLabel: `${formatNumberRu(capPerLineBase * upFactor, 1)} тыс.`,
      lowRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { capacity_per_line: capPerLineBase * downFactor },
        }).kpis.npv,
      highRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { capacity_per_line: capPerLineBase * upFactor },
        }).kpis.npv,
    },
    {
      driverId: 'avg_salary',
      driverName: 'Средняя зарплата (ФОТ)',
      deltaLabel: pctLabel,
      lowParamLabel: `${formatNumberRu(avgSalaryBase * upFactor, 0)} тыс. ₽`,
      highParamLabel: `${formatNumberRu(avgSalaryBase * downFactor, 0)} тыс. ₽`,
      lowRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { avg_salary: avgSalaryBase * upFactor },
        }).kpis.npv,
      highRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { avg_salary: avgSalaryBase * downFactor },
        }).kpis.npv,
    },
    {
      driverId: 'discount_rate',
      driverName: 'Ставка дисконтирования',
      deltaLabel: `±${waccShift} п.п.`,
      lowParamLabel: `${formatNumberRu(waccBase + waccShift, 1)}%`,
      highParamLabel: `${formatNumberRu(Math.max(2, waccBase - waccShift), 1)}%`,
      lowRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { discount_rate: waccBase + waccShift },
        }).kpis.npv,
      highRun: () =>
        computeFinancialModel(project, scenarioId, {
          paramOverrides: { discount_rate: Math.max(2, waccBase - waccShift) },
        }).kpis.npv,
    },
  ];

  return tests
    .map((t) => {
      const lowNpv = t.lowRun();
      const highNpv = t.highRun();
      const lowDelta = lowNpv - baseNpv;
      const highDelta = highNpv - baseNpv;
      return {
        driverId: t.driverId,
        driverName: t.driverName,
        deltaLabel: t.deltaLabel,
        lowParamLabel: t.lowParamLabel,
        highParamLabel: t.highParamLabel,
        lowNpv,
        highNpv,
        baseNpv,
        lowDelta,
        highDelta,
        spread: Math.abs(highDelta - lowDelta),
      };
    })
    .sort((a, b) => b.spread - a.spread);
}

/**
 * Builds quarterly Free Cash Flow Waterfall steps showing step-by-step cumulative progression
 * from Q1 through Q8 ending in the final Net Cumulative Cash Flow anchor bar.
 */
export function computeQuarterlyCashFlowWaterfall(
  computed: ComputedModelResult
): WaterfallStep[] {
  const steps: WaterfallStep[] = [];
  let running = 0;

  for (let q = 0; q < computed.periods.length; q++) {
    const fcf = computed.freeCashFlow[q];
    const start = running;
    const end = running + fcf;
    steps.push({
      id: `wf_q_${q}`,
      label: computed.periods[q],
      shortLabel: computed.periods[q].replace('20', "'"),
      value: fcf,
      start,
      end,
      kind: fcf >= 0 ? 'positive' : 'negative',
      detail: `OCF: ${formatNumberRu(computed.operatingCashFlow[q], 1)} · CAPEX: ${formatNumberRu(computed.investingCashFlow[q], 1)} млн ₽`,
    });
    running = end;
  }

  steps.push({
    id: 'wf_q_total',
    label: 'Накопленный FCF',
    shortLabel: 'Итого',
    value: running,
    start: 0,
    end: running,
    kind: 'total',
    detail: `Суммарный чистый денежный поток за 8 кварталов`,
  });

  return steps;
}

/**
 * Builds structural Cash Flow Bridge Waterfall (Revenue -> OPEX -> Tax -> VAT -> OCF -> CAPEX -> Net FCF).
 */
export function computeCashFlowWaterfallBridge(
  computed: ComputedModelResult
): WaterfallStep[] {
  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
  const revIncl = sum(computed.revenueInclVat);
  const opexOut = -sum(computed.opexCashOutInclVat);
  const taxOut = -sum(computed.profitTax);
  const vatNet = sum(computed.vatBalance);
  const ocfTotal = sum(computed.operatingCashFlow);
  const capexOut = sum(computed.investingCashFlow);
  const fcfTotal = sum(computed.freeCashFlow);

  let running = 0;
  const steps: WaterfallStep[] = [];

  const pushDelta = (
    id: string,
    label: string,
    shortLabel: string,
    val: number,
    detail: string
  ) => {
    const start = running;
    const end = running + val;
    steps.push({
      id,
      label,
      shortLabel,
      value: val,
      start,
      end,
      kind: val >= 0 ? 'positive' : 'negative',
      detail,
    });
    running = end;
  };

  pushDelta(
    'br_rev',
    'Поступления от выручки (с НДС)',
    'Выручка',
    revIncl,
    `Выручка без НДС: ${formatNumberRu(sum(computed.revenueExclVat), 1)} млн ₽`
  );
  pushDelta(
    'br_opex',
    'Оплата OPEX (с НДС)',
    'OPEX',
    opexOut,
    `OPEX без НДС: ${formatNumberRu(sum(computed.opexTotalExclVat), 1)} млн ₽`
  );
  pushDelta(
    'br_tax',
    'Налог на прибыль',
    'Налог',
    taxOut,
    'С учетом переноса убытков инвестиционной фазы'
  );
  pushDelta(
    'br_vat',
    'Сальдо НДС (возмещение / уплата)',
    'НДС',
    vatNet,
    vatNet >= 0 ? 'Чистое возмещение входящего НДС' : 'Чистая уплата НДС в бюджет'
  );

  // Subtotal anchor: OCF
  steps.push({
    id: 'br_ocf',
    label: 'Операционный поток (OCF)',
    shortLabel: 'OCF',
    value: ocfTotal,
    start: 0,
    end: ocfTotal,
    kind: 'subtotal',
    detail: 'Чистый денежный поток от операционной деятельности',
  });
  running = ocfTotal;

  pushDelta(
    'br_capex',
    'Инвестиции CAPEX (с НДС)',
    'CAPEX',
    capexOut,
    `CAPEX без НДС: ${formatNumberRu(sum(computed.capexTotalExclVat), 1)} млн ₽`
  );

  // Final total anchor: Net FCF
  steps.push({
    id: 'br_fcf',
    label: 'Свободный денежный поток (FCF)',
    shortLabel: 'Итого FCF',
    value: fcfTotal,
    start: 0,
    end: fcfTotal,
    kind: 'total',
    detail: `NPV проекта: ${formatNumberRu(computed.kpis.npv, 1)} млн ₽`,
  });

  return steps;
}

/**
 * Deterministic structural QA checks (instant, zero hallucination).
 */
export function runDeterministicAudit(
  project: FinancialProject,
  computed: ComputedModelResult
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  // 1. Cash Gap check
  if (computed.kpis.minCashBalance < -0.1) {
    findings.push({
      id: 'det_cash_gap',
      severity: 'error',
      source: 'deterministic',
      title: `Потребность в финансировании ${Math.abs(computed.kpis.minCashBalance).toFixed(1)} млн ₽`,
      detail: `Пиковый отрицательный накопленный поток приходится на ${computed.kpis.minCashQuarter}. Убедитесь, что заложен кредитный лимит или собственный капитал на покрытие инвестиционной фазы.`,
      targetSection: 'cashflow',
      targetId: 'cf_cumulative',
      suggestedPrompt: 'Проанализируй кассовый разрыв и предложи способы снизить пиковую потребность в финансировании.',
    });
  }

  // 2. Unapproved AI-proposed cells
  const pendingAiCapex = project.capex.filter((c) => c.origin === 'ai_proposed');
  const pendingAiOpex = project.opex.filter((o) => o.origin === 'ai_proposed');
  if (pendingAiCapex.length + pendingAiOpex.length > 0) {
    findings.push({
      id: 'det_unreviewed_ai',
      severity: 'warning',
      source: 'deterministic',
      title: `Есть неподтвержденные ИИ-статьи (${pendingAiCapex.length + pendingAiOpex.length})`,
      detail: `Статьи с фиолетовым маркером предложены агентом и требуют проверки финансистом перед отправкой модели в инвесткомитет.`,
      targetSection: pendingAiCapex.length > 0 ? 'capex' : 'opex',
      targetId: pendingAiCapex[0]?.id ?? pendingAiOpex[0]?.id,
    });
  }

  // 3. Check for equipment/transport CAPEX without logistics or insurance OPEX
  const hasFleetOrHeavyCapex = project.capex.some((c) =>
    /погрузчик|транспорт|грузовик|склад|линии/i.test(c.name)
  );
  const hasInsuranceOrLogistics = project.opex.some((o) =>
    /страхов|логист|гсм|доставк/i.test(o.name)
  );
  if (hasFleetOrHeavyCapex && !hasInsuranceOrLogistics) {
    findings.push({
      id: 'det_missing_logistics',
      severity: 'warning',
      source: 'deterministic',
      title: 'В OPEX не учтены логистика и страхование имущества',
      detail:
        'В CAPEX присутствуют производственные линии и складская техника, но в реестре OPEX отсутствуют статьи на страхование основных средств и транспортную логистику готовой продукции.',
      targetSection: 'opex',
      targetId: project.opex[0]?.id,
      suggestedPrompt:
        'Добавь в OPEX статью «Логистика и доставка»: 3.5% от выручки, но не менее 1.1 млн ₽ в квартал с учетом инфляции.',
    });
  }

  // 4. Negative NPV warning
  if (computed.kpis.npv < 0) {
    findings.push({
      id: 'det_negative_npv',
      severity: 'error',
      source: 'deterministic',
      title: `Отрицательный NPV (${computed.kpis.npv.toFixed(1)} млн ₽)`,
      detail:
        'При текущей ставке дисконтирования проект не окупается на горизонте 8 кварталов. Проверьте отпускную цену, темпы выхода на проектную мощность или структуру CAPEX.',
      targetSection: 'cashflow',
      targetId: 'cf_fcf',
      suggestedPrompt:
        'На сколько процентов нужно поднять отпускную цену или снизить CAPEX, чтобы вывести NPV в положительную зону?',
    });
  }

  // 5. Check for broken/zero OPEX formulas
  for (const op of project.opex) {
    const vals = computed.opexByItem[op.id] ?? [];
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum <= 0.001) {
      findings.push({
        id: `det_zero_opex_${op.id}`,
        severity: 'warning',
        source: 'deterministic',
        title: `Нулевой расчет по статье «${op.name}»`,
        detail: `Формула «${op.formula}» дает 0 во всех кварталах. Проверьте имена переменных драйверов.`,
        targetSection: 'opex',
        targetId: op.id,
      });
    }
  }

  // 6. Check parameter usage
  const usedVars = new Set<string>();
  project.opex.forEach((o) => {
    extractFormulaIdentifiers(o.formula).forEach((v) => usedVars.add(v));
  });

  if (computed.kpis.paybackQuarters === null) {
    findings.push({
      id: 'det_no_payback',
      severity: 'info',
      source: 'deterministic',
      title: 'Окупаемость выходит за пределы горизонта 2 лет',
      detail: 'Накопленный денежный поток не пересекает ноль к концу 2027 Q4. Рекомендуется проверить терминальную стоимость или расширить горизонт.',
      targetSection: 'cashflow',
      targetId: 'cf_cumulative',
    });
  }

  return findings;
}

export function formatNumberRu(val: number, decimals = 1): string {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 0.005 ? 0 : val;
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(rounded));
  return rounded < 0 ? `(${formatted})` : formatted;
}

export function formatDeltaRu(delta: number, decimals = 1, suffix = ''): string {
  if (!Number.isFinite(delta) || Math.abs(delta) < 0.01) return `0${suffix}`;
  const sign = delta > 0 ? '+' : '−';
  const abs = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(delta));
  return `${sign}${abs}${suffix}`;
}
