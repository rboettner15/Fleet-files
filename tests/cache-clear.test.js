const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { clearDeviceCaches } = require('../public/cache-clear');

function fakeStorage(initial) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key(index) { return Array.from(map.keys())[index]; },
    removeItem(key) { map.delete(key); },
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    dump() { return Object.fromEntries(map); },
  };
}

describe('sign-out cache clearing', () => {
  it('clears ff_cache localStorage, ff_cache IndexedDB databases, and every service-worker cache', async () => {
    const localStorage = fakeStorage({
      'ff_cache:/equipment': '{"rows":1}',
      'ff_cache:/me': '{"name":"Ada"}',
      ff_cache: '1',
      ff_token: 'keep-until-signout-handler',
      ff_theme: 'dark',
      ff_name: 'Ada',
    });
    const deleted = [];
    const indexedDB = {
      async databases() { return [{ name: 'ff_cache' }, { name: 'ff_cache:lists' }, { name: 'other-db' }]; },
      deleteDatabase(name) {
        deleted.push(name);
        const req = {};
        queueMicrotask(() => req.onsuccess && req.onsuccess());
        return req;
      },
    };
    const removed = [];
    const caches = {
      async keys() { return ['fleet-files-v26', 'fleet-files-v25', 'extra']; },
      async delete(key) { removed.push(key); return true; },
    };
    await clearDeviceCaches({ localStorage, indexedDB, caches });
    const left = localStorage.dump();
    assert.equal(left['ff_cache:/equipment'], undefined);
    assert.equal(left['ff_cache:/me'], undefined);
    assert.equal(left.ff_cache, undefined);
    assert.equal(left.ff_theme, 'dark');
    assert.equal(left.ff_name, 'Ada');
    assert.deepEqual(deleted.sort(), ['ff_cache', 'ff_cache:lists'].sort());
    assert.equal(deleted.includes('other-db'), false);
    assert.deepEqual(removed.sort(), ['fleet-files-v26', 'fleet-files-v25', 'extra'].sort());
  });
});
