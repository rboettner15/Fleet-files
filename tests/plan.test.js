const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const billing = require('../lib/billing');

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const start = appSrc.indexOf('/*FFPLAN*/');
const end = appSrc.indexOf('/*FFPLAN_END*/');
const sandbox = {};
vm.runInNewContext(appSrc.slice(start, end), sandbox);
const { ffTrialDays, ffGated, ffBanner, ffCard, ffPrimaryLabel, ffTrialOffer, ffDisclosure, ffStatusLine } = sandbox;
const FF_WEB_LINE = 'Subscriptions are purchased in the Fleet Files iPhone app.';

const NOW = Date.parse('2026-06-15T00:00:00Z');
const trialShop = { billing_status: 'trial', is_trial: true, expires_at: '2026-06-18T00:00:00Z' };

describe('plan card, banner, and gating', () => {
  it('counts trial days from expires_at and is_trial', () => {
    assert.equal(ffTrialDays(trialShop, NOW), 3);
    assert.equal(ffTrialDays({ billing_status: 'trial', is_trial: false, expires_at: trialShop.expires_at }, NOW), null);
    assert.equal(ffTrialDays({ billing_status: 'trial', is_trial: 1, expires_at: '2026-06-14T00:00:00Z' }, NOW), 0);
    assert.equal(ffStatusLine(trialShop, NOW), 'Free trial · 3 days left');
  });

  it('shows the card for every status and the banner only when the shop is not active or in grace', () => {
    for (const status of ['none', 'expired', 'revoked', 'trial', 'active', 'grace']) {
      const shop = { billing_status: status, is_trial: status === 'trial', expires_at: status === 'trial' ? trialShop.expires_at : null };
      const card = ffCard(shop, { native: true, now: NOW, price: '$49.99' });
      assert.equal(card.show, true, status);
      assert.equal(card.webText, '');
      assert.equal(card.buttons, true);
      const banner = ffBanner(shop, { native: true, now: NOW });
      if (status === 'active' || status === 'grace') assert.equal(banner.show, false, status);
      else assert.equal(banner.show, true, status);
    }
    assert.equal(ffBanner(trialShop, { native: true, now: NOW }).text, 'Free trial · 3 days left · Subscribe');
    assert.equal(ffBanner({ billing_status: 'none' }, { native: true }).text, 'Not subscribed · Subscribe');
    assert.equal(ffBanner({ billing_status: 'expired' }, { native: true }).text, 'Not subscribed · Subscribe');
    assert.equal(ffBanner({ billing_status: 'revoked' }, { native: true }).text, 'Not subscribed · Subscribe');
    assert.equal(ffStatusLine({ billing_status: 'active' }), 'Active');
    assert.equal(ffStatusLine({ billing_status: 'grace' }), 'Billing grace period');
    assert.equal(ffStatusLine({ billing_status: 'none', billing_exempt: true }), 'Included');
    assert.equal(ffBanner({ billing_status: 'none', billing_exempt: true }, { native: true }).text, 'Included · Subscribe');
  });

  it('uses the iPhone sentence on the web and never as an iOS string', () => {
    const line = 'Subscriptions are purchased in the Fleet Files iPhone app.';
    assert.equal(FF_WEB_LINE, line);
    for (const status of ['none', 'trial', 'expired']) {
      const shop = status === 'trial' ? trialShop : { billing_status: status };
      assert.equal(ffBanner(shop, { native: false, now: NOW }).text, line);
      assert.equal(ffCard(shop, { native: false, now: NOW }).webText, line);
      assert.equal(ffCard(shop, { native: false, now: NOW }).buttons, false);
    }
    assert.equal(ffBanner({ billing_status: 'active' }, { native: false }).show, false);
    assert.equal(ffCard(trialShop, { native: true }).webText, '');
    const pay = appSrc.slice(appSrc.indexOf('async function showPaywall'), appSrc.indexOf('function wireGateActions'));
    assert.doesNotMatch(pay, /Subscriptions are purchased in the Fleet Files iPhone app/);
    assert.doesNotMatch(pay, /iPhone app/);
  });

  it('keeps demo free and explains that subscribing needs a real shop', () => {
    assert.equal(ffGated({ billing_status: 'none' }, true, true), false);
    assert.equal(ffBanner({ billing_status: 'active' }, { demo: true, native: true }).text, 'Not subscribed · Subscribe');
    assert.equal(ffBanner(null, { demo: true, native: false }).text, FF_WEB_LINE);
    assert.equal(ffCard(null, { demo: true, native: true }).status, 'No subscription');
    assert.equal(ffCard(null, { demo: true, native: true }).gated, false);
    assert.equal(ffCard(null, { demo: true, native: false }).webText, FF_WEB_LINE);
    assert.match(appSrc, /Subscribing needs a real shop/);
    assert.match(appSrc, /Create a shop/);
    assert.match(appSrc, /Back to demo/);
    assert.match(appSrc, /function shopGated\(\)\{\s*if\(isDemo\(\)\)return false;/);
    assert.doesNotMatch(appSrc, /App Review can use Try Demo/);
  });

  it('does not gate when enforcement is off, and gates none, expired, and revoked only when it is on', () => {
    for (const status of ['none', 'expired', 'revoked', 'trial', 'active', 'grace']) {
      assert.equal(ffGated({ billing_status: status }, false, false), false, status);
      const entitled = status === 'trial' || status === 'active' || status === 'grace';
      assert.equal(ffGated({ billing_status: status }, false, true), !entitled, status);
    }
    assert.equal(ffGated({ id: 1, billing_status: 'none' }, false, true), false);
    assert.equal(ffGated({ billing_status: 'expired', billing_exempt: true }, false, true), false);
  });

  it('changes the trial copy only when the intro offer is available', () => {
    assert.equal(ffPrimaryLabel('$49.99', true), 'Start 1-month free trial');
    assert.equal(ffPrimaryLabel('$49.99', false), 'Subscribe · $49.99/month');
    assert.equal(ffTrialOffer('$49.99', true), '1 month free for new subscribers, then $49.99 per month');
    assert.equal(ffTrialOffer('$49.99', false), '');
    const paid = ' Payment is charged to your Apple ID. It renews automatically unless cancelled at least 24 hours before the end of the current period. Manage or cancel in Settings > Apple ID > Subscriptions.';
    assert.equal(ffDisclosure('$49.99', true), 'Fleet Files Shop – monthly subscription, $49.99/month after a 1-month free trial.' + paid);
    assert.equal(ffDisclosure('$49.99', false), 'Fleet Files Shop – monthly subscription, $49.99/month.' + paid);
    assert.match(appSrc, /Full Fleet Files for your whole shop: equipment, parts, inspections, service records and team access/);
    assert.match(appSrc, /Your shop needs an active subscription to keep using Fleet Files\./);
    assert.match(appSrc, /Cancel \/ Manage/);
    assert.match(appSrc, /Start 1-month free trial/);
    assert.match(appSrc, /Terms of Use \(Apple standard EULA\)/);
    assert.match(appSrc, /Restore Purchases/);
  });
});

describe('billing exemptions and store copy', () => {
  it('always exempts shop 1 and matches ids or codes', () => {
    assert.equal(billing.shopLocked({ id: 1, billing_status: 'none', code: 'shop-1' }, true, ''), false);
    assert.equal(billing.shopLocked({ id: 1, billing_status: 'expired' }, true, ['99']), false);
    assert.equal(billing.shopExempt({ id: 4, code: 'crew-code', billing_status: 'none' }, '2,crew-code'), true);
    assert.equal(billing.shopLocked({ id: 4, code: 'crew-code', billing_status: 'none' }, true, '2,crew-code'), false);
    assert.equal(billing.shopLocked({ id: 2, code: 'other', billing_status: 'none' }, true, '2'), false);
    assert.equal(billing.shopLocked({ id: 9, code: 'other', billing_status: 'none' }, true, ''), true);
    assert.equal(billing.shopLocked({ id: 9, code: 'other', billing_status: 'none' }, false, ''), false);
    assert.equal(billing.shopLocked({ id: 9, billing_status: 'trial' }, true, ''), false);
    assert.equal(billing.shopLocked({ id: 9, billing_status: 'active' }, true, ''), false);
    assert.equal(billing.shopLocked({ id: 9, billing_status: 'grace' }, true, ''), false);
  });

  it('keeps the StoreKit description, drops the add-photo permission, and leaves enforcement off', () => {
    const store = JSON.parse(fs.readFileSync(path.join(root, 'ios/App/App/FleetFiles.storekit'), 'utf8'));
    const sub = store.subscriptionGroups[0].subscriptions[0];
    assert.equal(sub.localizations[0].description, 'Monthly plan for one Fleet Files shop.');
    assert.equal(sub.localizations[0].description.length, 38);
    assert.equal(sub.localizations[0].displayName, 'Fleet Files Shop');
    assert.equal(sub.displayPrice, '49.99');
    assert.equal(sub.productID, 'com.fleetfiles.shop.monthly');
    assert.equal(sub.introductoryOffer.paymentMode, 'free');
    assert.equal(sub.introductoryOffer.subscriptionPeriod, 'P1M');
    const plist = fs.readFileSync(path.join(root, 'ios/App/App/Info.plist'), 'utf8');
    assert.match(plist, /<string>arm64<\/string>/);
    assert.doesNotMatch(plist, /armv7/);
    assert.doesNotMatch(plist, /NSPhotoLibraryAddUsageDescription/);
    assert.match(plist, /NSPhotoLibraryUsageDescription/);
    const swift = fs.readFileSync(path.join(root, 'ios/App/App/FleetBillingPlugin.swift'), 'utf8');
    assert.match(swift, /isEligibleForIntroOffer/);
    assert.match(swift, /eligibleForIntroOffer/);
    const render = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
    assert.doesNotMatch(render, /BILLING_ENFORCED/);
    assert.doesNotMatch(render, /BILLING_EXEMPT_SHOPS/);
    assert.match(fs.readFileSync(path.join(root, 'public/icons.js'), 'utf8'), /"credit-card":/);
    const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
    assert.match(sw, /fleet-files-v30/);
    assert.doesNotMatch(sw, /fleet-files-v29/);
    assert.match(appSrc, /id="payClose"/);
    assert.match(appSrc, />Close</);
    assert.match(appSrc, /await refreshBillingMe\(\)/);
    assert.match(appSrc, /api\('\/me'\)/);
    assert.match(appSrc, /id="gatescreen"/);
    assert.match(appSrc, /id="gateSub"/);
    assert.match(appSrc, /id="gateRestore"/);
    assert.match(appSrc, /id="gateSup"/);
    assert.match(appSrc, /Update iOS to subscribe/);
    assert.doesNotMatch(appSrc, /Subscriptions open in the iOS app/);
    assert.match(appSrc, /id="plancard"/);
    assert.match(appSrc, /bar\.id='planbar'/);
    assert.match(appSrc, /id="planbarbtn"/);
    assert.match(appSrc, /ic\('credit-card'/);
  });
});
