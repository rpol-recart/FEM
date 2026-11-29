import {
  ComputedModelResult,
  FinancialProject,
  PERIODS,
  ProposedChange,
} from '../types/model';
import {
  applyProposedChangesToProject,
  computeFinancialModel,
  formatDeltaRu,
  formatNumberRu,
} from '../engine/calcEngine';

export interface DiffPreviewDetail {
  sectionLabel: string;
  targetSection: 'parameters' | 'capex' | 'opex' | 'cashflow';
  targetRowId?: string;
  targetLabel: string;
  fieldLabel: string;
  beforeText: string | null;
  afterText: string;
  isFormulaDiff?: boolean;
  beforeFormula?: string | null;
  afterFormula?: string | null;
  afterVolumeFormula?: string | null;
  isNewItem: boolean;
  kpiImpact: {
    deltaNpv: number;
    deltaOpex: number;
    deltaCapex: number;
    deltaRevenue: number;
  } | null;
}

function formatQuarterArray(arr: number[], unit = 'млн ₽'): string {
  const sum = arr.reduce((a, b) => a + b, 0);
  const nonZero = arr
    .map((v, i) => (Math.abs(v) > 0.001 ? `${PERIODS[i]}: ${formatNumberRu(v, 1)}` : null))
    .filter(Boolean);
  if (nonZero.length === 0) return `0 ${unit} (все кварталы)`;
  if (nonZero.length <= 3) return `${nonZero.join(' · ')} (Итого ${formatNumberRu(sum, 1)} ${unit})`;
  return `[${arr.map((v) => formatNumberRu(v, 1)).join(', ')}] (Итого ${formatNumberRu(sum, 1)} ${unit})`;
}

function findItem<T extends { id: string; name: string }>(
  list: T[],
  targetId?: string,
  targetName?: string
): T | undefined {
  if (targetId) {
    const byId = list.find((x) => x.id === targetId);
    if (byId) return byId;
    const low = targetId.trim().toLowerCase();
    const byName = list.find(
      (x) => x.name.toLowerCase() === low || x.name.toLowerCase().includes(low)
    );
    if (byName) return byName;
  }
  if (targetName) {
    const low = targetName.trim().toLowerCase();
    return list.find((x) => x.name.toLowerCase().includes(low));
  }
  return undefined;
}

function cleanDisplayLabel(label: string): string {
  return label
    .replace(/\s*\([a-z][a-z0-9_]{1,}\)\s*$/i, '')
    .trim();
}

