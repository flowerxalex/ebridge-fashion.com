/* BRÉ 布蕾 · 扫码选样  — 前端（无需构建，纯 JS） */
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => v == null || v === '' ? '—' : '¥' + Number(v).toLocaleString('zh-CN');
const isDesk = () => window.innerWidth >= 1000;

async function api(path, opt = {}) {
  const tok = localStorage.getItem('bre_token') || '';
  const headers = {
    ...(tok ? { 'X-BRE-Token': tok } : {}),
    ...(opt.body && !(opt.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
  };
  const r = await fetch('/scan/api' + path, {
    headers,
    ...opt, body: opt.body && !(opt.body instanceof FormData) ? JSON.stringify(opt.body) : opt.body,
  });
  if (r.status === 401 && path !== '/auth') {
    localStorage.removeItem('bre_token');
    viewAuth();
    throw new Error('需要输入密码');
  }
  if (r.status === 404 || r.status === 405) {
    return window.breStaticApi(path, opt);
  }
  if (!r.ok) { let m = r.statusText; try { m = (await r.json()).detail || m } catch { } throw new Error(m) }
  return r.json();
}

let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ---------- 声音反馈（像超市扫码枪“嘀”一声） ---------- */
let actx;
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume() } catch { } }
function beep(type = 'ok') {
  if (!actx) return;
  const seq = { ok: [[1760, .09]], dup: [[880, .08], [880, .08]], err: [[300, .25]] }[type];
  let t = actx.currentTime;
  for (const [f, d] of seq) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(.08, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d); t += d + .06;
  }
  if (navigator.vibrate) navigator.vibrate(type === 'ok' ? 40 : [40, 60, 40]);
}

/* ---------- 路由 ---------- */
const state = { orders: [], order: null, poll: null, deskOrderId: null };
window.addEventListener('hashchange', route);
window.addEventListener('resize', () => { const d = isDesk(); if (d !== state.wasDesk) route() });

function route() {
  stopScanner(); clearInterval(state.poll);
  state.wasDesk = isDesk();
  if (!localStorage.getItem('bre_token')) return viewAuth();
  const [, view, id] = location.hash.split('/');
  if (view === 'scan' && id) return viewScan(+id);
  if (isDesk()) return viewDesk(view === 'order' ? +id : null);
  if (view === 'order' && id) return viewOrder(+id);
  return viewHome();
}

function viewAuth() {
  stopScanner(); clearInterval(state.poll);
  app.innerHTML = `
  <div class="page" style="max-width:420px;padding-top:12vh">
    <div class="nav"><a class="link" href="/">‹ 返回官网</a><span></span></div>
    <div class="brand" style="margin-top:12px">E-BRIDGE · BRÉ</div>
    <div class="large" style="font-size:30px">员工登录</div>
    <div class="subtitle">请输入内部访问密码，进入展会扫码与选品后台</div>
    <div class="card">
      <div class="field"><label>访问密码</label><input id="pw" type="password" placeholder="请输入密码" autocomplete="current-password"></div>
    </div>
    <button class="btn btn-primary mt" id="loginBtn">解锁进入</button>
    <div id="pwErr" style="color:var(--red);font-size:14px;margin-top:10px;text-align:center"></div>
  </div>`;
  const inp = $('#pw');
  setTimeout(() => inp.focus(), 60);
  const submit = async () => {
    const password = inp.value;
    if (!password) { $('#pwErr').textContent = '请输入密码'; inp.focus(); return }
    $('#loginBtn').textContent = '验证中…';
    try {
      const res = await api('/auth', { method: 'POST', body: { password } });
      localStorage.setItem('bre_token', res.token);
      route();
    } catch (e) {
      $('#loginBtn').textContent = '解锁进入';
      $('#pwErr').textContent = e.message || '密码错误';
      inp.select();
    }
  };
  $('#loginBtn').onclick = submit;
  inp.onkeydown = e => { if (e.key === 'Enter') submit() };
}

