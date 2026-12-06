import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const start=html.indexOf('function archivedFiscalSource(purchase){');
const end=html.indexOf('function archivedFiscalProducts(',start);
const normalize=s=>String(s||'').toLowerCase().trim();
const ctx=createContext({state:{receipts:[]},C:{normalize,lineTotal:i=>i.qty*i.unitPriceCents},Cat:{gtinKey:x=>x||''},productPhotoCode:i=>i.barcode||'',imageFromCatalog:i=>i?.imageUrl||''});
runInContext(html.slice(start,end),ctx);
const base={originalName:'LEITE TESTE',name:'LEITE TESTE',qty:1,unit:'un',unitPriceCents:500,totalCents:500};
const matched={...base,name:'Leite Teste Integral 1 L',barcode:'7896256601848',sku:'123',imageUrl:'https://example.test/leite.webp',catalogMatch:{approvedAt:'2026-01-01'}};
function source(item,lines=[matched]){ctx.state.receipts=[{id:'r',store:'Muffato',items:lines}];return ctx.archivedFiscalSource({receiptId:'r',items:[item]}).items[0];}
test('linha vinculada recupera identificação e foto mantendo valor da compra',()=>{
 const row=source({...base});assert.equal(row.name,matched.name);assert.equal(row.barcode,matched.barcode);assert.equal(row.imageUrl,matched.imageUrl);assert.equal(row.totalCents,500);
});
test('preserva nome editado e não mistura códigos divergentes',()=>{
 const edited=source({...base,name:'Meu leite',fiscalManualEdit:true});assert.equal(edited.name,'Meu leite');assert.equal(edited.barcode,'');assert.equal(edited.catalogMatch,undefined);
 const conflict=source({...base,barcode:'7891234567895'});assert.equal(conflict.name,base.name);assert.equal(conflict.imageUrl,undefined);
});
test('linhas ambíguas não recebem identificação de outra ocorrência',()=>{
 const row=source({...base},[matched,{...matched,name:'Outra variante',sku:'456'}]);assert.equal(row.name,base.name);assert.equal(row.imageUrl,undefined);
});
