const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { main } = require('../server');
const { rootDer, transaction, renewal, notification } = require('./jws-fixtures');

const PIN = '2468';

async function boot(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-bill-'));
  const dbFile = path.join(dir, 'fleet.db');
  const srv = await main(Object.assign({
    dbFile,
    port: 0,
    ownerPin: PIN,
    roots: [rootDer],
    enableOnlineChecks: false,
  }, extra));
  return { srv, base: 'http://127.0.0.1:' + srv.port, dir, dbFile };
}

async function send(base, urlPath, opts = {}) {
  const r = await fetch(base + urlPath, opts);
  const text = await r.text();
  let j = {};
  try { j = text ? JSON.parse(text) : {}; } catch (e) { j = { raw: text }; }
  return { status: r.status, j };
}

describe('billing and sign-in', { concurrency: 1, timeout: 120000 }, () => {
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
    const row = ctx.srv.get('SELECT * FROM shops WHERE code=?', [res.j.shop.code]);
    assert.ok(row && row.uuid);
    return { token: res.j.token, shop: res.j.shop, row, pin: '1357' };
  }

  function auth(token, body) {
    return { method: 'POST', headers: { 'content-type': 'application/json', 'x-session': token }, body: JSON.stringify(body || {}) };
  }

  it('serves the product id and does not enforce billing by default', async () => {
    const res = await send(ctx.base, '/api/config');
    assert.equal(res.status, 200);
    assert.equal(res.j.product_id, 'com.fleetfiles.shop.monthly');
    assert.equal(res.j.billing_enforced, false);
  });

  it('blank shop code opens shop 1, a valid code opens that shop, a bad code fails', async () => {
    const blank = await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Robert', pin: PIN, shop: '' }) });
    assert.equal(blank.status, 200, JSON.stringify(blank.j));
    const blankUser = ctx.srv.get('SELECT shop_id FROM users WHERE id=?', [blank.j.user.id]);
    assert.equal(blankUser.shop_id, 1);
    const missing = await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Robert', pin: PIN }) });
    assert.equal(missing.status, 200);
    assert.equal(ctx.srv.get('SELECT shop_id FROM users WHERE id=?', [missing.j.user.id]).shop_id, 1);

    const made = await makeShop('North Yard');
    const good = await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ada', pin: '1357', shop: made.shop.code }) });
    assert.equal(good.status, 200, JSON.stringify(good.j));
    assert.equal(good.j.shop.code, made.shop.code);
    assert.equal(ctx.srv.get('SELECT shop_id FROM users WHERE id=?', [good.j.user.id]).shop_id, made.row.id);

    const bad = await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ada', pin: '1357', shop: 'not-a-real-code' }) });
    assert.equal(bad.status, 401);
    assert.match(bad.j.error, /shop code/i);
  });

  it('accepts a verified transaction and rejects a bad signature, bundle, product, and shop token', async () => {
    const made = await makeShop('Billing Yard');
    const logs = [];
    const origLog = console.log, origErr = console.error;
    console.log = (...args) => { logs.push(args.map(String).join(' ')); };
    console.error = (...args) => { logs.push(args.map(String).join(' ')); };
    const signed = transaction({ appAccountToken: made.row.uuid, offerType: 1, transactionId: 'txn-trial', originalTransactionId: 'orig-trial' });
    let res;
    try {
      res = await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: signed }));
    } finally {
      console.log = origLog;
      console.error = origErr;
    }
    assert.equal(res.status, 200, JSON.stringify(res.j));
    assert.equal(res.j.billing_status, 'trial');
    assert.equal(res.j.is_trial, true);
    const row = ctx.srv.get('SELECT * FROM shops WHERE id=?', [made.row.id]);
    assert.equal(row.billing_status, 'trial');
    assert.equal(row.is_trial, 1);
    assert.equal(row.product_id, 'com.fleetfiles.shop.monthly');
    assert.equal(row.original_transaction_id, 'orig-trial');
    assert.equal(row.latest_transaction_id, 'txn-trial');
    assert.equal(row.environment, 'Sandbox');
    assert.ok(row.expires_at);
    const raw = Buffer.from(ctx.srv.db.export());
    assert.equal(raw.includes(Buffer.from(signed)), false);
    assert.equal(raw.includes(Buffer.from('ZZSTORE')), false);
    assert.equal(raw.includes(Buffer.from('424242')), false);
    assert.equal(logs.some(line => line.includes(signed) || line.includes('signedPayload') || line.includes('signedTransactionInfo')), false);

    const badSig = signed.slice(0, -4) + 'aaaa';
    const bad = await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: badSig }));
    assert.equal(bad.status, 400);
    assert.equal(bad.j.error, 'Verification failed');
    assert.equal(ctx.srv.get('SELECT billing_status FROM shops WHERE id=?', [made.row.id]).billing_status, 'trial');

    const wrongBundle = transaction({ appAccountToken: made.row.uuid, bundleId: 'com.other.app', transactionId: 'txn-bundle' });
    const bundle = await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: wrongBundle }));
    assert.equal(bundle.status, 400);

    const wrongProduct = transaction({ appAccountToken: made.row.uuid, productId: 'com.other.monthly', transactionId: 'txn-product' });
    const product = await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: wrongProduct }));
    assert.equal(product.status, 400);
    assert.match(product.j.error, /product/i);

    const wrongShop = transaction({ appAccountToken: '00000000-0000-4000-8000-000000000099', transactionId: 'txn-shop' });
    const shop = await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: wrongShop }));
    assert.equal(shop.status, 403);
    assert.equal(ctx.srv.get('SELECT latest_transaction_id FROM shops WHERE id=?', [made.row.id]).latest_transaction_id, 'txn-trial');
  });

  it('maps each App Store notification to a billing status, once per notification id', async () => {
    const made = await makeShop('Notice Yard');
    const future = Date.now() + 20 * 24 * 60 * 60 * 1000;
    async function post(type, extra) {
      const uuid = extra.uuid || crypto.randomUUID();
      const txJws = transaction(Object.assign({
        appAccountToken: extra.appAccountToken === undefined ? made.row.uuid : extra.appAccountToken,
        transactionId: extra.transactionId || ('tx-' + type + '-' + uuid.slice(0, 8)),
        originalTransactionId: extra.originalTransactionId || 'orig-notice',
        expiresDate: extra.expiresDate || future,
        offerType: extra.offerType,
      }, extra.omitToken ? { appAccountToken: undefined } : {}));
      const renewalJws = extra.badRenewal ? 'a.b.c' : renewal({
        originalTransactionId: extra.originalTransactionId || 'orig-notice',
        gracePeriodExpiresDate: extra.gracePeriodExpiresDate,
      });
      const signedPayload = notification({
        type,
        subtype: extra.subtype,
        uuid,
        transactionJws: txJws,
        renewalJws,
        bundleId: extra.bundleId,
      });
      const res = await send(ctx.base, '/api/apple/notifications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signedPayload }),
      });
      return { res, uuid, signedPayload };
    }
    const expectStatus = async (type, status, extra = {}) => {
      const posted = await post(type, extra);
      assert.equal(posted.res.status, 200, type + ' ' + JSON.stringify(posted.res.j));
      assert.equal(ctx.srv.get('SELECT billing_status FROM shops WHERE id=?', [made.row.id]).billing_status, status, type);
      return posted;
    };
    const sub = await expectStatus('SUBSCRIBED', 'trial', { offerType: 1, subtype: 'INITIAL_BUY' });
    const again = await post('REFUND', { uuid: sub.uuid, subtype: undefined });
    assert.equal(again.res.status, 200);
    assert.equal(ctx.srv.get('SELECT billing_status FROM shops WHERE id=?', [made.row.id]).billing_status, 'trial');
    assert.equal(ctx.srv.all('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', [sub.uuid]).length, 1);

    await expectStatus('DID_RENEW', 'active');
    await expectStatus('DID_CHANGE_RENEWAL_STATUS', 'active', { subtype: 'AUTO_RENEW_DISABLED' });
    await expectStatus('DID_FAIL_TO_RENEW', 'grace', { subtype: 'GRACE_PERIOD' });
    await expectStatus('DID_RENEW', 'active', { transactionId: 'tx-renew-2' });
    await expectStatus('DID_FAIL_TO_RENEW', 'grace', { gracePeriodExpiresDate: Date.now() + 5 * 24 * 60 * 60 * 1000, transactionId: 'tx-grace-date' });
    await expectStatus('DID_FAIL_TO_RENEW', 'expired', { transactionId: 'tx-fail-plain' });
    await expectStatus('EXPIRED', 'expired', { subtype: 'VOLUNTARY' });
    await expectStatus('GRACE_PERIOD_EXPIRED', 'expired');
    await expectStatus('REFUND', 'revoked');
    await expectStatus('SUBSCRIBED', 'active', { transactionId: 'tx-resub' });
    await expectStatus('REVOKE', 'revoked');

    const unknown = await post('TEST', { transactionId: 'tx-test' });
    assert.equal(unknown.res.status, 200);
    assert.equal(ctx.srv.get('SELECT billing_status FROM shops WHERE id=?', [made.row.id]).billing_status, 'revoked');

    const raw = Buffer.from(ctx.srv.db.export());
    assert.equal(raw.includes(Buffer.from(sub.signedPayload)), false);
    assert.equal(raw.includes(Buffer.from('ZZSTORE')), false);
  });

  it('matches a later notice by original transaction id and rejects a bad notice', async () => {
    const made = await makeShop('Original Yard');
    const first = transaction({ appAccountToken: made.row.uuid, originalTransactionId: 'orig-keep', transactionId: 'tx-keep' });
    const bought = await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: first }));
    assert.equal(bought.status, 200);
    const uuid = crypto.randomUUID();
    const txJws = transaction({ appAccountToken: undefined, originalTransactionId: 'orig-keep', transactionId: 'tx-keep-2' });
    const signedPayload = notification({ type: 'EXPIRED', subtype: 'VOLUNTARY', uuid, transactionJws: txJws, renewalJws: renewal({ originalTransactionId: 'orig-keep' }) });
    const res = await send(ctx.base, '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload }) });
    assert.equal(res.status, 200, JSON.stringify(res.j));
    assert.equal(ctx.srv.get('SELECT billing_status FROM shops WHERE id=?', [made.row.id]).billing_status, 'expired');

    const garbage = await send(ctx.base, '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload: 'not-a-jws' }) });
    assert.equal(garbage.status, 400);
    assert.notEqual(garbage.status, 500);
    const junk = await fetch(ctx.base + '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'garbage' });
    assert.notEqual(junk.status, 200);
    assert.notEqual(junk.status, 500);
    const wrong = notification({ type: 'EXPIRED', uuid: crypto.randomUUID(), transactionJws: transaction({ appAccountToken: made.row.uuid }), renewalJws: renewal(), bundleId: 'com.other.app' });
    const denied = await send(ctx.base, '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload: wrong }) });
    assert.equal(denied.status, 400);
  });

  it('drops notification rows older than 90 days on startup, on insert, and on the timer', async () => {
    const old = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
    const recent = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    ctx.srv.db.run('INSERT INTO processed_notifications(notification_uuid, type, received_at, shop_id) VALUES(?,?,?,?)', ['old-row', 'TEST', old, 1]);
    ctx.srv.db.run('INSERT INTO processed_notifications(notification_uuid, type, received_at, shop_id) VALUES(?,?,?,?)', ['recent-row', 'TEST', recent, 1]);
    ctx.srv.prune();
    assert.equal(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', ['old-row']), undefined);
    assert.equal(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', ['recent-row']).notification_uuid, 'recent-row');

    ctx.srv.db.run('INSERT INTO processed_notifications(notification_uuid, type, received_at, shop_id) VALUES(?,?,?,?)', ['old-again', 'TEST', old, 1]);
    const made = await makeShop('Prune Yard');
    const signedPayload = notification({
      type: 'SUBSCRIBED',
      subtype: 'INITIAL_BUY',
      uuid: crypto.randomUUID(),
      transactionJws: transaction({ appAccountToken: made.row.uuid, transactionId: 'tx-prune' }),
      renewalJws: renewal(),
    });
    const res = await send(ctx.base, '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload }) });
    assert.equal(res.status, 200);
    assert.equal(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', ['old-again']), undefined);

    const dbFile = ctx.dbFile;
    ctx.srv.db.run('INSERT INTO processed_notifications(notification_uuid, type, received_at, shop_id) VALUES(?,?,?,?)', ['old-restart', 'TEST', old, 1]);
    await ctx.srv.close();
    const restarted = await main({ dbFile, port: 0, ownerPin: PIN, roots: [rootDer], enableOnlineChecks: false });
    assert.equal(restarted.get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', ['old-restart']), undefined);
    await restarted.close();
    ctx.srv = await main({ dbFile, port: 0, ownerPin: PIN, roots: [rootDer], enableOnlineChecks: false, pruneMs: 40 });
    ctx.base = 'http://127.0.0.1:' + ctx.srv.port;
    ctx.srv.db.run('INSERT INTO processed_notifications(notification_uuid, type, received_at, shop_id) VALUES(?,?,?,?)', ['old-timer', 'TEST', old, 1]);
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', ['old-timer']), undefined);
  });

  it('does not lock an expired or revoked shop while billing is not enforced', async () => {
    const login = await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Robert', pin: PIN, shop: '' }) });
    assert.equal(login.status, 200);
    ctx.srv.db.run("UPDATE shops SET billing_status='expired' WHERE id=1");
    let equipment = await send(ctx.base, '/api/equipment', { headers: { 'x-session': login.j.token } });
    assert.equal(equipment.status, 200);
    ctx.srv.db.run("UPDATE shops SET billing_status='revoked' WHERE id=1");
    equipment = await send(ctx.base, '/api/equipment', { headers: { 'x-session': login.j.token } });
    assert.equal(equipment.status, 200);
    ctx.srv.db.run("UPDATE shops SET billing_status='none' WHERE id=1");
  });

  it('clears billing on owner account delete and shop delete, and leaves it for a removed person', async () => {
    const made = await makeShop('Delete Yard');
    const signed = transaction({ appAccountToken: made.row.uuid, transactionId: 'tx-del', originalTransactionId: 'orig-del' });
    assert.equal((await send(ctx.base, '/api/billing/transaction', auth(made.token, { signedTransaction: signed }))).status, 200);
    const noteId = crypto.randomUUID();
    const note = notification({
      type: 'DID_RENEW',
      uuid: noteId,
      transactionJws: transaction({ appAccountToken: made.row.uuid, transactionId: 'tx-del-2', originalTransactionId: 'orig-del' }),
      renewalJws: renewal({ originalTransactionId: 'orig-del' }),
    });
    assert.equal((await send(ctx.base, '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload: note }) })).status, 200);
    assert.equal(ctx.srv.get('SELECT shop_id FROM processed_notifications WHERE notification_uuid=?', [noteId]).shop_id, made.row.id);

    const added = await send(ctx.base, '/api/people', auth(made.token, { name: 'Bea', pin: '2468', role: 'member' }));
    assert.equal(added.status, 201, JSON.stringify(added.j));
    const removed = await send(ctx.base, '/api/people/' + added.j.id, { method: 'DELETE', headers: { 'x-session': made.token } });
    assert.equal(removed.status, 200);
    assert.equal(ctx.srv.get('SELECT billing_status FROM shops WHERE id=?', [made.row.id]).billing_status, 'active');
    assert.ok(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE notification_uuid=?', [noteId]));

    const added2 = await send(ctx.base, '/api/people', auth(made.token, { name: 'Cam', pin: '9753', role: 'member' }));
    assert.equal(added2.status, 201);
    const member = await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Cam', pin: '9753', shop: made.shop.code }) });
    assert.equal(member.status, 200);
    const memberGone = await send(ctx.base, '/api/me/delete', auth(member.j.token, { pin: '9753' }));
    assert.equal(memberGone.status, 200);
    assert.equal(ctx.srv.get('SELECT billing_status, original_transaction_id FROM shops WHERE id=?', [made.row.id]).billing_status, 'active');
    assert.ok(ctx.srv.get('SELECT id FROM shops WHERE id=?', [made.row.id]));

    const otherAdmin = await send(ctx.base, '/api/people', auth(made.token, { name: 'Dee', pin: '8642', role: 'admin' }));
    assert.equal(otherAdmin.status, 201, JSON.stringify(otherAdmin.j));
    const ownerGone = await send(ctx.base, '/api/me/delete', auth(made.token, { pin: '1357' }));
    assert.equal(ownerGone.status, 200, JSON.stringify(ownerGone.j));
    const cleared = ctx.srv.get('SELECT * FROM shops WHERE id=?', [made.row.id]);
    assert.ok(cleared);
    assert.equal(cleared.billing_status, 'none');
    assert.equal(cleared.product_id, null);
    assert.equal(cleared.original_transaction_id, null);
    assert.equal(cleared.latest_transaction_id, null);
    assert.equal(cleared.expires_at, null);
    assert.equal(cleared.environment, null);
    assert.equal(cleared.is_trial, 0);
    assert.ok(cleared.uuid);
    assert.equal(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE shop_id=?', [made.row.id]), undefined);
    assert.ok(ctx.srv.get('SELECT id FROM shops WHERE id=?', [made.row.id]));

    const other = await makeShop('Gone Yard');
    const otherTx = transaction({ appAccountToken: other.row.uuid, transactionId: 'tx-gone', originalTransactionId: 'orig-gone' });
    assert.equal((await send(ctx.base, '/api/billing/transaction', auth(other.token, { signedTransaction: otherTx }))).status, 200);
    const otherNote = crypto.randomUUID();
    const otherPayload = notification({
      type: 'SUBSCRIBED',
      subtype: 'INITIAL_BUY',
      uuid: otherNote,
      transactionJws: transaction({ appAccountToken: other.row.uuid, transactionId: 'tx-gone-2', originalTransactionId: 'orig-gone' }),
      renewalJws: renewal({ originalTransactionId: 'orig-gone' }),
    });
    assert.equal((await send(ctx.base, '/api/apple/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload: otherPayload }) })).status, 200);
    const shop1 = await send(ctx.base, '/api/shop', { method: 'DELETE', headers: { 'content-type': 'application/json', 'x-session': (await send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Robert', pin: PIN }) })).j.token }, body: JSON.stringify({ pin: PIN }) });
    assert.equal(shop1.status, 400);
    assert.ok(ctx.srv.get('SELECT id FROM shops WHERE id=1'));
    const deleted = await send(ctx.base, '/api/shop', { method: 'DELETE', headers: { 'content-type': 'application/json', 'x-session': other.token }, body: JSON.stringify({ pin: '1357' }) });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.j));
    assert.equal(ctx.srv.get('SELECT id FROM shops WHERE id=?', [other.row.id]), undefined);
    assert.equal(ctx.srv.get('SELECT notification_uuid FROM processed_notifications WHERE shop_id=?', [other.row.id]), undefined);
  });

  it('shows the shop code field on the website sign-in page', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert.match(src, /<label for="shop">Shop code<\/label>/);
    assert.doesNotMatch(src, /isNative\(\)\?'<label for="shop">/);
    assert.match(src, /New shop\? Get the Fleet Files iPhone app/);
    assert.doesNotMatch(src, /original shop/);
    assert.match(src, /This device will remember you/);
    assert.doesNotMatch(src, /This phone will remember you/);
    assert.match(src, /id="demo"/);
    assert.match(src, /Try the demo/);
    const sw = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
    assert.match(sw, /fleet-files-v31/);
    assert.doesNotMatch(sw, /fleet-files-v30/);
  });
});

describe('enforced billing', { concurrency: 1, timeout: 120000 }, () => {
  async function shopLogin(ctx, name, pin, code) {
    return send(ctx.base, '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, pin, shop: code || '' }) });
  }
  async function makeShop(ctx, name) {
    const res = await send(ctx.base, '/api/shops', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shopName: name, name: 'Ada', pin: '1357' }),
    });
    assert.equal(res.status, 200, JSON.stringify(res.j));
    const row = ctx.srv.get('SELECT * FROM shops WHERE code=?', [res.j.shop.code]);
    return { token: res.j.token, shop: res.j.shop, row };
  }

  it('keeps shop 1 open with an empty exempt list, even when expired', async () => {
    const ctx = await boot({ billingEnforced: true, billingExempt: '' });
    try {
      const login = await shopLogin(ctx, 'Robert', PIN);
      assert.equal(login.status, 200);
      for (const st of ['none', 'expired', 'revoked', 'trial', 'active', 'grace']) {
        ctx.srv.db.run('UPDATE shops SET billing_status=? WHERE id=1', [st]);
        const me = await send(ctx.base, '/api/me', { headers: { 'x-session': login.j.token } });
        assert.equal(me.status, 200, st);
        assert.equal(me.j.shop.billing_exempt, true, st);
        assert.equal(me.j.shop.subscribe_prompt, false, st);
        assert.equal(me.j.shop.billing_enforced, true);
        assert.equal((await send(ctx.base, '/api/equipment', { headers: { 'x-session': login.j.token } })).status, 200, st);
      }
    } finally {
      await ctx.srv.close();
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    }
  });

  it('exempts a shop id or shop code from the env list and gates a non-exempt none shop', async () => {
    const byId = await boot({ billingEnforced: true, billingExempt: '2' });
    try {
      const made = await makeShop(byId, 'Id Yard');
      assert.equal(made.row.id, 2);
      assert.equal(made.shop.billing_status, 'none');
      assert.equal(made.shop.subscribe_prompt, false);
      assert.equal(made.shop.billing_exempt, true);
      assert.equal((await send(byId.base, '/api/equipment', { headers: { 'x-session': made.token } })).status, 200);
      const other = await makeShop(byId, 'Open Yard');
      assert.notEqual(other.row.id, 2);
      assert.equal(other.shop.subscribe_prompt, true);
      assert.equal(other.shop.billing_exempt, false);
      const blocked = await send(byId.base, '/api/equipment', { headers: { 'x-session': other.token } });
      assert.equal(blocked.status, 402);
      assert.equal(blocked.j.subscribe_prompt, true);
      const me = await send(byId.base, '/api/me', { headers: { 'x-session': other.token } });
      assert.equal(me.status, 200);
      const cfg = await send(byId.base, '/api/config');
      assert.equal(cfg.status, 200);
      assert.equal(cfg.j.billing_enforced, true);
      const tx = await send(byId.base, '/api/billing/transaction', { method: 'POST', headers: { 'content-type': 'application/json', 'x-session': other.token }, body: JSON.stringify({ signedTransaction: 'nope' }) });
      assert.equal(tx.status, 400);
      const del = await send(byId.base, '/api/shop', { method: 'DELETE', headers: { 'content-type': 'application/json', 'x-session': other.token }, body: JSON.stringify({ pin: '0000' }) });
      assert.notEqual(del.status, 402);
      assert.equal(del.status, 401);
      const out = await send(byId.base, '/api/logout', { method: 'POST', headers: { 'x-session': other.token } });
      assert.equal(out.status, 200);
    } finally {
      await byId.srv.close();
      fs.rmSync(byId.dir, { recursive: true, force: true });
    }

    const byCode = await boot({ billingEnforced: true, billingExempt: 'crew-code' });
    try {
      const made = await makeShop(byCode, 'Code Yard');
      byCode.srv.db.run('UPDATE shops SET code=? WHERE id=?', ['crew-code', made.row.id]);
      const login = await shopLogin(byCode, 'Ada', '1357', 'crew-code');
      assert.equal(login.status, 200, JSON.stringify(login.j));
      assert.equal(login.j.shop.billing_exempt, true);
      assert.equal(login.j.shop.subscribe_prompt, false);
      assert.equal((await send(byCode.base, '/api/equipment', { headers: { 'x-session': login.j.token } })).status, 200);
      const outsider = await makeShop(byCode, 'Locked Yard');
      assert.equal(outsider.shop.billing_status, 'none');
      assert.equal(outsider.shop.subscribe_prompt, true);
      assert.equal((await send(byCode.base, '/api/equipment', { headers: { 'x-session': outsider.token } })).status, 402);
      for (const st of ['trial', 'active', 'grace']) {
        byCode.srv.db.run('UPDATE shops SET billing_status=? WHERE id=?', [st, outsider.row.id]);
        const again = await send(byCode.base, '/api/me', { headers: { 'x-session': outsider.token } });
        assert.equal(again.j.shop.subscribe_prompt, false, st);
        assert.equal((await send(byCode.base, '/api/equipment', { headers: { 'x-session': outsider.token } })).status, 200, st);
      }
      byCode.srv.db.run("UPDATE shops SET billing_status='expired' WHERE id=?", [outsider.row.id]);
      assert.equal((await send(byCode.base, '/api/me', { headers: { 'x-session': outsider.token } })).j.shop.subscribe_prompt, true);
      assert.equal((await send(byCode.base, '/api/equipment', { headers: { 'x-session': outsider.token } })).status, 402);
      const person = await send(byCode.base, '/api/people', { method: 'POST', headers: { 'content-type': 'application/json', 'x-session': outsider.token }, body: JSON.stringify({ name: 'Sam', pin: '9753', role: 'member' }) });
      assert.equal(person.status, 402);
      byCode.srv.db.run("UPDATE shops SET billing_status='active' WHERE id=?", [outsider.row.id]);
      const added = await send(byCode.base, '/api/people', { method: 'POST', headers: { 'content-type': 'application/json', 'x-session': outsider.token }, body: JSON.stringify({ name: 'Sam', pin: '9753', role: 'member' }) });
      assert.equal(added.status, 201, JSON.stringify(added.j));
      byCode.srv.db.run("UPDATE shops SET billing_status='none' WHERE id=?", [outsider.row.id]);
      const member = await shopLogin(byCode, 'Sam', '9753', outsider.shop.code);
      assert.equal(member.status, 200, JSON.stringify(member.j));
      assert.equal(member.j.user.is_owner, false);
      assert.equal(member.j.shop.subscribe_prompt, true);
      assert.equal((await send(byCode.base, '/api/me', { headers: { 'x-session': member.j.token } })).status, 200);
      assert.equal((await send(byCode.base, '/api/equipment', { headers: { 'x-session': member.j.token } })).status, 402);
      assert.equal((await send(byCode.base, '/api/logout', { method: 'POST', headers: { 'x-session': member.j.token } })).status, 200);
    } finally {
      await byCode.srv.close();
      fs.rmSync(byCode.dir, { recursive: true, force: true });
    }
  });

  it('does not gate any status while enforcement is off', async () => {
    const ctx = await boot({ billingEnforced: false, billingExempt: '' });
    try {
      const made = await makeShop(ctx, 'Quiet Yard');
      for (const st of ['none', 'expired', 'revoked', 'trial', 'active', 'grace']) {
        ctx.srv.db.run('UPDATE shops SET billing_status=? WHERE id=?', [st, made.row.id]);
        const me = await send(ctx.base, '/api/me', { headers: { 'x-session': made.token } });
        assert.equal(me.j.shop.billing_enforced, false);
        assert.equal(me.j.shop.subscribe_prompt, false, st);
        assert.equal((await send(ctx.base, '/api/equipment', { headers: { 'x-session': made.token } })).status, 200, st);
      }
      const page = await send(ctx.base, '/support');
      assert.match(page.j.raw, /Subscriptions are purchased in the Fleet Files iPhone app\./);
    } finally {
      await ctx.srv.close();
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    }
  });
});