export function buildDiffPreviewDetail(
  diff: ProposedChange,
  project: FinancialProject,
  baseComputed: ComputedModelResult,
  activeScenarioId: string
): DiffPreviewDetail {
  let kpiImpact: DiffPreviewDetail['kpiImpact'] = null;
  if (diff.status === 'pending') {
    try {
      const simulatedProject = applyProposedChangesToProject(
        project,
        [{ ...diff, status: 'accepted' }],
        false
      );
      const simScenarioId =
        diff.type === 'create_scenario' ? `sc_${diff.id}` : activeScenarioId;
      const simComputed = computeFinancialModel(simulatedProject, simScenarioId);
      kpiImpact = {
        deltaNpv: simComputed.kpis.npv - baseComputed.kpis.npv,
        deltaOpex: simComputed.kpis.totalOpex - baseComputed.kpis.totalOpex,
        deltaCapex: simComputed.kpis.totalCapex - baseComputed.kpis.totalCapex,
        deltaRevenue: simComputed.kpis.totalRevenue - baseComputed.kpis.totalRevenue,
      };
    } catch {
      kpiImpact = null;
    }
  }

  switch (diff.type) {
    case 'update_opex_formula': {
      const existing = findItem(project.opex, diff.targetId, diff.targetName);
      return {
        sectionLabel: 'OPEX',
        targetSection: 'opex',
        targetRowId: existing?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(existing?.name ?? diff.targetName ?? 'Статья OPEX'),
        fieldLabel: 'Формула расчёта',
        beforeText: existing ? `= ${existing.formula}` : null,
        afterText: `= ${diff.newFormula ?? ''}`,
        isFormulaDiff: true,
        beforeFormula: existing?.formula ?? null,
        afterFormula: diff.newFormula ?? '',
        isNewItem: false,
        kpiImpact,
      };
    }
    case 'add_opex': {
      const item = diff.newOpexItem;
      const formula = item?.formula ?? diff.newFormula ?? '0';
      return {
        sectionLabel: 'OPEX',
        targetSection: 'opex',
        targetRowId: item?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(item?.name ?? diff.title),
        fieldLabel: `Новая статья (${item?.category ?? 'OPEX'}, НДС ${item?.vatRate ?? 20}%)`,
        beforeText: null,
        afterText: `= ${formula}`,
        isFormulaDiff: true,
        beforeFormula: null,
        afterFormula: formula,
        isNewItem: true,
        kpiImpact,
      };
    }
    case 'update_revenue_formula': {
      const existing = findItem(project.revenueStreams ?? [], diff.targetId, diff.targetName);
      return {
        sectionLabel: 'Выручка',
        targetSection: 'cashflow',
        targetRowId: existing?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(existing?.name ?? diff.targetName ?? 'Поток выручки'),
        fieldLabel: 'Формула выручки (млн ₽)',
        beforeText: existing ? `= ${existing.formula}` : null,
        afterText: `= ${diff.newFormula ?? ''}`,
        isFormulaDiff: true,
        beforeFormula: existing?.formula ?? null,
        afterFormula: diff.newFormula ?? '',
        isNewItem: false,
        kpiImpact,
      };
    }
    case 'add_revenue': {
      const item = diff.newRevenueItem;
      return {
        sectionLabel: 'Выручка',
        targetSection: 'cashflow',
        targetRowId: item?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(item?.name ?? diff.title),
        fieldLabel: `Новый поток выручки (НДС ${item?.vatRate ?? 20}%)`,
        beforeText: null,
        afterText: item?.volumeFormula
          ? `Объем: ${item.volumeFormula} | Выручка: = ${item.formula}`
          : `= ${item?.formula ?? '0'}`,
        isFormulaDiff: true,
        beforeFormula: null,
        afterVolumeFormula: item?.volumeFormula ?? null,
        afterFormula: item?.formula ?? '0',
        isNewItem: true,
        kpiImpact,
      };
    }
    case 'update_parameter': {
      const existing = findItem(project.parameters, diff.targetId, diff.targetName);
      const unit = existing?.unit ?? '';
      const beforeVal = existing
        ? Array.isArray(existing.value)
          ? formatQuarterArray(existing.value, unit)
          : `${formatNumberRu(existing.value, 2)} ${unit}`.trim()
        : null;
      const afterVal = Array.isArray(diff.newValue)
        ? formatQuarterArray(diff.newValue, unit)
        : typeof diff.newValue === 'number'
          ? `${formatNumberRu(diff.newValue, 2)} ${unit}`.trim()
          : '—';
      return {
        sectionLabel: 'Параметр',
        targetSection: 'parameters',
        targetRowId: existing?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(existing ? existing.name : diff.targetName ?? diff.title),
        fieldLabel: 'Значение параметра',
        beforeText: beforeVal,
        afterText: afterVal,
        isNewItem: false,
        kpiImpact,
      };
    }
    case 'add_parameter': {
      const p = diff.newParameter;
      const val = diff.newValue !== undefined ? diff.newValue : p?.value;
      const unit = p?.unit ?? '';
      const afterVal = Array.isArray(val)
        ? formatQuarterArray(val, unit)
        : typeof val === 'number'
          ? `${formatNumberRu(val, 2)} ${unit}`.trim()
          : '—';
      return {
        sectionLabel: 'Параметр',
        targetSection: 'parameters',
        targetRowId: p?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(p ? p.name : diff.title),
        fieldLabel: 'Новый параметр Слоя 1',
        beforeText: null,
        afterText: afterVal,
        isNewItem: true,
        kpiImpact,
      };
    }
    case 'update_capex_schedule': {
      const existing = findItem(project.capex, diff.targetId, diff.targetName);
      const newArr = Array.isArray(diff.newValue) ? diff.newValue : [];
      return {
        sectionLabel: 'CAPEX',
        targetSection: 'capex',
        targetRowId: existing?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(existing?.name ?? diff.targetName ?? 'Статья CAPEX'),
        fieldLabel: 'График CAPEX (без НДС)',
        beforeText: existing ? formatQuarterArray(existing.schedule, 'млн ₽') : null,
        afterText: formatQuarterArray(newArr, 'млн ₽'),
        isNewItem: false,
        kpiImpact,
      };
    }
    case 'add_capex': {
      const item = diff.newCapexItem;
      return {
        sectionLabel: 'CAPEX',
        targetSection: 'capex',
        targetRowId: item?.id ?? diff.targetId,
        targetLabel: cleanDisplayLabel(item?.name ?? diff.title),
        fieldLabel: `Новая статья (${item?.category ?? 'CAPEX'}, аморт. ${item?.depreciationYears ?? 5} л.)`,
        beforeText: null,
        afterText: formatQuarterArray(item?.schedule ?? [], 'млн ₽'),
        isNewItem: true,
        kpiImpact,
      };
    }
    case 'shift_capex_quarters': {
      const q = diff.shiftQuarters ?? 1;
      return {
        sectionLabel: 'CAPEX / График',
        targetSection: 'capex',
        targetRowId: project.capex[0]?.id,
        targetLabel: 'Все статьи CAPEX и график выхода на мощность',
        fieldLabel: 'Сдвиг календарного графика',
        beforeText: 'Текущий график без сдвига',
        afterText: `Сдвиг на ${q > 0 ? `+${q}` : q} кв. (CAPEX + кривая загрузки)`,
        isNewItem: false,
        kpiImpact,
      };
    }
    case 'scale_capex_percent': {
      const pct = diff.scalePercent ?? 0;
      const existing = diff.targetId ? findItem(project.capex, diff.targetId) : undefined;
      return {
        sectionLabel: 'CAPEX',
        targetSection: 'capex',
        targetRowId: existing?.id ?? project.capex[0]?.id,
        targetLabel: cleanDisplayLabel(existing?.name ?? 'Все статьи CAPEX'),
        fieldLabel: 'Масштабирование бюджета',
        beforeText: `Итого CAPEX: ${formatNumberRu(baseComputed.kpis.totalCapex, 1)} млн ₽`,
        afterText: `Изменение на ${pct >= 0 ? `+${pct}%` : `${pct}%`}`,
        isNewItem: false,
        kpiImpact,
      };
    }
    case 'create_scenario': {
      const sc = diff.newScenario;
      const parts: string[] = [];
      if (sc?.capexMultiplier && sc.capexMultiplier !== 1) {
        parts.push(`CAPEX ×${sc.capexMultiplier}`);
      }
      if (sc?.capexDelayQuarters) {
        parts.push(`Задержка +${sc.capexDelayQuarters} кв.`);
      }
      if (sc?.revenueMultiplier && sc.revenueMultiplier !== 1) {
        parts.push(`Выручка ×${sc.revenueMultiplier}`);
      }
      return {
        sectionLabel: 'Сценарий',
        targetSection: 'cashflow',
        targetLabel: sc?.name ?? diff.title,
        fieldLabel: 'Параметры нового сценария',
        beforeText: null,
        afterText: parts.length > 0 ? parts.join(' · ') : sc?.description || 'Новый стресс-сценарий',
        isNewItem: true,
        kpiImpact,
      };
    }
  }
}

