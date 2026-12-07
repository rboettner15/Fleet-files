// Clears this device's cached shop data on sign-out. Passed fakes in tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ffClearDeviceCaches = api.clearDeviceCaches;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function isCacheKey(key) {
    return key === 'ff_cache' || (typeof key === 'string' && key.indexOf('ff_cache:') === 0);
  }
  async function clearDeviceCaches(env) {
    const g = env || globalThis;
    const LS = g.localStorage;
    if (LS && typeof LS.length === 'number' && typeof LS.key === 'function' && typeof LS.removeItem === 'function') {
      const keys = [];
      for (let i = 0; i < LS.length; i++) {
        const key = LS.key(i);
        if (isCacheKey(key)) keys.push(key);
      }
      keys.forEach(key => LS.removeItem(key));
    }
    const idb = g.indexedDB;
    if (idb && typeof idb.deleteDatabase === 'function') {
      const names = ['ff_cache'];
      if (typeof idb.databases === 'function') {
        try {
          const dbs = await idb.databases();
          (dbs || []).forEach(db => {
            const name = db && db.name;
            if (typeof name === 'string' && (isCacheKey(name) || name.indexOf('ff_cache') === 0)) names.push(name);
          });
        } catch (e) {}
      }
      const seen = {};
      await Promise.all(names.filter(name => name && !seen[name] && (seen[name] = true)).map(name => new Promise(resolve => {
        let req;
        try { req = idb.deleteDatabase(name); } catch (e) { resolve(); return; }
        if (!req || typeof req !== 'object') { resolve(); return; }
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      })));
    }
    const caches = g.caches;
    if (caches && typeof caches.keys === 'function' && typeof caches.delete === 'function') {
      const keys = await caches.keys();
      await Promise.all((keys || []).map(key => caches.delete(key)));
    }
  }
  return { clearDeviceCaches };
});
