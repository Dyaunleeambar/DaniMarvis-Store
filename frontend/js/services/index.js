import { api } from '../db/api.js';
import { dbGetAll, dbPutAll, dbClear, getCacheTime, setCacheTime } from '../db/indexeddb.js';

const CACHE_TTL = 5 * 60 * 1000; // 5 min
const PRODUCTS_CACHE_KEY = 'products:all';
const PRODUCTS_STORE = 'products';

export async function fetchProducts() {
  return loadCached(PRODUCTS_CACHE_KEY, () => api.getProducts(), PRODUCTS_STORE);
}

export function invalidateProductsCache() {
  return Promise.all([
    invalidateCache(PRODUCTS_CACHE_KEY),
    invalidateCache('products'),
  ]);
}

export const auth = {
  getUser() {
    const raw = sessionStorage.getItem('dm_user');
    return raw ? JSON.parse(raw) : null;
  },
  isLoggedIn() {
    return !!sessionStorage.getItem('dm_token');
  },
  async login(username, password) {
    const { user, token } = await api.login(username, password);
    sessionStorage.setItem('dm_user', JSON.stringify(user));
    sessionStorage.setItem('dm_token', token);
    window.dispatchEvent(new Event('authChanged'));
    return user;
  },
  logout() {
    sessionStorage.removeItem('dm_user');
    sessionStorage.removeItem('dm_token');
    window.dispatchEvent(new Event('authChanged'));
  },
};

export async function loadCached(key, fetcher, storeName) {
  const lastSync = await getCacheTime(key);
  const expired = (Date.now() - lastSync) > CACHE_TTL;

  if (!expired) {
    return dbGetAll(storeName);
  }

  let data;
  try {
    data = await fetcher();
  } catch (err) {
    const cached = await dbGetAll(storeName);
    if (cached.length > 0) return cached;
    throw err;
  }

  await dbClear(storeName);
  if (data.length) await dbPutAll(storeName, data);
  await setCacheTime(key);
  return data;
}

export function invalidateCache(key) {
  return setCacheTime(key, 0);
}
