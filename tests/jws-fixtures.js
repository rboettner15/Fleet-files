// Test root CA injected into SignedDataVerifier. Not an Apple certificate.
const jsrsasign = require('jsrsasign');
const jwt = require('jsonwebtoken');

function makeCert({ subject, issuer, pub, prv, ca, oid, serial }) {
  const ext = [
    { extname: 'basicConstraints', cA: !!ca, critical: true },
    { extname: 'keyUsage', critical: true, names: ca ? ['keyCertSign', 'cRLSign'] : ['digitalSignature'] },
  ];
  if (oid) ext.push({ extname: oid, extn: '0101ff' });
  const cert = new jsrsasign.asn1.x509.Certificate({
    version: 3,
    serial: { int: serial },
    issuer: { str: issuer },
    notbefore: '250101000000Z',
    notafter: '351231235959Z',
    subject: { str: subject },
    sbjpubkey: pub,
    ext,
    sigalg: 'SHA256withECDSA',
    cakey: prv,
  });
  return Buffer.from(cert.getEncodedHex(), 'hex');
}

const rootKp = jsrsasign.KEYUTIL.generateKeypair('EC', 'secp256r1');
const midKp = jsrsasign.KEYUTIL.generateKeypair('EC', 'secp256r1');
const leafKp = jsrsasign.KEYUTIL.generateKeypair('EC', 'secp256r1');
const rootSub = '/CN=Fleet Files Test Root/O=Fleet Files Test';
const midSub = '/CN=Fleet Files Test Intermediate/O=Fleet Files Test';
const leafSub = '/CN=Fleet Files Test Leaf/O=Fleet Files Test';
const rootDer = makeCert({ subject: rootSub, issuer: rootSub, pub: rootKp.pubKeyObj, prv: rootKp.prvKeyObj, ca: true, serial: 1 });
const midDer = makeCert({ subject: midSub, issuer: rootSub, pub: midKp.pubKeyObj, prv: rootKp.prvKeyObj, ca: true, oid: '1.2.840.113635.100.6.2.1', serial: 2 });
const leafDer = makeCert({ subject: leafSub, issuer: midSub, pub: leafKp.pubKeyObj, prv: midKp.prvKeyObj, ca: false, oid: '1.2.840.113635.100.6.11.1', serial: 3 });
const leafPem = jsrsasign.KEYUTIL.getPEM(leafKp.prvKeyObj, 'PKCS8PRV');
const x5c = [leafDer, midDer, rootDer].map(buf => buf.toString('base64'));

function sign(payload, pem = leafPem) {
  return jwt.sign(payload, pem, { algorithm: 'ES256', header: { alg: 'ES256', x5c } });
}

function transaction(overrides = {}) {
  const now = Date.now();
  return sign({
    bundleId: 'com.fleetfiles.shop',
    productId: 'com.fleetfiles.shop.monthly',
    transactionId: '2000001001',
    originalTransactionId: '2000001001',
    appAccountToken: overrides.appAccountToken,
    environment: 'Sandbox',
    expiresDate: now + 30 * 24 * 60 * 60 * 1000,
    signedDate: now,
    type: 'Auto-Renewable Subscription',
    storefront: 'ZZSTORE',
    price: 424242,
    currency: 'ZZZ',
    ...overrides,
  });
}

function renewal(overrides = {}) {
  return sign({
    environment: 'Sandbox',
    originalTransactionId: '2000001001',
    productId: 'com.fleetfiles.shop.monthly',
    autoRenewProductId: 'com.fleetfiles.shop.monthly',
    autoRenewStatus: 1,
    signedDate: Date.now(),
    ...overrides,
  });
}

function notification({ type, subtype, uuid, transactionJws, renewalJws, bundleId }) {
  return sign({
    notificationType: type,
    subtype,
    notificationUUID: uuid,
    signedDate: Date.now(),
    version: '2.0',
    data: {
      bundleId: bundleId || 'com.fleetfiles.shop',
      environment: 'Sandbox',
      signedTransactionInfo: transactionJws,
      signedRenewalInfo: renewalJws,
    },
  });
}

module.exports = { rootDer, sign, transaction, renewal, notification };