async function lockApp() {
  localStorage.removeItem('bre_token');
  try { await fetch('/scan/api/logout', { method: 'POST' }) } catch { }
  viewAuth();
}

/* ---------- 首页：输入客户名称 → 开始扫描 ---------- */
async function viewHome() {
  app.innerHTML = `
  <div class="page">
    <div class="nav"><a class="link" href="/">‹ 官网首页</a><button class="link" id="lockBtn" style="color:var(--sub)">锁定</button></div>
    <div class="brand">E-BRIDGE · BRÉ</div>
    <div class="large">扫码选样</div>
    <div class="subtitle">输入客户名称，扫描面料二维码即可记录</div>
    <div class="card">
      <div class="field"><label>客户名称</label><input id="cust" placeholder="例如：ZARA / 张先生" autocomplete="off"></div>
      <div class="field"><label>联系人</label><input id="contact" placeholder="选填" autocomplete="off"></div>
    </div>
    <button class="btn btn-primary mt" id="start">${icon('scan')} 开始扫描</button>
    <div class="section">最近单据</div>
    <div class="card list" id="orders"><div class="empty">加载中…</div></div>
  </div>`;
  $('#start').onclick = startNew;
  $('#lockBtn').onclick = lockApp;
  $('#cust').onkeydown = e => { if (e.key === 'Enter') startNew() };
  loadOrders($('#orders'), o => location.hash = `#/order/${o.id}`);
}

async function startNew() {
  unlockAudio();
  const customer = $('#cust').value.trim();
  const contact = $('#contact')?.value.trim() || '';
  if (!customer) { toast('请先输入客户名称'); $('#cust').focus(); return }
  try {
    const o = await api('/orders', { method: 'POST', body: { customer, contact } });
    location.hash = `#/scan/${o.id}`;
  } catch (e) { toast('创建失败：' + e.message) }
}

async function loadOrders(box, onPick, activeId) {
  try { state.orders = await api('/orders') } catch (e) { box.innerHTML = `<div class="empty">无法连接服务器</div>`; return }
  if (!state.orders.length) { box.innerHTML = `<div class="empty">还没有单据</div>`; return }
  box.innerHTML = state.orders.map(o => `
    <div class="cell ${o.id === activeId ? 'on' : ''}" data-id="${o.id}">
      <div class="main"><div class="t">${esc(o.customer || '未命名客户')}</div>
      <div class="s">${esc(o.no)} · ${esc(o.created_at.slice(5, 16))}</div></div>
      <span class="badge ${o.n_items ? 'blue' : ''}">${o.n_items} 款</span><span class="chev">›</span>
    </div>`).join('');
  box.querySelectorAll('.cell').forEach(c => c.onclick = () => onPick(state.orders.find(o => o.id === +c.dataset.id)));
}

/* ---------- 扫码页（扫码枪模式） ---------- */
const sc = { stream: null, raf: 0, busy: false, last: '', lastAt: 0, canvas: null, ctx: null, oid: 0, count: 0, sheetT: 0 };

async function viewScan(oid) {
  unlockAudio();
  sc.oid = oid; sc.busy = false; sc.last = '';
  let order;
  try { order = await api(`/orders/${oid}`) } catch { toast('单据不存在'); location.hash = '#/'; return }
  sc.count = order.items.length;
  app.innerHTML = `
  <div class="scan">
    <video id="v" playsinline muted autoplay></video>
    <div class="frame" id="frame"><div class="line"></div></div>
    <div class="top">
      <button class="pill glass" id="done">完成</button>
      <div class="who">${esc(order.customer || '未命名客户')}</div>
      <button class="pill glass" id="cnt">${icon('list')} <span id="n">${sc.count}</span></button>
    </div>
    <div class="hint" id="hint">将二维码放入框内，自动识别</div>
    <div class="sheet glass" id="sheet"></div>
    <div class="tools">
      <button class="pill glass" id="torch" style="display:none">${icon('bolt')} 手电筒</button>
      <button class="pill glass" id="manual">${icon('keyboard')} 手动输入</button>
      <label class="pill glass" id="photoBtn" style="display:none">${icon('camera')} 拍照识别<input type="file" accept="image/*" capture="environment" id="photo" hidden></label>
    </div>
  </div>`;
  $('#done').onclick = $('#cnt').onclick = () => location.hash = `#/order/${oid}`;
  $('#manual').onclick = manualInput;
  $('#photo').onchange = e => decodePhoto(e.target.files[0]);
  await startScanner();
}

