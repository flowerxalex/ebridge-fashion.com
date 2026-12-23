/**
 * BRÉ 布蕾 · 展会扫码选品 Express 路由模块
 * 挂载在 /scan/api 下，数据保存在 data/bre_orders.json
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const ExcelJS = require('exceljs');

// 后台访问密码（可在服务器环境变量 BRE_PASSWORD 中修改，默认 ebridge2026）
const ADMIN_PASSWORD = process.env.BRE_PASSWORD || 'ebridge2026';
const AUTH_TOKEN = crypto.createHash('sha256').update(ADMIN_PASSWORD + '::bre_salt_2026').digest('hex');

function parseCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

function isAuthed(req) {
  const tok = req.get('x-bre-token') || parseCookie(req.get('cookie'), 'bre_token');
  return tok && tok === AUTH_TOKEN;
}

const DATA_DIR = path.join(__dirname, 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'bre_orders.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

function qrKey(raw) {
  let s = String(raw || '').trim().replace(/\/+$/, '');
  const m = s.match(/^(https?:\/\/)([^/]+)(\/.*)?$/i);
  if (m) s = m[2].toLowerCase() + (m[3] || '');
  return s;
}

function loadProducts() {
  const list = [];
  let pid = 1;
  for (const f of fs.readdirSync(DATA_DIR).sort()) {
    if (!/^products_.*\.json$/.test(f)) continue;
    const rows = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
    for (const r of rows) {
      list.push({
        id: pid++,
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
      });
    }
  }
  return list;
}

const PRODUCTS = loadProducts();

function loadStore() {
  try {
    return JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
  } catch {
    return { nextOrderId: 1, nextItemId: 1, orders: [] };
  }
}

function saveStore(store) {
  const tmp = ORDERS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, ORDERS_FILE);
}

function nowStr() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatOrder(o) {
  const items = [...o.items].reverse(); // 最新扫描排在最前
  return {
    ...o,
    items,
    total_qty: items.reduce((s, it) => s + Number(it.qty || 0), 0),
  };
}

function addProduct(store, order, prod, force) {
  const snap = { ...prod, product_id: prod.id };
  const ex = order.items.find(it => it.product_id === prod.id);
  if (ex && !force) {
    return { status: 'duplicate', item_id: ex.id, qty: ex.qty, product: snap };
  }
  let status, iid, qty;
  if (ex) {
    ex.qty += 1;
    status = 'incremented';
    iid = ex.id;
    qty = ex.qty;
  } else {
    iid = store.nextItemId++;
    order.items.push({
      id: iid,
      order_id: order.id,
      product_id: prod.id,
      product: snap,
      qty: 1,
      note: '',
      created_at: nowStr(),
    });
    status = 'added';
    qty = 1;
  }
  order.updated_at = nowStr();
  return { status, item_id: iid, qty, product: snap };
}

module.exports = function mountBreScan(app) {
  const api = express.Router();
  api.use(express.json());

  api.post('/auth', (req, res) => {
    const pw = String(req.body.password || '');
    if (pw !== ADMIN_PASSWORD) {
      return res.status(401).json({ detail: '密码错误，请重试' });
    }
    res.setHeader('Set-Cookie', `bre_token=${encodeURIComponent(AUTH_TOKEN)}; Path=/scan; HttpOnly; SameSite=Lax; Max-Age=${86400 * 30}`);
    res.json({ ok: true, token: AUTH_TOKEN });
  });

  api.post('/logout', (req, res) => {
    res.setHeader('Set-Cookie', 'bre_token=; Path=/scan; HttpOnly; SameSite=Lax; Max-Age=0');
    res.json({ ok: true });
  });

  api.get('/auth', (req, res) => {
    if (!isAuthed(req)) return res.status(401).json({ detail: '需要输入密码' });
    res.json({ ok: true });
  });

  // 保护所有后续 /scan/api/* 接口：未验证密码一律 401
  api.use((req, res, next) => {
    if (!isAuthed(req)) return res.status(401).json({ detail: '需要输入密码' });
    next();
  });

  api.get('/stats', (req, res) => {
    const seasons = [...new Set(PRODUCTS.map(p => p.season))].sort().reverse();
    res.json({ products: PRODUCTS.length, seasons });
  });

  api.get('/products', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(100, Number(req.query.limit || 30));
    const hits = PRODUCTS.filter(p =>
      !q || p.code.toLowerCase().includes(q) || p.composition.toLowerCase().includes(q) || String(p.seq) === q
    ).slice(0, limit);
    res.json(hits);
  });

  api.get('/connect', (req, res) => {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const url = `${proto}://${req.get('host')}/scan/`;
    res.json({
      url,
      svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" rx="14" fill="#f2f2f7"/><text x="50" y="54" text-anchor="middle" font-size="13" font-family="-apple-system,sans-serif" fill="#1d1d1f" font-weight="600">BRÉ SCAN</text></svg>`,
    });
  });

  api.get('/orders', (req, res) => {
    const store = loadStore();
    const rows = [...store.orders].reverse().slice(0, 300).map(o => ({
      id: o.id,
      no: o.no,
      customer: o.customer,
      contact: o.contact,
      note: o.note,
      status: o.status,
      created_at: o.created_at,
      updated_at: o.updated_at,
      n_items: o.items.length,
      total_qty: o.items.reduce((s, it) => s + Number(it.qty || 0), 0),
    }));
    res.json(rows);
  });

  api.post('/orders', (req, res) => {
    const store = loadStore();
    const today = nowStr().slice(0, 10).replace(/-/g, '');
    const seq = store.orders.filter(o => o.no.startsWith('BRE' + today)).length + 1;
    const order = {
      id: store.nextOrderId++,
      no: `BRE${today}-${String(seq).padStart(3, '0')}`,
      customer: String(req.body.customer || '').trim(),
      contact: String(req.body.contact || '').trim(),
      note: String(req.body.note || '').trim(),
      status: 'open',
      created_at: nowStr(),
      updated_at: nowStr(),
      items: [],
    };
    store.orders.push(order);
    saveStore(store);
    res.json(formatOrder(order));
  });

  api.get('/orders/:oid', (req, res) => {
    const store = loadStore();
    const order = store.orders.find(o => o.id === Number(req.params.oid));
    if (!order) return res.status(404).json({ detail: '单据不存在' });
    res.json(formatOrder(order));
  });

  api.patch('/orders/:oid', (req, res) => {
    const store = loadStore();
    const order = store.orders.find(o => o.id === Number(req.params.oid));
    if (!order) return res.status(404).json({ detail: '单据不存在' });
    for (const k of ['customer', 'contact', 'note', 'status']) {
      if (req.body[k] != null) order[k] = String(req.body[k]).trim();
    }
    order.updated_at = nowStr();
    saveStore(store);
    res.json(formatOrder(order));
  });

  api.delete('/orders/:oid', (req, res) => {
    const store = loadStore();
    store.orders = store.orders.filter(o => o.id !== Number(req.params.oid));
    saveStore(store);
    res.json({ ok: true });
  });

  api.post('/orders/:oid/scan', (req, res) => {
    const store = loadStore();
    const order = store.orders.find(o => o.id === Number(req.params.oid));
    if (!order) return res.status(404).json({ detail: '单据不存在' });
    const raw = String(req.body.raw || '');
    const key = qrKey(raw);
    const prods = PRODUCTS.filter(p => p.qr_key === key || p.code === raw.trim());
    let result;
    if (!prods.length) {
      result = { status: 'unmatched', raw };
    } else if (prods.length > 1) {
      result = { status: 'ambiguous', raw, codes: prods.map(p => p.code) };
    } else {
      result = addProduct(store, order, prods[0], Boolean(req.body.force));
      saveStore(store);
    }
    result.order = formatOrder(order);
    res.json(result);
  });

  api.post('/orders/:oid/items', (req, res) => {
    const store = loadStore();
    const order = store.orders.find(o => o.id === Number(req.params.oid));
    if (!order) return res.status(404).json({ detail: '单据不存在' });
    const prod = PRODUCTS.find(p => p.id === Number(req.body.product_id));
    if (!prod) return res.status(404).json({ detail: '产品不存在' });
    const result = addProduct(store, order, prod, req.body.force !== false);
    saveStore(store);
    result.order = formatOrder(order);
    res.json(result);
  });

  api.patch('/items/:iid', (req, res) => {
    const store = loadStore();
    const iid = Number(req.params.iid);
    for (const order of store.orders) {
      const it = order.items.find(x => x.id === iid);
      if (!it) continue;
      if (req.body.qty != null) it.qty = Math.max(0, Number(req.body.qty));
      if (req.body.note != null) it.note = String(req.body.note);
      order.updated_at = nowStr();
      saveStore(store);
      return res.json(formatOrder(order));
    }
    res.status(404).json({ detail: '明细不存在' });
  });

  api.delete('/items/:iid', (req, res) => {
    const store = loadStore();
    const iid = Number(req.params.iid);
    for (const order of store.orders) {
      const idx = order.items.findIndex(x => x.id === iid);
      if (idx === -1) continue;
      order.items.splice(idx, 1);
      order.updated_at = nowStr();
      saveStore(store);
      return res.json(formatOrder(order));
    }
    res.status(404).json({ detail: '明细不存在' });
  });

  api.get('/orders/:oid/export', async (req, res) => {
    const store = loadStore();
    const order = store.orders.find(o => o.id === Number(req.params.oid));
    if (!order) return res.status(404).json({ detail: '单据不存在' });
    const kind = req.query.kind === 'pick' ? 'pick' : 'quote';
    const items = order.items;
    const totalQty = items.reduce((s, it) => s + Number(it.qty || 0), 0);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(kind === 'quote' ? '报价单' : '平单');
    const cols = kind === 'quote'
      ? [['序号', 6], ['货品号', 22], ['季度', 8], ['织物成分', 24], ['幅宽\n(cm)', 10], ['克重\n(g/m)', 10],
         ['Min Qty\n(mt/col)', 10], ['染色 / 后整理', 26], ['样布单价\nRMB(元/米)', 13], ['大货单价\nRMB(元/米)', 13],
         ['数量', 8], ['备注', 24]]
      : [['序号', 6], ['货品号', 22], ['季度', 8], ['目录序号', 9], ['织物成分', 24], ['数量', 8], ['备注', 24],
         ['扫描时间', 19], ['二维码', 34]];
    const n = cols.length;
    const last = String.fromCharCode(64 + n);

    ws.mergeCells(`A1:${last}1`);
    ws.getCell('A1').value = 'E-BRIDGE  ·  BRÉ 布蕾';
    ws.getCell('A1').font = { size: 18, bold: true };
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 34;

    ws.mergeCells(`A2:${last}2`);
    ws.getCell('A2').value = kind === 'quote' ? '客户报价单 QUOTATION' : '内部平单 PICKING LIST';
    ws.getCell('A2').font = { size: 12, color: { argb: 'FF6E6E73' } };
    ws.getCell('A2').alignment = { horizontal: 'center' };

    const info = [
      ['客户名称', order.customer || '未命名客户'],
      ['单据编号', order.no],
      ['日期', order.created_at.slice(0, 10)],
      ['款数 / 总数量', `${items.length} 款 / ${totalQty}`],
    ];
    info.forEach(([k, v], i) => {
      const r = 3 + i;
      ws.getCell(r, 1).value = k;
      ws.getCell(r, 1).font = { bold: true };
      ws.mergeCells(r, 1, r, 2);
      ws.getCell(r, 3).value = v;
      ws.mergeCells(r, 3, r, n);
    });
    if (order.note) {
      ws.getCell(7, 1).value = '备注';
      ws.getCell(7, 1).font = { bold: true };
      ws.mergeCells(7, 1, 7, 2);
      ws.getCell(7, 3).value = order.note;
      ws.mergeCells(7, 3, 7, n);
    }

    const hr = 9;
    const thin = { style: 'thin', color: { argb: 'FFC7C7CC' } };
    const border = { top: thin, left: thin, bottom: thin, right: thin };
    cols.forEach(([h, w], idx) => {
      const j = idx + 1;
      const cell = ws.getCell(hr, j);
      cell.value = h;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D1D1F' } };
      cell.border = border;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      ws.getColumn(j).width = w;
    });
    ws.getRow(hr).height = 34;

    items.forEach((it, i) => {
      const p = it.product;
      const r = hr + 1 + i;
      const vals = kind === 'quote'
        ? [i + 1, p.code, p.season, p.composition, p.width, p.weight, p.moq, p.finish, p.sample_price, p.bulk_price, it.qty, it.note]
        : [i + 1, p.code, p.season, p.seq, p.composition, it.qty, it.note, it.created_at, p.qr];
      vals.forEach((v, idx) => {
        const j = idx + 1;
        const cell = ws.getCell(r, j);
        cell.value = v;
        cell.border = border;
        cell.alignment = {
          vertical: 'middle',
          wrapText: true,
          horizontal: [1, 3, 5, 6, 7, 11].includes(j) ? 'center' : 'left',
        };
      });
      if (kind === 'quote') {
        for (const j of [9, 10]) {
          ws.getCell(r, j).numFmt = '"¥"#,##0.00';
          ws.getCell(r, j).alignment = { horizontal: 'right', vertical: 'middle' };
        }
      }
    });

    ws.views = [{ state: 'frozen', ySplit: hr }];
    ws.autoFilter = `A${hr}:${last}${hr + Math.max(1, items.length)}`;

    const cust = (order.customer || '未命名客户').replace(/[\\/:*?"<>|]/g, '_');
    const fname = `BRE_${cust}_${order.no}_${kind === 'quote' ? '报价单' : '平单'}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
    await wb.xlsx.write(res);
    res.end();
  });

  app.use('/scan/api', api);
};