export function formatImpactBadges(
  impact: DiffPreviewDetail['kpiImpact']
): Array<{ label: string; positive: boolean }> {
  if (!impact) return [];
  const badges: Array<{ label: string; positive: boolean }> = [];
  if (Math.abs(impact.deltaNpv) >= 0.05) {
    badges.push({
      label: `NPV ${formatDeltaRu(impact.deltaNpv, 1, ' млн ₽')}`,
      positive: impact.deltaNpv > 0,
    });
  }
  if (Math.abs(impact.deltaOpex) >= 0.05) {
    badges.push({
      label: `OPEX ${formatDeltaRu(impact.deltaOpex, 1, ' млн ₽')}`,
      positive: impact.deltaOpex < 0,
    });
  }
  if (Math.abs(impact.deltaCapex) >= 0.05) {
    badges.push({
      label: `CAPEX ${formatDeltaRu(impact.deltaCapex, 1, ' млн ₽')}`,
      positive: impact.deltaCapex < 0,
    });
  }
  if (Math.abs(impact.deltaRevenue) >= 0.05) {
    badges.push({
      label: `Выручка ${formatDeltaRu(impact.deltaRevenue, 1, ' млн ₽')}`,
      positive: impact.deltaRevenue > 0,
    });
  }
  return badges;
}