async function startScanner() {
  if (!navigator.mediaDevices?.getUserMedia) return noCamera('当前连接不是 HTTPS，Safari 不允许打开摄像头。');
  try {
    sc.stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
  } catch (e) { return noCamera('无法打开摄像头：' + (e.name === 'NotAllowedError' ? '请在 Safari 中允许访问相机' : e.message)) }
  const v = $('#v'); if (!v) return stopScanner();
  v.srcObject = sc.stream; await v.play().catch(() => { });
  const track = sc.stream.getVideoTracks()[0];
  try {
    const caps = track.getCapabilities?.() || {};
    if (caps.torch) {
      let on = false; const b = $('#torch'); b.style.display = '';
      b.onclick = async () => { on = !on; await track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => { }); b.style.background = on ? 'rgba(255,204,0,.8)' : '' };
    }
    if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { });
  } catch { }
  sc.canvas = document.createElement('canvas'); sc.ctx = sc.canvas.getContext('2d', { willReadFrequently: true });
  let lastTick = 0;
  const loop = t => {
    sc.raf = requestAnimationFrame(loop);
    if (sc.busy || t - lastTick < 110 || v.readyState < 2) return;
    lastTick = t;
    // 只取画面中央区域识别，速度更快
    const vw = v.videoWidth, vh = v.videoHeight, side = Math.min(vw, vh) * .8;
    const S = 520; sc.canvas.width = sc.canvas.height = S;
    sc.ctx.drawImage(v, (vw - side) / 2, (vh - side) / 2 * .85, side, side, 0, 0, S, S);
    const img = sc.ctx.getImageData(0, 0, S, S);
    const code = jsQR(img.data, S, S, { inversionAttempts: 'attemptBoth' });
    if (code && code.data) onCode(code.data);
  };
  sc.raf = requestAnimationFrame(loop);
}

function noCamera(msg) {
  $('#hint').textContent = '';
  $('#photoBtn').style.display = '';
  const d = document.createElement('div'); d.className = 'nocam';
  d.innerHTML = `<div style="font-size:44px">📷</div><div style="font-size:18px;font-weight:600">${esc(msg)}</div>
    <div style="color:rgba(255,255,255,.7);font-size:15px">可以使用下方「拍照识别」或「手动输入」继续。<br>开启实时扫码请看《使用说明》中的 HTTPS 设置。</div>`;
  $('.scan').insertBefore(d, $('.top'));
}

function stopScanner() {
  cancelAnimationFrame(sc.raf);
  if (sc.stream) sc.stream.getTracks().forEach(t => t.stop());
  sc.stream = null;
}

async function decodePhoto(file) {
  if (!file) return;
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas'), k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  c.width = bmp.width * k; c.height = bmp.height * k;
  const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, c.width, c.height);
  const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  $('#photo').value = '';
  if (r?.data) onCode(r.data, true); else { beep('err'); showSheet('err', '没有识别到二维码', '请靠近一点，保持清晰后重拍') }
}

