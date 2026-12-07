// App Store billing helpers. Verification uses Apple's public root certificates only.
// No App Store Connect API key and no raw JWS storage live here.
const fs = require('fs');
const path = require('path');
const { SignedDataVerifier, Environment } = require('@apple/app-store-server-library');

const BUNDLE_ID = 'com.fleetfiles.shop';
const DEFAULT_PRODUCT_ID = 'com.fleetfiles.shop.monthly';
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const ENTITLED = new Set(['trial', 'active', 'grace']);
const ROOT_FILES = ['AppleRootCA-G3.cer', 'AppleRootCA-G2.cer', 'AppleIncRootCertificate.cer'];

function productId(override) {
  const v = String(override != null ? override : (process.env.APPLE_PRODUCT_ID || DEFAULT_PRODUCT_ID)).trim();
  return v || DEFAULT_PRODUCT_ID;
}

function billingEnforced(override) {
  if (override != null) return !!override;
  return /^(1|true|yes)$/i.test(String(process.env.BILLING_ENFORCED || '').trim());
}

function parseExempt(value) {
  if (Array.isArray(value)) return value.map(v => String(v).trim()).filter(Boolean);
  return String(value == null ? '' : value).split(',').map(s => s.trim()).filter(Boolean);
}

// Shop 1 is always exempt, whatever BILLING_EXEMPT_SHOPS says. The list accepts ids or codes.
function shopExempt(shop, exemptList) {
  if (!shop) return false;
  if (Number(shop.id) === 1) return true;
  const list = parseExempt(exemptList);
  const id = String(shop.id);
  const code = String(shop.code || '').trim();
  return list.some(item => item === id || (code !== '' && item === code));
}

function shopLocked(shop, enforced, exemptList) {
  if (!enforced) return false;
  if (shopExempt(shop, exemptList)) return false;
  const st = (shop && shop.billing_status) || 'none';
  return !ENTITLED.has(st);
}

function loadAppleRoots(dir) {
  const certDir = dir || path.join(__dirname, '..', 'certs');
  return ROOT_FILES.map(name => fs.readFileSync(path.join(certDir, name)));
}

function createVerifiers({ roots, bundleId, appAppleId, enableOnlineChecks } = {}) {
  const online = !!enableOnlineChecks;
  const id = bundleId || BUNDLE_ID;
  const list = [];
  const appleId = appAppleId != null && String(appAppleId).trim() !== '' ? Number(appAppleId) : undefined;
  if (appleId) list.push(new SignedDataVerifier(roots, online, Environment.PRODUCTION, id, appleId));
  list.push(new SignedDataVerifier(roots, online, Environment.SANDBOX, id));
  return list;
}

async function verifyWith(verifiers, method, jws) {
  let last;
  for (const verifier of verifiers) {
    try {
      return await verifier[method](jws);
    } catch (err) {
      last = err;
    }
  }
  const error = new Error('Verification failed');
  error.cause = last;
  throw error;
}

function isIntroTrial(tx) {
  if (!tx || typeof tx !== 'object') return false;
  if (tx.isTrial === true) return true;
  const offer = tx.offerType;
  return offer === 1 || offer === '1';
}

function isoFromMs(ms) {
  if (ms == null || ms === '') return null;
  const n = Number(ms);
  if (!Number.isFinite(n)) return null;
  return new Date(n).toISOString();
}

function billingFromTransaction(tx) {
  const trial = isIntroTrial(tx);
  const expires_at = isoFromMs(tx && tx.expiresDate);
  const expired = tx && tx.expiresDate != null && Number(tx.expiresDate) < Date.now();
  if (tx && tx.revocationDate) return { billing_status: 'revoked', is_trial: 0, expires_at };
  if (expired) return { billing_status: 'expired', is_trial: trial ? 1 : 0, expires_at };
  if (trial) return { billing_status: 'trial', is_trial: 1, expires_at };
  return { billing_status: 'active', is_trial: 0, expires_at };
}

function billingFromNotification(type, subtype, tx, renewal) {
  const base = tx ? billingFromTransaction(tx) : null;
  const graceMs = renewal && renewal.gracePeriodExpiresDate;
  const inGrace = subtype === 'GRACE_PERIOD' || (graceMs != null && Number(graceMs) > 0);
  switch (type) {
    case 'SUBSCRIBED':
    case 'DID_RENEW':
    case 'DID_CHANGE_RENEWAL_STATUS':
      return base || { billing_status: 'active', is_trial: 0, expires_at: null };
    case 'DID_FAIL_TO_RENEW':
      if (inGrace) return { billing_status: 'grace', is_trial: 0, expires_at: graceMs ? isoFromMs(graceMs) : (base && base.expires_at) || null };
      return { billing_status: 'expired', is_trial: 0, expires_at: (base && base.expires_at) || null };
    case 'EXPIRED':
    case 'GRACE_PERIOD_EXPIRED':
      return { billing_status: 'expired', is_trial: 0, expires_at: (base && base.expires_at) || null };
    case 'REFUND':
    case 'REVOKE':
      return { billing_status: 'revoked', is_trial: 0, expires_at: (base && base.expires_at) || null };
    default:
      return null;
  }
}

function uuidsEqual(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function retentionCutoff(nowMs) {
  return new Date((nowMs || Date.now()) - RETENTION_MS).toISOString();
}

module.exports = {
  BUNDLE_ID,
  DEFAULT_PRODUCT_ID,
  RETENTION_MS,
  productId,
  billingEnforced,
  parseExempt,
  shopExempt,
  shopLocked,
  loadAppleRoots,
  createVerifiers,
  verifyWith,
  isIntroTrial,
  billingFromTransaction,
  billingFromNotification,
  uuidsEqual,
  retentionCutoff,
};
