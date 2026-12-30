/* 主播提词器 · 主程序 */
'use strict';
(() => {
const VERSION = '1.0.0';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

/* ================= 存储 ================= */
const KEY = { scripts: 'zbtsq.scripts', settings: 'zbtsq.settings', words: 'zbtsq.words' };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('保存失败：存储空间不足'); } }
};
const DEFAULT_KEYS = {
  toggle: ['PageDown', 'ArrowRight', ' ', 'Enter'],
  back: ['PageUp', 'ArrowLeft'],
  faster: ['ArrowUp'],
  slower: ['ArrowDown']
};
const DEFAULTS = {
  cpm: 220, fontSize: 44, lineHeight: 1.5, readingLine: 33, hlColor: '#ffcc33',
  mirror: false, countdown: true, wordsAuto: true,
  knockEnabled: true, knockThreshold: 0.6, knockMaxGap: 650,
  keys: DEFAULT_KEYS
};
let settings = Object.assign({}, DEFAULTS, store.get(KEY.settings, {}));
settings.keys = Object.assign({}, JSON.parse(JSON.stringify(DEFAULT_KEYS)), settings.keys || {});
const saveSettings = () => store.set(KEY.settings, settings);

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
let scripts = store.get(KEY.scripts, null);
const saveScripts = () => store.set(KEY.scripts, scripts);
if (!Array.isArray(scripts)) { scripts = [sampleScript()]; saveScripts(); }
const getScript = id => scripts.find(s => s.id === id);

let words = Object.assign({ custom: [], fav: [] }, store.get(KEY.words, {}));
const saveWords = () => store.set(KEY.words, words);

function sampleScript() {
  return {
    id: uid(), title: '示例：老巷子红烧肉', updatedAt: Date.now(),
    content: '家人们，今天带你们来吃一家藏在老巷子里的**红烧肉**。\n\n' +
      '你看这色泽，红亮红亮的，酱汁裹得满满当当，一开盖香味就冲出来了。 //\n\n' +
      '我先尝一口。嗯——肥而不腻，**入口即化**，瘦肉那部分一点都不柴，还带着淡淡的冰糖甜。\n\n' +
      '一份四十八块，两个人吃刚刚好。喜欢的朋友记得点赞收藏，我们下期见！'
  };
}

/* ================= 工具 ================= */
const countChars = s => s.replace(/\s/g, '').length;
const plainText = s => s.replace(/\*\*/g, '').replace(/\/\//g, '');
const autoTitle = c => plainText(c).trim().split('\n')[0].slice(0, 16);
const displayTitle = s => s.title || autoTitle(s.content) || '未命名稿件';
function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m}分${s}秒` : `${s}秒`;
}
function fmtClock(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}
function fmtDate(t) {
  const d = new Date(t), n = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === n.toDateString()) return `今天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
let toastTimer;
function toast(msg, ms = 1800) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  ta.remove(); return ok;
}
async function readClipboard() {
  try { return await navigator.clipboard.readText(); } catch (e) { return null; }
}
async function saveFile(filename, text, type) {
  const blob = new Blob([text], { type });
  try {
    const file = new File([blob], filename, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function readFile(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });
}
function sheet(title, options) {
  return new Promise(resolve => {
    const wrap = $('#sheet'), card = $('.sheet-card', wrap);
    card.innerHTML = '';
    if (title) { const t = document.createElement('div'); t.className = 'sheet-title'; t.textContent = title; card.appendChild(t); }
    const done = v => { wrap.hidden = true; resolve(v); };
    options.concat([{ label: '取消', value: null }]).forEach(o => {
      const b = document.createElement('button'); b.className = 'btn' + (o.danger ? ' danger' : '');
      b.textContent = o.label; b.onclick = e => { e.stopPropagation(); done(o.value); }; card.appendChild(b);
    });
    wrap.onclick = e => { if (e.target === wrap) done(null); };
    wrap.hidden = false;
  });
}

/* ================= 稿件解析 =================
 * 段落：空行分隔；**重点**；// 自动暂停
 * 位置单位：字符（段落之间额外加 GAP 个“虚拟字”，用于平滑过渡）
 */
const GAP = 4;
const SENT_RE = /\n|[^。！？!?；;…\n]+[。！？!?；;…]+[”"’）)」]*|[^。！？!?；;…\n]+|[。！？!?；;…]+[”"’）)」]*/g;
const END_RE = /[。！？!?；;…]+[”"’）)」]*$/;
function tokenize(s) {
  const out = [], re = /\*\*([\s\S]+?)\*\*|\/\//g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ type: 'text', s: s.slice(last, m.index) });
    out.push(m[0] === '//' ? { type: 'pause' } : { type: 'hl', s: m[1] });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ type: 'text', s: s.slice(last) });
  return out;
}
function buildDoc(text) {
  const paras = text.replace(/\r\n?/g, '\n').split(/\n[ \t\u3000]*\n/).map(s => s.trim()).filter(Boolean);
  const doc = { paras: [], sentences: [], pauses: [], total: 0 };
  let c = 0;
  paras.forEach((ptext, pi) => {
    if (pi > 0) c += GAP;
    const para = { start: c, end: c, sentences: [] };
    let cur = null;
    const newSent = () => { cur = { start: c, parts: [] }; doc.sentences.push(cur); para.sentences.push(cur); };
    for (const tk of tokenize(ptext)) {
      if (tk.type === 'pause') { if (!cur) newSent(); cur.parts.push({ type: 'pause', c }); doc.pauses.push(c); continue; }
      if (tk.type === 'hl') { if (!cur) newSent(); cur.parts.push({ type: 'hl', s: tk.s }); c += countChars(tk.s); continue; }
      for (const pc of (tk.s.match(SENT_RE) || [])) {
        if (pc === '\n') { if (cur) cur.parts.push({ type: 'br' }); cur = null; continue; }
        if (!cur) newSent();
        cur.parts.push({ type: 'text', s: pc }); c += countChars(pc);
        if (END_RE.test(pc)) cur = null;
      }
    }
    para.end = c;
    doc.paras.push(para);
  });
  doc.total = c;
  return doc;
}
const estimateSec = (text, cpm = settings.cpm) => buildDoc(text).total / cpm * 60;

