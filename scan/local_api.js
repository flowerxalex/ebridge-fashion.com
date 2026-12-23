/* 纯静态托管模式（如腾讯云 EdgeOne Pages）：无后端时自动接管 /scan/api 并用浏览器本地存储 + SheetJS 导出 .xlsx */
(() => {
  // 默认密码 ebridge2026 加盐后的 SHA-256（与 bre_scan.js 一致）
  const PASS_HASH = 'd3eff7c64d8c884a0a36d6791e9cfa26a1d92c77ba15509178422fdf791766ea';
  const STORE_KEY = 'bre_static_store_v1';
  let productsPromise = null;

  async function sha256(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function qrKey(raw) {
    let s = String(raw || '').trim().replace(/\/+$/, '');
    const m = s.match(/^(https?:\/\/)([^/]+)(\/.*)?$/i);
    if (m) s = m[2].toLowerCase() + (m[3] || '');
    return s;
  }

  async function getProducts() {
    if (!productsPromise) {
      productsPromise = fetch('/data/products_27FW.json').then(r => r.json()).then(rows =>
        rows.map((r, i) => ({
          id: i + 1,
          season: r.season || '',
          seq: r.seq,
          code: String(r.code ?? '').trim(),
          composition: r.composition || '',
          width: String(r.width || ''),
          weight: String(r.weight || ''),
          moq: r.moq ?? '',
          finish: r.finish || '',
          sample_price: r.sample_price ?? null,
          bulk_price: r.bulk_price ?? null,
          qr: r.qr || '',
          qr_key: qrKey(r.qr || ''),
        }))
      );
    }
    return productsPromise;
  }

  function loadStore() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY) || '') || { nextOrderId: 1, nextItemId: 1, orders: [] };
    } catch {
      return { nextOrderId: 1, nextItemId: 1, orders: [] };
    }
  }

  function saveStore(s) {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  }

  function nowStr() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function fmtOrder(o) {
    const items = [...o.items].reverse();
    return { ...o, items, total_qty: items.reduce((s, it) => s + Number(it.qty || 0), 0) };
  }

  function addProd(store, order, prod, force) {
    const snap = { ...prod, product_id: prod.id };
    const ex = order.items.find(it => it.product_id === prod.id);
    if (ex && !force) return { status: 'duplicate', item_id: ex.id, qty: ex.qty, product: snap };
    let status, iid, qty;
    if (ex) {
      ex.qty += 1; status = 'incremented'; iid = ex.id; qty = ex.qty;
    } else {
      iid = store.nextItemId++;
      order.items.push({ id: iid, order_id: order.id, product_id: prod.id, product: snap, qty: 1, note: '', created_at: nowStr() });
      status = 'added'; qty = 1;
    }
    order.updated_at = nowStr();
    return { status, item_id: iid, qty, product: snap };
  }

  window.breStaticApi = async function (path, opt = {}) {
    window.breStaticMode = true;
    const method = (opt.method || 'GET').toUpperCase();
    const body = opt.body && typeof opt.body === 'object' && !(opt.body instanceof FormData) ? opt.body : {};

    if (path === '/auth' && method === 'POST') {
      const h = await sha256(String(body.password || '') + '::bre_salt_2026');
      if (h !== PASS_HASH) throw new Error('密码错误，请重试');
      return { ok: true, token: h };
    }
    if (path === '/logout') return { ok: true };
    if ((localStorage.getItem('bre_token') || '') !== PASS_HASH) {
      localStorage.removeItem('bre_token');
      throw new Error('需要输入密码');
    }

    const prods = await getProducts();
    if (path === '/stats') {
      return { products: prods.length, seasons: [...new Set(prods.map(p => p.season))].sort().reverse() };
    }
    if (path.startsWith('/products')) {
      const u = new URL('http://x' + path);
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const limit = Number(u.searchParams.get('limit') || 30);
      return prods.filter(p => !q || p.code.toLowerCase().includes(q) || p.composition.toLowerCase().includes(q) || String(p.seq) === q).slice(0, limit);
    }
    if (path.startsWith('/connect')) {
      const url = location.origin + '/scan/';
      return {
        url,
        svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" rx="14" fill="#f2f2f7"/><text x="50" y="54" text-anchor="middle" font-size="13" font-family="-apple-system,sans-serif" fill="#1d1d1f" font-weight="600">BRÉ SCAN</text></svg>`,
      };
    }

    const store = loadStore();
    if (path === '/orders' && method === 'GET') {
      return [...store.orders].reverse().map(o => ({
        ...o, n_items: o.items.length, total_qty: o.items.reduce((s, it) => s + Number(it.qty || 0), 0),
      }));
    }
    if (path === '/orders' && method === 'POST') {
      const today = nowStr().slice(0, 10).replace(/-/g, '');
      const seq = store.orders.filter(o => o.no.startsWith('BRE' + today)).length + 1;
      const o = {
        id: store.nextOrderId++, no: `BRE${today}-${String(seq).padStart(3, '0')}`,
        customer: String(body.customer || '').trim(), contact: String(body.contact || '').trim(),
        note: String(body.note || '').trim(), status: 'open', created_at: nowStr(), updated_at: nowStr(), items: [],
      };
      store.orders.push(o); saveStore(store);
      return fmtOrder(o);
    }

    let m;
    if ((m = path.match(/^\/orders\/(\d+)$/))) {
      const oid = +m[1], o = store.orders.find(x => x.id === oid);
      if (!o && method !== 'DELETE') throw new Error('单据不存在');
      if (method === 'GET') return fmtOrder(o);
      if (method === 'PATCH') {
        for (const k of ['customer', 'contact', 'note', 'status']) if (body[k] != null) o[k] = String(body[k]).trim();
        o.updated_at = nowStr(); saveStore(store); return fmtOrder(o);
      }
      if (method === 'DELETE') {
        store.orders = store.orders.filter(x => x.id !== oid); saveStore(store); return { ok: true };
      }
    }
    if ((m = path.match(/^\/orders\/(\d+)\/scan$/)) && method === 'POST') {
      const o = store.orders.find(x => x.id === +m[1]);
      if (!o) throw new Error('单据不存在');
      const raw = String(body.raw || ''), key = qrKey(raw);
      const hits = prods.filter(p => p.qr_key === key || p.code === raw.trim());
      let res;
      if (!hits.length) res = { status: 'unmatched', raw };
      else if (hits.length > 1) res = { status: 'ambiguous', raw, codes: hits.map(p => p.code) };
      else { res = addProd(store, o, hits[0], Boolean(body.force)); saveStore(store); }
      res.order = fmtOrder(o);
      return res;
    }
    if ((m = path.match(/^\/orders\/(\d+)\/items$/)) && method === 'POST') {
      const o = store.orders.find(x => x.id === +m[1]);
      const p = prods.find(x => x.id === Number(body.product_id));
      if (!o || !p) throw new Error('单据或产品不存在');
      const res = addProd(store, o, p, body.force !== false); saveStore(store);
      res.order = fmtOrder(o); return res;
    }
    if ((m = path.match(/^\/items\/(\d+)$/))) {
      const iid = +m[1];
      for (const o of store.orders) {
        const idx = o.items.findIndex(x => x.id === iid);
        if (idx === -1) continue;
        if (method === 'PATCH') {
          if (body.qty != null) o.items[idx].qty = Math.max(0, Number(body.qty));
          if (body.note != null) o.items[idx].note = String(body.note);
        } else if (method === 'DELETE') {
          o.items.splice(idx, 1);
        }
        o.updated_at = nowStr(); saveStore(store); return fmtOrder(o);
      }
      throw new Error('明细不存在');
    }
    throw new Error('静态托管暂不支持该操作');
  };

  window.breDownloadExcel = function (oid, kind) {
    const store = loadStore();
    const o = store.orders.find(x => x.id === Number(oid));
    if (!o) return;
    const totalQty = o.items.reduce((s, it) => s + Number(it.qty || 0), 0);
    const rows = [
      ['E-BRIDGE · BRÉ 布蕾'],
      [kind === 'quote' ? '客户报价单 QUOTATION' : '内部平单 PICKING LIST'],
      ['客户名称', o.customer || '未命名客户'],
      ['单据编号', o.no],
      ['日期', o.created_at.slice(0, 10)],
      ['款数 / 总数量', `${o.items.length} 款 / ${totalQty}`],
      [],
      kind === 'quote'
        ? ['序号', '货品号', '季度', '织物成分', '幅宽(cm)', '克重(g/m)', 'Min Qty(mt/col)', '染色/后整理', '样布单价RMB(元/米)', '大货单价RMB(元/米)', '数量', '备注']
        : ['序号', '货品号', '季度', '目录序号', '织物成分', '数量', '备注', '扫描时间', '二维码'],
    ];
    o.items.forEach((it, i) => {
      const p = it.product;
      rows.push(kind === 'quote'
        ? [i + 1, p.code, p.season, p.composition, p.width, p.weight, p.moq, p.finish, p.sample_price, p.bulk_price, it.qty, it.note]
        : [i + 1, p.code, p.season, p.seq, p.composition, it.qty, it.note, it.created_at, p.qr]);
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = (kind === 'quote' ? [6, 20, 8, 22, 10, 10, 12, 24, 15, 15, 8, 22] : [6, 20, 8, 10, 22, 8, 22, 19, 32]).map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, kind === 'quote' ? '报价单' : '平单');
    const cust = (o.customer || '未命名客户').replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(wb, `BRE_${cust}_${o.no}_${kind === 'quote' ? '报价单' : '平单'}.xlsx`);
  };
})();
