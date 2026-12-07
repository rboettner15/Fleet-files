const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { main } = require('../server');

const PIN = '2468';
const SECRET = 'shop-audit-secret';
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/;

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-shop-'));
  const dbFile = path.join(dir, 'fleet.db');
  const srv = await main({ dbFile, port: 0, ownerPin: PIN, docLinkSecret: SECRET, enableOnlineChecks: false });
  return { srv, base: 'http://127.0.0.1:' + srv.port, dir };
}

async function send(base, urlPath, opts = {}) {
  const r = await fetch(base + urlPath, opts);
  const text = await r.text();
  let j = {};
  try { j = text ? JSON.parse(text) : {}; } catch (e) { j = { raw: text }; }
  return { status: r.status, j, text, headers: r.headers };
}

function auth(token, method, body) {
  const opt = { method: method || 'GET', headers: { 'x-session': token } };
  if (body !== undefined) {
    opt.headers['content-type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  return opt;
}

function expiredToken(id, shop) {
  const body = Buffer.from(JSON.stringify({ id, shop, exp: Date.now() - 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', Buffer.from(SECRET)).update(body).digest('base64url');
  return body + '.' + sig;
}

describe('shop app audit fixes', { concurrency: 1, timeout: 120000 }, () => {
  let ctx;
  before(async () => { ctx = await boot(); });
  after(async () => { if (ctx) { await ctx.srv.close(); fs.rmSync(ctx.dir, { recursive: true, force: true }); } });

  async function makeShop(name) {
    const res = await send(ctx.base, '/api/shops', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shopName: name, name: 'Ada', pin: '1357' }),
    });
    assert.equal(res.status, 200, JSON.stringify(res.j));
    assert.match(res.j.shop.code, CODE_RE);
    assert.equal(res.j.shop.id > 1, true);
    return res.j;
  }

  it('matches shop codes without case or spaces and keeps a blank code on shop 1', async () => {
    const made = await makeShop('Case Yard');
    const messy = '  ' + made.shop.code.toLowerCase().replace('-', ' - ') + '  ';
    const good = await send(ctx.base, '/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', pin: '1357', shop: messy }),
    });
    assert.equal(good.status, 200, JSON.stringify(good.j));
    assert.equal(good.j.shop.code, made.shop.code);
    const blank = await send(ctx.base, '/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Robert', pin: PIN, shop: '   ' }),
    });
    assert.equal(blank.status, 200, JSON.stringify(blank.j));
    assert.equal(blank.j.shop.id, 1);
  });

  it('stores equipment type and status as the list value, ignoring case', async () => {
    const made = await makeShop('Canon Yard');
    const created = await send(ctx.base, '/api/equipment', auth(made.token, 'POST', { name: 'North Dozer', type: 'Dozer', status: 'In Service' }));
    assert.equal(created.status, 201, JSON.stringify(created.j));
    const got = await send(ctx.base, '/api/equipment/' + created.j.id, auth(made.token));
    assert.equal(got.j.type, 'dozer');
    assert.equal(got.j.status, 'in service');
  });

  it('blocks the last admin from deleting their account, except shop 1', async () => {
    const made = await makeShop('Last Admin');
    const blocked = await send(ctx.base, '/api/me/delete', auth(made.token, 'POST', { pin: '1357' }));
    assert.equal(blocked.status, 409);
    assert.match(blocked.j.error, /Delete shop|only admin/i);
    const added = await send(ctx.base, '/api/people', auth(made.token, 'POST', { name: 'Bea', pin: '2468', role: 'admin' }));
    assert.equal(added.status, 201, JSON.stringify(added.j));
    const gone = await send(ctx.base, '/api/me/delete', auth(made.token, 'POST', { pin: '1357' }));
    assert.equal(gone.status, 200, JSON.stringify(gone.j));

    const shop1 = await send(ctx.base, '/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Robert', pin: PIN }),
    });
    const del1 = await send(ctx.base, '/api/me/delete', auth(shop1.j.token, 'POST', { pin: PIN }));
    assert.equal(del1.status, 200, JSON.stringify(del1.j));
  });

  it('lets the owner delete a shop other than shop 1 and refuses shop 1', async () => {
    const made = await makeShop('Gone Yard');
    const shop1 = await send(ctx.base, '/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Robert', pin: PIN }),
    });
    const keep = await send(ctx.base, '/api/shop', auth(shop1.j.token, 'DELETE', { pin: PIN }));
    assert.equal(keep.status, 400);
    const del = await send(ctx.base, '/api/shop', auth(made.token, 'DELETE', { pin: '1357' }));
    assert.equal(del.status, 200, JSON.stringify(del.j));
    assert.equal(ctx.srv.get('SELECT id FROM shops WHERE id=?', [made.shop.id]), undefined);
  });

  it('edits notes and service records when the person can add records', async () => {
    const made = await makeShop('Edit Yard');
    const eq = await send(ctx.base, '/api/equipment', auth(made.token, 'POST', { name: 'Truck', type: 'truck', status: 'in service' }));
    const note = await send(ctx.base, '/api/equipment/' + eq.j.id + '/notes', auth(made.token, 'POST', { body: 'First' }));
    const edited = await send(ctx.base, '/api/notes/' + note.j.id, auth(made.token, 'PUT', { body: 'Fixed' }));
    assert.equal(edited.status, 200, JSON.stringify(edited.j));
    const notes = await send(ctx.base, '/api/equipment/' + eq.j.id + '/notes', auth(made.token));
    assert.equal(notes.j[0].body, 'Fixed');
    const svc = await send(ctx.base, '/api/equipment/' + eq.j.id + '/service', auth(made.token, 'POST', { date: '2026-12-01', work_done: 'Oil', meter: 10, cost: 5, performed_by: 'Ada' }));
    const svcEdit = await send(ctx.base, '/api/service/' + svc.j.id, auth(made.token, 'PUT', { date: '2026-12-02', work_done: 'Oil and filter', meter: 12, cost: 8, performed_by: 'Bea' }));
    assert.equal(svcEdit.status, 200, JSON.stringify(svcEdit.j));
    const rows = await send(ctx.base, '/api/equipment/' + eq.j.id + '/service', auth(made.token));
    assert.equal(rows.j[0].work_done, 'Oil and filter');
    assert.equal(rows.j[0].date, '2026-12-02');
  });

  it('opens a document from a 60 second signed link and rejects a bad or expired one', async () => {
    const made = await makeShop('Docs Yard');
    const eq = await send(ctx.base, '/api/equipment', auth(made.token, 'POST', { name: 'Loader', type: 'loader', status: 'in service' }));
    const up = await fetch(ctx.base + '/api/equipment/' + eq.j.id + '/docs?title=Manual&filename=manual.txt&type=text/plain&by=Ada', {
      method: 'POST',
      headers: { 'x-session': made.token, 'content-type': 'application/octet-stream' },
      body: Buffer.from('hello manual'),
    });
    const upJ = await up.json();
    assert.equal(up.status, 201, JSON.stringify(upJ));
    const link = await send(ctx.base, '/api/docs/' + upJ.id + '/link', auth(made.token));
    assert.equal(link.status, 200, JSON.stringify(link.j));
    assert.match(link.j.url, /\/api\/docs\/\d+\/file\?t=/);
    assert.equal(link.j.expires_in, 60);
    const open = await send(ctx.base, link.j.url);
    assert.equal(open.status, 200, open.text);
    assert.equal(open.text, 'hello manual');
    const bad = await send(ctx.base, '/api/docs/' + upJ.id + '/file?t=nope');
    assert.equal(bad.status, 401);
    const old = await send(ctx.base, '/api/docs/' + upJ.id + '/file?t=' + encodeURIComponent(expiredToken(upJ.id, made.shop.id)));
    assert.equal(old.status, 401);
  });

  it('routes a signed-out support message by shop code, or to the developer inbox', async () => {
    const made = await makeShop('Support Yard');
    const bad = await send(ctx.base, '/api/support', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Wrong shop', shop: 'ZZZZ-ZZZZ' }),
    });
    assert.equal(bad.status, 400);
    const routed = await send(ctx.base, '/api/support', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Sam', contact: 'sam@example.com', message: 'Need a PIN reset', shop: made.shop.code.toLowerCase() }),
    });
    assert.equal(routed.status, 201, JSON.stringify(routed.j));
    const inbox = await send(ctx.base, '/api/support', auth(made.token));
    assert.equal(inbox.j.requests.some(r => r.message === 'Need a PIN reset'), true);
    const dev = await send(ctx.base, '/api/support', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Hello developer' }),
    });
    assert.equal(dev.status, 201);
    assert.equal(ctx.srv.get('SELECT shop_id FROM support_requests WHERE id=?', [dev.j.id]).shop_id, null);
    const page = await send(ctx.base, '/support');
    assert.equal(page.status, 200);
    assert.match(page.text, /Shop code \(optional\)/);
    assert.match(page.text, /Fleet Files developer/);
    assert.doesNotMatch(page.text, /The shop admin can read it/);
  });

  it('serves a branded 404 page', async () => {
    const res = await send(ctx.base, '/no-such-page');
    assert.equal(res.status, 404);
    assert.match(res.text, /Fleet Files/);
    assert.match(res.text, /href="\/"/);
    assert.doesNotMatch(res.text, /Cannot GET/);
  });

  it('keeps the sign-in copy, procedures label, and iOS 15 target in the source', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert.match(app, /New shop\? Get the Fleet Files iPhone app/);
    assert.doesNotMatch(app, /original shop/);
    assert.match(app, /Enter your name and PIN\./);
    assert.match(app, /This device will remember you/);
    assert.match(app, /Forgot PIN\?/);
    assert.match(app, /Service records/);
    assert.match(app, /Inspections and manuals are in Procedures/);
    assert.match(app, /<div class="sec-h">Inspections<\/div>/);
    assert.match(app, /state\.piq/);
    assert.match(app, /Discard changes\?/);
    assert.match(app, /Delete shop and all data/);
    assert.match(app, /This screen hasn’t been saved for offline yet/);
    assert.match(app, /Daily 7:00 reminder is on/);
    assert.match(app, /We don’t collect your location, contacts, email or phone number, and we don’t sell your information\./);
    const pbx = fs.readFileSync(path.join(__dirname, '..', 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
    assert.doesNotMatch(pbx, /IPHONEOS_DEPLOYMENT_TARGET = 14\.0;/);
    assert.match(pbx, /IPHONEOS_DEPLOYMENT_TARGET = 15\.0;/);
    const pod = fs.readFileSync(path.join(__dirname, '..', 'ios/App/Podfile'), 'utf8');
    assert.match(pod, /platform :ios, '15\.0'/);
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public/demo-seed.json'), 'utf8'));
    assert.ok(seed.todos.length >= 2 && seed.todos.length <= 3);
    assert.ok(seed.pitems.length >= 2 && seed.pitems.length <= 3);
  });
});
