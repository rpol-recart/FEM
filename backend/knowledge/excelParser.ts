import ExcelJS from 'exceljs';
import type {
  ExcelSheetPreview,
  ExtractedExcelFormula,
} from '../../shared/contracts/knowledge';

function formatCellValue(
  val: ExcelJS.CellValue,
  wsName: string,
  address: string,
  rowNum: number,
  rowLabel: string,
  extractedFormulas: ExtractedExcelFormula[],
  numberPrecision: number
): { display: string; isFormula: boolean } {
  if (val && typeof val === 'object' && 'formula' in val) {
    const formulaObj = val as { formula?: string; result?: unknown };
    const resStr =
      formulaObj.result !== undefined && formulaObj.result !== null
        ? String(
            typeof formulaObj.result === 'number'
              ? Number(formulaObj.result.toFixed(2))
              : formulaObj.result
          )
        : '';
    const display = `${resStr} [=${formulaObj.formula}]`.trim();
    if (formulaObj.formula && extractedFormulas.length < 40) {
      extractedFormulas.push({
        sheet: wsName,
        cell: address,
        label: rowLabel || `Строка ${rowNum}`,
        formula: `=${formulaObj.formula}`,
      });
    }
    return { display, isFormula: true };
  }
  if (val && typeof val === 'object' && 'richText' in val) {
    const rt = (val as { richText: Array<{ text: string }> }).richText;
    return { display: rt.map((r) => r.text).join(''), isFormula: false };
  }
  if (val instanceof Date) {
    return { display: val.toISOString().slice(0, 10), isFormula: false };
  }
  if (typeof val === 'number') {
    const display = Number.isInteger(val)
      ? String(val)
      : String(Number(val.toFixed(numberPrecision)));
    return { display, isFormula: false };
  }
  if (val !== null && val !== undefined) {
    return { display: String(val).trim(), isFormula: false };
  }
  return { display: '', isFormula: false };
}

/**
 * Deterministic Excel (.xlsx) parser extracting sheets, formatted rows, and live Excel formulas.
 */
export async function parseExcelWorkbookBase64(
  base64Data: string,
  fileName: string
): Promise<{
  sheets: string[];
  extractedText: string;
  extractedFormulas: ExtractedExcelFormula[];
}> {
  const detailed = await parseExcelDetailed(base64Data, fileName, {
    maxCol: 14,
    numberPrecision: 3,
    maxTextLength: 28000,
  });
  return {
    sheets: detailed.sheets.map((s) => s.name),
    extractedText: detailed.extractedText,
    extractedFormulas: detailed.extractedFormulas,
  };
}

/**
 * Detailed Excel (.xlsx) parser that also builds per-sheet preview matrices for the Excel Dissection Wizard.
 */
export async function parseExcelDetailed(
  base64Data: string,
  fileName: string,
  options: { maxCol?: number; numberPrecision?: number; maxTextLength?: number } = {}
): Promise<{
  sheets: ExcelSheetPreview[];
  extractedText: string;
  extractedFormulas: ExtractedExcelFormula[];
}> {
  const maxCol = options.maxCol ?? 10;
  const numberPrecision = options.numberPrecision ?? 2;
  const maxTextLength = options.maxTextLength ?? 26000;

  const wb = new ExcelJS.Workbook();
  const buf = Buffer.from(base64Data, 'base64');
  await wb.xlsx.load(buf as unknown as ArrayBuffer);

  const sheets: ExcelSheetPreview[] = [];
  const extractedFormulas: ExtractedExcelFormula[] = [];
  const textBlocks: string[] = [`EXCEL WORKBOOK: ${fileName}`];

  wb.eachSheet((ws) => {
    const previewRows: string[][] = [];
    let rowCount = 0;
    let formulaCount = 0;
    textBlocks.push(`\n=== Лист: ${ws.name} ===`);

    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      rowCount++;
      const cellsOut: string[] = [];
      let rowLabel = '';

      row.eachCell({ includeEmpty: false }, (cell, colNum) => {
        if (colNum > maxCol) return;
        const { display, isFormula } = formatCellValue(
          cell.value,
          ws.name,
          cell.address,
          rowNum,
          rowLabel,
          extractedFormulas,
          numberPrecision
        );
        if (isFormula) formulaCount++;
        if (display) {
          if (colNum <= 2 && !rowLabel && !/^[\d.,\-+()%\s]+$/.test(display)) {
            rowLabel = display.slice(0, 64);
          }
          cellsOut.push(display);
        }
      });

      if (cellsOut.length > 0) {
        if (previewRows.length < 18) {
          previewRows.push(cellsOut.slice(0, 8));
        }
        if (rowCount <= 85) {
          textBlocks.push(cellsOut.join(' | '));
        }
      }
    });

    sheets.push({
      name: ws.name,
      rowCount,
      formulaCount,
      previewRows,
    });
  });

  return {
    sheets,
    extractedText: textBlocks.join('\n').slice(0, maxTextLength),
    extractedFormulas,
  };
}
