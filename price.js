(function(){
'use strict';
var overlay=document.getElementById('psOverlay');
if(!overlay)return;
var input=document.getElementById('psInput');
var results=document.getElementById('psResults');
var meta=document.getElementById('psMeta');
var btn=document.getElementById('navSearchBtn');
var data=null;
var openState=false;

function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}

function load(){
  return fetch('price_index.json',)
    .then(function(r){return r.json()})
    .then(function(d){
      data=d;
      meta.textContent='数据更新 '+d.updated+' · 共 '+d.count+' 个编号';
    })
    .catch(function(){meta.textContent='报价数据暂不可用'});
}

function norm(q){return (q||'').toUpperCase().replace(/\s+/g,'').trim()}

function find(q){
  if(!data)return[];
  var nq=norm(q);
  if(!nq)return[];
  var out=[];
  for(var i=0;i<data.items.length&&out.length<20;i++){
    var k=norm(data.items[i].key);
    if(k.indexOf(nq)>-1)out.push(data.items[i]);
  }
  out.sort(function(a,b){return norm(a.key).indexOf(nq)-norm(b.key).indexOf(nq)});
  return out;
}

function fieldLabel(f,hints){
  for(var k in f){
    var up=k.toUpperCase().replace(/\s+/g,'');
    for(var i=0;i<hints.length;i++){if(up.indexOf(hints[i])>-1)return f[k]}
  }
  return '';
}

function chip(label,val){return '<span class="ps-chip"><b>'+esc(label)+'</b>'+esc(val)+'</span>'}

function render(q){
  var hits=find(q);
  if(!q){results.innerHTML='<div class="ps-empty">输入编号，查大货价 · 米样价 · 成分 · 幅宽 · 克重</div>';return}
  if(!hits.length){results.innerHTML='<div class="ps-empty">没有找到「'+esc(q)+'」</div>';return}
  results.innerHTML=hits.map(function(it){
    var f=it.fields||{};
    var comp=fieldLabel(f,['成分','织物','COMPOSITION','FIBER']);
    var width=fieldLabel(f,['幅宽','WIDTH']);
    var gsm=fieldLabel(f,['克重','G/M','WEIGHT','GSM']);
    var dyed=fieldLabel(f,['染色','后整理','DYE']);
    var minq=fieldLabel(f,['QTY','MIN']);
    
    var chips='';
    if(comp)chips+=chip('成分',comp);
    if(width)chips+=chip('幅宽',width);
    if(gsm)chips+=chip('克重',gsm);
    if(dyed)chips+=chip('染色',dyed);
    
if(minq)chips+=chip('起订量',minq);
    if(it.stock){
      var qty=fieldLabel(f,['数量','qty']);
      var spec=fieldLabel(f,['规格','spec']);
      if(qty)chips+=chip('数量',qty);
      if(spec)chips+=chip('规格',spec);
    }
    var smp=it.sample_price?'<div class="ps-price-row"><span class="ps-label">米样价 RMB/米</span><span class="ps-val sm">'+esc(it.sample_price)+'</span></div>':'';
    var stock=it.stock?'<span class="ps-stock">IN STOCK 现货</span>':'';
    return '<div class="ps-card">'+
      '<div class="ps-card-top"><div><span class="ps-key">'+esc((it.key||'').replace(/#\d+$/,''))+'</span>'+stock+'</div>'+
      '<div class="ps-prices">'+
        '<div class="ps-price-row"><span class="ps-label">大货价 RMB/米</span><span class="ps-val">'+esc(it.price||'—')+'</span></div>'+smp+
      '</div></div>'+
      (chips?'<div class="ps-chips">'+chips+'</div>':'')+
    '</div>';
  }).join('');
}

function openPanel(){
  if(!data)load();
  overlay.classList.add('active');
  document.body.style.overflow='hidden';
  openState=true;
  setTimeout(function(){input.focus()},120);
}
function closePanel(){
  overlay.classList.remove('active');
  document.body.style.overflow='';
  openState=false;
}

if(btn)btn.addEventListener('click',function(e){e.preventDefault();openPanel()});
overlay.addEventListener('click',function(e){if(e.target===overlay||e.target.classList.contains('ps-backdrop'))closePanel()});
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'&&openState)closePanel();
  if(e.key==='/'&&document.activeElement!==input&&!openState){e.preventDefault();openPanel()}
});
input.addEventListener('input',function(){render(input.value.trim())});
input.addEventListener('keydown',function(e){if(e.key==='Enter')render(input.value.trim())});
var go=document.getElementById('psGo');
if(go)go.addEventListener('click',function(){render(input.value.trim())});
var cx=document.getElementById('psClose');
if(cx)cx.addEventListener('click',closePanel);

load().then(function(){render('')});
})();
