// Multi-Store Manager — локален сървър (без външни зависимости, Node >= 18)
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STORES_FILE = path.join(DATA_DIR, 'stores.json');
const PORT = Number(process.env.PORT) || 3000;
// Locally: loopback only. On Render (RENDER=true) listen on all interfaces so the platform can route to it.
const ON_RENDER = process.env.RENDER === 'true';
const HOST = process.env.HOST || (ON_RENDER ? '0.0.0.0' : '127.0.0.1');
// Public hostname(s) allowed in the Host header besides localhost (Render sets RENDER_EXTERNAL_HOSTNAME).
const PUBLIC_HOSTS = [process.env.RENDER_EXTERNAL_HOSTNAME, ...(process.env.PUBLIC_HOSTS || '').split(',')]
  .map((h) => (h || '').trim().toLowerCase()).filter(Boolean);
// Login (HTTP Basic). Required whenever the app is reachable from the network.
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const NEEDS_LOGIN = HOST !== '127.0.0.1' && HOST !== 'localhost';
let API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-07';

// ---------- помощни ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  }));
  return out;
}

// ---------- магазини (локален файл) ----------
async function loadStores() {
  try { return JSON.parse(await fs.readFile(STORES_FILE, 'utf8')); } catch { return []; }
}
async function saveStores(stores) {
  productsCache = null;
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(STORES_FILE, JSON.stringify(stores, null, 2), { mode: 0o600 });
}
function publicStore(s) {
  return { id: s.id, name: s.name, domain: s.domain, authType: s.token ? 'token' : 'client',
    hint: s.token ? '••••' + s.token.slice(-4) : (s.clientId || '') };
}
function normDomain(d) {
  const v = String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(v)) {
    throw new HttpError(400, 'Домейнът трябва да е във вида magazin.myshopify.com');
  }
  return v;
}

// ---------- Shopify достъп ----------
const tokenCache = new Map(); // storeId -> { token, exp }

