import {
  ComputedModelResult,
  FinancialProject,
  TornadoBar,
  WaterfallStep,
} from '../../shared/contracts/model';
import { computeFinancialModel } from './coreCalculator';
import { extractFormulaIdentifiers } from './safeFormula';

function formatNumRu(val: number, decimals = 1): string {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 0.005 ? 0 : val;
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(rounded));
  return rounded < 0 ? `(${formatted})` : formatted;
}

export function computeTornadoSensitivity(
  project: FinancialProject,
  scenarioId?: string,
  shockPct = 15
): TornadoBar[] {
  const baseResult = computeFinancialModel(project, scenarioId);
  const baseNpv = baseResult.kpis.npv;

  const scenario = project.scenarios.find((s) => s.id === scenarioId) ?? project.scenarios[0];
  const baseOverrides = scenario?.parameterOverrides ?? {};

  const downFactor = 1 - shockPct / 100;
  const upFactor = 1 + shockPct / 100;
  const waccShift = Math.max(1, Math.round(shockPct / 5));
  const pctLabel = `±${shockPct}%`;

  const referencedIds = new Set<string>();
  (project.revenueStreams ?? []).forEach((rs) => {
    if (rs.volumeFormula) {
      extractFormulaIdentifiers(rs.volumeFormula).forEach((id) => referencedIds.add(id));
    }
    extractFormulaIdentifiers(rs.formula).forEach((id) => referencedIds.add(id));
  });
  project.opex.forEach((op) => {
    extractFormulaIdentifiers(op.formula).forEach((id) => referencedIds.add(id));
  });
  if (!project.revenueStreams || project.revenueStreams.length === 0) {
    ['unit_price', 'capacity_per_line', 'lines_count'].forEach((id) => referencedIds.add(id));
  }

  const excludedMacro = new Set([
    'vat_rate',
    'profit_tax_rate',
    'payroll_tax_rate',
    'inflation_rate',
    'discount_rate',
  ]);

  const bars: TornadoBar[] = [];

  for (const param of project.parameters) {
    if (excludedMacro.has(param.id)) continue;
    if (Array.isArray(param.value)) continue;
    const ov = baseOverrides[param.id];
    const baseVal = typeof ov === 'number' ? ov : param.value;
    if (!Number.isFinite(baseVal) || Math.abs(baseVal) < 1e-6) continue;
    if (referencedIds.size > 0 && !referencedIds.has(param.id)) continue;

    const valDown = baseVal * downFactor;
    const valUp = baseVal * upFactor;
    const npvDown = computeFinancialModel(project, scenarioId, {
      paramOverrides: { [param.id]: valDown },
    }).kpis.npv;
    const npvUp = computeFinancialModel(project, scenarioId, {
      paramOverrides: { [param.id]: valUp },
    }).kpis.npv;

    const spread = Math.abs(npvUp - npvDown);
    if (spread < 0.05) continue;

    const decimals = Math.abs(baseVal) >= 100 ? 0 : Math.abs(baseVal) >= 10 ? 1 : 2;
    const unitSuffix = param.unit ? ` ${param.unit}` : '';
    const downLabel = `${formatNumRu(valDown, decimals)}${unitSuffix}`;
    const upLabel = `${formatNumRu(valUp, decimals)}${unitSuffix}`;

    const upIsBetter = npvUp >= npvDown;
    const lowNpv = upIsBetter ? npvDown : npvUp;
    const highNpv = upIsBetter ? npvUp : npvDown;
    const lowParamLabel = upIsBetter ? downLabel : upLabel;
    const highParamLabel = upIsBetter ? upLabel : downLabel;

    bars.push({
      driverId: param.id,
      driverName: param.name,
      deltaLabel: pctLabel,
      lowParamLabel,
      highParamLabel,
      lowNpv,
      highNpv,
      baseNpv,
      lowDelta: lowNpv - baseNpv,
      highDelta: highNpv - baseNpv,
      spread,
    });
  }

  const baseCapexTotal = baseResult.kpis.totalCapex;
  if (baseCapexTotal > 0.01) {
    const lowNpv = computeFinancialModel(project, scenarioId, {
      capexMultiplier: upFactor,
    }).kpis.npv;
    const highNpv = computeFinancialModel(project, scenarioId, {
      capexMultiplier: downFactor,
    }).kpis.npv;
    bars.push({
      driverId: 'capex_total',
      driverName: 'Бюджет CAPEX',
      deltaLabel: pctLabel,
      lowParamLabel: `${formatNumRu(baseCapexTotal * upFactor, 1)} млн ₽`,
      highParamLabel: `${formatNumRu(baseCapexTotal * downFactor, 1)} млн ₽`,
      lowNpv,
      highNpv,
      baseNpv,
      lowDelta: lowNpv - baseNpv,
      highDelta: highNpv - baseNpv,
      spread: Math.abs(highNpv - lowNpv),
    });
  }

  const waccParam = project.parameters.find((p) => p.id === 'discount_rate');
  const waccOv = baseOverrides['discount_rate'];
  const waccBase =
    typeof waccOv === 'number'
      ? waccOv
      : waccParam && typeof waccParam.value === 'number'
        ? waccParam.value
        : 18;
  const waccLowNpv = computeFinancialModel(project, scenarioId, {
    paramOverrides: { discount_rate: waccBase + waccShift },
  }).kpis.npv;
  const waccHighNpv = computeFinancialModel(project, scenarioId, {
    paramOverrides: { discount_rate: Math.max(2, waccBase - waccShift) },
  }).kpis.npv;

  bars.push({
    driverId: 'discount_rate',
    driverName: 'Ставка дисконтирования (WACC)',
    deltaLabel: `±${waccShift} п.п.`,
    lowParamLabel: `${formatNumRu(waccBase + waccShift, 1)}%`,
    highParamLabel: `${formatNumRu(Math.max(2, waccBase - waccShift), 1)}%`,
    lowNpv: waccLowNpv,
    highNpv: waccHighNpv,
    baseNpv,
    lowDelta: waccLowNpv - baseNpv,
    highDelta: waccHighNpv - baseNpv,
    spread: Math.abs(waccHighNpv - waccLowNpv),
  });

  return bars.sort((a, b) => b.spread - a.spread).slice(0, 6);
}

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
      detail: `OCF: ${formatNumRu(computed.operatingCashFlow[q], 1)} · CAPEX: ${formatNumRu(computed.investingCashFlow[q], 1)} млн ₽`,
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
    `Выручка без НДС: ${formatNumRu(sum(computed.revenueExclVat), 1)} млн ₽`
  );
  pushDelta(
    'br_opex',
    'Оплата OPEX (с НДС)',
    'OPEX',
    opexOut,
    `OPEX без НДС: ${formatNumRu(sum(computed.opexTotalExclVat), 1)} млн ₽`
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
    `CAPEX без НДС: ${formatNumRu(sum(computed.capexTotalExclVat), 1)} млн ₽`
  );

  steps.push({
    id: 'br_fcf',
    label: 'Свободный денежный поток (FCF)',
    shortLabel: 'Итого FCF',
    value: fcfTotal,
    start: 0,
    end: fcfTotal,
    kind: 'total',
    detail: `NPV проекта: ${formatNumRu(computed.kpis.npv, 1)} млн ₽`,
  });

  return steps;
}