function manualInput() {
  modal(`<h3>手动输入货品号</h3>
    <div class="search">${icon('search')}<input id="mq" placeholder="货品号 / 目录序号" autocomplete="off" autocapitalize="characters"></div>
    <div class="card list mt" id="mres" style="max-height:46vh;overflow:auto"></div>
    <button class="btn btn-gray mt" data-close>取消</button>`, box => {
    const inp = $('#mq', box); setTimeout(() => inp.focus(), 50);
    let t; inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const q = inp.value.trim(); if (!q) { $('#mres', box).innerHTML = ''; return }
      const ps = await api('/products?q=' + encodeURIComponent(q));
      $('#mres', box).innerHTML = ps.length ? ps.map(p => `<div class="cell" data-id="${p.id}"><div class="main">
        <div class="t">${esc(p.code)}</div><div class="s">#${p.seq} · ${esc(p.composition)} · ${esc(p.season)}</div></div>
        <span class="chev">＋</span></div>`).join('') : '<div class="empty">没有找到</div>';
      $('#mres', box).querySelectorAll('.cell').forEach(c => c.onclick = async () => {
        closeModal(); const r = await api(`/orders/${currentOid()}/items`, { method: 'POST', body: { product_id: +c.dataset.id, force: false } });
        handleResult(r);
      });
    }, 200) };
  });
}
const currentOid = () => sc.oid || state.deskOrderId;

async function onCode(raw, fromPhoto) {
  const now = Date.now();
  if (raw === sc.last && now - sc.lastAt < 2500 && !fromPhoto) return; // 同一码短时间内不重复触发
  sc.last = raw; sc.lastAt = now; sc.busy = true;
  try {
    const r = await api(`/orders/${sc.oid}/scan`, { method: 'POST', body: { raw } });
    handleResult(r);
  } catch (e) {
    beep('err'); showSheet('err', '网络错误，未记录', e.message); setTimeout(() => sc.busy = false, 1200);
  }
}

function handleResult(r) {
  const p = r.product;
  if (r.order && $('#n')) $('#n').textContent = r.order.items.length;
  if (r.status === 'added' || r.status === 'incremented') {
    beep('ok'); flash('ok');
    showSheet('ok', p.code, `${p.composition || ''} · 样布 ${money(p.sample_price)} / 大货 ${money(p.bulk_price)}${r.status === 'incremented' ? ` · 数量 ${r.qty}` : ''}`);
    setTimeout(() => sc.busy = false, 700);
  } else if (r.status === 'duplicate') {
    beep('dup'); flash('warn');
    showSheet('warn', p.code, `已在清单中（数量 ${r.qty}）`, [
      ['忽略', 'btn-gray', () => { hideSheet(); sc.busy = false }],
      ['数量 +1', 'btn-primary', async () => {
        const o = await api(`/items/${r.item_id}`, { method: 'PATCH', body: { qty: r.qty + 1 } });
        if ($('#n')) $('#n').textContent = o.items.length;
        beep('ok'); showSheet('ok', p.code, `数量已改为 ${r.qty + 1}`); setTimeout(() => sc.busy = false, 600);
      }]
    ], 8000, () => sc.busy = false);
  } else if (r.status === 'unmatched') {
    beep('err'); flash('err');
    showSheet('err', '未匹配的二维码', '此码不在产品库中，未记录。' + String(r.raw).slice(0, 60));
    setTimeout(() => sc.busy = false, 1500);
  } else if (r.status === 'ambiguous') {
    beep('err'); flash('err');
    showSheet('err', '匹配到多个产品', (r.codes || []).join('、') + '，请管理员完善资料');
    setTimeout(() => sc.busy = false, 1500);
  }
  if (isDesk() && !$('.scan')) renderDeskOrder(r.order);
}

function flash(k) { const f = $('#frame'); if (!f) return; f.className = 'frame ' + k; setTimeout(() => f.className = 'frame', 600) }

