(function(){
'use strict';
var cg=document.getElementById('cursorGlow'),mx=0,my=0,gx=0,gy=0;
document.addEventListener('mousemove',function(e){mx=e.clientX;my=e.clientY});
(function a(){gx+=(mx-gx)*.08;gy+=(my-gy)*.08;if(cg){cg.style.left=gx+'px';cg.style.top=gy+'px'}requestAnimationFrame(a)})();

var nb=document.getElementById('navbar'),mb=document.getElementById('menuBtn'),mm=document.getElementById('mobileMenu');
window.addEventListener('scroll',function(){nb.classList.toggle('scrolled',window.scrollY>60)});
if(mb)mb.addEventListener('click',function(){mb.classList.toggle('active');mm.classList.toggle('active');document.body.style.overflow=mm.classList.contains('active')?'hidden':''});
window.closeMobileMenu=function(){mb.classList.remove('active');mm.classList.remove('active');document.body.style.overflow=''};

var hero=document.querySelector('.hero');
if(hero)setTimeout(function(){hero.classList.add('loaded')},100);
var heroV=hero?hero.querySelector('video'):null;
window.addEventListener('scroll',function(){if(!hero||!heroV)return;var y=window.scrollY;if(y<window.innerHeight)heroV.style.transform='scale('+(1.05-y*.0001)+') translateY('+(y*.3)+'px)'});

function setup(){
  var obs=new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if(!e.isIntersecting)return;
      var el=e.target,del=parseInt(el.getAttribute('data-d')||'0')*120;
      setTimeout(function(){el.classList.add('show')},del);
      obs.unobserve(el);
    });
  },{threshold:.1,rootMargin:'0px 0px -30px 0px'});
  document.querySelectorAll('.anim-up,.anim-left,.anim-card').forEach(function(el){obs.observe(el)});
}

var cur=0,track=document.getElementById('track'),dots=document.querySelectorAll('.dot'),timer;
function vis(){return window.innerWidth<=768?2:3}
function upd(){if(!track)return;var v=vis(),mx=Math.max(0,5-v);if(cur>mx)cur=0;if(cur<0)cur=mx;track.style.transform='translateX(-'+(cur*(100/v))+'%)';dots.forEach(function(d,i){d.classList.toggle('active',i===Math.min(cur,dots.length-1))})}
function nxt(){var mx=Math.max(0,5-vis());cur++;if(cur>mx)cur=0;upd()}
function go(){clearInterval(timer);timer=setInterval(nxt,4000)}
dots.forEach(function(d,i){d.addEventListener('click',function(){cur=i;upd();go()})});
var ts=0;
if(track){track.addEventListener('touchstart',function(e){ts=e.changedTouches[0].screenX},{passive:true});track.addEventListener('touchend',function(e){var df=ts-e.changedTouches[0].screenX;if(Math.abs(df)>50){cur+=df>0?1:-1;upd();go()}},{passive:true})}
upd();go();

window.showQR=function(){document.getElementById('qrModal').classList.add('active');document.body.style.overflow='hidden'};
window.hideQR=function(){document.getElementById('qrModal').classList.remove('active');document.body.style.overflow=''};
window.showMiniprogramQR=function(){document.getElementById('miniprogramModal').classList.add('active');document.body.style.overflow='hidden'};
window.hideMiniprogramQR=function(){document.getElementById('miniprogramModal').classList.remove('active');document.body.style.overflow=''};
document.addEventListener('keydown',function(e){if(e.key==='Escape'){window.hideQR();window.hideMiniprogramQR();window.closeMobileMenu()}});

window.openAlbum=function(u){window.open(u,'_blank')};
window.openInstagram=function(){window.open('https://www.instagram.com/','_blank')};
window.openWeChatAccount=function(){window.open('https://mp.weixin.qq.com/','_blank')};

function mkModal(src,fn){
  var m=document.createElement('div');m.className='img-modal';
  m.innerHTML='<div class="img-modal-bg" onclick="'+fn+'()"></div><div class="img-modal-box"><button class="modal-x" onclick="'+fn+'()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button><img src="'+src+'" alt="Preview"></div>';
  document.body.appendChild(m);requestAnimationFrame(function(){m.classList.add('active')});
  window[fn]=function(){m.classList.remove('active');setTimeout(function(){m.remove()},300);delete window[fn]};
}
window.openInvitationImage=function(){mkModal('images2/invationn mu43.jpg','closeInv1')};
window.openInvitationImage2=function(){mkModal('images2/invationn mu43 sh .jpg','closeInv2')};

var s=document.createElement('style');
s.textContent='.img-modal{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .3s}.img-modal.active{opacity:1}.img-modal-bg{position:absolute;inset:0;background:rgba(0,0,0,.9);backdrop-filter:blur(10px)}.img-modal-box{position:relative;max-width:90vw;max-height:90vh;transform:scale(.9);transition:transform .4s cubic-bezier(.16,1,.3,1)}.img-modal.active .img-modal-box{transform:scale(1)}.img-modal-box img{max-width:100%;max-height:90vh;border-radius:12px;box-shadow:0 20px 80px rgba(0,0,0,.5)}';
document.head.appendChild(s);