/* ================= 视图切换 ================= */
let currentView = 'list';
function show(view) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  currentView = view;
  if (view !== 'player') closeWords();
  window.scrollTo(0, 0);
}

/* ================= 稿件列表 ================= */
function renderList() {
  const ul = $('#script-list'); ul.innerHTML = '';
  const sorted = [...scripts].sort((a, b) => b.updatedAt - a.updatedAt);
  $('#list-empty').hidden = sorted.length > 0;
  for (const s of sorted) {
    const li = document.createElement('li'); li.className = 'script-item';
    li.innerHTML = '<div class="si-main"><div class="si-title"></div><div class="si-meta"></div></div>' +
      '<button class="si-play" aria-label="开始提词">▶</button><button class="si-more" aria-label="更多">⋯</button>';
    $('.si-title', li).textContent = displayTitle(s);
    $('.si-meta', li).textContent = `${countChars(plainText(s.content))} 字 · 约 ${fmtDur(estimateSec(s.content))} · ${fmtDate(s.updatedAt)}`;
    $('.si-main', li).onclick = () => openEditor(s.id);
    $('.si-play', li).onclick = () => startPlayer(s.id, 'list');
    $('.si-more', li).onclick = () => moreMenu(s.id);
    ul.appendChild(li);
  }
}
function createScript(content = '', title = '') {
  const s = { id: uid(), title, content, updatedAt: Date.now() };
  scripts.push(s); saveScripts(); return s;
}
async function moreMenu(id) {
  const s = getScript(id); if (!s) return;
  const act = await sheet(displayTitle(s), [
    { label: '重命名', value: 'rename' },
    { label: '复制一份', value: 'dup' },
    { label: '导出为 txt', value: 'txt' },
    { label: '删除', value: 'del', danger: true }
  ]);
  if (act === 'rename') {
    const t = prompt('新的标题', displayTitle(s));
    if (t != null) { s.title = t.trim(); s.updatedAt = Date.now(); saveScripts(); renderList(); }
  } else if (act === 'dup') {
    createScript(s.content, displayTitle(s) + ' 副本'); renderList(); toast('已复制');
  } else if (act === 'txt') {
    saveFile(displayTitle(s) + '.txt', s.content, 'text/plain;charset=utf-8');
  } else if (act === 'del') {
    if (confirm(`确定删除「${displayTitle(s)}」？删除后无法恢复。`)) {
      scripts = scripts.filter(x => x.id !== id); saveScripts(); renderList(); toast('已删除');
    }
  }
}
$('#btn-new').onclick = () => openEditor(createScript().id);
$('#btn-paste-new').onclick = async () => {
  const text = await readClipboard();
  if (!text || !text.trim()) { toast('剪贴板是空的，或者没有允许读取。可以新建后长按粘贴'); return; }
  const s = createScript(text.trim()); renderList(); openEditor(s.id); toast('已从剪贴板新建');
};
$('#btn-import-txt').onclick = () => $('#file-txt').click();
$('#file-txt').onchange = async e => {
  const files = Array.from(e.target.files || []); let n = 0;
  for (const f of files) {
    try { const t = await readFile(f); createScript(t.trim(), f.name.replace(/\.txt$/i, '')); n++; } catch (err) { /* skip */ }
  }
  e.target.value = ''; renderList(); if (n) toast(`已导入 ${n} 篇稿件`);
};
$('#btn-settings').onclick = () => openSettings();

