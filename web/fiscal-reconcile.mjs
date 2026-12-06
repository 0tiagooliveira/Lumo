// Compare a receipt with a list without changing either set of values.
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const stopWords = new Set(['de', 'do', 'da', 'com', 'sem', 'em', 'un', 'kg', 'ml', 'g', 'no', 'na']);
const equivalent = {parabolizado:'parboilizado', iorgut:'iogurte', fjao:'feijao', pto:'preto', paparica:'paprica', canutri:'panutrir', anutri:'panutrir', panutri:'panutrir', bombom:'chocolate', bombons:'chocolate', lenco:'toalha', umedecida:'umedecido', umedecidas:'umedecido'};
const tokens = name => [...new Set(normalize(name).replace(/\bsuco em po\b/g,'refresco').split(' ').filter(word=>word&&!stopWords.has(word)&&!/^\d/.test(word)).map(word=>equivalent[word]||word))];
const unitKey = unit => ({un:'un', unid:'un', und:'un', unidade:'un'}[normalize(unit)] || normalize(unit));

// Do not infer identity from a shared name when both descriptions specify
// different pack sizes or distinct variants. Missing details remain reviewable.
function packMeasures(text){
 const matches=String(text||'').toLowerCase().matchAll(/\b(\d+(?:[.,]\d+)?)\s*(kg|ml|g|l)\b/g);
 return [...matches].map(([,raw,unit])=>{
  const n=Number(raw.replace(',','.'));
  return (unit==='kg'||unit==='g'?'peso:':'volume:')+Math.round(n*(unit==='kg'||unit==='l'?1000:1)*1000)/1000;
 });
}
const variantGroups=[
 ['morango','uva','laranja','maca','limao','maracuja','abacaxi','pessego','goiaba'],
 ['integral','desnatado','semidesnatado'],
 ['preto','carioca','branco']
];
function variantConflict(a,b){
 const left=new Set(normalize(a).split(' ')),right=new Set(normalize(b).split(' '));
 return variantGroups.some(group=>{
  const x=group.filter(word=>left.has(word)),y=group.filter(word=>right.has(word));
  return x.length>0&&y.length>0&&!x.some(word=>y.includes(word));
 });
}
function productDetailConflict(cart,receipt){
 const names=[receipt.name,...(receipt.aliases||[])];
 const expected=packMeasures(cart.name),found=names.flatMap(packMeasures);
 if(expected.length&&found.length&&!expected.some(value=>found.includes(value)))return true;
 return names.every(name=>variantConflict(cart.name,name));
}

function nameScore(cart, receipt){
 if(productDetailConflict(cart,receipt))return 0;
 const a=tokens(cart.name),b=new Set(tokens([receipt.name,...(receipt.aliases||[])].join(' ')));
 if(!a.length)return 0;
 const common=a.filter(word=>b.has(word)).length;
 if(normalize(cart.name)===normalize(receipt.name))return 5;
 if(common===a.length)return a.length>1?4:3;
 return a.length>2&&common>=2&&common/a.length>=.66?2:0;
}

function differences(list,note){
 const units=unitKey(list.unit)===unitKey(note.unit), hasPrice=list.unitPriceCents>0;
 const total=hasPrice?Math.round(list.qty*list.unitPriceCents):null;
 const noteAmount=note.totalCents??Math.round(note.qty*note.unitPriceCents);
 return {units,quantity:units&&Math.abs(list.qty-note.qty)<.0005,hasPrice,
  unitPrice:units&&hasPrice?note.unitPriceCents-list.unitPriceCents:null,
  total:total===null?null:noteAmount-total};
}

export function reconcileFiscal(list,receipt,overrides={}){
 const used=new Set(),paired=new Map();
 for(const [key,value] of Object.entries(overrides)){
  const index=Number(key);
  if(!Number.isInteger(index)||!list[index])continue;
  if(value===null){paired.set(index,{index:null,method:'manual'});continue;}
  if(!Number.isInteger(value)||!receipt[value]||used.has(value))continue;
  paired.set(index,{index:value,method:'manual'});used.add(value);
 }
 const rank=(cart,note,exact)=>{
  if(cart.barcode&&note.barcode&&cart.barcode!==note.barcode)return 0;
  if(exact)return Number(Boolean(cart.barcode&&cart.barcode===note.barcode));
  return nameScore(cart,note);
 };
 const matchPhase=(exact)=>{
  const candidates=new Map();
  for(const [i,item] of list.entries()){
   if(paired.has(i))continue;
   const options=[];
   for(const [j,row] of receipt.entries()){
    if(used.has(j))continue;
    const score=rank(item,row,exact);
    if(score)options.push({j,score});
   }
   const best=Math.max(0,...options.map(option=>option.score));
   const bestIds=options.filter(option=>option.score===best).map(option=>option.j);
   // Price only breaks a tie between already compatible candidates. It never identifies a product by itself.
   const sameAmounts=bestIds.length>1&&item.unitPriceCents>0?bestIds.filter(j=>{
    const value=differences(item,receipt[j]);
    return value.quantity&&value.unitPrice===0;
   }):[];
   candidates.set(i,sameAmounts.length===1?sameAmounts:bestIds);
  }
  const claims=new Map();
  for(const options of candidates.values())for(const j of options)claims.set(j,(claims.get(j)||0)+1);
  for(const [i,options] of candidates){
   if(options.length!==1||claims.get(options[0])!==1)continue;
   paired.set(i,{index:options[0],method:exact?'ean':'name'});
   used.add(options[0]);
  }
 };
 matchPhase(true);
 matchPhase(false);
 return {
  rows:list.map((item,i)=>{
   const match=paired.get(i),related=match?.index===null?null:receipt[match?.index];
   return {item,index:i,noteIndex:match?.index??null,method:match?.method||'',
    note:related||null,difference:related?differences(item,related):null};
  }),
  onlyReceipt:receipt.filter((_,index)=>!used.has(index))
 };
}