document.querySelectorAll('a[href^="#"]').forEach(function(a){a.addEventListener('click',function(e){var t=document.querySelector(this.getAttribute('href'));if(t){e.preventDefault();window.scrollTo({top:t.getBoundingClientRect().top+window.scrollY-70,behavior:'smooth'})}})});

document.querySelectorAll('.value-card').forEach(function(c){
  c.addEventListener('mousemove',function(e){var r=c.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;c.style.transform='translateY(-6px) perspective(800px) rotateX('+(-y*6)+'deg) rotateY('+(x*6)+'deg)'});
  c.addEventListener('mouseleave',function(){c.style.transform=''});
});


/* COUNTER ANIMATION */
var counters=document.querySelectorAll('.counter-num');
if(counters.length){
  var cObs=new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if(e.isIntersecting){
        var el=e.target,target=parseInt(el.getAttribute('data-target')),start=0;
        var step=function(ts){
          if(!start)start=ts;
          var p=Math.min((ts-start)/2000,1),ease=1-Math.pow(1-p,3);
          el.textContent=Math.floor(ease*target)+(target>=100?'+':'');
          if(p<1)requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        cObs.unobserve(el);
      }
    });
  },{threshold:.5});
  counters.forEach(function(c){cObs.observe(c)});
}

/* WECHAT ALBUM FEED: fill the 9-grid with the latest 9 articles from the account album */
(function loadWxGrid(){
  var grid=document.getElementById('grid9');
  if(!grid)return;
  var cards=grid.querySelectorAll('.g9');
  fetch('/api/wx-articles')
    .then(function(r){return r.json()})
    .then(function(d){
      if(!d||!d.ok||!d.items||!d.items.length)return;
      d.items.slice(0,9).forEach(function(a,i){
        if(!cards[i])return;
        var aEl=cards[i];
        aEl.setAttribute('href',a.link);
        aEl.setAttribute('target','_blank');
        aEl.setAttribute('rel','noopener');
        var t=aEl.querySelector('h3');
        if(t)t.textContent=a.title;
        var img=aEl.querySelector('.g9-img img');
        if(img)img.src='https://picsum.photos/400/533?random='+(Math.floor(Math.random()*100000));
        var dateEl=aEl.querySelector('.g9-date');
        if(dateEl)dateEl.style.display='none';
      });
      grid.setAttribute('data-filled','1');
    })
    .catch(function(){});
})();

setup();
})();

// Starfield - twinkling stars with mouse attraction
(function(){
var c=document.getElementById("starCanvas");if(!c)return;
var x=c.getContext("2d"),W,H,s=[],m={x:-9999,y:-9999};
function r(){W=c.width=c.offsetWidth;H=c.height=c.offsetHeight}
function k(){s=[];for(var i=0;i<180;i++)s.push({x:Math.random()*W,y:Math.random()*H,r:Math.random()*1.5+0.5,b:Math.random()*0.6+0.2,a:0,p:Math.random()*6.28,vx:(Math.random()-0.5)*0.3,vy:(Math.random()-0.5)*0.3});}
function d(){x.clearRect(0,0,W,H);
for(var i=0;i<s.length;i++)for(var j=i+1;j<s.length;j++){var a=s[i].x-s[j].x,b=s[i].y-s[j].y,dd=Math.sqrt(a*a+b*b);if(dd<100){x.strokeStyle="rgba(96,165,250,"+((1-dd/100)*0.15)+")";x.lineWidth=0.5;x.beginPath();x.moveTo(s[i].x,s[i].y);x.lineTo(s[j].x,s[j].y);x.stroke();}}
for(var i=0;i<s.length;i++){var p=s[i],mx=m.x-p.x,my=m.y-p.y,md=Math.sqrt(mx*mx+my*my);
if(md<150){p.vx+=mx/md*(1-md/150)*0.04;p.vy+=my/md*(1-md/150)*0.04;p.a=Math.min(1,p.a+(1-md/150)*0.5);p.r=Math.min(2.5,p.r+0.02);}
else{p.r=Math.max(0.5,p.r-0.02);}
p.vx*=0.95;p.vy*=0.95;p.x+=p.vx;p.y+=p.vy;if(p.x<0)p.x=W;if(p.x>W)p.x=0;if(p.y<0)p.y=H;if(p.y>H)p.y=0;
p.p+=0.02;p.a=p.b*(0.5+0.5*Math.sin(p.p));
x.fillStyle="rgba(200,220,255,"+p.a+")";x.beginPath();x.arc(p.x,p.y,p.r,0,6.28);x.fill();
if(p.a>0.5){x.fillStyle="rgba(96,165,250,"+(p.a*0.3)+")";x.beginPath();x.arc(p.x,p.y,p.r*3,0,6.28);x.fill();}}
requestAnimationFrame(d)}
window.addEventListener("mousemove",function(e){var rr=c.getBoundingClientRect();m.x=e.clientX-rr.left;m.y=e.clientY-rr.top});
window.addEventListener("mouseleave",function(){m.x=-9999;m.y=-9999});
r();k();requestAnimationFrame(d);
window.addEventListener("resize",function(){r();k()});
})();