/* ================= 编辑器 ================= */
let editingId = null, saveTimer = null;
const edText = $('#ed-text'), edTitle = $('#ed-title');
function openEditor(id) {
  const s = getScript(id); if (!s) return;
  editingId = id; edTitle.value = s.title; edText.value = s.content;
  updateStats(); show('editor');
}
function saveEditor() {
  clearTimeout(saveTimer);
  const s = getScript(editingId); if (!s) return;
  if (s.title === edTitle.value.trim() && s.content === edText.value) return;
  s.title = edTitle.value.trim(); s.content = edText.value; s.updatedAt = Date.now(); saveScripts();
}
const scheduleSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveEditor, 400); };
function updateStats() {
  const n = countChars(plainText(edText.value));
  $('#ed-stats').textContent = `${n} 字 · 约 ${fmtDur(estimateSec(edText.value))}（${settings.cpm} 字/分）`;
}
edText.addEventListener('input', () => { scheduleSave(); updateStats(); });
edTitle.addEventListener('input', scheduleSave);
$('#ed-back').onclick = () => { saveEditor(); renderList(); show('list'); };
$('#ed-play').onclick = () => startPlayer(editingId, 'editor');
$('#ed-play-top').onclick = () => startPlayer(editingId, 'editor');
function insertAtCursor(before, after = '') {
  const st = edText.selectionStart ?? edText.value.length, en = edText.selectionEnd ?? st;
  const v = edText.value, sel = v.slice(st, en);
  edText.value = v.slice(0, st) + before + sel + after + v.slice(en);
  const pos = st + before.length + sel.length + (sel ? after.length : 0);
  edText.focus(); edText.setSelectionRange(pos, pos);
  scheduleSave(); updateStats();
}
$('.ed-toolbar').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'paste') {
    const t = await readClipboard();
    if (t == null) { toast('请长按输入框，选择“粘贴”'); edText.focus(); return; }
    if (!edText.value.trim()) { edText.value = t.trim(); scheduleSave(); updateStats(); toast('已粘贴'); }
    else insertAtCursor(t);
  } else if (act === 'hl') insertAtCursor('**', '**');
  else if (act === 'pause') insertAtCursor(' // ');
  else if (act === 'words') openWords('editor');
  else if (act === 'polish') {
    saveEditor();
    if (!edText.value.trim()) { toast('先写点内容再润色'); return; }
    const ok = await copyText(polishPrompt(edText.value));
    toast(ok ? '已复制润色指令，去 GPT 粘贴吧' : '复制失败，请重试', 2600);
  }
};
function polishPrompt(content) {
  return `你是一位资深的美食短视频口播文案编辑。请帮我润色下面这篇口播稿。

要求：
1. 口语化、有感染力，像和朋友面对面聊天，适合对着镜头说；句子要短，一口气能说完。
2. 适当加入美食好词好句（口感、香味、色泽、情绪），自然不堆砌。
3. 保留原意和关键信息（菜名、做法步骤、价格、店名、地址等），不要编造事实。
4. 总字数与原稿相近（中文口播约 ${settings.cpm} 字/分钟）。
5. 严格按以下格式输出，只输出稿子正文，不要标题、不要解释、不要加编号：
   - 段落之间空一行；
   - 需要加重语气的关键词用 **双星号** 包起来，每段最多 1～2 处；
   - 需要停下来展示菜品、试吃、做动作的地方，单独写 //

原稿：
"""
${content.trim()}
"""`;
}

/* ================= 词库面板 ================= */
let wordsMode = 'player', wordsTab = 'fav';
function wordTabs() {
  return [{ id: 'fav', name: '★ 收藏' }, { id: 'mine', name: '我的' }]
    .concat(window.FOOD_WORDS.map((c, i) => ({ id: 'c' + i, name: c.name })));
}
function wordsOf(tab) {
  if (tab === 'fav') return words.fav;
  if (tab === 'mine') return words.custom;
  return window.FOOD_WORDS[+tab.slice(1)].words;
}
function openWords(mode) {
  wordsMode = mode;
  if (wordsTab === 'fav' && !words.fav.length) wordsTab = 'c0';
  const panel = $('#words-panel');
  panel.classList.toggle('wide', mode === 'editor');
  panel.classList.toggle('player', mode === 'player');
  // 播放页：夹在上下控制栏之间，不遮挡按钮
  panel.style.top = mode === 'player' ? ($('#pp-top').offsetHeight + 8) + 'px' : '';
  panel.style.bottom = mode === 'player' ? ($('#pp-bottom').offsetHeight + 8) + 'px' : '';
  renderWords(); panel.classList.add('open');
}
function closeWords() { $('#words-panel').classList.remove('open'); }
function renderWords() {
  const tabs = $('#wp-tabs'); tabs.innerHTML = '';
  for (const t of wordTabs()) {
    const b = document.createElement('button'); b.className = 'wp-tab' + (t.id === wordsTab ? ' on' : '');
    b.textContent = t.name; b.onclick = () => { wordsTab = t.id; renderWords(); };
    tabs.appendChild(b);
  }
  $('#wp-add').hidden = wordsTab !== 'mine';
  const list = $('#wp-list'); list.innerHTML = '';
  const arr = wordsOf(wordsTab);
  for (const w of arr) {
    const el = document.createElement('div'); el.className = 'word';
    const txt = document.createElement('span'); txt.className = 'w-txt'; txt.textContent = w;
    const star = document.createElement('button'); star.className = 'w-star' + (words.fav.includes(w) ? ' on' : '');
    star.textContent = words.fav.includes(w) ? '★' : '☆';
    star.onclick = e => { e.stopPropagation(); toggleFav(w); };
    el.append(txt, star);
    if (wordsTab === 'mine') {
      const del = document.createElement('button'); del.className = 'w-del'; del.textContent = '✕';
      del.onclick = e => { e.stopPropagation(); words.custom = words.custom.filter(x => x !== w); saveWords(); renderWords(); };
      el.appendChild(del);
    }
    txt.onclick = () => { if (wordsMode === 'editor') { insertAtCursor(w); toast('已插入'); } };
    list.appendChild(el);
  }
  const tip = $('#wp-tip');
  if (!arr.length) tip.textContent = wordsTab === 'fav' ? '点词语右边的 ☆ 收藏，常用词会出现在这里。' : '在上面输入框添加你自己的好词好句。';
  else tip.textContent = wordsMode === 'editor' ? '点击词语插入到光标位置。' : '暂停中，看一眼就好。连敲两下继续。';
}
function toggleFav(w) {
  if (words.fav.includes(w)) words.fav = words.fav.filter(x => x !== w); else words.fav.unshift(w);
  saveWords(); renderWords();
}
$('#wp-close').onclick = closeWords;
$('#wp-add-btn').onclick = () => {
  const v = $('#wp-input').value.trim(); if (!v) return;
  if (!words.custom.includes(v)) words.custom.unshift(v);
  $('#wp-input').value = ''; saveWords(); renderWords();
};
$('#words-panel').addEventListener('pointerdown', e => e.stopPropagation());