async function getToken(store) {
  if (store.token) return store.token;
  const c = tokenCache.get(store.id);
  if (c && c.exp > Date.now() + 60_000) return c.token;
  const r = await fetch(`https://${store.domain}/admin/oauth/access_token`, {
    signal: AbortSignal.timeout(45_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: store.clientId,
      client_secret: store.clientSecret,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error(`Неуспешно получаване на токен (${r.status}). Провери Client ID/Secret и дали приложението е инсталирано в магазина.`);
  }
  tokenCache.set(store.id, { token: j.access_token, exp: Date.now() + (j.expires_in || 86399) * 1000 });
  return j.access_token;
}

// ---------- логове (data/logs/ГГГГ-ММ-ДД.log, по един JSON на ред) ----------
const LOG_DIR = path.join(DATA_DIR, 'logs');
const LOG_KEEP_DAYS = 30;
const redact = (s) => String(s)
  .replace(/shp(?:at|ca|ss|pa)_[A-Za-z0-9]+/g, 'shp***[скрит]')
  .replace(/\b[a-f0-9]{32}\b/gi, '[скрит]');
let logChain = Promise.resolve();
function logEvent(level, type, msg, data) {
  const e = { t: new Date().toISOString(), level, type, msg: redact(msg).slice(0, 1500) };
  if (data !== undefined) {
    try {
      const s = redact(JSON.stringify(data));
      e.data = s.length > 8000 ? s.slice(0, 8000) + '…(съкратено)' : JSON.parse(s);
    } catch { /* без детайли */ }
  }
  if (level === 'error') console.error(`[${type}] ${e.msg}`);
  const file = path.join(LOG_DIR, e.t.slice(0, 10) + '.log');
  logChain = logChain
    .then(async () => { await fs.mkdir(LOG_DIR, { recursive: true }); await fs.appendFile(file, JSON.stringify(e) + '\n', { mode: 0o600 }); })
    .catch(() => {});
}
const logFiles = async () => {
  try { return (await fs.readdir(LOG_DIR)).filter((f) => /^\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().reverse(); } catch { return []; }
};
async function readLogs({ days = 7, level = '', type = '', q = '', limit = 500 } = {}) {
  await logChain;
  const cutoff = new Date(Date.now() - Math.max(1, days) * 86400_000).toISOString().slice(0, 10);
  const needle = String(q || '').toLowerCase();
  const out = [];
  for (const f of await logFiles()) {
    if (f.slice(0, 10) < cutoff) break;
    let lines; try { lines = (await fs.readFile(path.join(LOG_DIR, f), 'utf8')).split('\n'); } catch { continue; }
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i]) continue;
      let e; try { e = JSON.parse(lines[i]); } catch { continue; }
      if (level === 'error' && e.level !== 'error') continue;
      if (level === 'warn' && e.level === 'info') continue;
      if (type && e.type !== type) continue;
      if (needle && !(`${e.type} ${e.msg} ${e.data ? JSON.stringify(e.data) : ''}`.toLowerCase().includes(needle))) continue;
      out.push(e);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
async function pruneLogs() {
  const cutoff = new Date(Date.now() - LOG_KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const f of await logFiles()) if (f.slice(0, 10) < cutoff) await fs.unlink(path.join(LOG_DIR, f)).catch(() => {});
}
function logResults(type, title, results) {
  const ok = results.filter((r) => r.ok).length;
  logEvent(ok === results.length ? 'info' : 'warn', type, `${title}: ${ok}/${results.length} успешни`);
  results.forEach((r) => {
    if (!r.ok) logEvent('error', type, `${title} — ${r.label || r.storeId || ''}: ${r.error}`, { storeId: r.storeId });
    else if (r.warnings?.length) logEvent('warn', type, `${title} — предупреждения: ${r.warnings.join('; ')}`, { storeId: r.storeId });
  });
}
process.on('uncaughtException', (e) => { logEvent('error', 'system', `uncaughtException: ${e.stack || e.message}`); });
process.on('unhandledRejection', (e) => { logEvent('error', 'system', `unhandledRejection: ${e?.stack || e}`); });

async function gql(store, query, variables = {}, attempt = 0) {
  const token = await getToken(store);
  let r;
  try {
    r = await fetch(`https://${store.domain}/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      signal: AbortSignal.timeout(90_000),
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query, variables }),
    });
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      logEvent('error', 'shopify', `${store.name}: няма отговор над 90 сек.`, { query: query.trim().slice(0, 100) });
      throw new Error('Shopify не отговаря (над 90 сек.)');
    }
    const code = e.cause?.code || e.cause?.message || '';
    if (attempt < 3 && !/productCreate\(/.test(query)) {
      logEvent('warn', 'shopify', `${store.name}: мрежова грешка (${code || e.message}), повторен опит ${attempt + 1}`);
      await sleep(1500 * (attempt + 1));
      return gql(store, query, variables, attempt + 1);
    }
    throw new Error(`Мрежова грешка (${code || e.message})`);
  }
  if ((r.status === 429 || r.status >= 500) && attempt < 5) {
    logEvent('warn', 'shopify', `${store.name}: HTTP ${r.status}, повторен опит ${attempt + 1}`);
    await sleep(1000 * (attempt + 1));
    return gql(store, query, variables, attempt + 1);
  }
  if (r.status === 401 || r.status === 403) {
    tokenCache.delete(store.id);
    logEvent('error', 'shopify', `${store.name}: отказан достъп (HTTP ${r.status})`, { query: query.trim().slice(0, 100) });
    throw new Error('Отказан достъп (невалиден токен или липсващи права read_products/write_products).');
  }
  const j = await r.json().catch(() => null);
  if (!j) { logEvent('error', 'shopify', `${store.name}: неочакван отговор (HTTP ${r.status})`); throw new Error(`Неочакван отговор от Shopify (${r.status}).`); }
  if (j.errors) {
    const msg = JSON.stringify(j.errors);
    if (/THROTTLED/i.test(msg) && attempt < 6) {
      logEvent('warn', 'shopify', `${store.name}: THROTTLED, повторен опит ${attempt + 1}`);
      await sleep(1500 * (attempt + 1));
      return gql(store, query, variables, attempt + 1);
    }
    logEvent('error', 'shopify', `${store.name}: ${msg.slice(0, 500)}`, { query: query.trim().slice(0, 100) });
    throw new Error(Array.isArray(j.errors) ? j.errors.map((e) => e.message).join('; ') : String(j.errors));
  }
  return j.data;
}

const userErrors = (arr) => (arr && arr.length ? arr.map((e) => e.message).join('; ') : null);

// ---------- продукти ----------
const PRODUCTS_QUERY = `
query($cursor: String) {
  shop { currencyCode }
  products(first: 25, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id handle title status vendor productType tags createdAt updatedAt totalInventory category { id fullName }
      featuredMedia { preview { image { url } } }
      variants(first: 20) {
        pageInfo { hasNextPage }
        nodes { id title sku barcode price compareAtPrice }
      }
    }
  }
}`;

async function fetchStoreProducts(store) {
  const products = [];
  let cursor = null;
  let currency = '';
  for (let page = 0; page < 400; page++) {
    const d = await gql(store, PRODUCTS_QUERY, { cursor });
    currency = d.shop.currencyCode;
    for (const p of d.products.nodes) {
      products.push({
        id: p.id, handle: p.handle, title: p.title, status: p.status,
        vendor: p.vendor || '', productType: p.productType || '', tags: p.tags || [],
        createdAt: p.createdAt, updatedAt: p.updatedAt, inventory: p.totalInventory,
        image: p.featuredMedia?.preview?.image?.url || null,
        category: p.category ? { id: p.category.id, name: p.category.fullName } : null,
        variantsTruncated: p.variants.pageInfo.hasNextPage,
        variants: p.variants.nodes,
      });
    }
    if (!d.products.pageInfo.hasNextPage) break;
    cursor = d.products.pageInfo.endCursor;
  }
  return { currency, products };
}

let productsCache = null;
async function listAllProductsCached(refresh) {
  if (!refresh && productsCache && Date.now() - productsCache.at < 10 * 60_000) return productsCache.data;
  const data = await listAllProducts();
  productsCache = { at: Date.now(), data };
  return data;
}
async function listAllProducts() {
  const stores = await loadStores();
  const results = await Promise.all(stores.map(async (s) => {
    try { return { store: s, ...(await fetchStoreProducts(s)) }; }
    catch (e) { return { store: s, error: e.message, products: [], currency: '' }; }
  }));
  const byHandle = new Map();
  for (const r of results) {
    for (const p of r.products) {
      if (!byHandle.has(p.handle)) byHandle.set(p.handle, { key: p.handle, handle: p.handle, stores: {} });
      byHandle.get(p.handle).stores[r.store.id] = p;
    }
  }
  const products = [...byHandle.values()].map((m) => {
    const first = Object.values(m.stores)[0];
    const all = Object.values(m.stores);
    const inv = all.map((x) => x.inventory).filter((x) => typeof x === 'number');
    return {
      ...m, title: first.title, image: all.find((x) => x.image)?.image || null,
      vendor: first.vendor, productType: first.productType,
      createdAt: all.map((x) => x.createdAt).sort()[0], updatedAt: all.map((x) => x.updatedAt).sort().slice(-1)[0],
      inventory: inv.length ? Math.max(...inv) : null, // общ склад: не се сумира
    };
  }).sort((a, b) => a.title.localeCompare(b.title, 'bg'));
  return {
    stores: results.map((r) => ({ id: r.store.id, name: r.store.name, currency: r.currency, error: r.error || null })),
    products,
  };
}

// ---------- промени ----------
const GID = /^gid:\/\/shopify\/(Product|ProductVariant)\/\d+$/;
const STATUSES = ['ACTIVE', 'DRAFT', 'ARCHIVED'];

async function runOp(store, op) {
  if (op.type === 'inventory') {
    if (!GID.test(op.productId)) throw new Error('Невалиден ID на продукт');
    const qty = Math.floor(Number(op.qty));
    if (!Number.isFinite(qty) || qty < 0 || qty > 1_000_000) throw new Error('Невалидно количество');
    if (!['set', 'add', 'sub'].includes(op.mode)) throw new Error('Невалиден режим');
    const d = await gql(store, `query($id: ID!) { product(id: $id) { variants(first: 100) { nodes { title inventoryItem { id tracked inventoryLevels(first: 5) { nodes { location { id } quantities(names: ["available"]) { name quantity } } } } } } } }`, { id: op.productId });
    const quantities = []; let untracked = 0;
    for (const v of d.product?.variants?.nodes || []) {
      const it = v.inventoryItem;
      if (!it.tracked) { untracked++; continue; }
      const lv = it.inventoryLevels.nodes[0]; // основната локация (както при създаване на продукт)
      if (!lv) continue;
      const cur = lv.quantities.find((q) => q.name === 'available')?.quantity ?? 0;
      const next = op.mode === 'set' ? qty : op.mode === 'add' ? cur + qty : Math.max(0, cur - qty);
      quantities.push({ inventoryItemId: it.id, locationId: lv.location.id, quantity: next, changeFromQuantity: null });
    }
    if (!quantities.length) throw new Error(untracked ? 'Вариантите не следят наличност' : 'Няма локация с наличност');
    const r = await gql(store, `mutation($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) @idempotent(key: "${crypto.randomUUID()}") { userErrors { field message } } }`,
      { input: { name: 'available', reason: 'correction', quantities } });
    const err = userErrors(r.inventorySetQuantities.userErrors);
    if (err) throw new Error(err);
    return;
  }
  if (op.type === 'delete') {
    if (!GID.test(op.productId)) throw new Error('Невалиден ID на продукт');
    const d = await gql(store, 'mutation($input: ProductDeleteInput!) { productDelete(input: $input) { deletedProductId userErrors { field message } } }', { input: { id: op.productId } });
    const err = userErrors(d.productDelete.userErrors);
    if (err) throw new Error(err);
    return;
  }
  if (op.type === 'product') {
    if (!GID.test(op.productId)) throw new Error('Невалиден ID на продукт');
    const f = op.fields || {};
    const input = { id: op.productId };
    for (const k of ['title', 'descriptionHtml', 'vendor', 'productType']) {
      if (typeof f[k] === 'string') input[k] = f[k];
    }
    if (Array.isArray(f.tags)) input.tags = f.tags.map(String);
    if (f.status) {
      if (!STATUSES.includes(f.status)) throw new Error('Невалиден статус');
      input.status = f.status;
    }
    const d = await gql(store,
      `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id } userErrors { field message } } }`,
      { product: input });
    const err = userErrors(d.productUpdate.userErrors);
    if (err) throw new Error(err);
    return;
  }
  if (op.type === 'variants') {
    if (!GID.test(op.productId)) throw new Error('Невалиден ID на продукт');
    const variants = (op.variants || []).map((v) => {
      if (!GID.test(v.id)) throw new Error('Невалиден ID на вариант');
      const o = { id: v.id };
      if (v.price !== undefined) o.price = String(v.price);
      if (v.compareAtPrice !== undefined) o.compareAtPrice = v.compareAtPrice === null ? null : String(v.compareAtPrice);
      return o;
    });
    const d = await gql(store,
      `mutation($pid: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $pid, variants: $v) { userErrors { field message } } }`,
      { pid: op.productId, v: variants });
    const err = userErrors(d.productVariantsBulkUpdate.userErrors);
    if (err) throw new Error(err);
    return;
  }
  throw new Error('Непозната операция');
}

async function applyOps(operations) {
  productsCache = null;
  const stores = await loadStores();
  const byId = new Map(stores.map((s) => [s.id, s]));
  const groups = new Map();
  operations.forEach((op, i) => {
    if (!groups.has(op.storeId)) groups.set(op.storeId, []);
    groups.get(op.storeId).push({ op, i });
  });
  const results = new Array(operations.length);
  await Promise.all([...groups.entries()].map(async ([storeId, list]) => {
    const store = byId.get(storeId);
    await mapPool(list, 3, async ({ op, i }) => {
      const base = { storeId, label: op.label || '' };
      if (!store) { results[i] = { ...base, ok: false, error: 'Непознат магазин' }; return; }
      try { await runOp(store, op); results[i] = { ...base, ok: true }; }
      catch (e) { results[i] = { ...base, ok: false, error: e.message }; }
    });
  }));
  const nm = (id) => byId.get(id)?.name || id;
  operations.forEach((op, i) => {
    const r = results[i], isPrice = op.type === 'variants';
    if (op.type === 'inventory') { logEvent(r.ok ? 'info' : 'error', 'inventory', `${nm(op.storeId)} — ${op.label || op.productId}: наличност ${{ set: 'зададена на', add: '+', sub: '−' }[op.mode]} ${op.qty}${r.ok ? '' : ': ГРЕШКА ' + r.error}`, { productId: op.productId, mode: op.mode, qty: op.qty }); return; }
    if (op.type === 'delete') { logEvent(r.ok ? 'warn' : 'error', 'delete', `${nm(op.storeId)} — ИЗТРИТ продукт „${op.label || op.productId}“${r.ok ? '' : ': ГРЕШКА ' + r.error}`, { productId: op.productId }); return; }
    const detail = isPrice
      ? { storeId: op.storeId, productId: op.productId, variants: (op.variants || []).slice(0, 25) }
      : { storeId: op.storeId, productId: op.productId, fields: op.fields };
    logEvent(r.ok ? 'info' : 'error', isPrice ? 'price' : 'edit',
      `${nm(op.storeId)} — ${op.label || op.productId}: ${r.ok ? (isPrice ? `цени на ${(op.variants || []).length} вар.` : 'продуктът е променен') : 'ГРЕШКА ' + r.error}`, detail);
  });
  if (operations.length) {
    const bad = results.filter((r) => !r.ok).length;
    logEvent(bad ? 'warn' : 'info', 'apply', `Приложени операции: ${operations.length - bad}/${operations.length}`);
  }
  return results;
}

// ---------- създаване ----------
async function createInStore(store, p, price) {
  const input = {
    title: p.title,
    status: STATUSES.includes(p.status) ? p.status : 'DRAFT',
    descriptionHtml: p.descriptionHtml || '',
    vendor: p.vendor || '',
    productType: p.productType || '',
    tags: Array.isArray(p.tags) ? p.tags : [],
  };
  if (p.handle) input.handle = p.handle;
  const media = (p.imageUrls || []).filter((u) => /^https:\/\//i.test(u))
    .map((u) => ({ originalSource: u, mediaContentType: 'IMAGE', alt: p.title }));
  const d = await gql(store,
    `mutation($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
       productCreate(product: $product, media: $media) {
         product { id handle variants(first: 1) { nodes { id } } }
         userErrors { field message }
       } }`,
    { product: input, media: media.length ? media : null });
  const err = userErrors(d.productCreate.userErrors);
  if (err) throw new Error(err);
  const prod = d.productCreate.product;
  const variantId = prod.variants.nodes[0]?.id;
  if (variantId && (price?.price || p.sku)) {
    const v = { id: variantId };
    if (price?.price) v.price = String(price.price);
    if (price?.compareAt) v.compareAtPrice = String(price.compareAt);
    if (p.sku) v.inventoryItem = { sku: p.sku };
    const d2 = await gql(store,
      `mutation($pid: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $pid, variants: $v) { userErrors { field message } } }`,
      { pid: prod.id, v: [v] });
    const err2 = userErrors(d2.productVariantsBulkUpdate.userErrors);
    if (err2) throw new Error(`Продуктът е създаден, но цената/SKU не се записа: ${err2}`);
  }
}

async function createProduct(body) {
  const stores = await loadStores();
  const p = body.product || {};
  if (!p.title || !String(p.title).trim()) throw new HttpError(400, 'Липсва заглавие');
  const ids = body.storeIds || [];
  return Promise.all(ids.map(async (id) => {
    const store = stores.find((s) => s.id === id);
    if (!store) return { storeId: id, ok: false, error: 'Непознат магазин' };
    try { await createInStore(store, p, body.prices?.[id]); return { storeId: id, ok: true }; }
    catch (e) { return { storeId: id, ok: false, error: e.message }; }
  }));
}

// ---------- файлове с данни и настройки ----------
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const CAMPAIGNS_FILE = path.join(DATA_DIR, 'campaigns.json');
const ENV_API_VERSION = Boolean(process.env.SHOPIFY_API_VERSION);
const DEFAULT_SETTINGS = { apiVersion: API_VERSION, groups: [], pricing: { base: 'EUR', rules: {} }, npDefaults: { taxable: false, tracked: true, continueSelling: false, physical: true, pubMode: 'online' }, pageSize: 50, defaultKeepCompare: true, defaultRound99: false };
let settings = { ...DEFAULT_SETTINGS };

async function readFileJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeFileJson(file, data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), { mode: 0o600 });
}
function sanitizeSettings(b = {}) {
  const out = {};
  if (typeof b.apiVersion === 'string' && /^\d{4}-\d{2}$/.test(b.apiVersion)) out.apiVersion = b.apiVersion;
  if ([25, 50, 100].includes(Number(b.pageSize))) out.pageSize = Number(b.pageSize);
  if (typeof b.defaultKeepCompare === 'boolean') out.defaultKeepCompare = b.defaultKeepCompare;
  if (typeof b.defaultRound99 === 'boolean') out.defaultRound99 = b.defaultRound99;
  if (b.npDefaults && typeof b.npDefaults === 'object') {
    const d = b.npDefaults;
    out.npDefaults = {
      taxable: !!d.taxable, tracked: !!d.tracked, continueSelling: !!d.continueSelling, physical: !!d.physical,
      pubMode: ['online', 'all', 'none'].includes(d.pubMode) ? d.pubMode : 'online',
    };
  }
  if (b.pricing && typeof b.pricing === 'object') {
    const base = String(b.pricing.base || 'EUR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'EUR';
    const rules = {};
    const num = (v, lo, hi) => { const n = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(n) ? '' : Math.min(hi, Math.max(lo, n)); };
    for (const [id, r] of Object.entries(b.pricing.rules && typeof b.pricing.rules === 'object' ? b.pricing.rules : {}).slice(0, 100)) {
      if (!r || typeof r !== 'object') continue;
      rules[String(id).slice(0, 60)] = {
        mode: ['none', 'mult', 'formula'].includes(r.mode) ? r.mode : 'none',
        fx: num(r.fx, 0, 1e7), mult: num(r.mult, 0, 1e4), ship: num(r.ship, 0, 1e7), ads: num(r.ads, 0, 90),
        round: ['none', '.99', '.95', '.90', 'int', '10', '100'].includes(r.round) ? r.round : 'none',
      };
    }
    out.pricing = { base, rules };
  }
  if (Array.isArray(b.groups)) {
    out.groups = b.groups.slice(0, 30).map((g) => ({
      id: String(g?.id || '').slice(0, 40) || Math.random().toString(36).slice(2, 10),
      name: String(g?.name || '').trim().slice(0, 40),
      storeIds: Array.isArray(g?.storeIds) ? g.storeIds.map(String).slice(0, 100) : [],
    })).filter((g) => g.name && g.storeIds.length);
  }
  return out;
}
async function loadSettings() {
  settings = { ...DEFAULT_SETTINGS, ...sanitizeSettings(await readFileJson(SETTINGS_FILE, {})) };
  if (!ENV_API_VERSION) API_VERSION = settings.apiVersion;
}
async function updateSettings(b) {
  const clean = sanitizeSettings(b);
  settings = { ...settings, ...clean };
  await writeFileJson(SETTINGS_FILE, settings);
  logEvent('info', 'settings', `Запазени настройки: ${Object.keys(clean).join(', ') || '—'}`);
  if (!ENV_API_VERSION) API_VERSION = settings.apiVersion;
  return settings;
}

// ---------- достъп до магазин: промяна и тест ----------
async function testStore(store) {
  const shop = (await gql(store, '{ shop { name currencyCode } }')).shop;
  return { shopName: shop.name, currency: shop.currencyCode };
}
async function patchStore(id, b) {
  const stores = await loadStores();
  const cur = stores.find((s) => s.id === id);
  if (!cur) throw new HttpError(404, 'Непознат магазин');
  const next = { ...cur };
  if (typeof b.name === 'string' && b.name.trim()) next.name = b.name.trim();
  if (b.token) { next.token = String(b.token).trim(); delete next.clientId; delete next.clientSecret; }
  else if (b.clientId && b.clientSecret) {
    next.clientId = String(b.clientId).trim(); next.clientSecret = String(b.clientSecret).trim(); delete next.token;
  }
  if (next.token !== cur.token || next.clientId !== cur.clientId || next.clientSecret !== cur.clientSecret) {
    tokenCache.delete(id);
    try { await testStore(next); } catch (e) { throw new HttpError(400, `Връзката не успя: ${e.message}`); }
  }
  stores[stores.indexOf(cur)] = next;
  await saveStores(stores);
  return publicStore(next);
}

// ---------- кампании (насрочени промоции) ----------
const campaignBusy = new Set();
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const loadCampaigns = () => readFileJson(CAMPAIGNS_FILE, []);
const saveCampaigns = (l) => writeFileJson(CAMPAIGNS_FILE, l);

async function mutateCampaign(id, fn) {
  const list = await loadCampaigns();
  const c = list.find((x) => x.id === id);
  if (!c) throw new HttpError(404, 'Няма такава кампания');
  fn(c);
  await saveCampaigns(list);
  return c;
}
const clog = (c, msg) => {
  (c.log ||= []).push({ at: new Date().toISOString(), msg }); c.log = c.log.slice(-60);
  logEvent(/Грешка|не бяха/.test(msg) ? 'error' : 'info', 'campaign', `${c.name || c.id}: ${msg}`);
};
const discounted = (old, pct, round99) => {
  let n = old * (1 - pct / 100);
  if (round99 && n >= 1) n = Math.floor(n) + 0.99;
  return r2(n);
};
const publicCampaign = (c) => ({ ...c, snapshotCount: (c.snapshot || []).length, snapshot: undefined });

function validateCampaign(b, stores) {
  const name = String(b.name || '').trim();
  if (!name) throw new HttpError(400, 'Липсва име на кампанията');
  const percent = Number(b.percent);
  if (!(percent >= 1 && percent <= 95)) throw new HttpError(400, 'Отстъпката трябва да е между 1% и 95%');
  const handles = [...new Set((b.handles || []).map(String))];
  if (!handles.length) throw new HttpError(400, 'Избери поне един продукт');
  const storeIds = (b.storeIds || []).filter((id) => stores.some((s) => s.id === id));
  if (!storeIds.length) throw new HttpError(400, 'Избери поне един магазин');
  const date = (v) => { if (!v) return null; const t = Date.parse(v); if (Number.isNaN(t)) throw new HttpError(400, 'Невалидна дата'); return new Date(t).toISOString(); };
  const startsAt = date(b.startsAt), endsAt = date(b.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) throw new HttpError(400, 'Краят трябва да е след началото');
  return { name, percent, round99: Boolean(b.round99), handles, storeIds, startsAt, endsAt };
}

async function startCampaign(id) {
  if (campaignBusy.has(id)) throw new HttpError(409, 'Кампанията се обработва в момента');
  campaignBusy.add(id);
  try {
    const c0 = (await loadCampaigns()).find((x) => x.id === id);
    if (!c0) throw new HttpError(404, 'Няма такава кампания');
    if (c0.status === 'active') throw new HttpError(400, 'Кампанията вече е активна');
    const stores = (await loadStores()).filter((s) => c0.storeIds.includes(s.id));
    const handles = new Set(c0.handles);
    const snapshot = [], ops = [], notes = [];
    await mapPool(stores, 4, async (store) => {
      let prods;
      try { prods = (await fetchStoreProducts(store)).products; }
      catch (e) { notes.push(`${store.name}: ${e.message}`); return; }
      for (const p of prods) {
        if (!handles.has(p.handle)) continue;
        if (p.variantsTruncated) { notes.push(`${store.name}: ${p.handle} има над 20 варианта — пропуснат`); continue; }
        const variants = [];
        for (const v of p.variants) {
          const old = Number(v.price), np = discounted(old, c0.percent, c0.round99);
          if (!(np < old)) continue;
          snapshot.push({ storeId: store.id, productId: p.id, variantId: v.id, price: v.price, compareAt: v.compareAtPrice });
          variants.push({ id: v.id, price: np.toFixed(2), compareAtPrice: old.toFixed(2) });
        }
        if (variants.length) ops.push({ storeId: store.id, type: 'variants', productId: p.id, label: p.title, variants });
      }
    });
    await mutateCampaign(id, (c) => {
      c.snapshot = snapshot; c.status = 'active'; c.startedAt = new Date().toISOString();
      notes.forEach((n) => clog(c, n)); clog(c, `Стартирана: ${ops.length} продукта в ${stores.length} магазина`);
    });
    const results = await applyOps(ops);
    const bad = results.filter((r) => !r.ok);
    return await mutateCampaign(id, (c) => {
      bad.forEach((r) => clog(c, `Грешка (${r.label}): ${r.error}`));
      clog(c, `Приложени: ${results.length - bad.length}/${results.length}`);
    });
  } finally { campaignBusy.delete(id); }
}

async function endCampaign(id) {
  if (campaignBusy.has(id)) throw new HttpError(409, 'Кампанията се обработва в момента');
  campaignBusy.add(id);
  try {
    const c0 = (await loadCampaigns()).find((x) => x.id === id);
    if (!c0) throw new HttpError(404, 'Няма такава кампания');
    if (c0.status !== 'active' && c0.status !== 'error') throw new HttpError(400, 'Кампанията не е активна');
    const groups = new Map();
    for (const s of c0.snapshot || []) {
      const k = `${s.storeId}|${s.productId}`;
      if (!groups.has(k)) groups.set(k, { storeId: s.storeId, type: 'variants', productId: s.productId, label: s.productId, variants: [] });
      groups.get(k).variants.push({ id: s.variantId, price: s.price, compareAtPrice: s.compareAt ?? null });
    }
    const results = await applyOps([...groups.values()]);
    const bad = results.filter((r) => !r.ok);
    return await mutateCampaign(id, (c) => {
      bad.forEach((r) => clog(c, `Грешка при връщане: ${r.error}`));
      if (bad.length) { c.status = 'error'; clog(c, 'Част от цените не бяха върнати — опитай отново'); }
      else { c.status = 'ended'; c.endedAt = new Date().toISOString(); clog(c, 'Приключена: старите цени са върнати'); }
    });
  } finally { campaignBusy.delete(id); }
}

async function schedulerTick() {
  try {
    const now = Date.now();
    for (const c of await loadCampaigns()) {
      if (c.status === 'scheduled' && c.startsAt && Date.parse(c.startsAt) <= now) await startCampaign(c.id).catch((e) => logEvent('error', 'campaign', `Автоматичен старт неуспешен: ${e.message}`, { id: c.id }));
      else if (c.status === 'active' && c.endsAt && Date.parse(c.endsAt) <= now) await endCampaign(c.id).catch((e) => logEvent('error', 'campaign', `Автоматичен край неуспешен: ${e.message}`, { id: c.id }));
    }
  } catch (e) { logEvent('error', 'campaign', `scheduler: ${e.message}`); }
}

// ---------- кодове за отстъпка ----------
const DISCOUNT_QUERY = `
query($cursor: String) {
  discountNodes(first: 50, after: $cursor, sortKey: CREATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes { id discount {
      __typename
      ... on DiscountCodeBasic {
        title status startsAt endsAt usageLimit asyncUsageCount appliesOncePerCustomer
        codes(first: 1) { nodes { code } }
        customerGets { value { __typename ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount currencyCode } } } }
      }
    } }
  }
}`;
async function fetchStoreDiscounts(store) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 4; i++) {
    const d = await gql(store, DISCOUNT_QUERY, { cursor });
    for (const n of d.discountNodes.nodes) {
      const x = n.discount;
      if (x.__typename !== 'DiscountCodeBasic') continue;
      const val = x.customerGets?.value;
      out.push({
        id: n.id, code: x.codes.nodes[0]?.code || x.title, title: x.title, status: x.status,
        startsAt: x.startsAt, endsAt: x.endsAt, limit: x.usageLimit, used: x.asyncUsageCount, once: !!x.appliesOncePerCustomer,
        kind: val?.__typename === 'DiscountPercentage' ? 'percent' : 'amount',
        value: val?.percentage !== undefined ? Math.round(val.percentage * 10000) / 100 : Number(val?.amount?.amount || 0),
        currency: val?.amount?.currencyCode || '',
      });
    }
    if (!d.discountNodes.pageInfo.hasNextPage) break;
    cursor = d.discountNodes.pageInfo.endCursor;
  }
  return out;
}
async function listDiscounts() {
  const stores = await loadStores();
  const results = await Promise.all(stores.map(async (s) => {
    try { return { store: s, items: await fetchStoreDiscounts(s) }; }
    catch (e) {
      const hint = /access denied|scope|permission/i.test(e.message) ? ' Добави правата read_discounts и write_discounts към приложението.' : '';
      return { store: s, items: [], error: e.message + hint };
    }
  }));
  const byCode = new Map();
  for (const r of results) for (const it of r.items) {
    const k = it.code.toUpperCase();
    if (!byCode.has(k)) byCode.set(k, { code: it.code, title: it.title, stores: {} });
    byCode.get(k).stores[r.store.id] = it;
  }
  return {
    stores: results.map((r) => ({ id: r.store.id, name: r.store.name, error: r.error || null })),
    discounts: [...byCode.values()],
  };
}
async function createDiscount(b) {
  const code = String(b.code || '').trim();
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) throw new HttpError(400, 'Кодът трябва да е 3–40 символа: букви, цифри, _ или -');
  const value = Number(b.value);
  const percent = b.type === 'percent';
  if (percent ? !(value > 0 && value <= 100) : !(value > 0)) throw new HttpError(400, 'Невалидна стойност на отстъпката');
  const date = (v) => { if (!v) return null; const t = Date.parse(v); if (Number.isNaN(t)) throw new HttpError(400, 'Невалидна дата'); return new Date(t).toISOString(); };
  const input = {
    title: String(b.title || code).trim() || code, code,
    startsAt: date(b.startsAt) || new Date().toISOString(), endsAt: date(b.endsAt),
    usageLimit: b.usageLimit ? Math.max(1, Math.floor(Number(b.usageLimit))) : null,
    appliesOncePerCustomer: Boolean(b.oncePerCustomer),
    customerSelection: { all: true },
    customerGets: {
      value: percent ? { percentage: value / 100 } : { discountAmount: { amount: String(value), appliesOnEachItem: false } },
      items: { all: true },
    },
    combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: true },
  };
  const stores = await loadStores();
  return Promise.all((b.storeIds || []).map(async (id) => {
    const store = stores.find((s) => s.id === id);
    if (!store) return { storeId: id, ok: false, error: 'Непознат магазин' };
    try {
      const d = await gql(store,
        `mutation($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message } } }`, { d: input });
      const err = userErrors(d.discountCodeBasicCreate.userErrors);
      if (err) throw new Error(err);
      return { storeId: id, ok: true, label: code };
    } catch (e) { return { storeId: id, ok: false, label: code, error: e.message }; }
  }));
}
const DGID = /^gid:\/\/shopify\/DiscountCodeNode\/\d+$/;
async function discountAction(items, action) {
  const stores = await loadStores();
  const MUT = {
    delete: [`mutation($id: ID!) { discountCodeDelete(id: $id) { userErrors { field message } } }`, 'discountCodeDelete'],
    activate: [`mutation($id: ID!) { discountCodeActivate(id: $id) { userErrors { field message } } }`, 'discountCodeActivate'],
    deactivate: [`mutation($id: ID!) { discountCodeDeactivate(id: $id) { userErrors { field message } } }`, 'discountCodeDeactivate'],
  }[action];
  if (!MUT) throw new HttpError(400, 'Непознато действие');
  return Promise.all((items || []).map(async (it) => {
    const store = stores.find((s) => s.id === it.storeId);
    if (!store || !DGID.test(it.id)) return { storeId: it.storeId, ok: false, error: 'Невалиден запис' };
    try {
      const d = await gql(store, MUT[0], { id: it.id });
      const err = userErrors(d[MUT[1]].userErrors);
      if (err) throw new Error(err);
      return { storeId: it.storeId, ok: true };
    } catch (e) { return { storeId: it.storeId, ok: false, error: e.message }; }
  }));
}

async function updateDiscounts(b) {
  const date = (v) => { if (!v) return null; const t = Date.parse(v); if (Number.isNaN(t)) throw new HttpError(400, 'Невалидна дата'); return new Date(t).toISOString(); };
  const input = {};
  if (b.code != null) {
    const code = String(b.code).trim();
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) throw new HttpError(400, 'Кодът трябва да е 3–40 символа: букви, цифри, _ или -');
    input.code = code;
  }
  if (b.title != null) input.title = String(b.title).trim() || input.code || 'Отстъпка';
  if ('startsAt' in b) { const s = date(b.startsAt); if (s) input.startsAt = s; }
  if ('endsAt' in b) input.endsAt = date(b.endsAt);
  if ('usageLimit' in b) input.usageLimit = b.usageLimit ? Math.max(1, Math.floor(Number(b.usageLimit))) : null;
  if ('oncePerCustomer' in b) input.appliesOncePerCustomer = Boolean(b.oncePerCustomer);
  if (b.value != null && b.value !== '') {
    const value = Number(b.value), percent = b.type === 'percent';
    if (percent ? !(value > 0 && value <= 100) : !(value > 0)) throw new HttpError(400, 'Невалидна стойност на отстъпката');
    input.customerGets = { value: percent ? { percentage: value / 100 } : { discountAmount: { amount: String(value), appliesOnEachItem: false } }, items: { all: true } };
  }
  if (!Object.keys(input).length) throw new HttpError(400, 'Няма промени');
  if (input.startsAt && input.endsAt && Date.parse(input.endsAt) <= Date.parse(input.startsAt)) throw new HttpError(400, 'Краят трябва да е след началото');
  const stores = await loadStores();
  return Promise.all((b.items || []).map(async (it) => {
    const store = stores.find((s) => s.id === it.storeId);
    if (!store || !DGID.test(it.id)) return { storeId: it.storeId, ok: false, error: 'Невалиден запис' };
    try {
      const d = await gql(store, `mutation($id: ID!, $d: DiscountCodeBasicInput!) { discountCodeBasicUpdate(id: $id, basicCodeDiscount: $d) { userErrors { field message } } }`, { id: it.id, d: input });
      const err = userErrors(d.discountCodeBasicUpdate.userErrors);
      if (err) throw new Error(err);
      return { storeId: it.storeId, ok: true, label: input.code || it.label };
    } catch (e) { return { storeId: it.storeId, ok: false, label: it.label, error: e.message }; }
  }));
}

// ---------- пълно създаване на продукт (като в Shopify Admin) ----------
const WEIGHT_UNITS = ['KILOGRAMS', 'GRAMS', 'POUNDS', 'OUNCES'];
const numOrNull = (v) => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

async function stagedUpload(store, f) {
  const mime = /^image\/(png|jpe?g|gif|webp|avif|heic)$/i.test(f.mime || '') ? f.mime : null;
  if (!mime) throw new Error('неподдържан формат на снимка');
  const buf = Buffer.from(String(f.data || ''), 'base64');
  if (!buf.length || buf.length > 20_000_000) throw new Error('невалиден или твърде голям файл (макс. 20 MB)');
  const filename = String(f.name || 'image').replace(/[^\w.-]+/g, '_').slice(0, 80);
  const d = await gql(store,
    `mutation($input: [StagedUploadInput!]!) { stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { field message } } }`,
    { input: [{ filename, mimeType: mime, httpMethod: 'POST', resource: 'IMAGE', fileSize: String(buf.length) }] });
  const err = userErrors(d.stagedUploadsCreate.userErrors);
  if (err) throw new Error(err);
  const t = d.stagedUploadsCreate.stagedTargets[0];
  let lastErr;
  for (let a = 0; a < 3; a++) {
    try {
      const fd = new FormData();
      for (const p of t.parameters) fd.append(p.name, p.value);
      fd.append('file', new Blob([buf], { type: mime }), filename);
      const r = await fetch(t.url, { method: 'POST', body: fd, signal: AbortSignal.timeout(180_000) });
      if (!r.ok) throw new Error(`качването не успя (${r.status})`);
      return t.resourceUrl;
    } catch (e) {
      lastErr = e;
      logEvent('warn', 'shopify', `${store.name}: качване на „${filename}“ — опит ${a + 1} неуспешен (${e.cause?.code || e.message})`);
      await sleep(1500 * (a + 1));
    }
  }
  throw new Error(`${lastErr.cause?.code || lastErr.message}`);
}

function variantFields(v) {
  const o = { price: String(numOrNull(v.price) ?? 0), taxable: v.taxable !== false, inventoryPolicy: v.continueSelling ? 'CONTINUE' : 'DENY' };
  if (numOrNull(v.compareAt) !== null) o.compareAtPrice = String(numOrNull(v.compareAt));
  if (v.barcode) o.barcode = String(v.barcode);
  const item = { tracked: Boolean(v.tracked), requiresShipping: v.requiresShipping !== false };
  if (v.sku) item.sku = String(v.sku);
  if (numOrNull(v.cost) !== null) item.cost = String(numOrNull(v.cost));
  if (item.requiresShipping && numOrNull(v.weight) !== null && WEIGHT_UNITS.includes(v.weightUnit)) {
    item.measurement = { weight: { value: numOrNull(v.weight), unit: v.weightUnit } };
  }
  o.inventoryItem = item;
  return o;
}

const PUB_QUERIES = [
  '{ publications(first: 50) { nodes { id name } } }',
  '{ publications(first: 50) { nodes { id catalog { title } } } }',
];
async function fetchPublications(store) {
  let lastErr;
  for (const q of PUB_QUERIES) {
    try { return (await gql(store, q)).publications.nodes.map((n) => ({ id: n.id, name: n.name || n.catalog?.title || n.id })); }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}
const VARIANTS_Q = `query($id: ID!) { product(id: $id) { handle variants(first: 100) { nodes { id selectedOptions { name value } inventoryItem { id } } } } }`;
const vKey = (vals) => vals.join('\u0001');

async function createFullInStore(store, p, override, ctx = { step() {}, fail() {}, finish() {} }) {
  const warnings = [];
  const options = (p.options || []).filter((o) => o.name && o.values?.length).slice(0, 3);
  const wanted = (p.variants || []).slice(0, 100).map((v) => ({ ...v }));
  if (!wanted.length) wanted.push({ optionValues: [] });
  if (override && !options.length) {
    if (override.price !== undefined && override.price !== '') wanted[0].price = override.price;
    if (override.compareAt !== undefined) wanted[0].compareAt = override.compareAt;
  }
  if (override?.variantPrices && options.length) {
    for (const v of wanted) {
      const o = override.variantPrices[vKey(v.optionValues || [])];
      if (!o) continue;
      if (o.price !== undefined && o.price !== '') v.price = o.price;
      if (o.compareAt !== undefined) v.compareAt = o.compareAt;
    }
  }

  let collectionsToJoin = [];
  if ((p.collectionHandles || []).length) {
    ctx.step('Колекции');
    try {
      const d = await gql(store, '{ collections(first: 250, query: "collection_type:custom") { nodes { id handle } } }');
      const map = new Map(d.collections.nodes.map((c) => [c.handle, c.id]));
      for (const h of p.collectionHandles) { if (map.has(h)) collectionsToJoin.push(map.get(h)); else warnings.push(`колекция „${h}“ не е намерена`); }
    } catch (e) { warnings.push(`колекции: ${e.message}`); }
  }
  const media = [], slotIdx = [];
  const sh = ctx.shared || {};
  if ((p.media || []).length) ctx.step(sh.cdn?.some(Boolean) ? `Снимки от CDN на Shopify (${p.media.length})` : `Качване на снимки (${p.media.length})`);
  const slots = await Promise.all((p.media || []).map(async (m, i) => {
    try {
      if (m.type === 'url' && /^https:\/\//i.test(m.url || '')) return { originalSource: m.url, mediaContentType: 'IMAGE', alt: p.title };
      if (m.type === 'file') return { originalSource: sh.cdn?.[i] || await stagedUpload(store, m), mediaContentType: 'IMAGE', alt: p.title };
    } catch (e) { warnings.push(`снимка „${m.name || m.url}“: ${e.message}`); }
    return null;
  }));
  slots.forEach((s, i) => { if (s) { media.push(s); slotIdx.push(i); } });

  ctx.step('Създаване на продукта');
  const input = {
    title: p.title,
    status: STATUSES.includes(p.status) ? p.status : 'DRAFT',
    descriptionHtml: p.descriptionHtml || '',
    vendor: p.vendor || '', productType: p.productType || '',
    tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
  };
  if (p.handle) input.handle = p.handle;
  if (p.seoTitle || p.seoDescription) input.seo = { title: p.seoTitle || null, description: p.seoDescription || null };
  if (/^gid:\/\/shopify\/TaxonomyCategory\//.test(p.categoryId || '')) input.category = p.categoryId;
  if (collectionsToJoin.length) input.collectionsToJoin = collectionsToJoin;
  if (options.length) input.productOptions = options.map((o) => ({ name: o.name, values: o.values.map((n) => ({ name: n })) }));

  const createOnce = async () => {
    const d = await gql(store,
      `mutation($product: ProductCreateInput!, $media: [CreateMediaInput!]) { productCreate(product: $product, media: $media) { product { id handle } userErrors { field message } } }`,
      { product: input, media: media.length ? media : null });
    const err = userErrors(d.productCreate.userErrors);
    if (err) throw new Error(err);
    return d.productCreate.product;
  };
  let prod;
  try { prod = await createOnce(); }
  catch (e) {
    if (!/Мрежова грешка|не отговаря/.test(e.message)) throw e;
    // връзката се е скъсала — продуктът може да е създаден; проверяваме, за да няма дубликат
    await sleep(2500);
    const ex = p.handle ? (await gql(store, 'query($h: String!) { productByIdentifier(identifier: { handle: $h }) { id handle } }', { h: p.handle }).catch(() => null))?.productByIdentifier : null;
    prod = ex || await createOnce();
  }

  // първият магазин подава адресите на снимките към останалите (те ги теглят директно от CDN на Shopify)
  if (ctx.onProduct) ctx.onProduct(store, prod.id, p, slotIdx);
  ctx.step(`Варианти и цени (${wanted.length})`);
  try {
    const existing = (await gql(store, VARIANTS_Q, { id: prod.id })).product.variants.nodes;
    const byKey = new Map();
    if (options.length) existing.forEach((n) => byKey.set(vKey(n.selectedOptions.map((s) => s.value)), n.id));
    else if (existing[0]) byKey.set('', existing[0].id);
    const toUpdate = [], toCreate = [];
    for (const v of wanted) {
      const key = vKey(v.optionValues || []);
      const f = variantFields(v);
      if (byKey.has(key)) toUpdate.push({ id: byKey.get(key), ...f });
      else toCreate.push({ ...f, optionValues: (v.optionValues || []).map((val, i) => ({ optionName: options[i]?.name, name: val })) });
    }
    if (toUpdate.length) {
      const r = await gql(store, `mutation($pid: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $pid, variants: $v) { userErrors { field message } } }`, { pid: prod.id, v: toUpdate });
      const e1 = userErrors(r.productVariantsBulkUpdate.userErrors); if (e1) warnings.push(`варианти: ${e1}`);
    }
    for (let i = 0; i < toCreate.length; i += 100) {
      const r = await gql(store, `mutation($pid: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkCreate(productId: $pid, variants: $v) { userErrors { field message } } }`, { pid: prod.id, v: toCreate.slice(i, i + 100) });
      const e2 = userErrors(r.productVariantsBulkCreate.userErrors); if (e2) warnings.push(`нови варианти: ${e2}`);
    }

    // наличности
    const stock = wanted.filter((v) => v.tracked && (numOrNull(v.quantity) || 0) > 0);
    if (stock.length) {
      ctx.step('Наличности');
      try {
        const after = (await gql(store, VARIANTS_Q, { id: prod.id })).product.variants.nodes;
        const items = new Map(after.map((n) => [options.length ? vKey(n.selectedOptions.map((s) => s.value)) : '', n.inventoryItem.id]));
        const loc = (await gql(store, '{ locations(first: 1) { nodes { id } } }')).locations.nodes[0]?.id;
        if (!loc) throw new Error('няма локация');
        const quantities = stock.map((v) => ({ inventoryItemId: items.get(vKey(v.optionValues || [])), locationId: loc, quantity: Math.floor(numOrNull(v.quantity)), changeFromQuantity: null })).filter((q) => q.inventoryItemId);
        const r = await gql(store, `mutation($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) @idempotent(key: "${crypto.randomUUID()}") { userErrors { field message } } }`,
          { input: { name: 'available', reason: 'correction', quantities } });
        const e3 = userErrors(r.inventorySetQuantities.userErrors); if (e3) warnings.push(`наличности: ${e3}`);
      } catch (e) { warnings.push(`наличности: ${e.message}`); }
    }
  } catch (e) { warnings.push(`варианти и цени: ${e.message}`); }

  if ((p.attributes || []).length || (p.metafields || []).length) ctx.step('Атрибути и metafields');
  await applyMetafields(store, prod.id, p, warnings);

  // публикуване
  if ((p.publications || []).length) {
    ctx.step('Публикуване в канали');
    try {
      const pubs = await fetchPublications(store);
      const want = new Set(p.publications.map((n) => String(n).toLowerCase()));
      const ids = pubs.filter((x) => want.has(x.name.toLowerCase())).map((x) => ({ publicationId: x.id }));
      if (ids.length) {
        const r = await gql(store, `mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`, { id: prod.id, input: ids });
        const e4 = userErrors(r.publishablePublish.userErrors); if (e4) warnings.push(`публикуване: ${e4}`);
      }
    } catch (e) { warnings.push(`публикуване: ${e.message}`); }
  }
  return { productId: prod.id, handle: prod.handle, warnings };
}


// ---------- задачи: създаване на продукт с прогрес по магазини ----------
const jobs = new Map();
function jobCtx(entry) {
  const closeLast = (status, msg) => {
    const c = entry.steps[entry.steps.length - 1];
    if (c && c.status === 'running') { c.status = status; c.ms = Date.now() - c.t0; if (msg) c.msg = msg; }
  };
  return {
    step(name) { closeLast('done'); entry.steps.push({ name, status: 'running', t0: Date.now() }); entry.step = name; },
    fail(msg) { closeLast('error', msg); },
    finish() { closeLast('done'); entry.step = ''; },
  };
}
function publicJob(j) {
  return {
    id: j.id, title: j.title, startedAt: j.startedAt, endedAt: j.endedAt || null, done: j.done, error: j.error || null, now: Date.now(),
    stores: j.stores.map((s) => ({
      storeId: s.storeId, name: s.name, status: s.status, step: s.step, warnings: s.warnings, notes: s.notes || [], error: s.error || null, handle: s.handle || null, productId: s.productId || null,
      startedAt: s.startedAt || null, endedAt: s.endedAt || null,
      steps: s.steps.map((x) => ({ name: x.name, status: x.status, msg: x.msg || null, ms: x.ms ?? (x.status === 'running' ? Date.now() - x.t0 : 0) })),
    })),
  };
}
// пробен режим (без Shopify): симулира стъпките, за да се тества прогрес прозорецът
async function dryRunCreate(ctx, i) {
  for (const s of ['Качване на снимки (3)', 'Създаване на продукта', 'Варианти и цени (35)', 'Публикуване в канали']) { ctx.step(s); await sleep(700 + (i % 3) * 400); }
  if (i === 3) throw new Error('Мрежова грешка (ECONNRESET)');
  return { handle: 'test', warnings: i === 5 ? ['снимка „1.png“: fetch failed'] : [] };
}
// чака Shopify да обработи снимките и връща публичните им CDN адреси (по индекс на снимката във формата)
async function pollCdnUrls(store, productId, total, slotIdx) {
  const out = new Array(total).fill(null);
  const t0 = Date.now();
  while (Date.now() - t0 < 120_000) {
    const d = await gql(store, 'query($id: ID!) { product(id: $id) { media(first: 20) { nodes { ... on MediaImage { image { url } } } } } }', { id: productId });
    const nodes = d.product?.media?.nodes || [];
    slotIdx.forEach((orig, k) => { const u = nodes[k]?.image?.url; if (u) out[orig] = u; });
    if (slotIdx.every((orig) => out[orig])) return out;
    await sleep(1000);
  }
  return out;
}
async function startCreateJob(body) {
  productsCache = null;
  const stores = await loadStores();
  const p = body.product || {};
  if (!p.title || !String(p.title).trim()) throw new HttpError(400, 'Липсва заглавие');
  const ids = [...new Set(body.storeIds || [])].filter((id) => stores.some((s) => s.id === id));
  if (!ids.length) throw new HttpError(400, 'Няма избрани магазини');
  const job = {
    id: crypto.randomUUID(), title: String(p.title), startedAt: Date.now(), done: false,
    stores: ids.map((id) => ({ storeId: id, name: stores.find((s) => s.id === id).name, status: 'waiting', step: '', steps: [], warnings: [] })),
  };
  jobs.set(job.id, job);
  if (jobs.size > 20) jobs.delete(jobs.keys().next().value);
  logEvent('info', 'product', `Стартирано създаване на „${job.title}“ в ${ids.length} магазина`);
  (async () => {
    const shared = { cdn: null, started: false };
    let readyRes; const ready = new Promise((r) => { readyRes = r; });
    const hasFiles = (p.media || []).some((m) => m.type === 'file');
    const runEntry = async (entry) => {
      const store = stores.find((s) => s.id === entry.storeId);
      const ctx = jobCtx(entry);
      ctx.shared = shared;
      if (entry.seed) ctx.onProduct = (st, pid, prod, idx) => {
        shared.started = true;
        (async () => {
          const t0 = Date.now();
          try { shared.cdn = await pollCdnUrls(st, pid, (prod.media || []).length, idx); logEvent('info', 'product', `Shopify обработи снимките за ${Math.round((Date.now() - t0) / 1000)} сек. — останалите магазини ги теглят от CDN`); }
          catch (e) { logEvent('warn', 'product', `CDN адреси на снимките: ${e.message}`); }
          finally { readyRes(); }
        })();
      };
      entry.status = 'running'; entry.startedAt = Date.now();
      try {
        const r = body.dryRun === true ? await dryRunCreate(ctx, job.stores.indexOf(entry)) : await createFullInStore(store, p, body.prices?.[entry.storeId], ctx);
        ctx.finish();
        // липсващите атрибути са бележка, не предупреждение — продуктът е напълно създаден
        const notes = r.warnings.filter((w) => /^атрибут/.test(w)), warns = r.warnings.filter((w) => !/^атрибут/.test(w));
        Object.assign(entry, { status: warns.length ? 'warn' : 'done', handle: r.handle, productId: r.productId || null, warnings: warns, notes });
      } catch (e) { ctx.fail(e.message); entry.status = 'error'; entry.error = e.message; }
      entry.endedAt = Date.now();
      logEvent(entry.status === 'error' ? 'error' : entry.status === 'warn' ? 'warn' : 'info', 'product',
        `${entry.name}: ${entry.status === 'error' ? 'ГРЕШКА ' + entry.error : 'готово'} (${Math.round((entry.endedAt - entry.startedAt) / 1000)} сек.)`,
        { steps: entry.steps.map((s) => `${s.name}: ${Math.round((s.ms || 0) / 1000)}с`), warnings: entry.warnings });
      if (entry.seed && !shared.started) readyRes();
    };
    if (hasFiles && job.stores.length > 1) {
      // първият магазин качва снимките; останалите стартират, щом имаме CDN адресите му
      job.stores[0].seed = true;
      const seedP = runEntry(job.stores[0]);
      await ready; // чакаме CDN адресите (а не края на първия магазин)
      await Promise.all([seedP, mapPool(job.stores.slice(1), 4, runEntry)]);
    } else await mapPool(job.stores, 4, runEntry);
    job.done = true; job.endedAt = Date.now(); productsCache = null;
    const bad = job.stores.filter((s) => s.status === 'error').length;
    logEvent(bad ? 'warn' : 'info', 'product', `Приключи „${job.title}“: ${job.stores.length - bad}/${job.stores.length} магазина за ${Math.round((job.endedAt - job.startedAt) / 1000)} сек.`);
  })().catch((e) => { job.done = true; job.error = e.message; logEvent('error', 'product', `Задача: ${e.message}`); });
  return { jobId: job.id };
}


// ---------- AI описания (Anthropic) ----------
const AI_FILE = path.join(DATA_DIR, 'ai.json');
const AI_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5'];
async function aiCfg() { return { key: '', model: 'claude-haiku-5-5', ...(await readFileJson(AI_FILE, {})) }; }
async function aiSetConfig(b) {
  const c = await aiCfg();
  if (typeof b.key === 'string') c.key = b.key.trim().slice(0, 300);
  if (AI_MODELS.includes(b.model)) c.model = b.model;
  await writeFileJson(AI_FILE, c);
  logEvent('info', 'settings', `AI настройки: ключ ${c.key ? 'записан' : 'премахнат'}, модел ${c.model}`);
  return { hasKey: !!c.key, model: c.model, hint: c.key ? '…' + c.key.slice(-4) : '' };
}
async function aiDescribe(b) {
  const c = await aiCfg();
  if (!c.key) throw new HttpError(400, 'Няма записан API ключ (Настройки → Общи → AI описания).');
  const imgs = (Array.isArray(b.images) ? b.images : []).slice(0, 4).map((i) => {
    if (i?.url && /^https:\/\//.test(i.url)) return { type: 'image', source: { type: 'url', url: String(i.url) } };
    if (i?.data && /^image\/(jpeg|png|webp|gif)$/.test(i.mime)) return { type: 'image', source: { type: 'base64', media_type: i.mime, data: String(i.data) } };
    return null;
  }).filter(Boolean);
  const facts = [['Title', b.title], ['Brand', b.vendor], ['Product type', b.type], ['Tags', (b.tags || []).join(', ')]].filter(([, v]) => v && String(v).trim()).map(([k, v]) => `${k}: ${String(v).slice(0, 300)}`).join('\n');
  const prompt = `You write product descriptions for an online fashion/e-commerce store. Study every photo closely (zoom in mentally on details), then write ONE concise description in English that follows this template (the bold title line followed by the bullet list only; NO introduction paragraph, NO closing or styling sentence):

