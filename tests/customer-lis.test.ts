import test from 'node:test';
import assert from 'node:assert/strict';
import { customerBasis, parseCustomerLis } from '../lib/customer-lis';
import { botReportPayload } from '../lib/bot-report';

const codes = ['ANT', 'BAL'];

test('Google Sheet LIS uses complete dated columns and skips totals, blank cells and future bases', () => {
  const csv = '\uFEFFNo,Pelanggan,Des 2026,Jan 2027,Februari 2027,2028-01\r\n1,ANT,"9.045",9.100,9.200,9.300\r\n2,BAL,19.418,,19.500,19.600\r\n,TOTAL,28.463,0,0,0\r\n';
  const parsed = parseCustomerLis(csv, codes);
  assert.deepEqual(parsed, {
    '2026-12': { ANT: 9045, BAL: 19418 },
    '2027-02': { ANT: 9200, BAL: 19500 },
    '2028-01': { ANT: 9300, BAL: 19600 },
  });
  assert.equal(customerBasis('2027-01-01', parsed, {}).month, '2026-12');
  assert.equal(customerBasis('2027-02-01', parsed, {}).month, '2027-02');
  assert.equal(customerBasis('2026-11-30', parsed, {}).month, null);
  const updated = parseCustomerLis(csv.replace('19.418,,', '19.418,19.490,'), codes);
  assert.equal(customerBasis('2027-01-01', updated, {}).customers.BAL, 19490);
  assert.throws(() => parseCustomerLis(csv+'3,BAL,1', codes), /STO ganda/);
});

test('bot payload freezes current operational-month LIS and uses December LIS for the January H-1 snapshot', () => {
  const mapping = { ANT: { branch: 'MAKASSAR', sa: 'TAMALANREA', region: 'SULBAGSEL' } };
  const months = { '2026-12': { ANT: 9045 }, '2027-01': { ANT: 9100 } };
  const base = { date: '2027-01-01', counts: { ANT: 2 }, mapping };
  const before = botReportPayload({ ...base, capturedAt: '2026-12-31T23:59:59.000Z' }, [], null, months);
  const after = botReportPayload({ ...base, capturedAt: '2027-01-01T00:00:00.000Z' }, [], null, months);
  assert.equal(before.current.lisMonth, '2026-12');
  assert.deepEqual(after.current.lisByWorkzone, { ANT: 9100 });
  assert.deepEqual(after.previous?.lisByWorkzone, { ANT: 9045 });
});