function showSheet(kind, title, sub, actions, ttl = 2600, onTimeout) {
  const s = $('#sheet'); if (!s) { toast(title + (sub ? ' · ' + sub : '')); return }
  const ic = { ok: ['✓', 'var(--green)'], warn: ['!', 'var(--orange)'], err: ['×', 'var(--red)'] }[kind];
  s.innerHTML = `<div class="h"><div class="ic" style="background:${ic[1]}">${ic[0]}</div>
    <div style="min-width:0"><div class="code">${esc(title)}</div><div class="s">${esc(sub || '')}</div></div></div>
    ${actions ? `<div class="row mt">${actions.map((a, i) => `<button class="btn ${a[1]}" data-i="${i}" style="height:46px">${a[0]}</button>`).join('')}</div>` : ''}`;
  if (actions) s.querySelectorAll('button').forEach(b => b.onclick = () => { clearTimeout(sc.sheetT); actions[+b.dataset.i][2]() });
  s.classList.add('show');
  clearTimeout(sc.sheetT); sc.sheetT = setTimeout(() => { hideSheet(); onTimeout && onTimeout() }, ttl);
}
function hideSheet() { $('#sheet')?.classList.remove('show') }

/* ---------- 单据清单页（手机） ---------- */
async function viewOrder(oid) {
  app.innerHTML = `<div class="page"><div class="empty">加载中…</div></div>`;
  let o; try { o = await api(`/orders/${oid}`) } catch { location.hash = '#/'; return }
  state.order = o;
  app.innerHTML = `
  <div class="page">
    <div class="nav"><a class="link" href="#/">‹ 首页</a><button class="link" id="more">编辑</button></div>
    <div id="ohead"></div>
    <div class="search mt">${icon('search')}<input id="addq" placeholder="搜索货品号手动添加" autocomplete="off"></div>
    <div class="card list hidden" id="addres" style="margin-top:8px"></div>
    <div class="section" id="cntline"></div>
    <div class="card" id="items"></div>
  </div>
  <div class="bar"><div class="inner row">
    <button class="btn btn-primary" id="goscan">${icon('scan')} 继续扫描</button>
    <button class="btn btn-gray" id="export">${icon('share')} 导出 Excel</button>
  </div></div>`;
  $('#goscan').onclick = () => location.hash = `#/scan/${oid}`;
  $('#export').onclick = () => exportSheet(o.id);
  $('#more').onclick = () => editOrder(state.order);
  bindAddSearch(oid);
  renderOrderBody(o);
  state.poll = setInterval(async () => { // 实时同步（电脑和手机同时打开时）
    if (document.activeElement?.matches('input')) return;
    try { const n = await api(`/orders/${oid}`); if (n.updated_at !== state.order.updated_at) renderOrderBody(n) } catch { }
  }, 2500);
}

function renderOrderBody(o) {
  state.order = o;
  $('#ohead').innerHTML = `<div class="large">${esc(o.customer || '未命名客户')}</div>
    <div class="subtitle" style="margin-bottom:4px">${esc(o.no)} · ${esc(o.created_at.slice(0, 16))}${o.contact ? ' · ' + esc(o.contact) : ''}</div>
    ${o.note ? `<div class="subtitle">${esc(o.note)}</div>` : ''}`;
  $('#cntline').textContent = `已选 ${o.items.length} 款 · 总数量 ${+o.total_qty.toFixed(2)}`;
  const n = o.items.length;
  $('#items').innerHTML = n ? o.items.map((it, i) => {
    const p = it.product;
    return `<div class="item" data-id="${it.id}">
      <div class="top"><div class="idx">${n - i}</div><div style="min-width:0;flex:1">
        <div class="code">${esc(p.code)} <span class="badge">${esc(p.season)}</span></div>
        <div class="meta">${esc(p.composition || '')} · ${esc(p.width)}cm · ${esc(p.weight)}g/m · ${esc(p.finish || '')}</div>
        <div class="price">样布 <b>${money(p.sample_price)}</b> · 大货 <b>${money(p.bulk_price)}</b> /米 · MOQ ${esc(p.moq)}</div>
      </div></div>
      <div class="bottom">
        <div class="stepper"><button data-a="-">−</button><input inputmode="decimal" value="${+it.qty}" data-a="q"><button data-a="+">+</button></div>
        <input class="note" placeholder="备注" value="${esc(it.note)}" data-a="n">
        <button class="del" data-a="d">删除</button>
      </div></div>`;
  }).join('') : `<div class="empty">还没有扫描任何色卡<br>点击「继续扫描」开始</div>`;
  $('#items').querySelectorAll('.item').forEach(el => {
    const id = +el.dataset.id, it = o.items.find(x => x.id === id);
    const patch = async body => { try { renderOrderBody(await api(`/items/${id}`, { method: 'PATCH', body })) } catch (e) { toast(e.message) } };
    el.querySelector('[data-a="-"]').onclick = () => it.qty > 1 ? patch({ qty: it.qty - 1 }) : confirmDel(id, it.product.code);
    el.querySelector('[data-a="+"]').onclick = () => patch({ qty: it.qty + 1 });
    el.querySelector('[data-a="q"]').onchange = e => { const v = parseFloat(e.target.value); isNaN(v) ? e.target.value = it.qty : patch({ qty: v }) };
    el.querySelector('[data-a="n"]').onchange = e => patch({ note: e.target.value });
    el.querySelector('[data-a="d"]').onclick = () => confirmDel(id, it.product.code);
  });
}