/* ================= 提词播放 ================= */
const P = {
  id: null, from: 'list', doc: null, c: 0, playing: false, ended: false, counting: false,
  raf: 0, last: 0, anchors: [], sentEls: [], cur: -1, lineH: 0, rlY: 0, cdTimer: 0
};
const stage = $('#pp-stage'), content = $('#pp-content');
let wakeLock = null;
async function requestWakeLock() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); }
  catch (e) { wakeLock = null; }
}
function releaseWakeLock() { try { wakeLock && wakeLock.release(); } catch (e) { /* ignore */ } wakeLock = null; }

async function startPlayer(id, from) {
  if (from === 'editor') saveEditor();
  const s = getScript(id);
  if (!s || !plainText(s.content).trim()) { toast('稿子是空的，先写点内容吧'); return; }
  // iOS：必须在点击事件中直接请求传感器权限
  const motionPromise = settings.knockEnabled ? Knock.requestPermission() : Promise.resolve(false);

  Object.assign(P, { id, from, doc: buildDoc(s.content), c: 0, ended: false, cur: -1 });
  $('#pp-title').textContent = displayTitle(s);
  renderDoc();
  show('player');
  applyPlayerStyle();
  layout();
  setPlaying(false, true);
  updatePosition();
  requestWakeLock();

  const motionOK = await motionPromise;
  setupKnock(motionOK);
  if (settings.countdown) countdown(); else play();
}
function renderDoc() {
  content.innerHTML = ''; P.sentEls = [];
  for (const para of P.doc.paras) {
    const p = document.createElement('p'); p.className = 'para';
    for (const sen of para.sentences) {
      const sp = document.createElement('span'); sp.className = 'sent';
      for (const part of sen.parts) {
        if (part.type === 'text') sp.appendChild(document.createTextNode(part.s));
        else if (part.type === 'hl') { const m = document.createElement('mark'); m.className = 'hl'; m.textContent = part.s; sp.appendChild(m); }
        else if (part.type === 'br') sp.appendChild(document.createElement('br'));
        else if (part.type === 'pause') { const m = document.createElement('span'); m.className = 'pause-mark'; m.textContent = '⏸ 停'; sp.appendChild(m); }
      }
      p.appendChild(sp); P.sentEls.push(sp);
    }
    para.el = p; content.appendChild(p);
  }
}
function applyPlayerStyle() {
  content.style.fontSize = settings.fontSize + 'px';
  content.style.lineHeight = settings.lineHeight;
  document.documentElement.style.setProperty('--hl', settings.hlColor);
  $('#pp-mirror').classList.toggle('mirrored', settings.mirror);
  $('#pp-mirror-btn').classList.toggle('on', settings.mirror);
  $('#pp-cpm').textContent = settings.cpm;
}
function layout() {
  if (!P.doc) return;
  P.lineH = settings.fontSize * settings.lineHeight;
  P.rlY = stage.clientHeight * settings.readingLine / 100;
  const g = $('#pp-guide');
  g.style.top = (P.rlY - P.lineH / 2) + 'px'; g.style.height = P.lineH + 'px';
  const A = [];
  for (const para of P.doc.paras) {
    const top = para.el.offsetTop, h = para.el.offsetHeight;
    A.push([para.start, top], [para.end, top + h]);
  }
  P.anchors = A;
}
function interp(v, ai, bi) {
  const A = P.anchors; if (!A.length) return 0;
  if (v <= A[0][ai]) return A[0][bi];
  for (let i = 1; i < A.length; i++) {
    if (v <= A[i][ai]) {
      const a0 = A[i - 1][ai], a1 = A[i][ai], b0 = A[i - 1][bi], b1 = A[i][bi];
      return a1 === a0 ? b0 : b0 + (b1 - b0) * (v - a0) / (a1 - a0);
    }
  }
  return A[A.length - 1][bi];
}
const cToY = c => interp(c, 0, 1);
const yToC = y => interp(y, 1, 0);
function updatePosition() {
  const y = cToY(P.c);
  content.style.transform = `translate3d(0, ${(P.rlY - y).toFixed(1)}px, 0)`;
  // 当前句高亮
  const S = P.doc.sentences; let idx = 0;
  for (let i = 0; i < S.length; i++) { if (S[i].start <= P.c + 0.01) idx = i; else break; }
  if (idx !== P.cur) {
    if (P.sentEls[P.cur]) P.sentEls[P.cur].classList.remove('cur');
    if (P.sentEls[idx]) P.sentEls[idx].classList.add('cur');
    P.cur = idx;
  }
  const remain = (P.doc.total - P.c) / settings.cpm * 60;
  $('#pp-remain').textContent = fmtClock(remain);
  $('#pp-progress i').style.width = (P.doc.total ? P.c / P.doc.total * 100 : 0) + '%';
}
function tick(t) {
  if (!P.playing) return;
  const dt = Math.min(0.1, (t - P.last) / 1000); P.last = t;
  const prev = P.c;
  let next = prev + settings.cpm / 60 * dt;
  const hit = P.doc.pauses.find(pc => pc > prev && pc <= next);
  if (hit != null) { P.c = hit; updatePosition(); pause('auto'); return; }
  if (next >= P.doc.total) { P.c = P.doc.total; updatePosition(); finish(); return; }
  P.c = next; updatePosition();
  P.raf = requestAnimationFrame(tick);
}
function setPlaying(on, silent) {
  P.playing = on;
  $('#pp-toggle').textContent = on ? '❚❚' : '▶';
  $('#pp-top').classList.toggle('hide', on);
  $('#pp-bottom').classList.toggle('hide', on);
  if (!silent) flashIcon(on ? '▶' : '❚❚');
}
function play(silent) {
  if (P.ended || P.c >= P.doc.total) { P.c = 0; P.ended = false; $('#pp-end').hidden = true; }
  cancelAnimationFrame(P.raf);
  closeWords();
  setPlaying(true, silent);
  P.last = performance.now();
  P.raf = requestAnimationFrame(tick);
}
function pause(reason) {
  cancelAnimationFrame(P.raf);
  setPlaying(false, reason === 'silent');
  if (settings.wordsAuto && reason !== 'silent' && reason !== 'end') openWords('player');
}
function finish() {
  cancelAnimationFrame(P.raf); P.ended = true; setPlaying(false, true); $('#pp-end').hidden = false;
}
function togglePlay() {
  if (P.counting) { cancelCountdown(); setPlaying(false); return; }
  if (!$('#pp-end').hidden) return;
  if (P.playing) pause('user'); else play();
}
function countdown() {
  cancelCountdown();
  const el = $('#pp-countdown'); let n = 3;
  P.counting = true; el.hidden = false; el.textContent = n;
  $('#pp-top').classList.add('hide'); $('#pp-bottom').classList.add('hide');
  P.cdTimer = setInterval(() => {
    n--;
    if (n <= 0) { cancelCountdown(); play(true); } else el.textContent = n;
  }, 1000);
}
function cancelCountdown() {
  clearInterval(P.cdTimer); P.counting = false; $('#pp-countdown').hidden = true;
}
let flashTimer;
function flashIcon(sym) {
  const f = $('#pp-flash'), ic = $('#pp-icon');
  ic.textContent = sym; f.classList.add('on'); ic.classList.add('on');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { f.classList.remove('on'); ic.classList.remove('on'); }, 500);
}
function backSentence() {
  const S = P.doc.sentences; let i = P.cur;
  if (i < 0) return;
  if (P.c - S[i].start < 3 && i > 0) i--;
  P.c = S[i].start; P.ended = false; $('#pp-end').hidden = true;
  updatePosition(); flashIcon('↺');
}
function changeSpeed(d) {
  settings.cpm = Math.max(100, Math.min(400, settings.cpm + d)); saveSettings();
  $('#pp-cpm').textContent = settings.cpm; updatePosition();
  if (P.playing) toast(`${settings.cpm} 字/分`, 700);
}
function changeFont(d) {
  settings.fontSize = Math.max(24, Math.min(80, settings.fontSize + d)); saveSettings();
  applyPlayerStyle(); layout(); updatePosition();
}
function exitPlayer() {
  cancelCountdown(); cancelAnimationFrame(P.raf); P.playing = false;
  Knock.stop(); Knock.onDouble = null; releaseWakeLock();
  $('#pp-end').hidden = true; closeWords();
  if (P.from === 'editor') { openEditor(P.id); } else { renderList(); show('list'); }
}
function setupKnock(motionOK) {
  const badge = $('#pp-knock');
  badge.classList.remove('ok', 'bad');
  if (!settings.knockEnabled) { badge.textContent = '敲击：已关闭'; Knock.stop(); return; }
  if (!motionOK) { badge.textContent = '敲击：未授权传感器'; badge.classList.add('bad'); return; }
  Knock.threshold = settings.knockThreshold; Knock.maxGap = settings.knockMaxGap;
  Knock.detect = true; Knock.onSample = null; Knock.onPeak = null;
  Knock.onDouble = () => { if (currentView === 'player') togglePlay(); };
  Knock.start();
  badge.textContent = '敲击：检测中…';
  setTimeout(() => {
    if (currentView !== 'player') return;
    if (Knock.lastEventAt) { badge.textContent = '敲击：已开启'; badge.classList.add('ok'); }
    else { badge.textContent = '敲击：无传感器数据'; badge.classList.add('bad'); }
  }, 1500);
}

