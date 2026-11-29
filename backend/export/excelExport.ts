import ExcelJS from 'exceljs';
import { ComputedModelResult, FinancialProject, PERIODS } from '../../shared/contracts/model';

const BLUE_INPUT = 'FF1D4ED8';
const BLACK_FORMULA = 'FF0F172A';
const GREEN_LINK = 'FF15803D';
const HEADER_BG = 'FFF1F5F9';
const TOTAL_BG = 'FFF8FAFC';
const BORDER_COLOR = 'FFE2E8F0';

function sanitizeExcelText(value: string): string {
  if (!value) return '';
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function colLetter(colIndex1Based: number): string {
  let col = '';
  let n = colIndex1Based;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function applyHeaderStyle(row: ExcelJS.Row, colCount: number) {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_BG } };
    cell.alignment = { vertical: 'middle', horizontal: c <= 2 ? 'left' : 'right' };
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER_COLOR } },
      bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: BORDER_COLOR } },
      right: { style: 'thin', color: { argb: BORDER_COLOR } },
    };
  }
}

function applyDataBorders(row: ExcelJS.Row, colCount: number, isBold = false, bg?: string) {
  row.height = 20;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    if (bg) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    }
    if (isBold && cell.font) {
      cell.font = { ...cell.font, bold: true };
    }
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER_COLOR } },
      bottom: { style: isBold ? 'medium' : 'thin', color: { argb: BORDER_COLOR } },
      left: { style: 'thin', color: { argb: BORDER_COLOR } },
      right: { style: 'thin', color: { argb: BORDER_COLOR } },
    };
  }
}

/**
 * Generates a live Excel (.xlsx) workbook with working formulas across 4 sheets:
 * Параметры, CAPEX, OPEX, CashFlow.
 */