function confirmDel(id, code) {
  modal(`<h3>删除 ${esc(code)}？</h3><div class="subtitle">从本单中移除这款色卡</div>
    <button class="btn btn-red" id="yes" style="background:var(--red);color:#fff">删除</button>
    <button class="btn btn-gray mt" data-close>取消</button>`, box => {
    $('#yes', box).onclick = async () => { closeModal(); renderOrderBody(await api(`/items/${id}`, { method: 'DELETE' })); toast('已删除') };
  });
}

function bindAddSearch(oid) {
  const inp = $('#addq'), res = $('#addres'); let t;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const q = inp.value.trim(); if (!q) { res.classList.add('hidden'); return }
    const ps = await api('/products?q=' + encodeURIComponent(q) + '&limit=8');
    res.classList.remove('hidden');
    res.innerHTML = ps.length ? ps.map(p => `<div class="cell" data-id="${p.id}"><div class="main"><div class="t">${esc(p.code)}</div>
      <div class="s">#${p.seq} · ${esc(p.composition)} · 大货 ${money(p.bulk_price)}</div></div><span class="chev" style="color:var(--blue)">＋</span></div>`).join('')
      : '<div class="empty">没有找到</div>';
    res.querySelectorAll('.cell').forEach(c => c.onclick = async () => {
      const r = await api(`/orders/${oid}/items`, { method: 'POST', body: { product_id: +c.dataset.id, force: true } });
      inp.value = ''; res.classList.add('hidden'); renderOrderBody(r.order); toast(`已添加 ${r.product.code}`);
    });
  }, 200) };
}

function editOrder(o) {
  modal(`<h3>单据信息</h3>
    <div class="card">
      <div class="field"><label>客户名称</label><input id="e1" value="${esc(o.customer)}"></div>
      <div class="field"><label>联系人</label><input id="e2" value="${esc(o.contact)}"></div>
      <div class="field"><label>备注</label><input id="e3" value="${esc(o.note)}"></div>
    </div>
    <button class="btn btn-primary mt" id="save">保存</button>
    <button class="btn btn-red mt" id="delo">删除整张单据</button>
    <button class="btn btn-gray mt" data-close>取消</button>`, box => {
    $('#save', box).onclick = async () => {
      const n = await api(`/orders/${o.id}`, { method: 'PATCH', body: { customer: $('#e1', box).value, contact: $('#e2', box).value, note: $('#e3', box).value } });
      closeModal(); isDesk() ? viewDesk(o.id) : renderOrderBody(n); toast('已保存');
    };
    $('#delo', box).onclick = async () => {
      if (!confirm('确定删除整张单据？此操作不可恢复')) return;
      await api(`/orders/${o.id}`, { method: 'DELETE' }); closeModal(); location.hash = '#/'; toast('已删除');
    };
  });
}

