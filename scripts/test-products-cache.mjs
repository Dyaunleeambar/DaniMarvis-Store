import assert from 'node:assert/strict';

const stores = new Map();
let connection = null;
let fetchCount = 0;
let responseProducts = [];
let failFetch = false;

function requestWithResult(getResult) {
  const request = {};
  queueMicrotask(() => {
    try {
      request.result = getResult();
      request.onsuccess?.({ target: request });
    } catch (error) {
      request.error = error;
      request.onerror?.({ target: request });
    }
  });
  return request;
}

function createObjectStore(name, options = {}) {
  const store = { keyPath: options.keyPath || 'id', rows: new Map() };
  stores.set(name, store);
  return {
    createIndex() {},
  };
}

function objectStore(name) {
  const store = stores.get(name);
  return {
    getAll: () => requestWithResult(() => [...store.rows.values()]),
    get: key => requestWithResult(() => store.rows.get(key)),
    put(value) {
      store.rows.set(value[store.keyPath], structuredClone(value));
      return requestWithResult(() => undefined);
    },
    clear() {
      store.rows.clear();
      return requestWithResult(() => undefined);
    },
  };
}

function createConnection() {
  return {
    objectStoreNames: { contains: name => stores.has(name) },
    createObjectStore,
    transaction() {
      const tx = { objectStore };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };
}

globalThis.window = { location: { port: '3456', hash: '' } };
globalThis.sessionStorage = { getItem: () => null };
globalThis.indexedDB = {
  open() {
    const request = {};
    queueMicrotask(() => {
      const firstOpen = connection === null;
      connection ||= createConnection();
      request.result = connection;
      if (firstOpen) request.onupgradeneeded?.({ target: { result: connection } });
      request.onsuccess?.({ target: { result: connection } });
    });
    return request;
  },
};
globalThis.fetch = async () => {
  fetchCount++;
  if (failFetch) throw new Error('servidor no disponible');
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(responseProducts),
  };
};

const { fetchProducts, invalidateProductsCache } = await import('../frontend/js/services/index.js');

responseProducts = [{ id: 'one', name: 'Producto inicial' }];
assert.deepEqual(await fetchProducts(), responseProducts);
assert.equal(fetchCount, 1, 'first load should get products from the server');

responseProducts = [{ id: 'one', name: 'Producto actualizado' }];
assert.deepEqual(await fetchProducts(), [{ id: 'one', name: 'Producto inicial' }]);
assert.equal(fetchCount, 1, 'fresh cache should avoid a redundant request');

await invalidateProductsCache();
assert.deepEqual(await fetchProducts(), responseProducts);
assert.equal(fetchCount, 2, 'invalidated cache should refresh from the server');

await invalidateProductsCache();
failFetch = true;
assert.deepEqual(await fetchProducts(), responseProducts);
assert.equal(fetchCount, 3, 'a failed refresh should retain the last cached products');

console.log('IndexedDB product cache TTL, invalidation, and offline fallback OK');
