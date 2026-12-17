import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const key = 'select-saved-products';
const tick = () => new Promise(resolve => setImmediate(resolve));
const purchase = (id, extra = {}) => ({
  id, name: '기록 ' + id, price: 0, createdAt: '2024-01-02',
  measurements: { __kind: 'purchase', __productCode: 'S00' + id, __finance: { cost: 15000, purchaseDate: '2024-01-02' }, ...extra }
});

async function page(t, rows = [], params = '') {
  const dom = new JSDOM(source('purchases/index.html'), {
    url: 'https://example.test/shop/purchases/?app=36' + params, runScripts: 'outside-only'
  });
  const w = dom.window;
  t.after(() => w.close());
  const $ = selector => w.document.querySelector(selector);
  const list = () => JSON.parse(w.localStorage.getItem(key));
  const set = (selector, value) => {
    $(selector).value = value;
    $(selector).dispatchEvent(new w.Event('input', {bubbles: true}));
  };
  w.localStorage.setItem(key, JSON.stringify(rows));
  w.supabase = { createClient: () => ({ auth: {
    onAuthStateChange() {}, getSession: async () => ({data: {session: null}})
  } }) };
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.confirm = () => true;
  for (const script of ['cloud-core.js', 'products/finance.js', 'ledger.js', 'purchases/purchases.js']) {
    w.eval(source(script));
  }
  await tick();
  assert.equal($('#addPurchase fieldset').disabled, false);
  return { w, $, set, list, count: () => w.document.querySelectorAll('#rows .row').length };
}

test('purchase entry preserves repeated vendor, date and location, distinguishes zero from missing, and links to the same record', async t => {
  const { w, $, set, list, count } = await page(t);
  const form = $('#addPurchase');
  assert.equal($('[name=purchaseDate]').value, w.SelectFinance.today());
  set('[name=item]', '남색 니트');
  set('[name=cost]', '25,000');
  set('[name=vendor]', '도매 상가');
  set('[name=purchaseDate]', '2024-02-01');
  set('[name=location]', '창고');
  set('[name=note]', '오른쪽 소매 자수');
  $('[name=repeat]').checked = true;
  form.requestSubmit();
  form.requestSubmit();
  await tick();
  assert.equal(list().length, 1);
  const saved = list()[0];
  assert.equal(saved.measurements.__kind, 'purchase');
  assert.equal(saved.measurements.__productCode, 'S001');
  assert.equal(saved.measurements.__finance.cost, 25000);
  assert.equal(saved.measurements.__finance.purchaseNote, '오른쪽 소매 자수');
  assert.equal($('[name=vendor]').value, '도매 상가');
  assert.equal($('[name=purchaseDate]').value, '2024-02-01');
  assert.equal($('[name=location]').value, '창고');
  assert.equal($('[name=note]').value, '');
  assert.equal($('[name=cost]').value, '');
  const writer = new URL($('.writer').href);
  assert.equal(writer.pathname, '/shop/');
  assert.equal(writer.searchParams.get('purchase'), String(saved.id));
  assert.equal(writer.searchParams.get('owner'), 'local');
  set('[name=item]', '무료 상품');
  set('[name=cost]', '0');
  form.requestSubmit();
  await tick();
  assert.equal(list()[0].measurements.__finance.cost, 0);
  set('[name=item]', '미확인 상품');
  form.requestSubmit();
  await tick();
  assert.equal(list()[0].measurements.__finance.cost, null);
  assert.equal($('#pendingTotal').textContent, '25,000원');
  $('button[data-filter=missing]').click();
  assert.equal(count(), 1);
  $('button[data-edit]').click();
  set('#editFields [name=item]', '수정한 이름');
  set('#editFields [name=cost]', '80000');
  $('#editPurchase').requestSubmit();
  await tick();
  assert.equal(list()[0].measurements.__finance.cost, 80000);
  assert.equal(list()[0].name, '수정한 이름');
  assert.equal(count(), 0);
  assert.equal($('#pendingTotal').textContent, '105,000원');
  $('button[data-filter=all]').click();
  set('#query', '수정한이름');
  assert.equal(count(), 1);
  $('button[data-edit]').click();
  $('#trash').click();
  await tick();
  assert.ok(list()[0].measurements.__deletedAt);
  assert.equal(list().length, 3);
  assert.equal(count(), 0);
  assert.equal($('#pendingTotal').textContent, '25,000원');
});

test('dashboard edit links require the correct owner and stale purchases cannot overwrite newer changes', async t => {
  const blocked = await page(t, [purchase(1)], '&edit=1&owner=someone-else');
  assert.equal(blocked.$('#editor').open, false);
  assert.match(blocked.$('#message').textContent, /계정/);
  const { w, $, list, set } = await page(t, [purchase(1)], '&edit=1&owner=local');
  assert.equal($('#editor').open, true);
  assert.equal($('#editFields [name=item]').value, '기록 1');
  assert.equal(new URL(w.location.href).searchParams.has('edit'), false);
  const newer = list();
  newer[0].measurements.__revision = 2;
  newer[0].measurements.__finance.cost = 90000;
  w.localStorage.setItem(key, JSON.stringify(newer));
  set('#editFields [name=cost]', '35000');
  $('#editPurchase').requestSubmit();
  await tick();
  assert.match($('#editStatus').textContent, /새로고침/);
  assert.equal($('#editor').open, true);
  assert.equal(list()[0].measurements.__finance.cost, 90000);
});

test('purchase corrections on sold goods preserve settlement, reject dates after sale, and exclude expenses and trash', async t => {
  const sale = purchase(3, {__kind: 'product', __soldAt: '2024-03-01T12:00:00+09:00',
    __finance: {actual: 46000, planned: 55000, settlement: 'paid', cost: 25000, purchaseDate: '2024-02-05'}});
  sale.price = 55000;
  const { $, set, list, count } = await page(t, [
    purchase(1, {__deletedAt: '2024-02-01'}), purchase(2, {__kind: 'expense'}), sale
  ]);
  $('button[data-filter=all]').click();
  assert.equal(count(), 1);
  assert.equal($('.writer'), null);
  $('button[data-edit]').click();
  assert.equal($('#trash').hidden, true);
  set('#editFields [name=purchaseDate]', '2024-03-02');
  $('#editPurchase').requestSubmit();
  await tick();
  assert.match($('#editStatus').textContent, /판매일/);
  assert.equal(list()[2].measurements.__finance.purchaseDate, '2024-02-05');
  set('#editFields [name=purchaseDate]', '2024-03-01');
  set('#editFields [name=cost]', '13000');
  $('#editPurchase').requestSubmit();
  await tick();
  const stored = list()[2];
  assert.equal(stored.measurements.__finance.cost, 13000);
  assert.equal(stored.measurements.__finance.actual, 46000);
  assert.equal(stored.measurements.__finance.settlement, 'paid');
  assert.equal(stored.price, 55000);
  assert.equal(stored.measurements.__soldAt, sale.measurements.__soldAt);
});
