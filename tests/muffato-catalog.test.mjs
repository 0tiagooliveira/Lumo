import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const catalogDir = new URL('../web/catalog/', import.meta.url);
const context = createContext({ URL });
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const catalogScript = html.match(/\/\* Lumo · identificações locais,[\s\S]*?(?=<\/script>)/)[0];
runInContext(readFileSync(new URL('packshots.js', catalogDir), 'utf8'), context);
runInContext(catalogScript, context);
const catalog = context.LumoCatalog;
const rows = JSON.parse(readFileSync(new URL('muffato.json', catalogDir), 'utf8'));

test('the two Pé Vermelho SKUs resolve to their own verified GTIN and photo', () => {
  const carioca = catalog.findMatch({ sku: '119447' }, {
    marketId: 'muffato',
    entries: catalog.allEntries(),
  });
  assert.equal(carioca.entry.barcode, '7898171400025');
  assert.match(carioca.entry.imageUrl, /192-192\/7898171400025/);
  const preto = catalog.searchMuffatoIndex(rows, '7898171400049')[0] ??
    catalog.VERIFIED_PHOTOS_BY_GTIN.get('7898171400049');
  assert.match(preto.name, /preto/i);
  assert.notEqual(preto.imageUrl, carioca.entry.imageUrl);
  const conflict = catalog.findMatch({ sku: '119447', barcode: '7898171400049' }, {
    marketId: 'muffato',
    entries: catalog.allEntries(),
  });
  assert.equal(conflict.method, 'EAN/GTIN');
  assert.equal(conflict.entry.sku, '149469');
});

test('unreviewed listing photos are absent and conflicting packaging requires a check', () => {
  const row = rows.find(entry => entry[2] && !catalog.VERIFIED_PHOTOS_BY_GTIN.has(entry[2]));
  assert.equal(catalog.muffatoProduct(row).imageUrl, '');
  const bread = catalog.findMatch({ sku: '234323' }, { marketId: 'muffato', entries: catalog.allEntries() });
  assert.match(bread.difference, /confira a embalagem/i);
});

test('Muffato indexes are consistent and barcode requests stay separate from the full search', () => {
  const barcode = '7898902299058';
  const bucket = Number(barcode.slice(-4)) % 16;
  const shard = JSON.parse(readFileSync(new URL(`muffato-ean/${bucket}.json`, catalogDir), 'utf8'));
  assert.equal(catalog.muffatoProduct(shard[barcode]).name, catalog.searchMuffatoIndex(rows, barcode)[0].name);
  const worker = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(worker.match(/const CORE[^\n]*/)[0], /muffato\.json|muffato-ean|\.webp/);
});