function exportSheet(oid) {
  modal(`<h3>导出 Excel</h3>
    <div class="subtitle">生成可编辑的 .xlsx 文件，可在“文件”中保存或用微信 / 邮件发送</div>
    <a class="btn btn-primary" href="/scan/api/orders/${oid}/export?kind=quote" download data-kind="quote">${icon('doc')} 客户报价单（含价格）</a>
    <a class="btn btn-gray mt" href="/scan/api/orders/${oid}/export?kind=pick" download data-kind="pick">${icon('list')} 内部平单（剪样 / 备货）</a>
    <button class="btn btn-gray mt" data-close style="color:var(--sub)">取消</button>`, box => {
    box.querySelectorAll('a').forEach(a => a.style.textDecoration = 'none');
    box.querySelectorAll('a').forEach(a => a.addEventListener('click', e => {
      if (window.breStaticMode) {
        e.preventDefault();
        window.breDownloadExcel(oid, a.dataset.kind);
      }
      setTimeout(closeModal, 300);
    }));
  });
}

/* ---------- 电脑端工作台 ---------- */
async function viewDesk(oid) {
  state.deskOrderId = oid;
  app.innerHTML = `
  <div class="desk">
    <div class="side">
      <div class="nav"><a class="link" href="/">‹ 官网首页</a><button class="link" id="lockDeskBtn" style="color:var(--sub)">锁定</button></div>
      <div class="brand">E-BRIDGE · BRÉ</div>
      <div class="large" style="font-size:28px">选样工作台</div>
      <div class="subtitle" id="stat"> </div>
      <div class="card">
        <div class="field"><label>客户名称</label><input id="cust" placeholder="新客户名称" autocomplete="off"></div>
      </div>
      <button class="btn btn-primary mt" id="newo">＋ 新建单据</button>
      <div class="section">手机扫码连接</div>
      <div class="card connect" id="conn"><div class="u">加载中…</div></div>
      <div class="section">全部单据</div>
      <div class="card list" id="orders"></div>
      <div class="section">产品资料</div>
      <button class="btn btn-gray" id="imp">${icon('doc')} 导入新季度报价单</button>
    </div>
    <div class="main"><div class="page" id="detail"><div class="empty" style="padding-top:30vh">← 选择或新建一张单据<br><br>手机扫描的色卡会实时出现在这里</div></div></div>
  </div>`;
  $('#newo').onclick = async () => {
    const customer = $('#cust').value.trim(); if (!customer) { toast('请输入客户名称'); return }
    const o = await api('/orders', { method: 'POST', body: { customer } }); location.hash = `#/order/${o.id}`;
  };
  $('#imp').onclick = importDialog;
  $('#lockDeskBtn').onclick = lockApp;
  api('/stats').then(s => $('#stat').textContent = `产品库 ${s.products} 款 · 季度 ${s.seasons.join(' / ')}`);
  api('/connect?port=' + (location.port || 443)).then(c => $('#conn').innerHTML = `${c.svg}<div><div style="font-weight:600;margin-bottom:4px">iPhone 相机扫这里</div>
    <div class="u">或在 Safari 输入<br><b>${esc(c.url)}</b></div><div class="u" style="margin-top:6px">手机与电脑需在同一 WiFi / 热点</div></div>`).catch(() => { });
  const refreshList = () => loadOrders($('#orders'), o => location.hash = `#/order/${o.id}`, oid);
  refreshList();
  if (oid) {
    try { renderDeskOrder(await api(`/orders/${oid}`)) } catch { location.hash = '#/' }
  }
  let tick = 0;
  state.poll = setInterval(async () => {
    if (++tick % 3 === 0) refreshList();
    if (!oid || document.activeElement?.matches('#detail input') || $('.modal')) return;
    try { const n = await api(`/orders/${oid}`); if (n.updated_at !== state.order?.updated_at) renderDeskOrder(n) } catch { }
  }, 1500);
}

