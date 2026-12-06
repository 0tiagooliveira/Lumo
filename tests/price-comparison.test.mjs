import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const start=html.indexOf('function exactHistoricalPrice(item){');
const end=html.indexOf('function estimatedListTotal(',start);
const rows=[{item:{barcode:'7896256601848',name:'Leite 1L',unit:'un'},prices:[{cents:500,date:'2026-01-01'}]}];
const ctx=createContext({historicalPriceSeries:()=>rows,productPhotoCode:i=>i.barcode||'',priceUnit:u=>u,Cat:{mismatch:()=>''},money:c=>'R$ '+(c/100).toFixed(2)});
runInContext(html.slice(start,end),ctx);
test('comparação só usa histórico do mesmo código e unidade',()=>{
 assert.equal(ctx.exactHistoricalPrice({barcode:'7896256601848',unit:'un'}).cents,500);
 assert.equal(ctx.exactHistoricalPrice({barcode:'7896256601848',unit:'kg'}),null);
 assert.equal(ctx.exactHistoricalPrice({barcode:'7891234567895',unit:'un'}),null);
 assert.equal(ctx.exactHistoricalPrice({name:'Leite 1L',unit:'un'}),null);
});
test('comparação informa aumento, redução e preço igual',()=>{
 assert.match(ctx.priceComparisonText(600,500),/Mais caro/);
 assert.match(ctx.priceComparisonText(400,500),/Mais barato/);
 assert.match(ctx.priceComparisonText(500,500),/Mesmo preço/);
 assert.match(ctx.priceComparisonText(0,500),/Informe o preço/);
});