export async function buildLiveExcelBuffer(
  project: FinancialProject,
  computed: ComputedModelResult,
  scenarioName: string
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ФЭМ Лаб';
  wb.created = new Date();

  const qCount = PERIODS.length;
  const firstQCol = 3;
  const lastQCol = firstQCol + qCount - 1;
  const totalCol = lastQCol + 1;
  const firstQLet = colLetter(firstQCol);
  const lastQLet = colLetter(lastQCol);

  // ======================== SHEET 1: ПАРАМЕТРЫ ========================
  const wsParams = wb.addWorksheet('Параметры', { views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }] });
  wsParams.getCell('A1').value = sanitizeExcelText(`${project.name} — Параметры проекта (Сценарий: ${scenarioName})`);
  wsParams.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: BLACK_FORMULA } };

  const pHeaders = ['Параметр', 'Ед. изм.', ...PERIODS, 'Значение / Ср.'];
  const pHeaderRow = wsParams.getRow(3);
  pHeaderRow.values = pHeaders;
  applyHeaderStyle(pHeaderRow, totalCol);

  const paramRowMap: Record<string, number> = {};
  let rIdx = 4;
  for (const param of project.parameters) {
    paramRowMap[param.id] = rIdx;
    const row = wsParams.getRow(rIdx);
    row.getCell(1).value = sanitizeExcelText(param.name);
    row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: BLACK_FORMULA } };
    row.getCell(2).value = sanitizeExcelText(param.unit);
    row.getCell(2).font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };

    for (let q = 0; q < qCount; q++) {
      const val = Array.isArray(param.value)
        ? param.value[q] ?? param.value[param.value.length - 1] ?? 0
        : param.value;
      const cell = row.getCell(firstQCol + q);
      cell.value = val;
      cell.font = { name: 'Calibri', size: 10, color: { argb: BLUE_INPUT } };
      cell.numFmt = '#,##0.0';
      cell.alignment = { horizontal: 'right' };
    }
    const avgCell = row.getCell(totalCol);
    avgCell.value = { formula: `AVERAGE(${firstQLet}${rIdx}:${lastQLet}${rIdx})` };
    avgCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    avgCell.numFmt = '#,##0.0';
    avgCell.alignment = { horizontal: 'right' };
    applyDataBorders(row, totalCol);
    rIdx++;
  }

  wsParams.columns = [
    { width: 34 },
    { width: 14 },
    ...PERIODS.map(() => ({ width: 12 })),
    { width: 15 },
  ];

  // ======================== SHEET 2: CAPEX ========================
  const wsCapex = wb.addWorksheet('CAPEX', { views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }] });
  wsCapex.getCell('A1').value = sanitizeExcelText(`${project.name} — Реестр CAPEX (млн ₽ без НДС)`);
  wsCapex.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: BLACK_FORMULA } };

  const cHeaderRow = wsCapex.getRow(3);
  cHeaderRow.values = ['Статья CAPEX', 'Категория / НДС', ...PERIODS, 'Итого'];
  applyHeaderStyle(cHeaderRow, totalCol);

  const capexStartRow = 4;
  let cIdx = capexStartRow;
  for (const item of project.capex) {
    const row = wsCapex.getRow(cIdx);
    row.getCell(1).value = sanitizeExcelText(item.name);
    row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: BLACK_FORMULA } };
    row.getCell(2).value = sanitizeExcelText(`${item.category} (${item.vatRate}%)`);
    row.getCell(2).font = { name: 'Calibri', size: 9, color: { argb: 'FF64748B' } };

    const vals = computed.capexByItem[item.id] ?? item.schedule;
    for (let q = 0; q < qCount; q++) {
      const cell = row.getCell(firstQCol + q);
      cell.value = Math.round((vals[q] ?? 0) * 100) / 100;
      cell.font = { name: 'Calibri', size: 10, color: { argb: BLUE_INPUT } };
      cell.numFmt = '#,##0.0';
      cell.alignment = { horizontal: 'right' };
    }
    const tot = row.getCell(totalCol);
    tot.value = { formula: `SUM(${firstQLet}${cIdx}:${lastQLet}${cIdx})` };
    tot.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    tot.numFmt = '#,##0.0';
    tot.alignment = { horizontal: 'right' };
    applyDataBorders(row, totalCol);
    cIdx++;
  }
  const capexEndRow = Math.max(capexStartRow, cIdx - 1);

  const capexTotalRow = cIdx;
  const rowCapexTot = wsCapex.getRow(capexTotalRow);
  rowCapexTot.getCell(1).value = 'Итого CAPEX (без НДС)';
  rowCapexTot.getCell(2).value = 'млн ₽';
  for (let q = 0; q < qCount; q++) {
    const col = colLetter(firstQCol + q);
    const cell = rowCapexTot.getCell(firstQCol + q);
    cell.value =
      project.capex.length > 0
        ? { formula: `SUM(${col}${capexStartRow}:${col}${capexEndRow})` }
        : 0;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    cell.numFmt = '#,##0.0';
    cell.alignment = { horizontal: 'right' };
  }
  const totCapexCell = rowCapexTot.getCell(totalCol);
  totCapexCell.value = { formula: `SUM(${firstQLet}${capexTotalRow}:${lastQLet}${capexTotalRow})` };
  totCapexCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
  totCapexCell.numFmt = '#,##0.0';
  totCapexCell.alignment = { horizontal: 'right' };
  applyDataBorders(rowCapexTot, totalCol, true, TOTAL_BG);

  const capexCashRow = capexTotalRow + 1;
  const rowCapexCash = wsCapex.getRow(capexCashRow);
  rowCapexCash.getCell(1).value = 'Оплата CAPEX (с НДС и отсрочкой)';
  rowCapexCash.getCell(2).value = 'млн ₽';
  for (let q = 0; q < qCount; q++) {
    const cell = rowCapexCash.getCell(firstQCol + q);
    cell.value = Math.round(computed.capexCashOutInclVat[q] * 100) / 100;
    cell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_FORMULA } };
    cell.numFmt = '#,##0.0';
    cell.alignment = { horizontal: 'right' };
  }
  rowCapexCash.getCell(totalCol).value = {
    formula: `SUM(${firstQLet}${capexCashRow}:${lastQLet}${capexCashRow})`,
  };
  rowCapexCash.getCell(totalCol).font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
  rowCapexCash.getCell(totalCol).numFmt = '#,##0.0';
  rowCapexCash.getCell(totalCol).alignment = { horizontal: 'right' };
  applyDataBorders(rowCapexCash, totalCol);

  const deprRow = capexCashRow + 1;
  const rowDepr = wsCapex.getRow(deprRow);
  rowDepr.getCell(1).value = 'Амортизация основных средств';
  rowDepr.getCell(2).value = 'млн ₽';
  for (let q = 0; q < qCount; q++) {
    const cell = rowDepr.getCell(firstQCol + q);
    cell.value = Math.round(computed.depreciation[q] * 100) / 100;
    cell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_FORMULA } };
    cell.numFmt = '#,##0.0';
    cell.alignment = { horizontal: 'right' };
  }
  rowDepr.getCell(totalCol).value = { formula: `SUM(${firstQLet}${deprRow}:${lastQLet}${deprRow})` };
  rowDepr.getCell(totalCol).font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
  rowDepr.getCell(totalCol).numFmt = '#,##0.0';
  rowDepr.getCell(totalCol).alignment = { horizontal: 'right' };
  applyDataBorders(rowDepr, totalCol);

  wsCapex.columns = [
    { width: 38 },
    { width: 22 },
    ...PERIODS.map(() => ({ width: 12 })),
    { width: 14 },
  ];

  // ======================== SHEET 3: OPEX ========================
  const wsOpex = wb.addWorksheet('OPEX', { views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }] });
  wsOpex.getCell('A1').value = sanitizeExcelText(`${project.name} — Реестр OPEX (млн ₽ без НДС)`);
  wsOpex.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: BLACK_FORMULA } };

  const oHeaderRow = wsOpex.getRow(3);
  oHeaderRow.values = ['Статья OPEX', 'Формула драйвера', ...PERIODS, 'Итого'];
  applyHeaderStyle(oHeaderRow, totalCol);

  const opexStartRow = 4;
  let oIdx = opexStartRow;
  for (const item of project.opex) {
    const row = wsOpex.getRow(oIdx);
    row.getCell(1).value = sanitizeExcelText(item.name);
    row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: BLACK_FORMULA } };
    row.getCell(2).value = sanitizeExcelText(item.formula);
    row.getCell(2).font = { name: 'Consolas', size: 9, color: { argb: 'FF475569' } };

    const vals = computed.opexByItem[item.id] ?? Array(qCount).fill(0);
    for (let q = 0; q < qCount; q++) {
      const cell = row.getCell(firstQCol + q);
      cell.value = Math.round((vals[q] ?? 0) * 100) / 100;
      cell.font = { name: 'Calibri', size: 10, color: { argb: GREEN_LINK } };
      cell.numFmt = '#,##0.0';
      cell.alignment = { horizontal: 'right' };
    }
    const tot = row.getCell(totalCol);
    tot.value = { formula: `SUM(${firstQLet}${oIdx}:${lastQLet}${oIdx})` };
    tot.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    tot.numFmt = '#,##0.0';
    tot.alignment = { horizontal: 'right' };
    applyDataBorders(row, totalCol);
    oIdx++;
  }
  const opexEndRow = Math.max(opexStartRow, oIdx - 1);

  const opexTotalRow = oIdx;
  const rowOpexTot = wsOpex.getRow(opexTotalRow);
  rowOpexTot.getCell(1).value = 'Итого OPEX (без НДС)';
  rowOpexTot.getCell(2).value = 'млн ₽';
  for (let q = 0; q < qCount; q++) {
    const col = colLetter(firstQCol + q);
    const cell = rowOpexTot.getCell(firstQCol + q);
    cell.value =
      project.opex.length > 0
        ? { formula: `SUM(${col}${opexStartRow}:${col}${opexEndRow})` }
        : 0;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    cell.numFmt = '#,##0.0';
    cell.alignment = { horizontal: 'right' };
  }
  rowOpexTot.getCell(totalCol).value = {
    formula: `SUM(${firstQLet}${opexTotalRow}:${lastQLet}${opexTotalRow})`,
  };
  rowOpexTot.getCell(totalCol).font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
  rowOpexTot.getCell(totalCol).numFmt = '#,##0.0';
  rowOpexTot.getCell(totalCol).alignment = { horizontal: 'right' };
  applyDataBorders(rowOpexTot, totalCol, true, TOTAL_BG);

  wsOpex.columns = [
    { width: 38 },
    { width: 36 },
    ...PERIODS.map(() => ({ width: 12 })),
    { width: 14 },
  ];

  // ======================== SHEET 4: CASHFLOW ========================
  const wsCf = wb.addWorksheet('CashFlow', { views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }] });
  wsCf.getCell('A1').value = sanitizeExcelText(`${project.name} — CashFlow / БДДС (Сценарий: ${scenarioName})`);
  wsCf.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: BLACK_FORMULA } };

  const cfHeaderRow = wsCf.getRow(3);
  cfHeaderRow.values = ['Показатель CashFlow', 'Ед. изм.', ...PERIODS, 'Итого'];
  applyHeaderStyle(cfHeaderRow, totalCol);

  const setCfNumericRow = (
    rowNum: number,
    label: string,
    unit: string,
    cellBuilder: (q: number, col: string) => number | { formula: string },
    colorArgb: string,
    isBold = false,
    bg?: string,
    totalFormula?: string
  ) => {
    const row = wsCf.getRow(rowNum);
    row.getCell(1).value = label;
    row.getCell(1).font = { name: 'Calibri', size: 10, bold: isBold, color: { argb: BLACK_FORMULA } };
    row.getCell(2).value = unit;
    row.getCell(2).font = { name: 'Calibri', size: 9, color: { argb: 'FF64748B' } };
    for (let q = 0; q < qCount; q++) {
      const col = colLetter(firstQCol + q);
      const cell = row.getCell(firstQCol + q);
      cell.value = cellBuilder(q, col);
      cell.font = { name: 'Calibri', size: 10, bold: isBold, color: { argb: colorArgb } };
      cell.numFmt = '#,##0.0;(#,##0.0);"-"';
      cell.alignment = { horizontal: 'right' };
    }
    const tot = row.getCell(totalCol);
    tot.value = {
      formula: totalFormula ?? `SUM(${firstQLet}${rowNum}:${lastQLet}${rowNum})`,
    };
    tot.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    tot.numFmt = '#,##0.0;(#,##0.0);"-"';
    tot.alignment = { horizontal: 'right' };
    applyDataBorders(row, totalCol, isBold, bg);
  };

  setCfNumericRow(
    4,
    'Выручка (без НДС)',
    'млн ₽',
    (q) => Math.round(computed.revenueExclVat[q] * 100) / 100,
    GREEN_LINK
  );
  setCfNumericRow(
    5,
    'Операционные расходы (OPEX без НДС)',
    'млн ₽',
    (_q, col) => ({ formula: `-OPEX!${col}${opexTotalRow}` }),
    GREEN_LINK
  );
  setCfNumericRow(
    6,
    'EBITDA',
    'млн ₽',
    (_q, col) => ({ formula: `${col}4+${col}5` }),
    BLACK_FORMULA,
    true,
    TOTAL_BG
  );
  setCfNumericRow(
    7,
    'Амортизация',
    'млн ₽',
    (_q, col) => ({ formula: `-CAPEX!${col}${deprRow}` }),
    GREEN_LINK
  );
  setCfNumericRow(
    8,
    'Налог на прибыль',
    'млн ₽',
    (q) => -Math.round(computed.profitTax[q] * 100) / 100,
    BLACK_FORMULA
  );
  setCfNumericRow(
    9,
    'Сальдо НДС (возмещение / уплата)',
    'млн ₽',
    (q) => Math.round(computed.vatBalance[q] * 100) / 100,
    BLACK_FORMULA
  );
  setCfNumericRow(
    10,
    'Операционный денежный поток (OCF)',
    'млн ₽',
    (q) => Math.round(computed.operatingCashFlow[q] * 100) / 100,
    BLACK_FORMULA,
    true,
    TOTAL_BG
  );
  setCfNumericRow(
    11,
    'Инвестиционный денежный поток (CAPEX с НДС)',
    'млн ₽',
    (_q, col) => ({ formula: `-CAPEX!${col}${capexCashRow}` }),
    GREEN_LINK
  );
  setCfNumericRow(
    12,
    'Свободный денежный поток (FCF)',
    'млн ₽',
    (_q, col) => ({ formula: `${col}10+${col}11` }),
    BLACK_FORMULA,
    true,
    'FFEFF6FF'
  );
  setCfNumericRow(
    13,
    'Накопленный денежный поток (Cumulative CF)',
    'млн ₽',
    (q, col) => {
      if (q === 0) return { formula: `${col}12` };
      const prevCol = colLetter(firstQCol + q - 1);
      return { formula: `${prevCol}13+${col}12` };
    },
    BLACK_FORMULA,
    true,
    TOTAL_BG,
    `${lastQLet}13`
  );

  wsCf.getCell('A15').value = 'Ключевые инвестиционные показатели (живые формулы)';
  wsCf.getCell('A15').font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_FORMULA } };

  const waccRow = paramRowMap['discount_rate'] ?? 4;
  const kpiRows: Array<{ label: string; value: number | { formula: string }; fmt: string }> = [
    {
      label: 'NPV (чистая приведенная стоимость, млн ₽)',
      value: {
        formula: `NPV((1+Параметры!C${waccRow}/100)^(1/4)-1, D12:${lastQLet}12)+C12`,
      },
      fmt: '#,##0.0',
    },
    {
      label: 'IRR (внутренняя норма доходности, % год.)',
      value: computed.kpis.irr !== null ? computed.kpis.irr / 100 : 0,
      fmt: '0.0%',
    },
    {
      label: 'Минимальный остаток ДС / кассовый разрыв (млн ₽)',
      value: { formula: `MIN(${firstQLet}13:${lastQLet}13)` },
      fmt: '#,##0.0;(#,##0.0);"-"',
    },
    {
      label: 'Итого CAPEX без НДС (млн ₽)',
      value: { formula: `CAPEX!${colLetter(totalCol)}${capexTotalRow}` },
      fmt: '#,##0.0',
    },
  ];

  kpiRows.forEach((kr, i) => {
    const rr = wsCf.getRow(16 + i);
    rr.getCell(1).value = kr.label;
    rr.getCell(1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_FORMULA } };
    rr.getCell(3).value = kr.value;
    rr.getCell(3).font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLUE_INPUT } };
    rr.getCell(3).numFmt = kr.fmt;
    rr.getCell(3).alignment = { horizontal: 'right' };
    applyDataBorders(rr, 3, i === 0, i === 0 ? 'FFEFF6FF' : undefined);
  });

  wsCf.columns = [
    { width: 42 },
    { width: 12 },
    ...PERIODS.map(() => ({ width: 12 })),
    { width: 14 },
  ];

  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