function renderDeskOrder(o) {
  if (!o || !$('#detail')) return;
  const prev = state.order?.id === o.id ? state.order.items.length : null;
  $('#detail').innerHTML = `
    <div class="nav"><span class="brand">${esc(o.no)}</span>
      <div class="row" style="flex:none;gap:8px">
        <button class="btn btn-gray btn-sm" id="edit">编辑信息</button>
        <a class="btn btn-gray btn-sm" style="text-decoration:none" href="/scan/api/orders/${o.id}/export?kind=pick" data-exp="pick">导出平单</a>
        <a class="btn btn-primary btn-sm" style="text-decoration:none" href="/scan/api/orders/${o.id}/export?kind=quote" data-exp="quote">${icon('doc')} 导出报价单</a>
      </div></div>
    <div id="ohead"></div>
    <div class="search mt">${icon('search')}<input id="addq" placeholder="搜索货品号手动添加" autocomplete="off"></div>
    <div class="card list hidden" id="addres" style="margin-top:8px"></div>
    <div class="section" id="cntline"></div>
    <div class="card" id="items"></div>`;
  $('#detail').querySelectorAll('[data-exp]').forEach(a => a.onclick = e => {
    if (window.breStaticMode) { e.preventDefault(); window.breDownloadExcel(o.id, a.dataset.exp); }
  });
  $('#edit').onclick = () => editOrder(o);
  bindAddSearch(o.id);
  renderOrderBody(o);
  if (prev != null && o.items.length > prev) { toast(`新扫描：${o.items[0].product.code}`); const f = $('#items .item'); if (f) { f.style.transition = 'background 1.2s'; f.style.background = 'rgba(52,199,89,.18)'; setTimeout(() => f.style.background = '', 300) } }
}

function importDialog() {
  modal(`<h3>导入新季度</h3>
    <div class="subtitle">上传与 MENCHI 27FW 相同格式的「报价 Excel」和「QR CODE PDF」，系统会自动识别每个二维码对应的货品。</div>
    <div class="card">
      <div class="field"><label>季度</label><input id="ss" placeholder="例如 28SS"></div>
      <div class="field"><label>报价 Excel</label><input id="fx" type="file" accept=".xlsx"></div>
      <div class="field"><label>QR PDF</label><input id="fp" type="file" accept=".pdf"></div>
    </div>
    <button class="btn btn-primary mt" id="go">开始导入</button>
    <button class="btn btn-gray mt" data-close>取消</button>`, box => {
    $('#go', box).onclick = async () => {
      const fd = new FormData(); fd.append('season', $('#ss', box).value); fd.append('xlsx', $('#fx', box).files[0]); fd.append('pdf', $('#fp', box).files[0]);
      if (!$('#ss', box).value || !$('#fx', box).files[0] || !$('#fp', box).files[0]) { toast('请填写季度并选择两个文件'); return }
      $('#go', box).textContent = '识别中，请稍候…';
      try {
        const r = await api('/import', { method: 'POST', body: fd });
        closeModal(); alert(`导入完成：${r.season}\n新增 ${r.added} 款，更新 ${r.updated} 款` + (r.no_qr.length ? `\n未找到二维码：${r.no_qr.join(', ')}` : ''));
        route();
      } catch (e) { $('#go', box).textContent = '开始导入'; alert('导入失败：' + e.message) }
    };
  });
}

/* ---------- 通用弹窗 ---------- */
function modal(html, init) {
  closeModal();
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box">${html}</div>`;
  m.onclick = e => { if (e.target === m || e.target.closest('[data-close]')) { closeModal(); if (sc.stream) sc.busy = false } };
  document.body.appendChild(m); init && init(m);
}
function closeModal() { document.querySelector('.modal')?.remove() }

/* ---------- 图标 (SF Symbols 风格) ---------- */
function icon(n) {
  const p = {
    scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 12h10"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  }[n];
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}

route();