/* 点击 / 拖动 */
let drag = null;
stage.addEventListener('pointerdown', e => {
  if (e.target.id === 'pp-guide-handle') {
    drag = { mode: 'guide', startY: e.clientY, startRL: P.rlY };
  } else {
    drag = { mode: 'scroll', startY: e.clientY, lastY: e.clientY, moved: false };
  }
  stage.setPointerCapture && stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', e => {
  if (!drag) return;
  if (drag.mode === 'guide') {
    const h = stage.clientHeight;
    const y = Math.max(h * 0.12, Math.min(h * 0.6, drag.startRL + e.clientY - drag.startY));
    settings.readingLine = Math.round(y / h * 100);
    layout(); updatePosition(); return;
  }
  const dy = e.clientY - drag.lastY;
  if (!drag.moved && Math.abs(e.clientY - drag.startY) > 8) drag.moved = true;
  if (drag.moved) {
    const y = cToY(P.c) - dy;
    P.c = Math.max(0, Math.min(P.doc.total, yToC(y)));
    if (P.ended && P.c < P.doc.total) { P.ended = false; $('#pp-end').hidden = true; }
    updatePosition();
  }
  drag.lastY = e.clientY;
});
const endDrag = e => {
  if (!drag) return;
  if (drag.mode === 'guide') saveSettings();
  else if (!drag.moved && e.type === 'pointerup') togglePlay();
  drag = null;
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

$('#pp-toggle').onclick = togglePlay;
$('#pp-countdown').onclick = togglePlay;
$('#pp-exit').onclick = exitPlayer;
$('#pp-slower').onclick = () => changeSpeed(-10);
$('#pp-faster').onclick = () => changeSpeed(10);
$('#pp-font-dn').onclick = () => changeFont(-4);
$('#pp-font-up').onclick = () => changeFont(4);
$('#pp-back').onclick = backSentence;
$('#pp-restart').onclick = () => { P.c = 0; P.ended = false; $('#pp-end').hidden = true; updatePosition(); };
$('#pp-mirror-btn').onclick = () => { settings.mirror = !settings.mirror; saveSettings(); applyPlayerStyle(); };
$('#pp-words').onclick = () => { $('#words-panel').classList.contains('open') ? closeWords() : openWords('player'); };
$('#pp-end-restart').onclick = () => { $('#pp-end').hidden = true; P.c = 0; P.ended = false; updatePosition(); if (settings.countdown) countdown(); else play(); };
$('#pp-end-exit').onclick = exitPlayer;

window.addEventListener('resize', () => { if (currentView === 'player') { layout(); updatePosition(); } });
document.addEventListener('visibilitychange', () => {
  if (currentView !== 'player') return;
  if (document.visibilityState === 'visible') requestWakeLock();
  else if (P.playing) pause('silent');
});

/* 键盘 / 蓝牙翻页笔 */
let capturing = null;
document.addEventListener('keydown', e => {
  if (capturing) { e.preventDefault(); addKey(capturing, e.key); return; }
  if (currentView !== 'player') return;
  const act = Object.keys(settings.keys).find(a => settings.keys[a].includes(e.key));
  if (!act) return;
  e.preventDefault();
  if (e.repeat && act === 'toggle') return;
  if (act === 'toggle') togglePlay();
  else if (act === 'back') backSentence();
  else if (act === 'faster') changeSpeed(10);
  else if (act === 'slower') changeSpeed(-10);
});

/* ================= 设置 ================= */
const KEY_NAMES = { ' ': '空格', Enter: '回车', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: '上一页', PageDown: '下一页', AudioVolumeUp: '音量+', AudioVolumeDown: '音量−' };
const ACT_NAMES = { toggle: '暂停 / 继续', back: '回退一句', faster: '加速', slower: '减速' };
function bindRange(id, key, fmt, toVal = Number, fromVal = v => v) {
  const el = $('#' + id), out = $('#' + id + '-v');
  el.value = fromVal(settings[key]); out.textContent = fmt(settings[key]);
  el.oninput = () => { settings[key] = toVal(el.value); out.textContent = fmt(settings[key]); saveSettings(); };
}
function bindCheck(id, key) {
  const el = $('#' + id); el.checked = !!settings[key];
  el.onchange = () => { settings[key] = el.checked; saveSettings(); };
}
let settingsFrom = 'list';
function openSettings() {
  settingsFrom = currentView === 'calib' ? settingsFrom : currentView;
  bindRange('st-cpm', 'cpm', v => v + ' 字/分');
  bindRange('st-font', 'fontSize', v => v + ' pt');
  bindRange('st-lh', 'lineHeight', v => (+v).toFixed(1));
  bindRange('st-rl', 'readingLine', v => v + '%');
  bindRange('st-sens', 'knockThreshold', v => Knock.thrToSens(v) + '', v => Knock.sensToThr(+v), v => Knock.thrToSens(v));
  bindRange('st-gap', 'knockMaxGap', v => v + ' ms');
  bindCheck('st-mirror', 'mirror'); bindCheck('st-countdown', 'countdown');
  bindCheck('st-words-auto', 'wordsAuto'); bindCheck('st-knock', 'knockEnabled');
  const hl = $('#st-hl'); hl.value = settings.hlColor;
  hl.onchange = () => { settings.hlColor = hl.value; saveSettings(); };
  renderKeys();
  $('#st-version').textContent = `主播提词器 v${VERSION}`;
  show('settings');
}
function renderKeys() {
  const box = $('#st-keys'); box.innerHTML = '';
  for (const act of Object.keys(ACT_NAMES)) {
    const row = document.createElement('div'); row.className = 'key-row';
    const name = document.createElement('span'); name.className = 'k-name'; name.textContent = ACT_NAMES[act];
    row.appendChild(name);
    for (const k of settings.keys[act]) {
      const kb = document.createElement('span'); kb.className = 'kbd'; kb.textContent = KEY_NAMES[k] || k;
      const x = document.createElement('button'); x.textContent = '✕';
      x.onclick = () => { settings.keys[act] = settings.keys[act].filter(v => v !== k); saveSettings(); renderKeys(); };
      kb.appendChild(x); row.appendChild(kb);
    }
    const add = document.createElement('button'); add.className = 'add-key' + (capturing === act ? ' capturing' : '');
    add.textContent = capturing === act ? '请按翻页笔按键…' : '＋ 录入按键';
    add.onclick = () => { capturing = capturing === act ? null : act; renderKeys(); };
    row.appendChild(add); box.appendChild(row);
  }
}
function addKey(act, key) {
  if (key === 'Escape') { capturing = null; renderKeys(); return; }
  for (const a of Object.keys(settings.keys)) settings.keys[a] = settings.keys[a].filter(k => k !== key);
  settings.keys[act].push(key); capturing = null; saveSettings(); renderKeys();
  toast(`已绑定：${KEY_NAMES[key] || key} → ${ACT_NAMES[act]}`);
}
$('#st-keys-reset').onclick = () => { settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); saveSettings(); renderKeys(); toast('已恢复默认按键'); };
$('#st-back').onclick = () => {
  capturing = null;
  if (settingsFrom === 'editor' && editingId) openEditor(editingId); else { renderList(); show('list'); }
};
$('#st-calib').onclick = () => openCalib();
$('#st-export').onclick = () => {
  const data = { app: 'zhubo-tishiqi', version: 1, exportedAt: new Date().toISOString(), scripts, words };
  const d = new Date();
  const name = `主播提词器备份_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  saveFile(name, JSON.stringify(data, null, 2), 'application/json');
};
$('#st-import').onclick = () => $('#file-backup').click();
$('#file-backup').onchange = async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await readFile(f));
    if (!data || !Array.isArray(data.scripts)) throw new Error('bad');
    const ids = new Set(scripts.map(s => s.id)); let n = 0;
    for (const s of data.scripts) {
      if (!s || typeof s.content !== 'string') continue;
      if (ids.has(s.id)) { const ex = getScript(s.id); if (ex.content === s.content) continue; s.id = uid(); }
      scripts.push({ id: s.id || uid(), title: s.title || '', content: s.content, updatedAt: s.updatedAt || Date.now() }); n++;
    }
    if (data.words) {
      words.custom = Array.from(new Set([...(data.words.custom || []), ...words.custom]));
      words.fav = Array.from(new Set([...(data.words.fav || []), ...words.fav]));
      saveWords();
    }
    saveScripts(); toast(`已恢复 ${n} 篇稿件`);
  } catch (err) { toast('文件格式不对，请选择导出的备份 .json'); }
};

/* ================= 敲击校准 ================= */
const CB = { phase: 'idle', samples: [], noise: 0, peaks: [], cand: null, timer: 0, raf: 0, hits: 0, phaseAt: 0 };
const cbCanvas = $('#cb-canvas');
function openCalib() {
  show('calib');
  const s = $('#cb-sens'), out = $('#cb-sens-v');
  s.value = Knock.thrToSens(settings.knockThreshold); out.textContent = s.value;
  s.oninput = () => { settings.knockThreshold = Knock.sensToThr(+s.value); Knock.threshold = settings.knockThreshold; out.textContent = s.value; saveSettings(); };
  setCbStatus('点“开始校准”', '');
  $('#cb-hits').textContent = '';
  cancelAnimationFrame(CB.raf); CB.raf = requestAnimationFrame(drawCalib);
}
function setCbStatus(t, cls) { const el = $('#cb-status'); el.textContent = t; el.className = 'cb-status ' + (cls || ''); }
function stopCalib() {
  clearTimeout(CB.timer); cancelAnimationFrame(CB.raf);
  Knock.stop(); Knock.onSample = null; Knock.onDouble = null; Knock.onPeak = null; CB.phase = 'idle';
}
async function beginCalib(full) {
  const ok = await Knock.requestPermission();
  if (!ok) { setCbStatus('没有拿到传感器权限。请用 Safari 打开 HTTPS 网址，并在弹窗中点“允许”', 'bad'); return; }
  Knock.stop();
  CB.samples = []; CB.peaks = []; CB.cand = null; CB.hits = 0; $('#cb-hits').textContent = '';
  Knock.onSample = onCalibSample; Knock.threshold = settings.knockThreshold; Knock.maxGap = settings.knockMaxGap;
  Knock.start();
  clearTimeout(CB.timer);
  CB.timer = setTimeout(() => { if (!Knock.lastEventAt) setCbStatus('收不到传感器数据。请确认用的是 iPhone 上的 Safari', 'bad'); }, 1500);
  if (full) {
    CB.phase = 'quiet'; CB.noise = 0; CB.phaseAt = performance.now(); Knock.detect = false;
    setCbStatus('① 请保持安静，不要碰桌子（3 秒）', 'go');
    setTimeout(() => {
      if (CB.phase !== 'quiet') return;
      CB.phase = 'knock'; CB.phaseAt = performance.now();
      setCbStatus('② 请连敲桌子两下，重复 3 次（0 / 6）', 'go');
      CB.timer = setTimeout(() => { if (CB.phase === 'knock') finishCalib(); }, 20000);
    }, 3000);
  } else startTest();
}
function onCalibSample(v, t) {
  CB.samples.push([t, v]);
  while (CB.samples.length && t - CB.samples[0][0] > 4000) CB.samples.shift();
  if (CB.phase === 'quiet') CB.noise = Math.max(CB.noise, v);
  else if (CB.phase === 'knock') {
    const tmp = Math.max(CB.noise * 2.5, 0.03);
    if (CB.cand) {
      if (t - CB.cand.t < 100) { CB.cand.v = Math.max(CB.cand.v, v); return; }
      CB.peaks.push(CB.cand.v); CB.cand = null;
      setCbStatus(`② 请连敲桌子两下，重复 3 次（${Math.min(6, CB.peaks.length)} / 6）`, 'go');
      if (CB.peaks.length >= 6) { finishCalib(); return; }
    }
    if (v > tmp) CB.cand = { t, v };
  }
}
function finishCalib() {
  clearTimeout(CB.timer);
  if (CB.cand) { CB.peaks.push(CB.cand.v); CB.cand = null; }
  if (CB.peaks.length < 2) { setCbStatus('没有检测到明显的敲击，请把支架放稳在桌上后重试', 'bad'); CB.phase = 'idle'; Knock.stop(); return; }
  const sorted = [...CB.peaks].sort((a, b) => a - b);
  const weak = sorted[Math.floor(sorted.length * 0.2)];
  const noise = Math.max(CB.noise, 0.01);
  let thr = Math.sqrt(noise * weak);
  thr = Math.max(thr, noise * 1.6);
  thr = Math.min(thr, weak * 0.8);
  settings.knockThreshold = +thr.toFixed(4); saveSettings();
  $('#cb-sens').value = Knock.thrToSens(thr); $('#cb-sens-v').textContent = $('#cb-sens').value;
  const ratio = weak / noise;
  startTest(ratio < 2.5 ? '⚠️ 敲击信号偏弱，建议敲重一点，或者换个更贴合桌面的支架' : null);
}
function startTest(warn) {
  CB.phase = 'test'; Knock.detect = true; Knock.threshold = settings.knockThreshold; Knock.reset();
  setCbStatus(warn || '✓ 校准完成！现在连敲两下试试', warn ? 'bad' : 'ok');
  Knock.onDouble = () => {
    CB.hits++; $('#cb-hits').textContent = `识别到连敲两下 × ${CB.hits}`;
    const el = $('#cb-status'); el.classList.add('ok'); el.textContent = '✓ 识别成功！';
    if (navigator.vibrate) navigator.vibrate(30);
  };
}
function drawCalib() {
  if (currentView !== 'calib') return;
  const dpr = window.devicePixelRatio || 1, w = cbCanvas.clientWidth, h = cbCanvas.clientHeight;
  if (cbCanvas.width !== w * dpr) { cbCanvas.width = w * dpr; cbCanvas.height = h * dpr; }
  const ctx = cbCanvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const thr = settings.knockThreshold;
  let max = thr * 2.2; for (const s of CB.samples) max = Math.max(max, s[1] * 1.1);
  const now = performance.now(), yOf = v => h - 6 - (v / max) * (h - 12);
  ctx.strokeStyle = '#ff7a1a'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, yOf(thr)); ctx.lineTo(w, yOf(thr)); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.beginPath();
  CB.samples.forEach((s, i) => { const x = w - (now - s[0]) / 4000 * w, y = yOf(s[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.stroke();
  CB.raf = requestAnimationFrame(drawCalib);
}
$('#cb-start').onclick = () => beginCalib(true);
$('#cb-test').onclick = () => beginCalib(false);
$('#cb-back').onclick = () => { stopCalib(); openSettings(); };

/* ================= 启动 ================= */
renderList();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
window.__tsq = { buildDoc, polishPrompt }; // 调试用
})();
