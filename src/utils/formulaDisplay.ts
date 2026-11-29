import {
  extractFormulaIdentifiers,
  tokenizeFormula,
} from '../../shared/formula/tokenizer';

/**
 * Pure frontend UI presentation helpers for displaying formulas in human-readable Russian chips
 * and extracting visual dependency nodes for the Driver Graph.
 * Zero financial calculation logic resides here.
 */

export { extractFormulaIdentifiers };

export interface FormulaChip {
  kind: 'var' | 'op' | 'fn' | 'num';
  raw: string;
  label: string;
}

export const BUILTIN_VAR_LABELS: Record<string, string> = {
  volume: 'Объем выпуска',
  revenue: 'Выручка',
  inflationFactor: 'Индекс инфляции',
  rampUp: 'Загрузка мощностей',
  q: '№ квартала',
  EBITDA: 'EBITDA',
  OPEX: 'OPEX',
  OCF: 'Операционный поток (OCF)',
  ICF: 'Инвестиционный поток (ICF)',
  FCF: 'Свободный поток (FCF)',
  CAPEX_Depreciation: 'Амортизация CAPEX',
  CAPEX_CashOut_incl_VAT: 'Отток CAPEX с НДС',
  EBIT_after_loss_offset: 'Налоговая база EBIT',
  revenue_incl_VAT: 'Выручка с НДС',
  OPEX_incl_VAT: 'OPEX с НДС',
  profitTax: 'Налог на прибыль',
  vatBalance: 'Сальдо НДС',
  CAPEX: 'CAPEX',
};

export const COMMON_INDUSTRIAL_PARAM_LABELS: Record<string, string> = {
  discount_rate: 'Ставка дисконтирования (WACC)',
  vat_rate: 'Ставка НДС',
  profit_tax_rate: 'Налог на прибыль',
  inflation_rate: 'Индексация цен и OPEX',
  payroll_tax_rate: 'Страховые взносы ФОТ',
  ramp_up: 'График освоения мощности',
  headcount: 'Численность персонала',
  avg_salary: 'Средняя зарплата',
  lines_count: 'Количество линий',
  capacity_per_line: 'Мощность линии',
  unit_price: 'Цена реализации',
  heats_per_quarter: 'Плавки в квартал',
  heat_weight_t: 'Вес одной плавки',
  yield_pct: 'Выход годного',
  billet_price_kt: 'Цена заготовки',
  scrap_ratio: 'Удельный расход лома',
  scrap_price_kt: 'Цена металлолома',
  elec_kwh_per_t: 'Удельный расход эл/энергии',
  elec_tariff: 'Тариф эл/энергии',
  elec_tariff_rub: 'Тариф эл/энергии',
  electrode_cost_kt: 'Электроды и огнеупоры',
  refractories_rub_t: 'Электроды и огнеупоры',
  equipment_capex: 'CAPEX оборудования',
  total_capex: 'Итого CAPEX',
  ore_mined_kt: 'Добыча руды',
  fe_grade_pct: 'Содержание Fe в руде',
  recovery_pct: 'Извлечение железа',
  conc_fe_pct: 'Содержание Fe в концентрате',
  conc_price_kt: 'Цена концентрата',
  stripping_ratio: 'Коэффициент вскрыши',
  stripping_cost: 'Себестоимость вскрыши',
  stripping_cost_rub: 'Себестоимость вскрыши',
  mining_fuel_rub_t: 'БВР и ГСМ техники',
  milling_rub_t: 'Обогащение и мелющие шары',
  ndpi_pct: 'Ставка НДПИ',
  jbi_lines: 'Линии формования ЖБИ',
  line_m3_quarter: 'Мощность линии ЖБИ',
  jbi_price_m3: 'Цена ЖБИ',
  materials_m3: 'Цемент и арматура на 1 м³',
  concrete_mat_cost: 'Материалы ЖБИ (цемент, арматура)',
  delivery_tar_m3: 'Тариф доставки ЖБИ',
};

const FN_LABELS: Record<string, string> = {
  max: 'МАКС',
  min: 'МИН',
  if: 'ЕСЛИ',
  round: 'ОКРУГЛ',
  abs: 'МОДУЛЬ',
  pow: 'СТЕПЕНЬ',
  clamp: 'ОГРАНИЧИТЬ',
  sum: 'СУММА',
  cumulative: 'НАКОПЛЕННО',
  input_vat: 'Входящий НДС',
  output_vat: 'Исходящий НДС',
};

export function resolveVariableLabel(
  id: string,
  paramNames: Record<string, string> = {}
): string {
  return (
    paramNames[id] ??
    BUILTIN_VAR_LABELS[id] ??
    COMMON_INDUSTRIAL_PARAM_LABELS[id] ??
    id.replace(/_/g, ' ')
  );
}

export function formulaToReadableChips(
  expression: string,
  paramNames: Record<string, string> = {}
): FormulaChip[] {
  const tokens = tokenizeFormula(expression);
  const chips: FormulaChip[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'EOF') break;

    if (t.type === 'IDENT') {
      const next = tokens[i + 1];
      if (next && next.type === 'LPAREN') {
        chips.push({
          kind: 'fn',
          raw: t.value,
          label: FN_LABELS[t.value.toLowerCase()] ?? t.value.toUpperCase(),
        });
      } else {
        chips.push({
          kind: 'var',
          raw: t.value,
          label: resolveVariableLabel(t.value, paramNames),
        });
      }
    } else if (t.type === 'NUMBER') {
      chips.push({ kind: 'num', raw: t.value, label: t.value });
    } else if (t.type === 'OP') {
      const prettyOp =
        t.value === '*' ? '×' : t.value === '/' ? '÷' : t.value === '-' ? '−' : t.value;
      chips.push({ kind: 'op', raw: t.value, label: prettyOp });
    } else if (t.type === 'LPAREN' || t.type === 'RPAREN' || t.type === 'COMMA') {
      chips.push({ kind: 'op', raw: t.value, label: t.value });
    }
  }
  return chips;
}

const CYR_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function transliterateToParamId(russianName: string): string {
  const lower = russianName.trim().toLowerCase();
  let out = '';
  for (const ch of lower) {
    if (CYR_MAP[ch] !== undefined) out += CYR_MAP[ch];
    else if (/[a-z0-9]/.test(ch)) out += ch;
    else out += '_';
  }
  const cleaned = out.replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 28);
  return cleaned || `param_${Date.now().toString().slice(-4)}`;
}
