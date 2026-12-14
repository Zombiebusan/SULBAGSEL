export type CustomerLis = Record<string, number>;
export type MonthlyCustomerLis = Record<string, CustomerLis>;
export interface LisRevision {
  months: MonthlyCustomerLis;
  source: 'sheet' | 'cache' | 'reference';
}

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1dHIo40gc3Nkr5HVKNuUmTI3TgHv2LsEKeiREnbAC1JM/export?format=csv&gid=0';
const monthNumbers = new Map([
  ['jan', 1], ['feb', 2], ['mar', 3], ['apr', 4], ['mei', 5], ['may', 5], ['jun', 6], ['jul', 7],
  ['agu', 8], ['ags', 8], ['aug', 8], ['sep', 9], ['okt', 10], ['oct', 10], ['nov', 11], ['des', 12], ['dec', 12],
]);

// Verified initial sheet export, used only when a fresh sheet is unavailable.
const december2026: CustomerLis = {
  AJN: 514, ANT: 9045, BAL: 19418, BAR: 4242, BBU: 14585, BLK: 7854, BTN: 3617, CGI: 2058, ENR: 2849, JNP: 4340,
  KDR: 15917, KIM: 1930, KKA: 6006, LSS: 1962, MAJ: 4615, MAK: 4955, MAL: 718, MAM: 11010, MAR: 5633, MAS: 6174,
  MAT: 21249, MDG: 31408, MLL: 1782, MMS: 1543, PIN: 9041, PKN: 6654, PLP: 19290, PLW: 4791, PMA: 2676, PNK: 30580,
  PRE: 13851, RAH: 3366, RPN: 2013, RTP: 7849, SID: 6702, SIN: 5265, SIW: 835, SKG: 9844, SLY: 2439, SRK: 6002,
  SUD: 15536, SUG: 20200, TKA: 5421, TMA: 11712, TTE: 1128, UNH: 8179, WNC: 2455, WON: 3422, WTG: 4396, WTP: 11413,
};

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (char === ',' || char === '\r' || char === '\n')) {
      row.push(cell.trim()); cell = '';
      if (char !== ',') {
        rows.push(row); row = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
      }
    } else cell += char;
  }
  if (quoted) throw new Error('CSV LIS tidak lengkap.');
  rows.push([...row, cell.trim()]);
  return rows;
}

export function parseCustomerLis(csv: string, expectedCodes: readonly string[]): MonthlyCustomerLis {
  const [header, ...rows] = csvRows(csv);
  const codeIndex = header.findIndex(cell => /^(pelanggan|sto|workzone)$/i.test(cell));
  if (codeIndex === -1) throw new Error('Kolom STO LIS tidak ditemukan.');
  const columns = header.flatMap((cell, index) => {
    const iso = /^(20\d\d)[-/](0[1-9]|1[0-2])$/.exec(cell);
    if (iso) return [{ month: `${iso[1]}-${iso[2]}`, index }];
    const named = /^([a-z]+)\s+(20\d\d)$/i.exec(cell);
    const number = named && monthNumbers.get(named[1].slice(0, 3).toLowerCase());
    return number ? [{ month: `${named[2]}-${String(number).padStart(2, '0')}`, index }] : [];
  });
  if (!columns.length || new Set(columns.map(c => c.month)).size !== columns.length) throw new Error('Kolom bulan LIS tidak valid.');
  const byCode = new Map<string, string[]>();
  const codes = new Set(expectedCodes);
  for (const row of rows) {
    const code = row[codeIndex]?.toUpperCase();
    if (!codes.has(code)) continue; // Total dan wilayah lain bukan bagian dari basis STO.
    if (byCode.has(code)) throw new Error('STO ganda pada Google Sheet LIS.');
    byCode.set(code, row);
  }
  const months: MonthlyCustomerLis = {};
  for (const { month, index } of columns) {
    const counts = Object.fromEntries(expectedCodes.map(code => {
      const cell = byCode.get(code)?.[index] ?? '';
      const value = /^\d+$|^\d{1,3}(\.\d{3})+$/.test(cell) ? Number(cell.replaceAll('.', '')) : NaN;
      return [code, value];
    }));
    if (Object.values(counts).every(value => Number.isSafeInteger(value) && value > 0 && value <= 10_000_000))
      months[month] = counts;
  }
  return months;
}

export function customerBasis(date: string, months: MonthlyCustomerLis, referenceCustomers: CustomerLis) {
  const period = date.slice(0, 7);
  const month = Object.keys(months).filter(value => value <= period).sort().at(-1);
  return month ? { month, customers: months[month] } : { month: null, customers: referenceCustomers };
}

let pending: Promise<LisRevision> | undefined;
let lastGood: MonthlyCustomerLis | undefined;
export function loadCustomerLis(referenceCustomers: CustomerLis): Promise<LisRevision> {
  if (process.env.UNSPEC_LIS_SHEET_DISABLED === '1') return Promise.resolve({ months: {}, source: 'reference' });
  return pending ??= (async (): Promise<LisRevision> => {
    try {
      const response = await fetch(SHEET_URL, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Google Sheet LIS belum dapat dibaca.');
      const csv = await response.text();
      if (csv.length > 500_000) throw new Error('Google Sheet LIS melebihi batas ukuran.');
      const months = parseCustomerLis(csv, Object.keys(referenceCustomers));
      if (!Object.keys(months).length) throw new Error('Belum ada kolom LIS yang lengkap.');
      lastGood = months;
      return { months, source: 'sheet' };
    } catch {
      return lastGood ? { months: lastGood, source: 'cache' } : { months: { '2026-12': december2026 }, source: 'reference' };
    }
  })().finally(() => { pending = undefined; });
}
