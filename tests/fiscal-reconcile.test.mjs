import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileFiscal} from '../web/fiscal-reconcile.mjs';

const line=(name,barcode='',qty=1,unitPriceCents=100,unit='un')=>({name,barcode,qty,unit,unitPriceCents});

test('EAN exact beats names and shows an independent price difference',()=>{
 const cart=[line('Feijão','7898171400049',2,749)];
 const receipt=[line('Feijão','7898171400025',2,849),line('Pé Vermelho Preto','7898171400049',2,799)];
 const result=reconcileFiscal(cart,receipt);
 assert.equal(result.rows[0].method,'ean');
 assert.equal(result.rows[0].noteIndex,1);
 assert.equal(result.rows[0].difference.unitPrice,50);
 assert.equal(result.rows[0].difference.total,100);
 assert.equal(result.onlyReceipt.length,1);
 assert.equal(cart[0].unitPriceCents,749);
});

test('a partial name can suggest a unique pair without using price alone',()=>{
 const cart=[line('Macarrão parafuso','',2,339),line('Detergente','',1,699)];
 const receipt=[line('Macarrão Parafuso Dona Benta','',2,339),line('Biscoito','',1,699)];
 const result=reconcileFiscal(cart,receipt);
 assert.equal(result.rows[0].method,'name');
 assert.equal(result.rows[1].note,null);
});

test('quantity and price can distinguish chocolates, but an ambiguous flavor still needs review',()=>{
 const cart=[line('Chocolate','',1,1259),line('Chocolate','',1,1241),line('Suco em pó','',1,169)];
 const receipt=[line('Bombons Garoto','',1,1241),line('Bombons Nestlé','',1,1259),line('Refresco Clight Laranja','',2,169),line('Refresco Clight Morango','',2,169)];
 assert.deepEqual(reconcileFiscal(cart,receipt).rows.map(r=>r.noteIndex),[1,0,null]);
 const reviewed=reconcileFiscal(cart,receipt,{2:3});
 assert.equal(reviewed.rows[2].method,'manual');
 assert.equal(reviewed.rows[2].difference.quantity,false);
 assert.equal(reviewed.rows[2].noteIndex,3);
 assert.equal(reviewed.onlyReceipt.length,1);
});

test('weights and packages stay distinct; no per-unit delta when units differ',()=>{
 const result=reconcileFiscal([line('Cenoura','',1,299)],[line('Cenoura','',0.725,299,'kg')]);
 assert.equal(result.rows[0].difference.units,false);
 assert.equal(result.rows[0].difference.unitPrice,null);
});

test('embalagem indicada na lista evita associar tamanho diferente',()=>{
 const result=reconcileFiscal([line('Iogurte morango 170g')],[line('Iogurte morango 500g'),line('Iogurte morango 170g')]);
 assert.equal(result.rows[0].noteIndex,1);
 assert.equal(result.onlyReceipt.length,1);
 const equivalent=reconcileFiscal([line('Arroz integral 1 kg')],[line('Arroz integral 1000 g')]);
 assert.equal(equivalent.rows[0].noteIndex,0);
});

test('sabores explicitamente diferentes não são associados pelo nome',()=>{
 const result=reconcileFiscal([line('Suco laranja 1L')],[line('Suco uva 1L')]);
 assert.equal(result.rows[0].note,null);
 assert.equal(result.onlyReceipt.length,1);
});

test('EAN igual e confirmação manual continuam possíveis',()=>{
 const cart=[line('Iogurte morango 170g','7898171400049')];
 const note=[line('Iogurte 500g','7898171400049')];
 assert.equal(reconcileFiscal(cart,note).rows[0].method,'ean');
 assert.equal(reconcileFiscal([line('Suco laranja')],[line('Suco uva')],{0:0}).rows[0].method,'manual');
});
