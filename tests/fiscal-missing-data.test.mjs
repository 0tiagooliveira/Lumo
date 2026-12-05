import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {createContext,runInContext} from 'node:vm';

const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const match=html.match(/function receiptKnownTotal\(r\)\{[^\n]*\}\nfunction receiptTotalDisplay\(r\)\{[^\n]*\}/);
assert.ok(match,'Funções de apresentação do total fiscal devem existir');
const display=new Function('money',match[0]+';return receiptTotalDisplay;')(
 cents=>'R$ '+(Number(cents)/100).toFixed(2).replace('.',','));

test('nota QR com valor desconhecido não é exibida como R$ 0,00',()=>{
 assert.equal(display({source:'QR / chave fiscal (não verificado)',totalCents:0,items:[]}), 'Valor não informado');
});
test('nota com total importado apresenta o valor verdadeiro',()=>{
 assert.equal(display({source:'XML fiscal',totalCents:1334,items:[{}]}),'R$ 13,34');
});
test('total zero digitado e confirmado não é confundido com valor ausente',()=>{
 assert.equal(display({source:'Registro manual',totalCents:0,totalConfirmed:true}),'R$ 0,00');
});
test('a revisão do QR não pré-preenche valor desconhecido como zero',()=>{
 assert.match(html,/Valor total \(R\$\) — se conhecido/);
 assert.match(html,/placeholder="Ainda não informado"/);
});
test('revisão permite ver detalhes fiscais sem obrigar longa rolagem',()=>{
 assert.match(html,/details class="fiscal-extra mt-14"><summary>Chave e dados fiscais/);
});
test('o aplicativo não afirma consulta SEFAZ antes de abrir o portal',()=>{
 assert.match(html,/A chave já está guardada. Importe o PDF ou XML para preencher a nota/);
});

test('DANFE impresso com acentos separados reconstitui códigos e preserva total e descontos',()=>{
 const context=createContext({URL});
 const start=html.lastIndexOf('<script>',html.indexOf('else root.AppCore = api;'))+'<script>'.length;
 runInContext(html.slice(start,html.indexOf('</script>',start)),context);
 const danfe=[
  'MERCADO EXEMPLO','CNPJ: 12.345.678/0001-91',
  'CENOURA KG (C ó digo: 3408) Vl. Total','2,17','Qtde.: 0,725 UN: Kg Vl. Unit.: 2,993103',
  'ARROZ EXEMPLO (C ó digo: 14512) Vl. Total','10,00','Qtde.: 1 UN: Un Vl. Unit.: 10',
  'Qtd. total de itens: 2','Valor total R$: 12,17','Descontos R$: 0,50','Valor a pagar R$: 11,67',
  'Cart ã o de Cr é dito 5,00','Cart ã o de D é bito 6,67','Emiss ã o: 02/12/2026'
 ].join('\n');
 const r=context.AppCore.parseFiscalPublicPage(danfe);
 assert.equal(r.store,'MERCADO EXEMPLO');
 assert.equal(r.date,'2026-12-02');
 assert.equal(r.totalCents,1167);
 assert.equal(r.discountCents,50);
 assert.equal(r.payment,'Pagamento dividido');
 assert.equal(r.items[0].sku,'3408');
 assert.equal(r.items[0].qty,0.725);
 assert.equal(r.items[0].totalCents,217);
 assert.equal(r.items.length,2);
 assert.equal(r.fiscalIssues.length,0);
});
