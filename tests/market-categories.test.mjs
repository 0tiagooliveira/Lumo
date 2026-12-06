import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const start=html.indexOf('function fiscalCategory(name){');
const end=html.indexOf('function fiscalItemsForStore(',start);
const categoryStart=html.indexOf('function marketItemCategory(item){');
const categoryEnd=html.indexOf('function marketOverview(',categoryStart);
const ctx=createContext({C:{
 normalize:s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),
 category:()=> 'Mercearia'
}});
runInContext(html.slice(start,end)+html.slice(categoryStart,categoryEnd),ctx);
test('categorias consideram nomes e abreviações fiscais',()=>{
 for(const [name,category] of [['SAL LEBRE 1KG','Mercearia'],['ARROZ URBANO','Mercearia'],['DESINF TRIEX','Higiene e limpeza'],['CR DENT COLGATE','Higiene pessoal'],['COALH CAROLINA','Laticínios'],['BEB LACT UNIBAB','Laticínios'],['REFRESC CLIGHT','Bebidas'],['CENOURA KG','Hortifruti'],['LASANH PERDIGAO','Congelados']]){
  assert.equal(ctx.fiscalCategory(name),category,name);
 }
});
test('escolha manual é preservada, inclusive Outros',()=>{
 assert.equal(ctx.marketItemCategory({name:'Leite',category:'Bebidas',fiscalManualEdit:true}),'Bebidas');
 assert.equal(ctx.marketItemCategory({name:'Leite',category:'Outros',fiscalManualEdit:true}),'Outros');
});

test('itens da nota recebem categorias específicas, sem perder escolhas manuais',()=>{
 for(const [name,category] of [['Fórmula infantil','Infantil'],['FORM INF NINHO 1 2 KG','Infantil'],["Fio Dental Johnson's Reach",'Higiene pessoal'],['Fermento em Pó Royal 100g','Mercearia'],['LTE FER ELEGE 1 15 KG','Laticínios'],['Papinha Papapá 100g','Infantil'],['Pipoca Kinino 100g','Mercearia'],['Bifinho Cordeiro New Dots Cães 50g','Pets']]){
  assert.equal(ctx.fiscalCategory(name),category,name);
 }
 assert.equal(ctx.marketItemCategory({name:'Fórmula infantil',category:'Outros',fiscalManualEdit:true}),'Outros');
});