<p><strong>[Brand] [Product name]</strong></p>
<ul>
<li>[Fit and silhouette: cut, sleeves, length]</li>
<li>[Neckline / collar / closure / hood / pockets / cuffs and hem]</li>
<li>[Main graphic: the key visible logo, text, embroidery, print or patch, exact wording in quotes, technique and placement]</li>
<li>[Colour and fabric look: shade, wash, texture]</li>
</ul>

Facts provided by the merchant:
${facts || '(none)'}

Rules:
- Be specific but brief. Quote the main visible logo or text exactly, e.g. an arched embroidered "AllSaints" logotype across the chest, and say where it is.
- Use the merchant's Brand and Title for the first line (if the title already contains the brand, do not repeat it).
- Do NOT invent material composition (e.g. "100% cotton"), sizes, measurements, care instructions, certifications, discounts, or claims about the brand. Describing how a fabric LOOKS (e.g. "soft-looking brushed texture") is fine; stating what it IS made of is not unless given in the facts.
- Keep it SHORT. Each bullet is one line of at most about 12-15 words. Use 3 to 5 bullets, never more. Cover only the features that matter most for a shopper and drop the rest.
- Leave out minor details: inside neck labels, care/size/"made in" tags, tiny hardware, seam and stitching descriptions, and anything repeated in another bullet. Merge related details (colour + texture, neckline + cuffs) into one bullet.
- Output exactly the bold title line and the bullet list, nothing else before or after. Do not suggest what to pair it with.
- Use only the tags <p>, <ul>, <li>, <strong>. No emojis, no markdown.
Return ONLY a JSON array with exactly one object: [{"style": "Template", "html": "..."}], with no text outside the JSON.`;
  let r, j, text = '', arr = null;
  for (let attempt = 0; attempt < 2 && !arr; attempt++) {
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(120_000),
      headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: c.model, max_tokens: 8000, messages: [{ role: 'user', content: [...imgs, { type: 'text', text: prompt }] }] }),
    });
  } catch (e) {
    logEvent('error', 'ai', `Заявката към Anthropic не успя: ${e.cause?.code || e.message}`);
    throw new HttpError(502, 'Няма връзка с Anthropic (' + (e.cause?.code || e.message) + ')');
  }
  j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j?.error?.message || `HTTP ${r.status}`;
    logEvent('error', 'ai', `Anthropic ${r.status}: ${msg}`);
    throw new HttpError(502, r.status === 401 ? 'Невалиден API ключ.' : r.status === 429 ? 'Лимитът на ключа е достигнат — опитай след малко.' : `Грешка от Anthropic: ${msg}`);
  }
  text = (j.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('');
  try { arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); } catch { arr = null; }
  if (!Array.isArray(arr) || !arr.length) {
    arr = null;
    // последен шанс: моделът е върнал директно HTML без JSON
    if (/<p>|<ul>/.test(text)) arr = [{ style: 'Template', html: text.slice(text.indexOf('<'), text.lastIndexOf('>') + 1) }];
    else logEvent('warn', 'ai', `Неразбираем отговор (опит ${attempt + 1})`, { stop: j.stop_reason, text: text.slice(0, 300), usage: j.usage });
  }
  }
  if (!arr) throw new HttpError(502, 'Моделът не върна описание — опитай пак.');
  logEvent('info', 'ai', `Генерирани описания за „${String(b.title || '').slice(0, 60)}“ (${imgs.length} снимки, ${c.model})`, { usage: j.usage });
  return { model: c.model, variants: arr.slice(0, 1).map((v) => ({ style: String(v.style || 'Вариант').slice(0, 60), html: String(v.html || '') })) };
}

async function createProductFull(body) {
  productsCache = null;
  const stores = await loadStores();
  const p = body.product || {};
  if (!p.title || !String(p.title).trim()) throw new HttpError(400, 'Липсва заглавие');
  return Promise.all((body.storeIds || []).map(async (id) => {
    const store = stores.find((s) => s.id === id);
    if (!store) return { storeId: id, ok: false, error: 'Непознат магазин' };
    try { return { storeId: id, ok: true, ...(await createFullInStore(store, p, body.prices?.[id])) }; }
    catch (e) { return { storeId: id, ok: false, error: e.message }; }
  }));
}

async function productMeta(storeId) {
  const stores = await loadStores();
  const store = stores.find((s) => s.id === storeId) || stores[0];
  if (!store) throw new HttpError(400, 'Няма свързани магазини');
  const out = { store: store.name, publications: [], collections: [], errors: [] };
  try { out.publications = (await fetchPublications(store)).map((x) => x.name); }
  catch (e) { out.errors.push(`Канали за продажба: ${e.message}`); }
  try {
    const seen = new Map();
    await Promise.all(stores.map(async (st) => {
      try {
        const d = await gql(st, '{ collections(first: 250) { nodes { handle title ruleSet { appliedDisjunctively rules { column relation condition } } } } }');
        for (const c of d.collections.nodes) {
          if (seen.has(c.handle)) { seen.get(c.handle).stores++; continue; }
          const rs = c.ruleSet;
          // условия по цена, намаление и др. не могат да се задават от нас
          if (rs && !rs.rules.every((r) => r.relation === 'EQUALS' && (r.column === 'TAG' || r.column === 'VENDOR'))) continue;
          seen.set(c.handle, { handle: c.handle, title: c.title, smart: !!rs, all: rs ? !rs.appliedDisjunctively : false, rules: rs ? rs.rules.map((r) => ({ column: r.column, condition: r.condition })) : [], stores: 1 });
        }
      } catch { /* магазин без достъп до колекции */ }
    }));
    out.collections = [...seen.values()].sort((a, b) => a.title.localeCompare(b.title));
  } catch (e) { out.errors.push(`Колекции: ${e.message}`); }
  out.metafieldDefs = []; out.optionPresets = [];
  try {
    const seen = new Map();
    await Promise.all(stores.map(async (st) => {
      try {
        const d = await gql(st, '{ metafieldDefinitions(ownerType: PRODUCT, first: 100) { nodes { name namespace key description type { name } access { admin } } } }');
        for (const x of d.metafieldDefinitions.nodes) {
          if (x.namespace === 'shopify' || x.namespace.includes('--') || x.namespace.startsWith('app') || !MF_TYPES.has(x.type.name)) continue;
          if (x.namespace !== 'custom' && x.access?.admin !== 'PUBLIC_READ_WRITE') continue; // чужди/защитени metafields не могат да се записват
          const id = `${x.namespace}.${x.key}`;
          const cur = seen.get(id) || { namespace: x.namespace, key: x.key, name: x.name, description: x.description || '', type: x.type.name, stores: 0 };
          cur.stores++; seen.set(id, cur);
        }
      } catch { /* магазин без достъп до дефиниции */ }
    }));
    out.metafieldDefs = [...seen.values()];
  } catch (e) { out.errors.push(`Metafields: ${e.message}`); }
  try { out.optionPresets = await optionPresets(store); }
  catch (e) { out.errors.push(`Опции: ${e.message}`); }
  return out;
}
const MF_TYPES = new Set(['single_line_text_field', 'multi_line_text_field', 'number_integer', 'number_decimal', 'boolean', 'date', 'url', 'color', 'list.single_line_text_field']);

// най-често ползвани опции и стойности в каталога (за подсказки при варианти)
async function optionPresets(store) {
  const agg = new Map();
  let cursor = null;
  for (let n = 0; n < 3; n++) {
    const d = await gql(store, 'query($c: String) { products(first: 100, after: $c) { pageInfo { hasNextPage endCursor } nodes { options { name values } } } }', { c: cursor });
    for (const p of d.products.nodes) for (const o of p.options) {
      if (o.name === 'Title') continue;
      const m = agg.get(o.name) || { n: 0, v: new Map() };
      m.n++; o.values.forEach((v) => m.v.set(v, (m.v.get(v) || 0) + 1));
      agg.set(o.name, m);
    }
    if (!d.products.pageInfo.hasNextPage) break;
    cursor = d.products.pageInfo.endCursor;
  }
  return [...agg.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8)
    .map(([name, m]) => ({ name, values: [...m.v.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map((x) => x[0]) }));
}

// атрибути на категория (както в Shopify: цвят, размер, материал…)
async function categoryAttributes(id) {
  if (!/^gid:\/\/shopify\/TaxonomyCategory\//.test(id || '')) throw new HttpError(400, 'Невалидна категория');
  const store = (await loadStores())[0];
  if (!store) throw new HttpError(400, 'Няма свързани магазини');
  const d = await gql(store, `query($id: ID!) { node(id: $id) { ... on TaxonomyCategory { id fullName attributes(first: 50) { nodes {
      ... on TaxonomyChoiceListAttribute { id name values(first: 250) { nodes { id name } } }
      ... on TaxonomyAttribute { id }
      ... on TaxonomyMeasurementAttribute { id } } } } } }`, { id });
  const nodes = d.node?.attributes?.nodes || [];
  return nodes.filter((a) => a.name && a.values).map((a) => ({ id: a.id, name: a.name, values: a.values.nodes }));
}

// записване на атрибути (category metafields) и допълнителни metafields след създаване на продукта
const attrKey = (name) => (/^colou?r$/i.test(name) ? 'color-pattern' : String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
async function applyMetafields(store, productId, p, warnings) {
  const attrs = (p.attributes || []).filter((a) => a?.name && Array.isArray(a.valueIds) && a.valueIds.length);
  const extra = (p.metafields || []).filter((m) => m?.namespace && m?.key && String(m.value ?? '').trim() !== '');
  if (!attrs.length && !extra.length) return;
  let defs;
  try { defs = (await gql(store, '{ metafieldDefinitions(ownerType: PRODUCT, first: 100) { nodes { name namespace key type { name } } } }')).metafieldDefinitions.nodes; }
  catch (e) { warnings.push(`metafields: ${e.message}`); return; }
  const inputs = [];
  for (const a of attrs) {
    const ids = a.valueIds.filter((x) => /^gid:\/\/shopify\/TaxonomyValue\/\d+$/.test(x));
    if (!ids.length) continue;
    const def = defs.find((d) => d.namespace === 'shopify' && d.name.toLowerCase() === String(a.name).toLowerCase());
    if (!def) {
      warnings.push(`атрибут „${a.name}“ не е записан: в магазина няма такава дефиниция (задай го ръчно в Shopify)`);
      continue;
    }
    if (def.type.name !== 'list.product_taxonomy_value_reference') {
      warnings.push(`атрибут „${a.name}“ не е записан: магазинът го пази като метаобекти (нужни са права за метаобекти)`);
      continue;
    }
    inputs.push({ ownerId: productId, namespace: 'shopify', key: def?.key || attrKey(a.name), type: 'list.product_taxonomy_value_reference', value: JSON.stringify(ids) });
  }
  for (const m of extra) {
    const def = defs.find((d) => d.namespace === m.namespace && d.key === m.key);
    if (!def || !MF_TYPES.has(def.type.name)) continue;
    let value = String(m.value).trim();
    if (def.type.name === 'list.single_line_text_field' && !value.startsWith('[')) value = JSON.stringify(value.split(',').map((x) => x.trim()).filter(Boolean));
    if (def.type.name === 'boolean') value = value === 'true' ? 'true' : 'false';
    inputs.push({ ownerId: productId, namespace: m.namespace, key: m.key, type: def.type.name, value });
  }
  for (let i = 0; i < inputs.length; i += 25) {
    try {
      const r = await gql(store, 'mutation($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }', { m: inputs.slice(i, i + 25) });
      const e = userErrors(r.metafieldsSet.userErrors); if (e) warnings.push(`metafields: ${e}`);
    } catch (e) { warnings.push(`metafields: ${e.message}`); }
  }
}

async function searchTaxonomy(q) {
  const store = (await loadStores())[0];
  if (!store) throw new HttpError(400, 'Няма свързани магазини');
  const d = await gql(store, 'query($q: String) { taxonomy { categories(first: 25, search: $q) { nodes { id fullName } } } }', { q: q || null });
  return d.taxonomy.categories.nodes;
}

// ---------- продажби по продукт (ShopifyQL) ----------
const SALES_VARIANTS = [
  'query($q: String!) { shopifyqlQuery(query: $q) { tableData { columns { name } rows } parseErrors } }',
  'query($q: String!) { shopifyqlQuery(query: $q) { tableData { columns { name } rows } parseErrors { message } } }',
  'query($q: String!) { shopifyqlQuery(query: $q) { tableData { columns { name } rowData } parseErrors } }',
];
async function salesForStore(store, months) {
  const q = `FROM sales SHOW net_items_sold, net_sales GROUP BY product_title TIMESERIES month SINCE -${months}m UNTIL today ORDER BY net_items_sold DESC LIMIT 5000`;
  let res, lastErr;
  for (const query of SALES_VARIANTS) {
    try { res = (await gql(store, query, { q })).shopifyqlQuery; break; }
    catch (e) { lastErr = e; if (!/selection|doesn't exist|undefined|unknown|not a valid/i.test(e.message)) throw e; }
  }
  if (!res) throw lastErr;
  if (res.parseErrors?.length) throw new Error(res.parseErrors.map((x) => x.message || x).join('; '));
  const cols = res.tableData.columns.map((c) => c.name);
  const rows = res.tableData.rows || res.tableData.rowData || [];
  return rows.map((row) => {
    const o = Array.isArray(row) ? Object.fromEntries(cols.map((c, i) => [c, row[i]])) : row;
    return { title: String(o.product_title ?? ''), month: String(o.month).slice(0, 10), units: Number(o.net_items_sold) || 0, net: Number(o.net_sales) || 0 };
  });
}
// продажби от поръчките (заявка по страници) — не изисква защитени данни за клиенти
const salesCache = new Map();
const ORDERS_Q = `query($cursor: String, $q: String!) {
  orders(first: 30, after: $cursor, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { createdAt cancelledAt lineItems(first: 20) { nodes { quantity currentQuantity discountedTotalSet { shopMoney { amount } } product { id title } } } }
  }
}`;
async function ordersSales(store, months) {
  const key = `${store.id}|${months}`;
  const hit = salesCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.data;

  const scopes = (await gql(store, '{ currentAppInstallation { accessScopes { handle } } }')).currentAppInstallation.accessScopes.map((s) => s.handle);
  if (!scopes.includes('read_orders')) throw new Error('Access denied: липсва правото read_orders');
  const since = new Date(); since.setDate(1); since.setHours(0, 0, 0, 0); since.setMonth(since.getMonth() - months);
  const limited = !scopes.includes('read_all_orders') && Date.now() - since.getTime() > 59 * 86_400_000;

  const q = `created_at:>=${since.toISOString().slice(0, 10)}`;
  const agg = new Map();
  let cursor = null, pages = 0, partial = false;
  for (;;) {
    const d = await gql(store, ORDERS_Q, { cursor, q });
    for (const o of d.orders.nodes) {
      if (o.cancelledAt) continue;
      const month = String(o.createdAt).slice(0, 7) + '-01';
      for (const li of o.lineItems.nodes) {
        if (!li.product) continue;
        const cq = Number(li.currentQuantity ?? li.quantity) || 0, qty = Number(li.quantity) || 0;
        if (cq <= 0) continue;
        const gross = Number(li.discountedTotalSet?.shopMoney?.amount) || 0;
        const k = `${li.product.id}|${month}`;
        const e = agg.get(k) || { productId: li.product.id, title: li.product.title, month, units: 0, net: 0 };
        e.units += cq; e.net += qty > 0 ? (gross * cq) / qty : gross;
        agg.set(k, e);
      }
    }
    if (!d.orders.pageInfo.hasNextPage) break;
    cursor = d.orders.pageInfo.endCursor;
    if (++pages >= 1500) { partial = true; break; }
  }
  const data = { rows: [...agg.values()], limited, partial };
  salesCache.set(key, { at: Date.now(), data });
  return data;
}
async function listSales(months, source = 'orders') {
  const stores = await loadStores();
  return Promise.all(stores.map(async (s) => {
    try {
      if (source === 'reports') return { id: s.id, name: s.name, rows: await salesForStore(s, months) };
      const d = await ordersSales(s, months);
      return { id: s.id, name: s.name, rows: d.rows, limited: d.limited, partial: d.partial };
    } catch (e) {
      const hint = /access|scope|permission|denied/i.test(e.message)
        ? (source === 'reports' ? ' Нужни са read_reports и „Protected customer data access“.' : ' Добави правото read_orders към приложението и одобри обновлението в магазина.')
        : '';
      return { id: s.id, name: s.name, rows: [], error: e.message + hint };
    }
  }));
}

// ---------- диагностика на магазин (права и връзка) ----------
const SCOPE_INFO = [
  ['read_products', 'Четене на продукти', 'core'],
  ['write_products', 'Промяна на продукти и цени, нови продукти, кампании', 'core'],
  ['read_discounts', 'Четене на кодове за отстъпка', 'core'],
  ['write_discounts', 'Създаване и управление на кодове за отстъпка', 'core'],
  ['read_orders', 'Продажби по продукт (последните 60 дни)', 'core'],
  ['read_all_orders', 'Продажби по-стари от 60 дни', 'core'],
  ['read_inventory', 'Четене на наличности', 'future'],
  ['write_inventory', 'Задаване на наличности при нов продукт', 'future'],
  ['read_locations', 'Локации за наличностите', 'future'],
  ['read_publications', 'Канали за продажба', 'future'],
  ['write_publications', 'Публикуване на нови продукти в Online Store', 'future'],
  ['read_files', 'Четене на файлове и снимки', 'future'],
  ['write_files', 'Качване на снимки от компютъра', 'future'],
  ['read_markets', 'Пазари и цени по пазари', 'future'],
  ['write_markets', 'Управление на пазари', 'future'],
  ['read_translations', 'Преводи (многоезични магазини)', 'future'],
  ['write_translations', 'Управление на преводи', 'future'],
];
async function diagnoseStore(store) {
  const info = await testStore(store);
  const handles = (await gql(store, '{ currentAppInstallation { accessScopes { handle } } }')).currentAppInstallation.accessScopes.map((s) => s.handle);
  const granted = new Set(handles);
  // write_X включва read_X
  const has = (h) => granted.has(h) || (h.startsWith('read_') && granted.has('write_' + h.slice(5)));
  return {
    ok: true, ...info, apiVersion: API_VERSION,
    scopes: SCOPE_INFO.map(([handle, desc, kind]) => ({ handle, desc, kind, granted: has(handle) })),
    extra: handles.filter((h) => !SCOPE_INFO.some((x) => x[0] === h)),
  };
}

// ---------- HTTP ----------
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 80_000_000) { reject(new HttpError(413, 'Твърде голяма заявка')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new HttpError(400, 'Невалиден JSON')); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); res.end(); return; }
  try {
    const buf = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  } catch { res.writeHead(404); res.end('Not found'); }
}

const clientLogWindow = { at: 0, n: 0 };
// ---------- shared key/value store for batches ("зареждания") ----------
// One JSON file per key in data/kv, so batches live on the server (Render disk) and are shared by all users.
const KV_DIR = path.join(DATA_DIR, 'kv');
const kvFile = (k) => path.join(KV_DIR, encodeURIComponent(k) + '.json');
const validKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 300;
async function kvGet(k) {
  try { return JSON.parse(await fs.readFile(kvFile(k), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
async function kvSet(k, v) {
  await fs.mkdir(KV_DIR, { recursive: true });
  const f = kvFile(k), tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(v), { mode: 0o600 });
  await fs.rename(tmp, f); // atomic replace: a crash never leaves a half-written batch
}
async function kvDel(k) { await fs.rm(kvFile(k), { force: true }); }
async function kvKeys(prefix = '') {
  let names = [];
  try { names = await fs.readdir(KV_DIR); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return names.filter((n) => n.endsWith('.json')).map((n) => decodeURIComponent(n.slice(0, -5))).filter((k) => k.startsWith(prefix));
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const m = req.method;

  if (pathname === '/api/kv') {
    if (m === 'GET') return send(res, 200, { keys: await kvKeys(url.searchParams.get('prefix') || '') });
    if (m === 'DELETE') {
      const pre = url.searchParams.get('prefix') || '';
      if (!pre) throw new HttpError(400, 'Липсва prefix');
      const keys = await kvKeys(pre); await Promise.all(keys.map(kvDel));
      return send(res, 200, { deleted: keys.length });
    }
  }
  const kvm = pathname.match(/^\/api\/kv\/(.+)$/);
  if (kvm) {
    const k = decodeURIComponent(kvm[1]);
    if (!validKey(k)) throw new HttpError(400, 'Невалиден ключ');
    if (m === 'GET') return send(res, 200, { v: await kvGet(k) });
    if (m === 'PUT') { const b = await readJson(req); await kvSet(k, b.v ?? null); return send(res, 200, { ok: true }); }
    if (m === 'DELETE') { await kvDel(k); return send(res, 200, { ok: true }); }
  }
  if (m === 'GET' && pathname === '/api/stores') {
    return send(res, 200, (await loadStores()).map(publicStore));
  }
  if (m === 'POST' && pathname === '/api/stores') {
    const b = await readJson(req);
    const name = String(b.name || '').trim();
    if (!name) throw new HttpError(400, 'Липсва име на магазина');
    const store = { id: crypto.randomUUID(), name, domain: normDomain(b.domain) };
    if (b.token) store.token = String(b.token).trim();
    else if (b.clientId && b.clientSecret) { store.clientId = String(b.clientId).trim(); store.clientSecret = String(b.clientSecret).trim(); }
    else throw new HttpError(400, 'Въведи токен или Client ID + Client Secret');
    let shop;
    try { shop = (await gql(store, '{ shop { name currencyCode } }')).shop; }
    catch (e) { throw new HttpError(400, `Връзката не успя: ${e.message}`); }
    const stores = await loadStores();
    if (stores.some((s) => s.domain === store.domain)) throw new HttpError(400, 'Този магазин вече е добавен');
    stores.push(store);
    await saveStores(stores);
    logEvent('info', 'store', `Добавен магазин „${store.name}“ (${store.domain})`);
    return send(res, 200, { ...publicStore(store), currency: shop.currencyCode, shopName: shop.name });
  }
  const del = pathname.match(/^\/api\/stores\/([\w-]+)$/);
  if (m === 'DELETE' && del) {
    const before = await loadStores();
    const stores = before.filter((s) => s.id !== del[1]);
    await saveStores(stores);
    logEvent('warn', 'store', `Изтрит магазин „${before.find((s) => s.id === del[1])?.name || del[1]}“`);
    tokenCache.delete(del[1]);
    return send(res, 200, { ok: true });
  }
  if (m === 'GET' && pathname === '/api/products') {
    return send(res, 200, await listAllProductsCached(url.searchParams.get('refresh') === '1'));
  }
  if (m === 'POST' && pathname === '/api/apply') {
    const b = await readJson(req);
    if (!Array.isArray(b.operations)) throw new HttpError(400, 'Липсват операции');
    return send(res, 200, { results: await applyOps(b.operations) });
  }
  if (m === 'POST' && pathname === '/api/create') {
    return send(res, 200, { results: await createProduct(await readJson(req)) });
  }
  const sm = pathname.match(/^\/api\/stores\/([\w-]+)(\/test)?$/);
  if (sm && m === 'PATCH' && !sm[2]) return send(res, 200, await patchStore(sm[1], await readJson(req)));
  if (sm && m === 'POST' && sm[2]) {
    const store = (await loadStores()).find((s) => s.id === sm[1]);
    if (!store) throw new HttpError(404, 'Непознат магазин');
    try { return send(res, 200, await diagnoseStore(store)); }
    catch (e) { logEvent('warn', 'store', `Тест на „${store.name}“ неуспешен: ${e.message}`); return send(res, 200, { ok: false, error: e.message }); }
  }
  if (m === 'GET' && pathname === '/api/logs') {
    const sp = url.searchParams;
    return send(res, 200, { entries: await readLogs({ days: Number(sp.get('days')) || 7, level: sp.get('level') || '', type: sp.get('type') || '', q: sp.get('q') || '', limit: Math.min(2000, Number(sp.get('limit')) || 500) }) });
  }
  if (m === 'GET' && pathname === '/api/logs/export') {
    const list = (await readLogs({ days: Number(url.searchParams.get('days')) || 7, limit: 20000 })).reverse();
    const text = list.map((e) => `${e.t} [${e.level}] ${e.type}: ${e.msg}${e.data ? ' ' + JSON.stringify(e.data) : ''}`).join('\n') + '\n';
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="logs-${new Date().toISOString().slice(0, 10)}.txt"`, 'Cache-Control': 'no-store' });
    return res.end(text);
  }
  if (m === 'POST' && pathname === '/api/log') {
    const b = await readJson(req);
    if (Date.now() - clientLogWindow.at > 60_000) { clientLogWindow.at = Date.now(); clientLogWindow.n = 0; }
    if (++clientLogWindow.n <= 60) logEvent(b.level === 'warn' ? 'warn' : 'error', 'client', String(b.msg || '').slice(0, 800), b.data);
    return send(res, 200, { ok: true });
  }
  if (m === 'GET' && pathname === '/api/ai/status') { const c = await aiCfg(); return send(res, 200, { hasKey: !!c.key, model: c.model, hint: c.key ? '…' + c.key.slice(-4) : '' }); }
  if (m === 'PUT' && pathname === '/api/ai/config') return send(res, 200, await aiSetConfig(await readJson(req)));
  if (m === 'POST' && pathname === '/api/ai/describe') return send(res, 200, await aiDescribe(await readJson(req)));
  if (m === 'GET' && pathname === '/api/settings') return send(res, 200, settings);
  if (m === 'PUT' && pathname === '/api/settings') return send(res, 200, await updateSettings(await readJson(req)));
  if (m === 'GET' && pathname === '/api/about') {
    return send(res, 200, { version: '1.0.0', node: process.version, apiVersion: API_VERSION, dataDir: DATA_DIR, port: PORT });
  }
  if (m === 'GET' && pathname === '/api/backup') {
    return send(res, 200, { app: 'multi-store-manager', exportedAt: new Date().toISOString(), settings, campaigns: await loadCampaigns(), stores: (await loadStores()).map(publicStore) });
  }
  if (m === 'POST' && pathname === '/api/restore') {
    const b = await readJson(req);
    if (b.settings) await updateSettings(b.settings);
    if (Array.isArray(b.campaigns)) {
      const ok = b.campaigns.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string');
      await saveCampaigns(ok);
    }
    return send(res, 200, { ok: true });
  }

  // кампании
  if (m === 'GET' && pathname === '/api/campaigns') return send(res, 200, (await loadCampaigns()).map(publicCampaign));
  if (m === 'POST' && pathname === '/api/campaigns') {
    const b = await readJson(req);
    const v = validateCampaign(b, await loadStores());
    const list = await loadCampaigns();
    const c = { id: crypto.randomUUID(), ...v, status: v.startsAt ? 'scheduled' : 'draft', snapshot: [], log: [], createdAt: new Date().toISOString() };
    list.push(c); await saveCampaigns(list);
    return send(res, 200, publicCampaign(c));
  }
  const cm = pathname.match(/^\/api\/campaigns\/([\w-]+)(?:\/(start|end))?$/);
  if (cm) {
    const [, id, act] = cm;
    if (m === 'POST' && act === 'start') return send(res, 200, publicCampaign(await startCampaign(id)));
    if (m === 'POST' && act === 'end') return send(res, 200, publicCampaign(await endCampaign(id)));
    if (m === 'PUT' && !act) {
      const v = validateCampaign(await readJson(req), await loadStores());
      const c = await mutateCampaign(id, (x) => {
        if (x.status === 'active') throw new HttpError(400, 'Активна кампания не може да се редактира');
        Object.assign(x, v, { status: v.startsAt ? 'scheduled' : 'draft' });
      });
      return send(res, 200, publicCampaign(c));
    }
    if (m === 'DELETE' && !act) {
      const list = await loadCampaigns();
      const c = list.find((x) => x.id === id);
      if (!c) throw new HttpError(404, 'Няма такава кампания');
      if (c.status === 'active' || c.status === 'error') throw new HttpError(400, 'Първо приключи кампанията, за да се върнат цените');
      await saveCampaigns(list.filter((x) => x.id !== id));
      return send(res, 200, { ok: true });
    }
  }

  // отстъпки
  if (m === 'GET' && pathname === '/api/discounts') return send(res, 200, await listDiscounts());
  if (m === 'POST' && pathname === '/api/discounts') {
    const b = await readJson(req);
    const results = await createDiscount(b);
    logResults('discount', `Код за отстъпка ${b.code}`, results);
    return send(res, 200, { results });
  }
  if (m === 'POST' && pathname === '/api/discounts/action') {
    const b = await readJson(req);
    const results = await discountAction(b.items, b.action);
    logResults('discount', `Действие „${b.action}“ върху кодове`, results);
    return send(res, 200, { results });
  }
  if (m === 'POST' && pathname === '/api/discounts/update') {
    const b = await readJson(req);
    const results = await updateDiscounts(b);
    logResults('discount', `Промяна на код ${b.code || (b.items?.[0]?.label ?? '')}`, results);
    return send(res, 200, { results });
  }
  if (m === 'GET' && pathname === '/api/sales') {
    const months = Math.min(12, Math.max(1, Number(url.searchParams.get('months')) || 3));
    return send(res, 200, { months, stores: await listSales(months, url.searchParams.get('source') === 'reports' ? 'reports' : 'orders') });
  }
  if (m === 'GET' && pathname === '/api/product-description') {
    const store = (await loadStores()).find((x) => x.id === url.searchParams.get('storeId'));
    const id = url.searchParams.get('id') || '';
    if (!store || !GID.test(id)) throw new HttpError(400, 'Невалидна заявка');
    const d = await gql(store, 'query($id: ID!) { product(id: $id) { descriptionHtml } }', { id });
    return send(res, 200, { descriptionHtml: d.product?.descriptionHtml || '' });
  }
  if (m === 'GET' && pathname === '/api/product-meta') return send(res, 200, await productMeta(url.searchParams.get('storeId')));
  if (m === 'GET' && pathname === '/api/category-attributes') {
    try { return send(res, 200, { attributes: await categoryAttributes(url.searchParams.get('id') || '') }); }
    catch (e) { return send(res, 200, { attributes: [], error: e.message }); }
  }
  if (m === 'GET' && pathname === '/api/taxonomy') {
    try { return send(res, 200, { items: await searchTaxonomy(url.searchParams.get('q') || '') }); }
    catch (e) { return send(res, 200, { items: [], error: e.message }); }
  }
  if (m === 'POST' && pathname === '/api/batch-publish') {
    const b = await readJson(req), stores = await loadStores(); productsCache = null;
    const out = [];
    for (const it of (b.items || []).slice(0, 500)) {
      const st = stores.find((s) => s.id === it.storeId);
      try {
        if (!st) throw new Error('Непознат магазин');
        if (!GID.test(it.productId)) throw new Error('Невалиден ID на продукт');
        const d = await gql(st, 'mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id status } userErrors { field message } } }', { product: { id: it.productId, status: 'ACTIVE' } });
        const err = userErrors(d.productUpdate.userErrors); if (err) throw new Error(err);
        let tagged = null;
        if (/^[\w-]{1,60}$/.test(b.tag || '')) { // тагът се добавя след публикуването (ако вече го има, Shopify не го дублира)
          try { const t = await gql(st, 'mutation($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { node { id } userErrors { field message } } }', { id: it.productId, tags: [b.tag] }); tagged = !userErrors(t.tagsAdd.userErrors); } catch (e) { tagged = false; }
        }
        out.push({ storeId: it.storeId, productId: it.productId, ok: true, tagged });
      } catch (e) { out.push({ storeId: it.storeId, productId: it.productId, ok: false, error: e.message }); }
    }
    logEvent('info', 'product', `Публикувани от зареждане: ${out.filter((x) => x.ok).length}/${out.length}`);
    return send(res, 200, { results: out });
  }
  if (m === 'POST' && pathname === '/api/batch-delete-drafts') {
    // изтрива САМО продукти със статус DRAFT (чернови, качени от зареждане) — за да се качат наново с поправките
    const b = await readJson(req), stores = await loadStores(); productsCache = null;
    const out = [];
    for (const it of (b.items || []).slice(0, 200)) {
      const st = stores.find((s2) => s2.id === it.storeId);
      try {
        if (!st) throw new Error('Непознат магазин');
        if (!GID.test(it.productId)) throw new Error('Невалиден ID на продукт');
        const q = await gql(st, 'query($id: ID!) { product(id: $id) { id status } }', { id: it.productId });
        if (!q.product) { out.push({ storeId: it.storeId, productId: it.productId, ok: true, gone: true }); continue; }
        if (q.product.status !== 'DRAFT') throw new Error('Продуктът вече не е чернова — не го изтривам');
        const d = await gql(st, 'mutation($input: ProductDeleteInput!) { productDelete(input: $input) { deletedProductId userErrors { field message } } }', { input: { id: it.productId } });
        const err = userErrors(d.productDelete.userErrors); if (err) throw new Error(err);
        out.push({ storeId: it.storeId, productId: it.productId, ok: true });
      } catch (e) { out.push({ storeId: it.storeId, productId: it.productId, ok: false, error: e.message }); }
    }
    logEvent('info', 'product', `Заменени чернови от зареждане: изтрити ${out.filter((x) => x.ok).length}/${out.length}`);
    return send(res, 200, { results: out });
  }
  if (m === 'POST' && pathname === '/api/product-create') return send(res, 200, await startCreateJob(await readJson(req)));
  const jm = pathname.match(/^\/api\/jobs\/([\w-]+)$/);
  if (m === 'GET' && jm) {
    const j = jobs.get(jm[1]);
    if (!j) throw new HttpError(404, 'Задачата не е намерена (сървърът е бил рестартиран).');
    return send(res, 200, publicJob(j));
  }
  throw new HttpError(404, 'Непознат адрес');
}

