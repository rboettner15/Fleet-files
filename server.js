// Fleet Files v1 server: Express + SQLite (sql.js, persisted to data/fleet.db)
const express = require('express');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const billing = require('./lib/billing');
// FLEET_ADMIN_CODE is no longer used (v11): deletes are allowed by the signed-in person's role.

async function main(opts = {}) {
  const PORT = opts.port != null ? opts.port : (process.env.PORT || 8080);
  const DB_FILE = opts.dbFile || process.env.DB_FILE || path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'fleet.db');
  const listen = opts.listen !== false;
  const SQL = await initSqlJs();
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = fs.existsSync(DB_FILE) ? new SQL.Database(fs.readFileSync(DB_FILE)) : new SQL.Database();
  const save = () => { const tmp = DB_FILE + '.tmp'; fs.writeFileSync(tmp, Buffer.from(db.export())); fs.renameSync(tmp, DB_FILE); };
  db.run('PRAGMA foreign_keys=ON');
  db.exec(`
  CREATE TABLE IF NOT EXISTS equipment(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT, type TEXT, make TEXT, model TEXT, year INTEGER, vin TEXT, meter REAL, meter_unit TEXT DEFAULT 'hours', status TEXT DEFAULT 'in service', location TEXT, photo TEXT, is_example INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, author TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT);
  CREATE TABLE IF NOT EXISTS service_records(id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, date TEXT NOT NULL, meter REAL, work_done TEXT NOT NULL, parts_used TEXT, cost REAL, performed_by TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS parts_v2(id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, name TEXT NOT NULL, part_number TEXT, manufacturer TEXT, qty REAL, reorder_level REAL, bin TEXT, supplier TEXT, price REAL, url TEXT, notes TEXT, photo TEXT, is_example INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
  DROP TABLE IF EXISTS parts;
  `);
  const all = (sql, p = []) => { const s = db.prepare(sql); s.bind(p); const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r; };
  const get = (sql, p) => all(sql, p)[0];
  const run = (sql, p = []) => { db.run(sql, p); const id = get('SELECT last_insert_rowid() id').id; save(); return id; };
  const now = () => new Date().toISOString();

  if (!get('SELECT COUNT(*) c FROM equipment').c && !fs.existsSync(DB_FILE + '.seeded')) {
    const ex = [
      ['Service Truck', '101', 'truck', 'Fleetline', 'Crew cab', 2019, 'VIN-0001', 84210, 'miles', 'in service', 'Main shop yard'],
      ['Wheel Loader', '202', 'loader', 'Fleetline', 'Yard loader', 2015, 'SN-0002', 6120, 'hours', 'in shop', 'Shop bay 2'],
      ['Excavator', '303', 'excavator', 'Fleetline', 'Mid excavator', 2018, 'SN-0003', 4480, 'hours', 'in service', 'Back lot'],
      ['Diesel Generator', '404', 'generator', 'Fleetline', 'Tow plant', 2020, 'SN-0004', 2310, 'hours', 'down', 'Job site'],
      ['Dump Truck', '505', 'dump truck', 'Fleetline', 'Tandem', 2017, 'VIN-0005', 152300, 'miles', 'in service', 'Main shop yard'],
    ];
    for (const e of ex) {
      const id = run('INSERT INTO equipment(name,unit,type,make,model,year,vin,meter,meter_unit,status,location,is_example,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?)', [...e, now(), now()]);
      run('INSERT INTO notes(equipment_id,author,body,created_at) VALUES(?,?,?,?)', [id, 'Shop', 'Walk-around was clean. No leaks at the fittings.', now()]);
      run('INSERT INTO service_records(equipment_id,date,meter,work_done,parts_used,cost,performed_by,created_at) VALUES(?,?,?,?,?,?,?,?)', [id, '2026-09-15', e[7], 'Oil and filter change, greased the fittings', 'Oil filter, 15W-40', 185, 'Shop mechanic', now()]);
    }
    fs.writeFileSync(DB_FILE + '.seeded', now());
  }

  if (!fs.existsSync(DB_FILE + '.parts-seeded')) {
    const P = {
      truck: [['Oil Filter', 'FL-OF-100', 'Fleetline', 2, 2, 'Shelf A1', 'Shop counter', 12.5], ['Air Filter', 'FL-AF-200', 'Fleetline', 4, 1, 'Shelf A2', 'Shop counter', 34]],
      'dump truck': [['Fuel Filter', 'FL-FF-300', 'Fleetline', 1, 2, 'Shelf B1', 'Shop counter', 28], ['Brake Chamber', 'FL-BC-310', 'Fleetline', 2, 1, 'Bin B4', 'Shop counter', 89.99], ['Wiper Blade', 'FL-WB-320', 'Fleetline', 6, 2, 'Bin B5', 'Shop counter', 15]],
      loader: [['Hydraulic Filter', 'FL-HF-400', 'Fleetline', 0, 1, 'Shelf C1', 'Shop counter', 64], ['Bucket Tooth', 'FL-BT-410', 'Fleetline', 8, 4, 'Yard rack', 'Shop counter', 22]],
      excavator: [['Track Pin', 'FL-TP-500', 'Fleetline', 3, 2, 'Bin D2', 'Shop counter', 45], ['Engine Oil Filter', 'FL-OF-510', 'Fleetline', 5, 2, 'Shelf D1', 'Shop counter', 18.75]],
      generator: [['Spin-on Oil Filter', 'FL-OF-600', 'Fleetline', 1, 1, 'Shelf E1', 'Shop counter', 14], ['Fan Belt', 'FL-FB-610', 'Fleetline', 2, 1, 'Peg wall E', 'Shop counter', 26.4]],
    };
    for (const e of all('SELECT id,type FROM equipment WHERE is_example=1'))
      for (const p of (P[e.type] || [])) {
        db.run('INSERT INTO parts_v2(equipment_id,name,part_number,manufacturer,qty,reorder_level,bin,supplier,price,notes,is_example,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?)', [e.id, ...p, 'Stocked for this machine. Reorder at the low mark.', now(), now()]);
      }
    save(); fs.writeFileSync(DB_FILE + '.parts-seeded', now());
  }

  // ---- Procedures (v4): checklists, inspections, documents. Additive only. ----
  db.exec(`
  CREATE TABLE IF NOT EXISTS checklists(id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, name TEXT NOT NULL, items TEXT NOT NULL DEFAULT '[]', is_example INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS inspections(id INTEGER PRIMARY KEY AUTOINCREMENT, checklist_id INTEGER NOT NULL REFERENCES checklists(id) ON DELETE CASCADE, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, checklist_name TEXT, performed_by TEXT, date TEXT, meter REAL, results TEXT NOT NULL DEFAULT '[]', pass_count INTEGER, fail_count INTEGER, notes TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, title TEXT NOT NULL, filename TEXT, stored_name TEXT NOT NULL, mime TEXT, size INTEGER, uploaded_by TEXT, created_at TEXT, updated_at TEXT);
  `);
  const DOCS_DIR = path.join(path.dirname(DB_FILE), 'docs');
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  const MAX_DOC = 25 * 1024 * 1024;
  if (!fs.existsSync(DB_FILE + '.procedures-seeded')) {
    const items = ['Walk-around: no leaks, damage, or loose parts', 'Engine oil level OK', 'Coolant level OK', 'Hydraulic / fuel levels OK', 'Tires / tracks and wheels OK', 'Lights, horn, and backup alarm work', 'Brakes and steering work', 'Seat belt, mirrors, and fire extinguisher OK'];
    for (const e of all('SELECT id FROM equipment WHERE is_example=1'))
      db.run('INSERT INTO checklists(equipment_id,name,items,is_example,created_at,updated_at) VALUES(?,?,?,1,?,?)', [e.id, 'Daily Pre-Op Inspection', JSON.stringify(items), now(), now()]);
    save(); fs.writeFileSync(DB_FILE + '.procedures-seeded', now());
  }

  // ---- Loose shop parts (v7): not tied to any machine. Additive only. ----
  db.exec(`CREATE TABLE IF NOT EXISTS loose_parts(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, part_number TEXT, manufacturer TEXT, category TEXT, qty REAL, reorder_level REAL, bin TEXT, fits TEXT, supplier TEXT, notes TEXT, photo TEXT, is_example INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);`);
  if (!fs.existsSync(DB_FILE + '.loose-seeded')) {
    for (const p of [
      ['Grease Cartridge', 'FL-GR-14', 'Fleetline', 'Fluids', 12, 6, 'Shelf F1', 'Most machines', 'Shop counter'],
      ['V-Belt', 'FL-VB-A42', 'Fleetline', 'Belts', 1, 2, 'Peg wall B', 'Generators, compressors', 'Shop counter'],
      ['Hydraulic Hose 1/2" x 36"', 'FL-HH-0836', 'Fleetline', 'Hydraulic', 3, 1, 'Hose rack', 'Loader, excavator', 'Shop counter'],
      ['Grade 8 Bolt Kit', 'FL-BK-G8', 'Fleetline', 'Hardware', 0, 1, 'Bin H3', '', 'Shop counter'],
    ]) db.run('INSERT INTO loose_parts(name,part_number,manufacturer,category,qty,reorder_level,bin,fits,supplier,notes,is_example,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?)', [...p, 'On the shop shelf. Reorder at the low mark.', now(), now()]);
    save(); fs.writeFileSync(DB_FILE + '.loose-seeded', now());
  }

  // ---- Editable lists (v8): equipment types + shop-part categories. Additive only. ----
  db.exec(`CREATE TABLE IF NOT EXISTS lists(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, value TEXT NOT NULL, pos INTEGER DEFAULT 0, created_at TEXT);`);
  const LISTS = { type: { table: 'equipment', col: 'type', seed: ['truck', 'dump truck', 'trailer', 'loader', 'excavator', 'dozer', 'generator', 'other'] },
    category: { table: 'loose_parts', col: 'category', seed: ['Filters', 'Belts', 'Hydraulic', 'Electrical', 'Hardware', 'Fluids', 'Tires', 'Engine', 'Other'] },
    // v9: status + stock. `role` keeps a built-in meaning (status color / automatic stock label) through renames.
    status: { table: 'equipment', col: 'status', required: true, seed: ['in service', 'in shop', 'down'], roles: { 'in service': 'ok', 'in shop': 'shop', 'down': 'down' } },
    stock: { table: 'loose_parts', col: 'stock', seed: ['In stock', 'Low stock', 'Out of stock'], roles: { 'In stock': 'in', 'Low stock': 'low', 'Out of stock': 'out' } },
    // v10: To Do List
    todo_status: { table: 'todos', col: 'status', required: true, seed: ['Open', 'In progress', 'Done'], roles: { 'Open': 'open', 'In progress': 'doing', 'Done': 'done' } },
    priority: { table: 'todos', col: 'priority', required: true, seed: ['High', 'Normal', 'Low'], roles: { 'High': 'high', 'Normal': 'normal', 'Low': 'low' } },
    pri_status: { table: 'priority_items', col: 'status', required: true, seed: ['Open', 'In progress', 'Done'], roles: { 'Open': 'open', 'In progress': 'doing', 'Done': 'done' } },
    pri_category: { table: 'priority_items', col: 'category', seed: ['Safety', 'Breakdown', 'Parts needed', 'Other'] } };
  db.exec(`CREATE TABLE IF NOT EXISTS todos(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT, status TEXT, priority TEXT, equipment_id INTEGER, due_date TEXT, author TEXT, done_at TEXT, created_at TEXT, updated_at TEXT);`);
  // additive columns (ADD COLUMN only, never drops): lists.role, loose_parts.stock (blank = automatic from qty)
  const hasCol = (t, c) => all(`PRAGMA table_info(${t})`).some(r => r.name === c);
  if (!hasCol('lists', 'role')) db.exec('ALTER TABLE lists ADD COLUMN role TEXT');
  if (!hasCol('loose_parts', 'stock')) db.exec('ALTER TABLE loose_parts ADD COLUMN stock TEXT');
  const listVals = (k, shop) => hasCol('lists', 'shop_id')
    ? all('SELECT value FROM lists WHERE kind=? AND shop_id=? ORDER BY pos, id', [k, shop]).map(r => r.value)
    : all('SELECT value FROM lists WHERE kind=? ORDER BY pos, id', [k]).map(r => r.value);
  const findVal = (k, v, shop) => hasCol('lists', 'shop_id')
    ? get('SELECT * FROM lists WHERE kind=? AND shop_id=? AND value=? COLLATE NOCASE', [k, shop, v])
    : get('SELECT * FROM lists WHERE kind=? AND value=? COLLATE NOCASE', [k, v]);
  const canon = (k, v, shop) => { const raw = String(v || '').trim(); if (!raw) return raw; const row = findVal(k, raw, shop); return row ? row.value : raw; };
  const addVal = (k, v, shop) => { v = String(v || '').trim(); if (!v || findVal(k, v, shop)) return false;
    if (hasCol('lists', 'shop_id')) db.run('INSERT INTO lists(kind,value,pos,shop_id,created_at) VALUES(?,?,?,?,?)', [k, v, (get('SELECT MAX(pos) m FROM lists WHERE kind=? AND shop_id=?', [k, shop]).m ?? -1) + 1, shop, now()]);
    else db.run('INSERT INTO lists(kind,value,pos,created_at) VALUES(?,?,?,?)', [k, v, (get('SELECT MAX(pos) m FROM lists WHERE kind=?', [k]).m ?? -1) + 1, now()]);
    return true; };
  if (!fs.existsSync(DB_FILE + '.lists-seeded')) {
    for (const k of ['type', 'category']) { const L = LISTS[k];
      for (const v of L.seed) addVal(k, v);
      for (const r of all(`SELECT DISTINCT ${L.col} v FROM ${L.table} WHERE ${L.col} IS NOT NULL AND TRIM(${L.col})<>''`)) addVal(k, r.v);
    }
    save(); fs.writeFileSync(DB_FILE + '.lists-seeded', now());
  }
  if (!fs.existsSync(DB_FILE + '.lists2-seeded')) { // v9: seed status + stock once, leaves type/category untouched
    for (const k of ['status', 'stock']) { const L = LISTS[k];
      for (const v of L.seed) { addVal(k, v); db.run('UPDATE lists SET role=? WHERE kind=? AND value=? AND role IS NULL', [L.roles[v], k, v]); }
      for (const r of all(`SELECT DISTINCT ${L.col} v FROM ${L.table} WHERE ${L.col} IS NOT NULL AND TRIM(${L.col})<>''`)) addVal(k, r.v);
    }
    save(); fs.writeFileSync(DB_FILE + '.lists2-seeded', now());
  }
  if (!fs.existsSync(DB_FILE + '.lists3-seeded')) { // v10: to-do status + priority, seeded once
    for (const k of ['todo_status', 'priority']) { const L = LISTS[k];
      for (const v of L.seed) { addVal(k, v); db.run('UPDATE lists SET role=? WHERE kind=? AND value=? AND role IS NULL', [L.roles[v], k, v]); } }
    save(); fs.writeFileSync(DB_FILE + '.lists3-seeded', now());
  }

  // v12: Priority items – own table + own status/category lists, seeded once
  db.exec(`CREATE TABLE IF NOT EXISTS priority_items(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT, status TEXT, category TEXT, equipment_id INTEGER, due_date TEXT, author TEXT, done_at TEXT, created_at TEXT, updated_at TEXT);`);
  if (!fs.existsSync(DB_FILE + '.lists4-seeded')) {
    for (const k of ['pri_status', 'pri_category']) { const L = LISTS[k];
      for (const v of L.seed) { addVal(k, v); if (L.roles) db.run('UPDATE lists SET role=? WHERE kind=? AND value=? AND role IS NULL', [L.roles[v], k, v]); } }
    save(); fs.writeFileSync(DB_FILE + '.lists4-seeded', now());
  }

  // ---- People & permissions (v11). Additive tables only. ----
  const crypto = require('crypto');
  db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, pin_salt TEXT, pin_hash TEXT, role TEXT NOT NULL DEFAULT 'member', is_owner INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT, last_seen TEXT);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS support_requests(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, contact TEXT, message TEXT NOT NULL, created_at TEXT);`);
  db.exec(`CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, created_at TEXT);`);
  const SHOP_TABLES = ['users', 'equipment', 'notes', 'service_records', 'parts_v2', 'loose_parts', 'lists', 'todos', 'priority_items', 'checklists', 'inspections', 'documents', 'support_requests'];
  for (const t of SHOP_TABLES) if (!hasCol(t, 'shop_id')) db.exec(`ALTER TABLE ${t} ADD COLUMN shop_id INTEGER`);
  // Billing lives only on the shop row. uuid is a random id, never derived from a person.
  for (const [col, def] of [
    ['uuid', 'TEXT'],
    ['billing_status', "TEXT NOT NULL DEFAULT 'none'"],
    ['product_id', 'TEXT'],
    ['original_transaction_id', 'TEXT'],
    ['latest_transaction_id', 'TEXT'],
    ['expires_at', 'TEXT'],
    ['is_trial', 'INTEGER NOT NULL DEFAULT 0'],
    ['environment', 'TEXT'],
    ['billing_updated_at', 'TEXT'],
  ]) if (!hasCol('shops', col)) db.exec(`ALTER TABLE shops ADD COLUMN ${col} ${def}`);
  db.exec(`CREATE TABLE IF NOT EXISTS processed_notifications(
    notification_uuid TEXT PRIMARY KEY,
    type TEXT,
    received_at TEXT NOT NULL,
    shop_id INTEGER
  );`);
  if (!hasCol('processed_notifications', 'shop_id')) db.exec('ALTER TABLE processed_notifications ADD COLUMN shop_id INTEGER');
  if (!get('SELECT id FROM shops WHERE id=1')) {
    const code = crypto.randomBytes(9).toString('base64url');
    db.run("INSERT INTO shops(id,name,code,uuid,billing_status,created_at) VALUES(1,'Shop',?,?,'none',?)", [code, crypto.randomUUID(), now()]);
  }
  for (const s of all("SELECT id FROM shops WHERE uuid IS NULL OR TRIM(uuid)=''")) db.run('UPDATE shops SET uuid=? WHERE id=?', [crypto.randomUUID(), s.id]);
  db.run("UPDATE shops SET billing_status='none' WHERE billing_status IS NULL OR TRIM(billing_status)=''");
  db.run('UPDATE shops SET is_trial=0 WHERE is_trial IS NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS shops_uuid ON shops(uuid)');
  db.exec('CREATE INDEX IF NOT EXISTS shops_original_tx ON shops(original_transaction_id)');
  db.exec('CREATE INDEX IF NOT EXISTS processed_notifications_shop ON processed_notifications(shop_id)');
  for (const t of SHOP_TABLES) db.run(`UPDATE ${t} SET shop_id=1 WHERE shop_id IS NULL`);
  save();
  const OWNER_PIN = opts.ownerPin != null ? String(opts.ownerPin).trim() : String(process.env.FLEET_OWNER_PIN || process.env.FLEET_ACCESS_CODE || '').trim();
  const PERMS = { eq_add: 'Add equipment', eq_delete: 'Delete equipment', parts_add: 'Add parts (shop + machine)', parts_delete: 'Delete parts (shop + machine)',
    todo_add: 'Add to-dos', todo_delete: 'Delete to-dos', pri_add: 'Add priority items', pri_delete: 'Delete priority items', records_add: 'Add notes, service records, checklists, inspections & manuals',
    records_delete: 'Delete notes, service records, checklists, inspections & manuals', lists_edit: 'Edit chip lists (types, categories, status…)' };
  const MEMBER_DEFAULTS = { eq_add: false, eq_delete: false, parts_add: true, parts_delete: true, todo_add: false, todo_delete: false, pri_add: false, pri_delete: false, records_add: true, records_delete: false, lists_edit: false };
  const memberPerms = shop => { let s = {}; const key = 'member_perms:' + shop;
    try { s = JSON.parse((get('SELECT value FROM settings WHERE key=?', [key]) || (shop === 1 ? get("SELECT value FROM settings WHERE key='member_perms'") : null) || {}).value || '{}'); } catch (e) {}
    return Object.fromEntries(Object.keys(PERMS).map(k => [k, typeof s[k] === 'boolean' ? s[k] : MEMBER_DEFAULTS[k]])); };
  const permsFor = u => u.role === 'admin' ? Object.fromEntries(Object.keys(PERMS).map(k => [k, true])) : memberPerms(u.shop_id);
  const sid = req => req.user.shop_id;
  const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
  const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
  const same = (a, b) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return crypto.timingSafeEqual(x, y); };
  const pinOk = p => /^\d{4,8}$/.test(String(p || ''));
  const pub = u => ({ id: u.id, name: u.name, role: u.role, is_owner: !!u.is_owner, created_at: u.created_at });
  const shopPub = shop => {
    if (!shop) return null;
    const exempt = billing.shopExempt(shop, exemptShops());
    return { id: shop.id, name: shop.name, code: shop.code, uuid: shop.uuid || null, billing_status: shop.billing_status || 'none', is_trial: !!shop.is_trial, expires_at: shop.expires_at || null, billing_enforced: enforced(), billing_exempt: exempt, subscribe_prompt: billing.shopLocked(shop, enforced(), exemptShops()) };
  };
  const admins = shop => get("SELECT COUNT(*) c FROM users WHERE role='admin' AND shop_id=?", [shop]).c;
  const fails = new Map(); // simple brute-force guard: 8 wrong tries per IP+name per 15 min
  const tooMany = ip => { const f = fails.get(ip); return f && f.n >= 8 && Date.now() - f.t < 15 * 60e3; };
  const fail = ip => { const f = fails.get(ip); fails.set(ip, f && Date.now() - f.t < 15 * 60e3 ? { n: f.n + 1, t: f.t } : { n: 1, t: Date.now() }); };
  const newSession = u => { const tok = crypto.randomBytes(32).toString('hex'); db.run('INSERT INTO sessions(token_hash,user_id,created_at,last_seen) VALUES(?,?,?,?)', [sha(tok), u.id, now(), now()]); save(); return tok; };

  const supportEmail = () => { const e = String(process.env.FLEET_SUPPORT_EMAIL || DEFAULT_SUPPORT_EMAIL).trim(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : DEFAULT_SUPPORT_EMAIL; };
  const supportHits = new Map();
  const supportLimited = ip => { const t = Date.now(), arr = (supportHits.get(ip) || []).filter(x => t - x < 60 * 60e3); if (arr.length >= 8) { supportHits.set(ip, arr); return true; } arr.push(t); supportHits.set(ip, arr); return false; };
  const clip = (v, n) => String(v || '').trim().slice(0, n);
  const htmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const anonymizePerson = (name, shop) => { const n = String(name || '').trim(); if (!n) return;
    for (const [table, col] of [['notes', 'author'], ['service_records', 'performed_by'], ['todos', 'author'], ['priority_items', 'author'], ['inspections', 'performed_by'], ['documents', 'uploaded_by']])
      db.run(`UPDATE ${table} SET ${col}=? WHERE ${col}=? COLLATE NOCASE AND shop_id=?`, ['Removed user', n, shop]);
    db.run('DELETE FROM support_requests WHERE name=? COLLATE NOCASE AND shop_id=?', [n, shop]); };
  const seedShopLists = shop => { for (const k of Object.keys(LISTS)) { const L = LISTS[k]; for (const v of L.seed) { addVal(k, v, shop); if (L.roles) db.run('UPDATE lists SET role=? WHERE kind=? AND shop_id=? AND value=? AND role IS NULL', [L.roles[v], k, shop, v]); } } save(); };
  const sessionCookie = (req, token) => { const https = !!(req.secure || req.get('x-forwarded-proto') === 'https');
    const parts = ['ff_session=' + encodeURIComponent(token || ''), 'HttpOnly', 'Path=/', 'Max-Age=' + (token ? 60 * 60 * 24 * 30 : 0), 'SameSite=' + (https ? 'None' : 'Lax')];
    if (https) parts.push('Secure'); return parts.join('; '); };
  const tokenFrom = req => { const h = req.get('x-session'); if (h) return String(h);
    const m = (req.get('cookie') || '').match(/(?:^|;\s*)ff_session=([^;]+)/); return m ? decodeURIComponent(m[1]) : ''; };
  const DEFAULT_SUPPORT_EMAIL = 'rboettner15@gmail.com';

  const app = express();
  app.set('trust proxy', 1); // Render sits behind one proxy: real phone IP for the wrong-PIN limit
  app.use((req, res, next) => { if (req.secure || req.get('x-forwarded-proto') === 'https') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains'); next(); });
  app.use(express.json({ limit: '8mb' }));
  // Native iOS shell (Capacitor) calls this API from another origin. The website stays same-origin and is unchanged.
  const CAP_ORIGINS = new Set(['capacitor://localhost', 'ionic://localhost', 'http://localhost', 'https://localhost']);
  app.use((req, res, next) => {
    const o = req.get('origin') || '';
    const extra = String(process.env.FLEET_CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (o && (CAP_ORIGINS.has(o) || extra.includes(o))) {
      res.set('Access-Control-Allow-Origin', o);
      res.set('Access-Control-Allow-Headers', 'Content-Type, x-session');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.set('Access-Control-Max-Age', '86400');
      res.set('Vary', 'Origin');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    next();
  });
  // Privacy policy (public, no sign-in). Contact email comes from PRIVACY_CONTACT_EMAIL.
  const PRIVACY_CONTACT = String(process.env.PRIVACY_CONTACT_EMAIL || 'rboettner15@gmail.com').trim();
  const privacyHtml = () => fs.readFileSync(path.join(__dirname, 'legal', 'privacy.html'), 'utf8').split('{{CONTACT_EMAIL}}').join(PRIVACY_CONTACT.replace(/[&<>"']/g, ''));
  app.get(['/privacy', '/privacy.html', '/privacy-policy'], (req, res) => { res.set('Cache-Control', 'no-cache'); res.type('html').send(privacyHtml()); });
  app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, p) => { if (p.endsWith('sw.js')) res.set('Cache-Control', 'no-cache'); } }));
  const appleProduct = () => billing.productId(opts.productId);
  const enforced = () => billing.billingEnforced(opts.billingEnforced);
  // Shop 1 is always exempt inside shopExempt. This list is ids or codes. Unset stays empty.
  const exemptShops = () => opts.billingExempt != null ? opts.billingExempt : process.env.BILLING_EXEMPT_SHOPS;
  const appleRoots = opts.roots || billing.loadAppleRoots();
  const appAppleId = opts.appAppleId != null ? opts.appAppleId : process.env.APPLE_APP_ID;
  const verifiers = billing.createVerifiers({ roots: appleRoots, bundleId: billing.BUNDLE_ID, appAppleId, enableOnlineChecks: opts.enableOnlineChecks != null ? opts.enableOnlineChecks : /^(1|true|yes)$/i.test(String(process.env.APPLE_ONLINE_CHECKS || '')) });
  if (!appAppleId && listen) console.log('Billing: APPLE_APP_ID is unset, so Production notifications wait until it is set. Sandbox verification still runs.');
  const pruneNotifications = () => {
    db.run('DELETE FROM processed_notifications WHERE received_at < ?', [billing.retentionCutoff()]);
    save();
  };
  pruneNotifications();
  const pruneTimer = setInterval(pruneNotifications, opts.pruneMs || 24 * 60 * 60 * 1000);
  if (pruneTimer.unref) pruneTimer.unref();
  const clearShopBilling = shopId => {
    db.run("UPDATE shops SET billing_status='none', product_id=NULL, original_transaction_id=NULL, latest_transaction_id=NULL, expires_at=NULL, is_trial=0, environment=NULL, billing_updated_at=NULL WHERE id=?", [shopId]);
    db.run('DELETE FROM processed_notifications WHERE shop_id=?', [shopId]);
    save();
  };
  const applyBilling = (shopId, info, tx) => {
    db.run('UPDATE shops SET billing_status=?, product_id=?, original_transaction_id=?, latest_transaction_id=?, expires_at=?, is_trial=?, environment=?, billing_updated_at=? WHERE id=?', [
      info.billing_status,
      tx && tx.productId ? String(tx.productId) : null,
      tx && tx.originalTransactionId ? String(tx.originalTransactionId) : null,
      tx && tx.transactionId ? String(tx.transactionId) : null,
      info.expires_at || null,
      info.is_trial ? 1 : 0,
      tx && tx.environment ? String(tx.environment) : null,
      now(),
      shopId,
    ]);
  };
  app.get('/api/config', (req, res) => res.json({ support_email: supportEmail() || null, product_id: appleProduct(), billing_enforced: enforced() }));
  app.post('/api/support', (req, res) => {
    if (supportLimited(req.ip || 'ip')) return res.status(429).json({ error: 'Too many messages. Wait an hour and try again.' });
    const message = clip(req.body && req.body.message, 2000);
    if (message.length < 2) return res.status(400).json({ error: 'Enter a message' });
    const name = clip(req.body && req.body.name, 80) || null, contact = clip(req.body && req.body.contact, 120) || null;
    const tok = tokenFrom(req), sess = tok && get('SELECT user_id FROM sessions WHERE token_hash=?', [sha(tok)]);
    const who = sess && get('SELECT shop_id FROM users WHERE id=?', [sess.user_id]);
    let shopId = who ? who.shop_id : null;
    if (!who) {
      const code = String((req.body && req.body.shop) || '').replace(/\s+/g, '');
      if (code) {
        const shop = get('SELECT id FROM shops WHERE code=? COLLATE NOCASE', [code]);
        if (!shop) return res.status(400).json({ error: 'That shop code is not right' });
        shopId = shop.id;
      }
    }
    const id = run('INSERT INTO support_requests(name,contact,message,shop_id,created_at) VALUES(?,?,?,?,?)', [name, contact, message, shopId, now()]);
    res.status(201).json({ id });
  });
  app.get('/support', (req, res) => {
    const email = supportEmail();
    const mail = `<p>Developer: <a href="mailto:${htmlEsc(email)}">${htmlEsc(email)}</a></p><a class="btn primary block" href="mailto:${htmlEsc(email)}">Email ${htmlEsc(email)}</a>`;
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Fleet Files Support</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/ds.css"></head><body><main class="login" style="text-align:left;padding-top:48px"><h1>Support</h1><p>Questions about the app, a sign-in, or a machine record. Email the developer, or send a message. This message goes to the Fleet Files developer. Add a shop code to send it to that shop’s admins instead.</p><p>Subscriptions are purchased in the Fleet Files iPhone app.</p>${mail}<form id="f"><label for="name">Your name</label><input id="name" maxlength="80" autocomplete="name"><label for="contact">Email or phone</label><input id="contact" maxlength="120" autocomplete="email"><label for="shop">Shop code (optional)</label><input id="shop" maxlength="40" autocapitalize="off" autocomplete="off"><label for="message">Message</label><textarea id="message" maxlength="2000" required></textarea><button class="btn primary block" type="submit" style="margin-top:12px">Send</button><p class="err" id="e"></p><p class="mini" id="ok" hidden></p></form><p style="margin-top:18px"><a href="/">Back to Fleet Files</a></p></main><script>document.getElementById('f').onsubmit=async function(ev){ev.preventDefault();const e=document.getElementById('e'),ok=document.getElementById('ok');e.textContent='';const message=document.getElementById('message').value.trim();if(message.length<2){e.textContent='Enter a message';return;}const shop=document.getElementById('shop').value;const r=await fetch('/api/support',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.getElementById('name').value,contact:document.getElementById('contact').value,message,shop})}).catch(()=>null);const j=r?await r.json().catch(()=>({})):{};if(!r||!r.ok){e.textContent=(j&&j.error)||'Could not send. Check your connection.';return;}document.getElementById('f').querySelector('button').disabled=true;ok.textContent=shop.trim()?'Sent. That shop’s admins can read it in Fleet Files → Account → Support.':'Sent. This message goes to the Fleet Files developer.';ok.hidden=false;};</script></body></html>`);
  });

  const issueSession = (req, res, u) => { const token = newSession(u); const shop = get('SELECT * FROM shops WHERE id=?', [u.shop_id]);
    res.set('Set-Cookie', sessionCookie(req, token)); res.json({ token, user: pub(u), perms: permsFor(u), shop: shopPub(shop) }); };
  const loginShop = (req, res) => {
    const name = String(req.body.name || '').trim(), pin = String(req.body.pin || '').trim(), shopCode = String(req.body.shop || '').replace(/\s+/g, '');
    const ip = req.ip + '|' + shopCode.toLowerCase() + '|' + name.toLowerCase();
    if (tooMany(ip)) return res.status(429).json({ error: 'Too many wrong tries. Wait 15 minutes.' });
    if (!name || !pin) return res.status(400).json({ error: 'Enter your name and PIN' });
    let shop;
    if (shopCode) {
      shop = get('SELECT * FROM shops WHERE code=? COLLATE NOCASE', [shopCode]);
      if (!shop) { fail(ip); return res.status(401).json({ error: 'That shop code is not right' }); }
    } else {
      shop = get('SELECT * FROM shops WHERE id=1');
      if (!shop) { fail(ip); return res.status(401).json({ error: 'Name or PIN is not right' }); }
    }
    let u = null;
    if (shop.id === 1 && OWNER_PIN && same(pin, OWNER_PIN)) { u = get('SELECT * FROM users WHERE is_owner=1 AND shop_id=1');
      if (!u) { const id = run("INSERT INTO users(name,role,is_owner,shop_id,created_at,updated_at) VALUES(?,'admin',1,1,?,?)", [name, now(), now()]); u = get('SELECT * FROM users WHERE id=?', [id]); } }
    else { const c = get('SELECT * FROM users WHERE name=? COLLATE NOCASE AND shop_id=? AND is_owner=0', [name, shop.id]) || get('SELECT * FROM users WHERE name=? COLLATE NOCASE AND shop_id=? AND is_owner=1 AND pin_hash IS NOT NULL', [name, shop.id]);
      if (c && c.pin_hash && same(hashPin(pin, c.pin_salt), c.pin_hash)) u = c; }
    if (!u) { fail(ip); return res.status(401).json({ error: 'Name or PIN is not right' }); }
    fails.delete(ip); issueSession(req, res, u);
  };
  app.post('/api/login', loginShop);
  // New shops get a short code without look-alike characters. Existing codes stay as they are.
  const SHOP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const newShopCode = () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const bytes = crypto.randomBytes(8);
      let raw = '';
      for (let i = 0; i < 8; i++) raw += SHOP_CODE_ALPHABET[bytes[i] % SHOP_CODE_ALPHABET.length];
      const code = raw.slice(0, 4) + '-' + raw.slice(4);
      if (!get('SELECT id FROM shops WHERE code=? COLLATE NOCASE', [code])) return code;
    }
    return null;
  };
  app.post('/api/shops', (req, res) => {
    const shopName = clip(req.body && req.body.shopName, 80), name = clip(req.body && req.body.name, 80), pin = String((req.body && req.body.pin) || '').trim();
    const ip = req.ip + '|new|' + name.toLowerCase();
    if (supportLimited(ip)) return res.status(429).json({ error: 'Too many tries. Wait an hour.' });
    if (!shopName) return res.status(400).json({ error: 'Enter a shop name' });
    if (!name) return res.status(400).json({ error: 'Enter your name' });
    if (!pinOk(pin)) return res.status(400).json({ error: 'PIN must be 4–8 digits' });
    const code = newShopCode();
    if (!code) return res.status(500).json({ error: 'Could not create a shop code' });
    const shopId = run('INSERT INTO shops(name,code,uuid,billing_status,created_at) VALUES(?,?,?,?,?)', [shopName, code, crypto.randomUUID(), 'none', now()]);
    seedShopLists(shopId);
    const salt = crypto.randomBytes(16).toString('hex');
    const id = run('INSERT INTO users(name,pin_salt,pin_hash,role,is_owner,shop_id,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?)', [name, salt, hashPin(pin, salt), 'admin', shopId, now(), now()]);
    issueSession(req, res, get('SELECT * FROM users WHERE id=?', [id]));
  });
  const billingOpen = p => p === '/me' || p === '/logout' || p === '/me/delete' || p === '/billing/transaction' || p === '/shop';
  const auth = (req, res, next) => { const t = tokenFrom(req);
    const s = t && get('SELECT * FROM sessions WHERE token_hash=?', [sha(t)]); const u = s && get('SELECT * FROM users WHERE id=?', [s.user_id]);
    if (!u || !u.shop_id) return res.status(401).json({ error: 'Please sign in' });
    const shop = get('SELECT * FROM shops WHERE id=?', [u.shop_id]);
    if (!shop) return res.status(401).json({ error: 'Please sign in' });
    req.user = u; req.shop = shop; req.perms = permsFor(u); req.tokenHash = s.token_hash;
    if (billing.shopLocked(shop, enforced(), exemptShops()) && !billingOpen(req.path)) return res.status(402).json({ error: 'This shop’s subscription is not active', billing_status: shop.billing_status || 'none', billing_enforced: true, subscribe_prompt: true });
    next(); };
  const need = p => (req, res, next) => req.perms[p] ? next() : res.status(403).json({ error: 'You don’t have permission to do that. Ask an admin.' });
  const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only' });
  const api = express.Router(); api.use(auth);

  api.get('/check', (req, res) => res.json({ ok: true }));
  api.get('/me', (req, res) => res.json({ user: pub(req.user), perms: req.perms, labels: PERMS, shop: shopPub(get('SELECT * FROM shops WHERE id=?', [sid(req)])) }));
  api.post('/logout', (req, res) => { db.run('DELETE FROM sessions WHERE token_hash=?', [req.tokenHash]); save(); res.set('Set-Cookie', sessionCookie(req, '')); res.json({ ok: true }); });
  api.post('/billing/transaction', async (req, res) => {
    const signed = req.body && req.body.signedTransaction;
    if (typeof signed !== 'string' || signed.split('.').length !== 3) return res.status(400).json({ error: 'Verification failed' });
    let tx;
    try { tx = await billing.verifyWith(verifiers, 'verifyAndDecodeTransaction', signed); }
    catch (e) { return res.status(400).json({ error: 'Verification failed' }); }
    if (tx.productId !== appleProduct()) return res.status(400).json({ error: 'That product is not this shop’s subscription' });
    if (!billing.uuidsEqual(tx.appAccountToken, req.shop.uuid)) return res.status(403).json({ error: 'This purchase is for a different shop' });
    const info = billing.billingFromTransaction(tx);
    applyBilling(req.shop.id, info, tx);
    save();
    const shop = get('SELECT * FROM shops WHERE id=?', [req.shop.id]);
    res.json({ ok: true, billing_status: info.billing_status, is_trial: !!info.is_trial, expires_at: info.expires_at, shop: shopPub(shop) });
  });
  const deleteShop = shopId => {
    if (Number(shopId) === 1) return { error: 'The original shop can’t be deleted', status: 400 };
    const docs = all('SELECT stored_name FROM documents WHERE shop_id=?', [shopId]);
    for (const d of docs) { try { fs.rmSync(path.join(DOCS_DIR, path.basename(d.stored_name || '')), { force: true }); } catch (e) {} }
    db.run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE shop_id=?)', [shopId]);
    db.run('DELETE FROM processed_notifications WHERE shop_id=?', [shopId]);
    db.run('DELETE FROM equipment WHERE shop_id=?', [shopId]);
    for (const t of ['loose_parts', 'lists', 'todos', 'priority_items', 'support_requests', 'users']) db.run(`DELETE FROM ${t} WHERE shop_id=?`, [shopId]);
    db.run('DELETE FROM settings WHERE key=?', ['member_perms:' + shopId]);
    db.run('DELETE FROM shops WHERE id=?', [shopId]);
    save();
    return { ok: true };
  };
  api.delete('/shop', (req, res) => {
    if (!req.user.is_owner) return res.status(403).json({ error: 'Only the shop owner can delete the shop' });
    const pin = String((req.body && req.body.pin) || '').trim();
    const u = req.user;
    const ownerEnv = u.is_owner && u.shop_id === 1 && OWNER_PIN && same(pin, OWNER_PIN);
    const hashed = !!(u.pin_hash && u.pin_salt && same(hashPin(pin, u.pin_salt), u.pin_hash));
    if (!pin || !(ownerEnv || hashed)) return res.status(401).json({ error: 'PIN is not right' });
    const result = deleteShop(u.shop_id);
    if (result.error) return res.status(result.status).json({ error: result.error });
    res.set('Set-Cookie', sessionCookie(req, ''));
    res.json({ ok: true });
  });
  // Guideline 5.1.1(v): the signed-in person can delete their own account. Shop equipment stays. Their name is removed from records they wrote.
  api.post('/me/delete', (req, res) => {
    const pin = String((req.body && req.body.pin) || '').trim();
    const u = req.user;
    const ownerEnv = u.is_owner && u.shop_id === 1 && OWNER_PIN && same(pin, OWNER_PIN);
    const hashed = !!(u.pin_hash && u.pin_salt && same(hashPin(pin, u.pin_salt), u.pin_hash));
    if (!pin || !(ownerEnv || hashed)) return res.status(401).json({ error: 'PIN is not right' });
    if (u.role === 'admin' && Number(u.shop_id) !== 1 && admins(u.shop_id) <= 1) {
      const msg = u.is_owner
        ? 'You’re the only admin. Make someone else an admin first, or delete the shop in Account → Privacy & Data.'
        : 'You’re the only admin. Make someone else an admin before deleting your account.';
      return res.status(409).json({ error: msg });
    }
    // The shop stays, including its equipment. The owner's account delete clears that shop's billing.
    // A coworker's account delete does not. Removing a person in People does not either.
    if (u.is_owner) clearShopBilling(u.shop_id);
    anonymizePerson(u.name, u.shop_id);
    db.run('DELETE FROM sessions WHERE user_id=?', [u.id]);
    db.run('DELETE FROM users WHERE id=?', [u.id]);
    save();
    res.set('Set-Cookie', sessionCookie(req, ''));
    res.json({ ok: true });
  });
  api.get('/support', adminOnly, (req, res) => res.json({ requests: all(sid(req) === 1
    ? 'SELECT * FROM support_requests WHERE shop_id=1 OR shop_id IS NULL ORDER BY id DESC LIMIT 100'
    : 'SELECT * FROM support_requests WHERE shop_id=? ORDER BY id DESC LIMIT 100', sid(req) === 1 ? [] : [sid(req)]) }));
  api.delete('/support/:id', adminOnly, (req, res) => { db.run('DELETE FROM support_requests WHERE id=? AND (shop_id=? OR (shop_id IS NULL AND ?=1))', [+req.params.id, sid(req), sid(req)]); save(); res.json({ ok: true }); });
  // People (admins only)
  api.get('/people', adminOnly, (req, res) => res.json({ people: all('SELECT * FROM users WHERE shop_id=? ORDER BY is_owner DESC, name COLLATE NOCASE', [sid(req)]).map(pub), member_perms: memberPerms(sid(req)), labels: PERMS }));
  api.post('/people', adminOnly, (req, res) => { const name = String(req.body.name || '').trim(), pin = String(req.body.pin || '').trim(), role = req.body.role === 'admin' ? 'admin' : 'member';
    if (!name) return res.status(400).json({ error: 'Enter a name' }); if (!pinOk(pin)) return res.status(400).json({ error: 'PIN must be 4–8 digits' });
    if (get('SELECT id FROM users WHERE name=? COLLATE NOCASE AND shop_id=?', [name, sid(req)])) return res.status(400).json({ error: 'Someone already has that name' });
    const salt = crypto.randomBytes(16).toString('hex');
    res.status(201).json({ id: run('INSERT INTO users(name,pin_salt,pin_hash,role,shop_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', [name, salt, hashPin(pin, salt), role, sid(req), now(), now()]) }); });
  api.put('/people/:id', adminOnly, (req, res) => { const u = get('SELECT * FROM users WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); if (!u) return res.status(404).json({ error: 'Not found' });
    const b = req.body;
    if (b.role && b.role !== u.role) { if (u.is_owner) return res.status(400).json({ error: 'The owner is always an admin' });
      if (u.role === 'admin' && admins(sid(req)) <= 1) return res.status(400).json({ error: 'You need at least one admin' });
      run('UPDATE users SET role=?,updated_at=? WHERE id=? AND shop_id=?', [b.role === 'admin' ? 'admin' : 'member', now(), u.id, sid(req)]); }
    if (b.pin !== undefined) { if (u.is_owner && u.shop_id === 1 && !u.pin_hash) return res.status(400).json({ error: 'The owner PIN is set on the server (FLEET_OWNER_PIN)' });
      if (!pinOk(b.pin)) return res.status(400).json({ error: 'PIN must be 4–8 digits' });
      const salt = crypto.randomBytes(16).toString('hex'); db.run('DELETE FROM sessions WHERE user_id=?', [u.id]); run('UPDATE users SET pin_salt=?,pin_hash=?,updated_at=? WHERE id=? AND shop_id=?', [salt, hashPin(b.pin, salt), now(), u.id, sid(req)]); }
    if (b.name && String(b.name).trim() !== u.name) { const n = String(b.name).trim(); if (get('SELECT id FROM users WHERE name=? COLLATE NOCASE AND id<>? AND shop_id=?', [n, u.id, sid(req)])) return res.status(400).json({ error: 'Someone already has that name' });
      run('UPDATE users SET name=?,updated_at=? WHERE id=? AND shop_id=?', [n, now(), u.id, sid(req)]); }
    res.json({ ok: true }); });
  api.delete('/people/:id', adminOnly, (req, res) => { const u = get('SELECT * FROM users WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); if (!u) return res.status(404).json({ error: 'Not found' });
    if (u.is_owner) return res.status(400).json({ error: 'The owner can’t be removed' });
    if (u.role === 'admin' && admins(sid(req)) <= 1) return res.status(400).json({ error: 'You need at least one admin' });
    // Removes this person only. The shop and its billing stay.
    db.run('DELETE FROM sessions WHERE user_id=?', [u.id]); run('DELETE FROM users WHERE id=? AND shop_id=?', [u.id, sid(req)]); res.json({ ok: true }); });
  api.put('/permissions', adminOnly, (req, res) => { const cur = memberPerms(sid(req)); for (const k of Object.keys(PERMS)) if (typeof req.body[k] === 'boolean') cur[k] = req.body[k];
    const key = 'member_perms:' + sid(req);
    db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, JSON.stringify(cur)]); save(); res.json({ member_perms: cur }); });
  const LIST = `SELECT e.id,e.name,e.unit,e.type,e.make,e.model,e.year,e.vin,e.meter,e.meter_unit,e.status,e.location,e.is_example,e.updated_at,
    (e.photo IS NOT NULL AND e.photo<>'') has_photo, (SELECT MAX(date) FROM service_records s WHERE s.equipment_id=e.id) last_service,
    (SELECT COUNT(*) FROM notes n WHERE n.equipment_id=e.id) note_count, (SELECT COUNT(*) FROM parts_v2 p WHERE p.equipment_id=e.id AND p.qty IS NOT NULL AND p.reorder_level IS NOT NULL AND p.qty<=p.reorder_level) low_parts FROM equipment e`;
  const eqIn = (req, id) => get('SELECT id FROM equipment WHERE id=? AND shop_id=?', [+id, sid(req)]);
  api.get('/equipment', (req, res) => res.json(all(LIST + ' WHERE e.shop_id=? ORDER BY e.is_example, e.name COLLATE NOCASE', [sid(req)])));
  api.get('/equipment/:id', (req, res) => {
    const e = get('SELECT e.*, (SELECT MAX(date) FROM service_records s WHERE s.equipment_id=e.id AND s.shop_id=e.shop_id) last_service FROM equipment e WHERE e.id=? AND e.shop_id=?', [+req.params.id, sid(req)]);
    e ? res.json(e) : res.status(404).json({ error: 'Not found' });
  });
  const F = ['name', 'unit', 'type', 'make', 'model', 'year', 'vin', 'meter', 'meter_unit', 'status', 'location', 'photo'];
  const vals = b => F.map(f => b[f] === '' || b[f] === undefined ? null : b[f]);
  api.get('/equipment/:id/photo', (req, res) => {
    const r = get('SELECT photo FROM equipment WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    const m = r && r.photo && /^data:(image\/[a-z+]+);base64,(.*)$/.exec(r.photo);
    if (!m) return res.status(404).end();
    res.set('Content-Type', m[1]).set('Cache-Control', 'private, max-age=60').send(Buffer.from(m[2], 'base64'));
  });
  api.post('/equipment', need('eq_add'), (req, res) => {
    if (!req.body.name) return res.status(400).json({ error: 'Name is required' });
    req.body.type = canon('type', req.body.type, sid(req)); req.body.status = canon('status', req.body.status, sid(req));
    addVal('type', req.body.type, sid(req)); addVal('status', req.body.status, sid(req));
    const id = run(`INSERT INTO equipment(${F},shop_id,created_at,updated_at) VALUES(${F.map(() => '?')},?,?,?)`, [...vals(req.body), sid(req), now(), now()]);
    res.status(201).json({ id });
  });
  api.put('/equipment/:id', (req, res) => {
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    if (!req.body.name) return res.status(400).json({ error: 'Name is required' });
    req.body.type = canon('type', req.body.type, sid(req)); req.body.status = canon('status', req.body.status, sid(req));
    addVal('type', req.body.type, sid(req)); addVal('status', req.body.status, sid(req));
    run(`UPDATE equipment SET ${F.map(f => f + '=?')},updated_at=? WHERE id=? AND shop_id=?`, [...vals(req.body), now(), +req.params.id, sid(req)]);
    res.json({ ok: true });
  });
  api.delete('/equipment/:id', need('eq_delete'), (req, res) => {
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    const docs = all('SELECT stored_name FROM documents WHERE equipment_id=? AND shop_id=?', [+req.params.id, sid(req)]);
    run('DELETE FROM equipment WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    run('UPDATE todos SET equipment_id=NULL WHERE equipment_id=? AND shop_id=?', [+req.params.id, sid(req)]); run('UPDATE priority_items SET equipment_id=NULL WHERE equipment_id=? AND shop_id=?', [+req.params.id, sid(req)]);
    for (const d of docs) fs.rm(path.join(path.dirname(DB_FILE), 'docs', path.basename(d.stored_name)), { force: true }, () => {});
    res.json({ ok: true });
  });

  api.get('/equipment/:id/notes', (req, res) => { if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' }); res.json(all('SELECT * FROM notes WHERE equipment_id=? AND shop_id=? ORDER BY created_at DESC, id DESC', [+req.params.id, sid(req)])); });
  api.post('/equipment/:id/notes', need('records_add'), (req, res) => {
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    const author = req.user.name, { body } = req.body;
    if (!author || !body) return res.status(400).json({ error: 'Name and note text required' });
    res.status(201).json({ id: run('INSERT INTO notes(equipment_id,author,body,shop_id,created_at) VALUES(?,?,?,?,?)', [+req.params.id, author, body, sid(req), now()]) });
  });
  api.put('/notes/:id', need('records_add'), (req, res) => {
    const n = get('SELECT * FROM notes WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    if (!n) return res.status(404).json({ error: 'Not found' });
    const body = String((req.body && req.body.body) || '').trim();
    if (!body) return res.status(400).json({ error: 'Name and note text required' });
    run('UPDATE notes SET body=? WHERE id=? AND shop_id=?', [body, n.id, sid(req)]);
    res.json({ ok: true });
  });
  api.delete('/notes/:id', need('records_delete'), (req, res) => { run('DELETE FROM notes WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });

  api.get('/equipment/:id/service', (req, res) => { if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' }); res.json(all('SELECT * FROM service_records WHERE equipment_id=? AND shop_id=? ORDER BY date DESC, id DESC', [+req.params.id, sid(req)])); });
  api.post('/equipment/:id/service', need('records_add'), (req, res) => {
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = req.body;
    if (!b.date || !b.work_done) return res.status(400).json({ error: 'Date and work done required' });
    res.status(201).json({ id: run('INSERT INTO service_records(equipment_id,date,meter,work_done,parts_used,cost,performed_by,shop_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      [+req.params.id, b.date, b.meter || null, b.work_done, b.parts_used || null, b.cost || null, b.performed_by || null, sid(req), now()]) });
  });
  api.put('/service/:id', need('records_add'), (req, res) => {
    const s = get('SELECT * FROM service_records WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    if (!s) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {};
    if (!b.date || !b.work_done) return res.status(400).json({ error: 'Date and work done required' });
    run('UPDATE service_records SET date=?,meter=?,work_done=?,parts_used=?,cost=?,performed_by=? WHERE id=? AND shop_id=?',
      [b.date, b.meter || null, b.work_done, b.parts_used || null, b.cost || null, b.performed_by || null, s.id, sid(req)]);
    res.json({ ok: true });
  });
  api.delete('/service/:id', need('records_delete'), (req, res) => { run('DELETE FROM service_records WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });

  const PF = ['name', 'part_number', 'manufacturer', 'qty', 'reorder_level', 'bin', 'supplier', 'price', 'url', 'notes', 'photo'];
  const pvals = b => PF.map(f => b[f] === '' || b[f] === undefined ? null : b[f]);
  const okUrl = u => !u || /^https?:\/\//i.test(u);
  api.get('/equipment/:id/parts', (req, res) => { if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' }); res.json(all(`SELECT id,equipment_id,${PF.filter(f => f !== 'photo')},is_example,updated_at,(photo IS NOT NULL AND photo<>'') has_photo FROM parts_v2 WHERE equipment_id=? AND shop_id=? ORDER BY name COLLATE NOCASE`, [+req.params.id, sid(req)])); });
  api.get('/parts', (req, res) => res.json(all(`SELECT p.id,p.equipment_id,${PF.filter(f => f !== 'photo').map(f => 'p.' + f)},p.is_example,e.name equipment_name,e.unit equipment_unit
    FROM parts_v2 p JOIN equipment e ON e.id=p.equipment_id WHERE p.shop_id=? ORDER BY p.name COLLATE NOCASE`, [sid(req)])));
  api.get('/parts/:id', (req, res) => { const p = get('SELECT * FROM parts_v2 WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); p ? res.json(p) : res.status(404).json({ error: 'Not found' }); });
  api.get('/parts/:id/photo', (req, res) => {
    const r = get('SELECT photo FROM parts_v2 WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    const m = r && r.photo && /^data:(image\/[a-z+]+);base64,(.*)$/.exec(r.photo);
    if (!m) return res.status(404).end();
    res.set('Content-Type', m[1]).set('Cache-Control', 'private, max-age=60').send(Buffer.from(m[2], 'base64'));
  });
  api.post('/equipment/:id/parts', need('parts_add'), (req, res) => {
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    if (!req.body.name) return res.status(400).json({ error: 'Part name is required' });
    if (!okUrl(req.body.url)) return res.status(400).json({ error: 'Link must start with http:// or https://' });
    res.status(201).json({ id: run(`INSERT INTO parts_v2(equipment_id,${PF},shop_id,created_at,updated_at) VALUES(?,${PF.map(() => '?')},?,?,?)`, [+req.params.id, ...pvals(req.body), sid(req), now(), now()]) });
  });
  api.put('/parts/:id', (req, res) => {
    if (!get('SELECT id FROM parts_v2 WHERE id=? AND shop_id=?', [+req.params.id, sid(req)])) return res.status(404).json({ error: 'Not found' });
    if (!req.body.name) return res.status(400).json({ error: 'Part name is required' });
    if (!okUrl(req.body.url)) return res.status(400).json({ error: 'Link must start with http:// or https://' });
    run(`UPDATE parts_v2 SET ${PF.map(f => f + '=?')},updated_at=? WHERE id=? AND shop_id=?`, [...pvals(req.body), now(), +req.params.id, sid(req)]);
    res.json({ ok: true });
  });
  api.delete('/parts/:id', need('parts_delete'), (req, res) => { run('DELETE FROM parts_v2 WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });
  // ---- Editable lists ----
  const kindOk = (req, res, next) => LISTS[req.params.kind] ? next() : res.status(404).json({ error: 'Unknown list' });
  api.get('/lists', (req, res) => { const roles = {}, shop = sid(req);
    for (const r of all('SELECT kind,value,role FROM lists WHERE role IS NOT NULL AND shop_id=?', [shop])) (roles[r.kind] = roles[r.kind] || {})[r.value] = r.role;
    res.json({ type: listVals('type', shop), category: listVals('category', shop), status: listVals('status', shop), stock: listVals('stock', shop), todo_status: listVals('todo_status', shop), priority: listVals('priority', shop), pri_status: listVals('pri_status', shop), pri_category: listVals('pri_category', shop), roles }); });
  api.get('/lists/:kind/usage', kindOk, (req, res) => { const L = LISTS[req.params.kind];
    res.json({ count: get(`SELECT COUNT(*) c FROM ${L.table} WHERE ${L.col}=? COLLATE NOCASE AND shop_id=?`, [String(req.query.value || ''), sid(req)]).c }); });
  api.post('/lists/:kind', kindOk, need('lists_edit'), (req, res) => { const v = String(req.body.value || '').trim(); if (!v) return res.status(400).json({ error: 'Enter a name' });
    if (!addVal(req.params.kind, v, sid(req))) return res.status(400).json({ error: `“${v}” is already in the list` }); save(); res.status(201).json({ ok: true }); });
  api.put('/lists/:kind', kindOk, need('lists_edit'), (req, res) => {
    const k = req.params.kind, L = LISTS[k], from = String(req.body.from || ''), to = String(req.body.to || '').trim(), shop = sid(req);
    const row = findVal(k, from, shop); if (!row) return res.status(404).json({ error: 'Not found' }); if (!to) return res.status(400).json({ error: 'Enter a name' });
    const other = findVal(k, to, shop);
    if (other && other.id !== row.id) db.run('DELETE FROM lists WHERE id=? AND shop_id=?', [row.id, shop]); else db.run('UPDATE lists SET value=? WHERE id=? AND shop_id=?', [to, row.id, shop]);
    db.run(`UPDATE ${L.table} SET ${L.col}=?, updated_at=? WHERE ${L.col}=? COLLATE NOCASE AND shop_id=?`, [other ? other.value : to, now(), from, shop]);
    save(); res.json({ ok: true, merged: !!(other && other.id !== row.id) }); });
  api.put('/lists/:kind/order', kindOk, need('lists_edit'), (req, res) => { const shop = sid(req); (Array.isArray(req.body.values) ? req.body.values : []).forEach((v, i) => db.run('UPDATE lists SET pos=? WHERE kind=? AND value=? AND shop_id=?', [i, req.params.kind, v, shop])); save(); res.json({ ok: true }); });
  api.delete('/lists/:kind', kindOk, need('lists_edit'), (req, res) => {
    const k = req.params.kind, L = LISTS[k], v = String(req.query.value || ''), shop = sid(req);
    if (!findVal(k, v, shop)) return res.status(404).json({ error: 'Not found' });
    let rep = String(req.query.replace || '').trim() || null;
    if (L.required) { const rest = listVals(k, shop).filter(x => x.toLowerCase() !== v.toLowerCase());
      if (!rest.length) return res.status(400).json({ error: 'Keep at least one ' + (k === 'priority' ? 'priority' : k === 'pri_category' ? 'category' : 'status') }); if (!rep) rep = rest[0]; }
    if (rep && rep.toLowerCase() === v.toLowerCase()) return res.status(400).json({ error: 'Pick a different replacement' });
    db.run('DELETE FROM lists WHERE kind=? AND value=? COLLATE NOCASE AND shop_id=?', [k, v, shop]);
    db.run(`UPDATE ${L.table} SET ${L.col}=?, updated_at=? WHERE ${L.col}=? COLLATE NOCASE AND shop_id=?`, [rep, now(), v, shop]);
    if (rep) addVal(k, rep, shop); save(); res.json({ ok: true }); });

  // ---- To Do List (v10) ----
  const roleOf = (k, r, shop) => (get('SELECT value FROM lists WHERE kind=? AND role=? AND shop_id=?', [k, r, shop]) || {}).value;
  const TQ = `SELECT t.*, e.name equipment_name, e.unit equipment_unit FROM todos t LEFT JOIN equipment e ON e.id=t.equipment_id AND e.shop_id=t.shop_id`;
  const tvals = (b, shop) => { const s = String(b.status || '').trim() || roleOf('todo_status', 'open', shop) || listVals('todo_status', shop)[0] || 'Open';
    const p = String(b.priority || '').trim() || roleOf('priority', 'normal', shop) || listVals('priority', shop)[0] || 'Normal';
    addVal('todo_status', s, shop); addVal('priority', p, shop);
    const eq = b.equipment_id ? get('SELECT id FROM equipment WHERE id=? AND shop_id=?', [+b.equipment_id, shop]) : null;
    return { title: String(b.title || '').trim(), notes: b.notes || null, status: s, priority: p, equipment_id: eq ? eq.id : null, due_date: b.due_date || null }; };
  const doneAt = (s, prev, shop) => (roleOf('todo_status', 'done', shop) || '').toLowerCase() === s.toLowerCase() ? (prev || now()) : null;
  api.get('/todos', (req, res) => res.json(all(TQ + ' WHERE t.shop_id=? ORDER BY t.created_at DESC', [sid(req)])));
  api.get('/todos/:id', (req, res) => { const t = get(TQ + ' WHERE t.id=? AND t.shop_id=?', [+req.params.id, sid(req)]); t ? res.json(t) : res.status(404).json({ error: 'Not found' }); });
  api.post('/todos', need('todo_add'), (req, res) => { const v = tvals(req.body, sid(req)); if (!v.title) return res.status(400).json({ error: 'Title is required' });
    res.status(201).json({ id: run('INSERT INTO todos(title,notes,status,priority,equipment_id,due_date,author,done_at,shop_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [v.title, v.notes, v.status, v.priority, v.equipment_id, v.due_date, req.user.name, doneAt(v.status, null, sid(req)), sid(req), now(), now()]) }); });
  api.put('/todos/:id', (req, res) => { const t = get('SELECT * FROM todos WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); if (!t) return res.status(404).json({ error: 'Not found' });
    const v = tvals(req.body, sid(req)); if (!v.title) return res.status(400).json({ error: 'Title is required' });
    run('UPDATE todos SET title=?,notes=?,status=?,priority=?,equipment_id=?,due_date=?,done_at=?,updated_at=? WHERE id=? AND shop_id=?', [v.title, v.notes, v.status, v.priority, v.equipment_id, v.due_date, doneAt(v.status, t.done_at, sid(req)), now(), t.id, sid(req)]); res.json({ ok: true }); });
  api.put('/todos/:id/done', (req, res) => { const t = get('SELECT * FROM todos WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); if (!t) return res.status(404).json({ error: 'Not found' });
    const s = req.body.done ? (roleOf('todo_status', 'done', sid(req)) || 'Done') : (roleOf('todo_status', 'open', sid(req)) || listVals('todo_status', sid(req))[0] || 'Open'); addVal('todo_status', s, sid(req));
    run('UPDATE todos SET status=?,done_at=?,updated_at=? WHERE id=? AND shop_id=?', [s, req.body.done ? now() : null, now(), t.id, sid(req)]); res.json({ ok: true, status: s }); });
  api.delete('/todos/:id', need('todo_delete'), (req, res) => { run('DELETE FROM todos WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });
  // ---- Priority items (v12): separate urgent list, same shape as to-dos but with a category ----
  const PQ = `SELECT t.*, e.name equipment_name, e.unit equipment_unit FROM priority_items t LEFT JOIN equipment e ON e.id=t.equipment_id AND e.shop_id=t.shop_id`;
  const pivals = (b, shop) => { const s = String(b.status || '').trim() || roleOf('pri_status', 'open', shop) || listVals('pri_status', shop)[0] || 'Open';
    const c = String(b.category || '').trim() || null; addVal('pri_status', s, shop); if (c) addVal('pri_category', c, shop);
    const eq = b.equipment_id ? get('SELECT id FROM equipment WHERE id=? AND shop_id=?', [+b.equipment_id, shop]) : null;
    return { title: String(b.title || '').trim(), notes: b.notes || null, status: s, category: c, equipment_id: eq ? eq.id : null, due_date: b.due_date || null }; };
  const pDoneAt = (s, prev, shop) => (roleOf('pri_status', 'done', shop) || '').toLowerCase() === s.toLowerCase() ? (prev || now()) : null;
  const pget = (id, shop) => get('SELECT * FROM priority_items WHERE id=? AND shop_id=?', [+id, shop]);
  api.get('/priority', (req, res) => res.json(all(PQ + ' WHERE t.shop_id=? ORDER BY t.created_at DESC', [sid(req)])));
  api.get('/priority/:id', (req, res) => { const t = get(PQ + ' WHERE t.id=? AND t.shop_id=?', [+req.params.id, sid(req)]); t ? res.json(t) : res.status(404).json({ error: 'Not found' }); });
  api.post('/priority', need('pri_add'), (req, res) => { const v = pivals(req.body, sid(req)); if (!v.title) return res.status(400).json({ error: 'Title is required' });
    res.status(201).json({ id: run('INSERT INTO priority_items(title,notes,status,category,equipment_id,due_date,author,done_at,shop_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [v.title, v.notes, v.status, v.category, v.equipment_id, v.due_date, req.user.name, pDoneAt(v.status, null, sid(req)), sid(req), now(), now()]) }); });
  api.put('/priority/:id', (req, res) => { const t = pget(req.params.id, sid(req)); if (!t) return res.status(404).json({ error: 'Not found' });
    const v = pivals(req.body, sid(req)); if (!v.title) return res.status(400).json({ error: 'Title is required' });
    run('UPDATE priority_items SET title=?,notes=?,status=?,category=?,equipment_id=?,due_date=?,done_at=?,updated_at=? WHERE id=? AND shop_id=?', [v.title, v.notes, v.status, v.category, v.equipment_id, v.due_date, pDoneAt(v.status, t.done_at, sid(req)), now(), t.id, sid(req)]); res.json({ ok: true }); });
  api.put('/priority/:id/done', (req, res) => { const t = pget(req.params.id, sid(req)); if (!t) return res.status(404).json({ error: 'Not found' });
    const s = req.body.done ? (roleOf('pri_status', 'done', sid(req)) || 'Done') : (roleOf('pri_status', 'open', sid(req)) || listVals('pri_status', sid(req))[0] || 'Open'); addVal('pri_status', s, sid(req));
    run('UPDATE priority_items SET status=?,done_at=?,updated_at=? WHERE id=? AND shop_id=?', [s, req.body.done ? now() : null, now(), t.id, sid(req)]); res.json({ ok: true, status: s }); });
  api.delete('/priority/:id', need('pri_delete'), (req, res) => { run('DELETE FROM priority_items WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });

  // ---- Loose shop parts ----
  const LF = ['name', 'part_number', 'manufacturer', 'category', 'stock', 'qty', 'reorder_level', 'bin', 'fits', 'supplier', 'notes', 'photo'];
  const lvals = b => LF.map(f => b[f] === '' || b[f] === undefined ? null : b[f]);
  api.get('/loose', (req, res) => res.json(all(`SELECT id,${LF.filter(f => f !== 'photo')},is_example,updated_at,(photo IS NOT NULL AND photo<>'') has_photo FROM loose_parts WHERE shop_id=? ORDER BY is_example, name COLLATE NOCASE`, [sid(req)])));
  api.get('/loose/:id', (req, res) => { const p = get('SELECT * FROM loose_parts WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); p ? res.json(p) : res.status(404).json({ error: 'Not found' }); });
  api.get('/loose/:id/photo', (req, res) => {
    const r = get('SELECT photo FROM loose_parts WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    const m = r && r.photo && /^data:(image\/[a-z+]+);base64,(.*)$/.exec(r.photo);
    if (!m) return res.status(404).end();
    res.set('Content-Type', m[1]).set('Cache-Control', 'private, max-age=60').send(Buffer.from(m[2], 'base64'));
  });
  api.post('/loose', need('parts_add'), (req, res) => {
    if (!req.body.name) return res.status(400).json({ error: 'Part name is required' });
    req.body.category = canon('category', req.body.category, sid(req)); req.body.stock = canon('stock', req.body.stock, sid(req));
    addVal('category', req.body.category, sid(req)); addVal('stock', req.body.stock, sid(req));
    res.status(201).json({ id: run(`INSERT INTO loose_parts(${LF},shop_id,created_at,updated_at) VALUES(${LF.map(() => '?')},?,?,?)`, [...lvals(req.body), sid(req), now(), now()]) });
  });
  api.put('/loose/:id', (req, res) => {
    if (!get('SELECT id FROM loose_parts WHERE id=? AND shop_id=?', [+req.params.id, sid(req)])) return res.status(404).json({ error: 'Not found' });
    if (!req.body.name) return res.status(400).json({ error: 'Part name is required' });
    req.body.category = canon('category', req.body.category, sid(req)); req.body.stock = canon('stock', req.body.stock, sid(req));
    addVal('category', req.body.category, sid(req)); addVal('stock', req.body.stock, sid(req));
    run(`UPDATE loose_parts SET ${LF.map(f => f + '=?')},updated_at=? WHERE id=? AND shop_id=?`, [...lvals(req.body), now(), +req.params.id, sid(req)]); res.json({ ok: true });
  });
  api.post('/loose/:id/qty', (req, res) => {
    const d = Number(req.body.delta) || 0;
    run('UPDATE loose_parts SET qty=MAX(0,COALESCE(qty,0)+?),updated_at=? WHERE id=? AND shop_id=?', [d, now(), +req.params.id, sid(req)]);
    const p = get('SELECT qty FROM loose_parts WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); p ? res.json(p) : res.status(404).json({ error: 'Not found' });
  });
  api.delete('/loose/:id', need('parts_delete'), (req, res) => { run('DELETE FROM loose_parts WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });
  api.put('/equipment/:id/photo', (req, res) => { if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' }); run('UPDATE equipment SET photo=?,updated_at=? WHERE id=? AND shop_id=?', [req.body.photo || null, now(), +req.params.id, sid(req)]); res.json({ ok: true }); });

  // ---- Procedures: checklists ----
  const cleanItems = a => (Array.isArray(a) ? a : []).map(x => String(x || '').trim()).filter(Boolean).slice(0, 200);
  const ckOut = c => c && { ...c, items: JSON.parse(c.items || '[]') };
  api.get('/equipment/:id/checklists', (req, res) => { if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' }); res.json(all(`SELECT c.*, (SELECT COUNT(*) FROM inspections i WHERE i.checklist_id=c.id AND i.shop_id=c.shop_id) inspection_count,
    (SELECT MAX(created_at) FROM inspections i WHERE i.checklist_id=c.id AND i.shop_id=c.shop_id) last_done FROM checklists c WHERE equipment_id=? AND shop_id=? ORDER BY c.is_example, c.name COLLATE NOCASE`, [+req.params.id, sid(req)]).map(ckOut)); });
  api.get('/checklists/:id', (req, res) => { const c = ckOut(get('SELECT * FROM checklists WHERE id=? AND shop_id=?', [+req.params.id, sid(req)])); c ? res.json(c) : res.status(404).json({ error: 'Not found' }); });
  api.post('/equipment/:id/checklists', need('records_add'), (req, res) => {
    const name = String(req.body.name || '').trim(); if (!name) return res.status(400).json({ error: 'Checklist name is required' });
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    res.status(201).json({ id: run('INSERT INTO checklists(equipment_id,name,items,shop_id,created_at,updated_at) VALUES(?,?,?,?,?,?)', [+req.params.id, name, JSON.stringify(cleanItems(req.body.items)), sid(req), now(), now()]) });
  });
  api.put('/checklists/:id', (req, res) => {
    const name = String(req.body.name || '').trim(); if (!name) return res.status(400).json({ error: 'Checklist name is required' });
    if (!get('SELECT id FROM checklists WHERE id=? AND shop_id=?', [+req.params.id, sid(req)])) return res.status(404).json({ error: 'Not found' });
    run('UPDATE checklists SET name=?,items=?,updated_at=? WHERE id=? AND shop_id=?', [name, JSON.stringify(cleanItems(req.body.items)), now(), +req.params.id, sid(req)]); res.json({ ok: true });
  });
  api.delete('/checklists/:id', need('records_delete'), (req, res) => { run('DELETE FROM checklists WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });
  const inOut = r => r && { ...r, results: JSON.parse(r.results || '[]') };
  api.get('/checklists/:id/inspections', (req, res) => { if (!get('SELECT id FROM checklists WHERE id=? AND shop_id=?', [+req.params.id, sid(req)])) return res.status(404).json({ error: 'Not found' }); res.json(all('SELECT * FROM inspections WHERE checklist_id=? AND shop_id=? ORDER BY created_at DESC, id DESC', [+req.params.id, sid(req)]).map(inOut)); });
  api.post('/checklists/:id/inspections', need('records_add'), (req, res) => {
    const c = get('SELECT * FROM checklists WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); if (!c) return res.status(404).json({ error: 'Not found' });
    const b = req.body, results = (Array.isArray(b.results) ? b.results : []).map(r => ({ item: String(r.item || ''), result: r.result === 'fail' ? 'fail' : r.result === 'pass' ? 'pass' : 'skip', note: String(r.note || '').trim() }));
    if (!b.performed_by) return res.status(400).json({ error: 'Your name is required' });
    if (!results.length) return res.status(400).json({ error: 'No items checked' });
    res.status(201).json({ id: run('INSERT INTO inspections(checklist_id,equipment_id,checklist_name,performed_by,date,meter,results,pass_count,fail_count,notes,shop_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      [c.id, c.equipment_id, c.name, String(b.performed_by), b.date || now().slice(0, 10), b.meter === '' || b.meter == null ? null : +b.meter, JSON.stringify(results),
        results.filter(r => r.result === 'pass').length, results.filter(r => r.result === 'fail').length, b.notes || null, sid(req), now()]) });
  });
  api.delete('/inspections/:id', need('records_delete'), (req, res) => { run('DELETE FROM inspections WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]); res.json({ ok: true }); });

  // ---- Procedures: manuals & documents (files on disk in DATA_DIR/docs, random names) ----
  const SAFE_INLINE = /^(application\/pdf|image\/(png|jpeg|gif|webp|heic|heif)|text\/plain)$/;
  const docPath = n => path.join(DOCS_DIR, path.basename(n));
  const docSecret = Buffer.from(String(opts.docLinkSecret || crypto.randomBytes(32).toString('hex')));
  const signDocToken = (id, shop, exp) => {
    const body = Buffer.from(JSON.stringify({ id: Number(id), shop: Number(shop), exp })).toString('base64url');
    const sig = crypto.createHmac('sha256', docSecret).update(body).digest('base64url');
    return body + '.' + sig;
  };
  const readDocToken = token => {
    const s = String(token || ''), i = s.lastIndexOf('.');
    if (i <= 0) return null;
    const body = s.slice(0, i), sig = s.slice(i + 1);
    const expect = crypto.createHmac('sha256', docSecret).update(body).digest('base64url');
    const a = Buffer.from(sig), b = Buffer.from(expect);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    let p; try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch (e) { return null; }
    if (!p || !Number.isFinite(p.exp) || p.exp < Date.now() || !Number.isFinite(p.id) || !Number.isFinite(p.shop)) return null;
    return p;
  };
  const sendDoc = (res, d) => {
    if (!d || !fs.existsSync(docPath(d.stored_name))) return false;
    const inline = SAFE_INLINE.test(d.mime || '');
    res.set('Content-Type', inline ? d.mime : 'application/octet-stream').set('X-Content-Type-Options', 'nosniff').set('Cache-Control', 'private, no-store')
      .set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.filename || 'file')}`).set('Content-Length', String(fs.statSync(docPath(d.stored_name)).size));
    fs.createReadStream(docPath(d.stored_name)).pipe(res);
    return true;
  };
  api.get('/equipment/:id/docs', (req, res) => { if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' }); res.json(all('SELECT id,equipment_id,title,filename,mime,size,uploaded_by,created_at,updated_at FROM documents WHERE equipment_id=? AND shop_id=? ORDER BY title COLLATE NOCASE', [+req.params.id, sid(req)])); });
  api.post('/equipment/:id/docs', need('records_add'), express.raw({ type: () => true, limit: MAX_DOC }), (req, res) => {
    const title = String(req.query.title || '').trim(), filename = path.basename(String(req.query.filename || 'file')).slice(0, 200);
    if (!title) return res.status(400).json({ error: 'Title is required' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No file received' });
    if (!eqIn(req, req.params.id)) return res.status(404).json({ error: 'Not found' });
    const mime = String(req.query.type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const ext = (path.extname(filename).toLowerCase().match(/^\.[a-z0-9]{1,8}$/) || [''])[0];
    const stored = require('crypto').randomBytes(24).toString('hex') + ext;
    fs.writeFileSync(docPath(stored), req.body);
    res.status(201).json({ id: run('INSERT INTO documents(equipment_id,title,filename,stored_name,mime,size,uploaded_by,shop_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [+req.params.id, title, filename, stored, mime, req.body.length, String(req.query.by || '') || null, sid(req), now(), now()]) });
  });
  api.get('/docs/:id/link', (req, res) => {
    const d = get('SELECT id FROM documents WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    if (!d) return res.status(404).json({ error: 'Not found' });
    const t = signDocToken(d.id, sid(req), Date.now() + 60 * 1000);
    res.json({ url: '/api/docs/' + d.id + '/file?t=' + encodeURIComponent(t), expires_in: 60 });
  });
  api.get('/docs/:id/file', (req, res) => {
    const d = get('SELECT * FROM documents WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    if (!sendDoc(res, d)) return res.status(404).json({ error: 'Not found' });
  });
  // Signed links open in SFSafariViewController, which cannot send the session header. No token falls through to the signed-in route above.
  app.get('/api/docs/:id/file', (req, res, next) => {
    if (!req.query.t) return next();
    const p = readDocToken(req.query.t);
    if (!p || p.id !== +req.params.id) return res.status(401).json({ error: 'This link has expired. Open the document again.' });
    const d = get('SELECT * FROM documents WHERE id=? AND shop_id=?', [p.id, p.shop]);
    if (!sendDoc(res, d)) return res.status(404).json({ error: 'Not found' });
  });
  api.put('/docs/:id', (req, res) => {
    const title = String(req.body.title || '').trim(); if (!title) return res.status(400).json({ error: 'Title is required' });
    if (!get('SELECT id FROM documents WHERE id=? AND shop_id=?', [+req.params.id, sid(req)])) return res.status(404).json({ error: 'Not found' });
    run('UPDATE documents SET title=?,updated_at=? WHERE id=? AND shop_id=?', [title, now(), +req.params.id, sid(req)]); res.json({ ok: true });
  });
  const BULK = {
    equipment: { perm: 'eq_delete', del: (id, shop) => { const docs = all('SELECT stored_name FROM documents WHERE equipment_id=? AND shop_id=?', [id, shop]);
      db.run('DELETE FROM equipment WHERE id=? AND shop_id=?', [id, shop]); db.run('UPDATE todos SET equipment_id=NULL WHERE equipment_id=? AND shop_id=?', [id, shop]); db.run('UPDATE priority_items SET equipment_id=NULL WHERE equipment_id=? AND shop_id=?', [id, shop]);
      for (const d of docs) fs.rm(path.join(path.dirname(DB_FILE), 'docs', path.basename(d.stored_name)), { force: true }, () => {}); } },
    loose: { perm: 'parts_delete', del: (id, shop) => db.run('DELETE FROM loose_parts WHERE id=? AND shop_id=?', [id, shop]) },
    parts: { perm: 'parts_delete', del: (id, shop) => db.run('DELETE FROM parts_v2 WHERE id=? AND shop_id=?', [id, shop]) },
    todos: { perm: 'todo_delete', del: (id, shop) => db.run('DELETE FROM todos WHERE id=? AND shop_id=?', [id, shop]) },
    priority: { perm: 'pri_delete', del: (id, shop) => db.run('DELETE FROM priority_items WHERE id=? AND shop_id=?', [id, shop]) } };
  api.post('/bulk-delete', (req, res) => { const B = BULK[req.body.kind]; if (!B) return res.status(400).json({ error: 'Unknown kind' });
    if (!req.perms[B.perm]) return res.status(403).json({ error: 'You don’t have permission to do that. Ask an admin.' });
    const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 1000);
    if (!ids.length) return res.status(400).json({ error: 'Nothing selected' });
    for (const id of ids) B.del(id, sid(req)); save(); res.json({ ok: true, deleted: ids.length }); });

  api.delete('/docs/:id', need('records_delete'), (req, res) => {
    const d = get('SELECT stored_name FROM documents WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    run('DELETE FROM documents WHERE id=? AND shop_id=?', [+req.params.id, sid(req)]);
    if (d) fs.rm(docPath(d.stored_name), { force: true }, () => {});
    res.json({ ok: true });
  });

  app.post('/api/apple/notifications', async (req, res) => {
    const signedPayload = req.body && req.body.signedPayload;
    if (typeof signedPayload !== 'string' || signedPayload.split('.').length !== 3) return res.status(400).json({ error: 'Verification failed' });
    let note;
    try { note = await billing.verifyWith(verifiers, 'verifyAndDecodeNotification', signedPayload); }
    catch (e) { return res.status(400).json({ error: 'Verification failed' }); }
    const data = note.data || {};
    let tx = null, renewal = null;
    try {
      if (typeof data.signedTransactionInfo === 'string') tx = await billing.verifyWith(verifiers, 'verifyAndDecodeTransaction', data.signedTransactionInfo);
      if (typeof data.signedRenewalInfo === 'string') renewal = await billing.verifyWith(verifiers, 'verifyAndDecodeRenewalInfo', data.signedRenewalInfo);
    } catch (e) { return res.status(400).json({ error: 'Verification failed' }); }
    const uuid = note.notificationUUID;
    if (!uuid) return res.status(400).json({ error: 'Verification failed' });
    pruneNotifications();
    if (get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', [uuid])) return res.json({ ok: true });
    let shop = null;
    if (tx && tx.appAccountToken) shop = get('SELECT * FROM shops WHERE uuid=? COLLATE NOCASE', [String(tx.appAccountToken)]);
    if (!shop && tx && tx.originalTransactionId) shop = get('SELECT * FROM shops WHERE original_transaction_id=?', [String(tx.originalTransactionId)]);
    const info = billing.billingFromNotification(note.notificationType, note.subtype, tx, renewal);
    if (shop && info && (!tx || !tx.productId || tx.productId === appleProduct())) applyBilling(shop.id, info, tx);
    db.run('INSERT INTO processed_notifications(notification_uuid, type, received_at, shop_id) VALUES(?,?,?,?)', [uuid, note.notificationType || '', now(), shop ? shop.id : null]);
    pruneNotifications();
    save();
    res.json({ ok: true });
  });

  app.use('/api', api);
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
    res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found · Fleet Files</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/ds.css"></head><body><main class="login" style="text-align:left;padding-top:48px"><h1>Fleet Files</h1><p>That page isn’t here.</p><p><a href="/">Back to Fleet Files</a></p></main></body></html>`);
  });
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too big (max 25 MB)' });
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      if (req.path === '/api/apple/notifications') return res.status(400).json({ error: 'Verification failed' });
      return res.status(400).json({ error: 'Bad request' });
    }
    return next(err);
  });
  let server = null;
  if (listen) server = await new Promise(resolve => { const s = app.listen(PORT, () => { console.log(`Fleet Files on :${s.address().port}`); resolve(s); }); });
  return { app, db, get, all, prune: pruneNotifications, DB_FILE, port: server ? server.address().port : null, close: () => new Promise(resolve => { clearInterval(pruneTimer); if (server) server.close(() => resolve()); else resolve(); }) };
}

if (require.main === module) {
  main().catch(err => { console.error(err && err.message ? err.message : err); process.exit(1); });
}
module.exports = { main };
