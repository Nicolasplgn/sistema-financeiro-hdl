// Peças comuns das planilhas exportadas.
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

export const ACCOUNTING = '#,##0.00;(#,##0.00);"–"';
export const PERCENT = '0.0%;(0.0%);"–"';
const HEAD = 'FF16302A';

/** 1 → A, 27 → AA */
export const col = (n) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};
export const cents = (v) => Math.round((Number(v) || 0) * 100) / 100;

export const newWorkbook = () => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Razão Clara';
  wb.created = new Date();
  // O Excel refaz as contas ao abrir; os resultados gravados servem às prévias.
  wb.calcProperties.fullCalcOnLoad = true;
  return wb;
};

export const styleHeader = (row) => {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } }; });
  row.height = 22;
};

export const download = async (wb, name) => {
  const buffer = await wb.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_')}.xlsx`);
};