// Returns true when the request carries the right password; otherwise answers 401/503 itself.
function checkLogin(req, res) {
  if (!APP_PASSWORD) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Приложението е онлайн, но няма парола. Задай APP_PASSWORD в Render → Environment.');
    return false;
  }
  const m = /^Basic\s+(.+)$/i.exec(req.headers.authorization || '');
  const given = m ? Buffer.from(m[1], 'base64').toString('utf8').split(':').slice(1).join(':') : '';
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(APP_PASSWORD).digest();
  if (m && crypto.timingSafeEqual(a, b)) return true;
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Multi-Store Manager", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Нужна е парола.');
  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    // защита срещу DNS rebinding / чужди сайтове
    const host = (req.headers.host || '').toLowerCase();
    const isPublic = PUBLIC_HOSTS.includes(host);
    if (host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}` && !isPublic) throw new HttpError(403, 'Забранен хост');
    if (NEEDS_LOGIN && !checkLogin(req, res)) return;
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      const scheme = isPublic ? 'https' : 'http';
      if (origin && origin !== `${scheme}://${req.headers.host}`) throw new HttpError(403, 'Забранен произход');
    }
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return await serveStatic(req, res, url.pathname);
  } catch (e) {
    const status = e.status || 500;
    if (String(req.url).startsWith('/api/') && !(status === 404 && !e.status)) logEvent(status >= 500 ? 'error' : 'warn', 'api', `${req.method} ${String(req.url).split('?')[0]} → ${status}: ${e.message}`, status >= 500 ? { stack: String(e.stack || '').split('\n').slice(0, 4).join(' | ') } : undefined);
    if (!res.headersSent) send(res, status, { error: e.message || 'Грешка' });
  }
});

await loadSettings();
server.listen(PORT, HOST, () => {
  logEvent('info', 'system', `Сървърът стартира (порт ${PORT}, Shopify API ${API_VERSION})`);
  pruneLogs(); setInterval(pruneLogs, 6 * 3600_000);
  setInterval(schedulerTick, 30_000);
  console.log(`\n  Multi-Store Manager работи на http://localhost:${PORT}\n  (Shopify API ${API_VERSION}, ${NEEDS_LOGIN ? 'с парола' : 'само локален достъп'})\n`);
});
