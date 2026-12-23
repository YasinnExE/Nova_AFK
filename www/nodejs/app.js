const { app: mobile, channel } = require('bridge');
const path = require('path');
const fs = require('fs');
const { BotManager } = require('./bot-manager');

const app = { getPath: () => mobile.datadir() };
// Android'de safeStorage yok: şifre uygulamanın özel klasöründe base64 olarak durur
const safeStorage = { isEncryptionAvailable: () => false };
const sessionStart = Date.now();
const manager = new BotManager(event => {
  if (event.kind === 'sale') recordSale(event);
  channel.post('event', event);
});

// ---------- Çiftçi satış kaydı (userData/farmer-log.json) ----------
const SALES_MAX = 20000;
let sales = null;
const salesFile = () => path.join(app.getPath('userData'), 'farmer-log.json');
function loadSales() {
  if (sales) return sales;
  try { const j = JSON.parse(fs.readFileSync(salesFile(), 'utf8')); sales = Array.isArray(j.sales) ? j.sales : []; }
  catch { sales = []; }
  return sales;
}
function saveSales() {
  try { fs.writeFileSync(salesFile(), JSON.stringify({ sales }), 'utf8'); } catch (e) { console.error('Çiftçi kaydı yazılamadı:', e); }
}
function recordSale(e) {
  const list = loadSales();
  list.push({ t: e.t, id: String(e.id), items: e.items, amount: e.amount });
  if (list.length > SALES_MAX) list.splice(0, list.length - SALES_MAX);
  saveSales();
}

// ---------- Kayıtlı hesaplar (userData/accounts.json) ----------
const storeFile = () => path.join(app.getPath('userData'), 'accounts.json');
function loadStore() {
  try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { return {}; }
}
function saveStore(obj) {
  try { fs.writeFileSync(storeFile(), JSON.stringify(obj, null, 2), 'utf8'); } catch (e) { console.error('Kayıt yazılamadı:', e); }
}
// Şifre, işletim sisteminin güvenli depolamasıyla şifrelenir (mümkün değilse base64).
const enc = s => {
  if (!s) return '';
  try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64'); } catch {}
  return 'raw:' + Buffer.from(s, 'utf8').toString('base64');
};
const dec = s => {
  if (!s) return '';
  try {
    if (s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64'));
    if (s.startsWith('raw:')) return Buffer.from(s.slice(4), 'base64').toString('utf8');
  } catch {}
  return '';
};
const pub = a => ({
  id: String(a.id), host: a.host, port: a.port, username: a.username,
  afterLogin: a.afterLogin || '', afterLogin2: a.afterLogin2 || '',
  afterLogin2Delay: a.afterLogin2Delay || 5, hasPassword: !!a.password
});
const toConnectCfg = a => ({
  id: String(a.id), host: a.host, port: a.port, username: a.username, version: '1.21.4',
  password: dec(a.password), afterLogin: a.afterLogin || '',
  afterLogin2: a.afterLogin2 || '', afterLogin2Delay: a.afterLogin2Delay || 5
});

const handlers = {};
const ipcMain = { handle: (name, fn) => { handlers[name.replace('nova:', '').replace(/-(\w)/g, (_, c) => c.toUpperCase())] = fn; } };
ipcMain.handle('nova:accounts', () => Object.values(loadStore().accounts || {}).map(pub));

ipcMain.handle('nova:connect', async (_e, cfg) => {
  const id = String(cfg.id);
  const store = loadStore();
  store.accounts = store.accounts || {};
  const prev = store.accounts[id];
  // Şifre boş bırakıldıysa ve aynı kullanıcıysa kayıtlı şifre kullanılır
  let password = cfg.password || '';
  if (!password && prev && prev.username === cfg.username) password = dec(prev.password);
  const res = await manager.connect({ ...cfg, id, password });
  store.accounts[id] = {
    id, host: cfg.host, port: Number(cfg.port || 25565), username: cfg.username,
    password: enc(password), afterLogin: cfg.afterLogin || '',
    afterLogin2: cfg.afterLogin2 || '', afterLogin2Delay: Math.max(1, Number(cfg.afterLogin2Delay) || 5)
  };
  saveStore(store);
  return res;
});

ipcMain.handle('nova:connect-saved', (_e, id) => {
  const a = (loadStore().accounts || {})[String(id)];
  if (!a) throw new Error('Kayıtlı hesap bulunamadı.');
  return manager.connect(toConnectCfg(a));
});

ipcMain.handle('nova:update', (_e, cfg) => {
  const store = loadStore();
  const a = (store.accounts || {})[String(cfg.id)];
  if (!a) throw new Error('Kayıtlı hesap bulunamadı.');
  if (!cfg.host || !cfg.username) throw new Error('Sunucu adresi ve oyuncu adı gerekli.');
  Object.assign(a, {
    host: cfg.host, port: Number(cfg.port) || 25565, username: cfg.username,
    afterLogin: cfg.afterLogin || '', afterLogin2: cfg.afterLogin2 || '',
    afterLogin2Delay: Math.max(1, Number(cfg.afterLogin2Delay) || 5)
  });
  if (cfg.password) a.password = enc(cfg.password);
  saveStore(store);
  return { ok: true };
});

ipcMain.handle('nova:forget', (_e, id) => {
  id = String(id);
  manager.disconnect(id);
  const store = loadStore();
  if (store.accounts) { delete store.accounts[id]; saveStore(store); }
  return { ok: true };
});

ipcMain.handle('nova:disconnect', (_e, id) => manager.disconnect(id));
ipcMain.handle('nova:disconnect-all', () => manager.stopAll());
ipcMain.handle('nova:chat', (_e, data) => manager.chat(data.id, data.message));
ipcMain.handle('nova:configure-farmer', (_e, cfg) => manager.configureFarmer(cfg));
ipcMain.handle('nova:configure-features', (_e, cfg) => manager.configureFeatures(cfg));
ipcMain.handle('nova:status', () => manager.status());
ipcMain.handle('nova:inventory', (_e, id) => manager.inventory(id));
ipcMain.handle('nova:farmer-log', () => ({ sessionStart, sales: loadSales() }));
ipcMain.handle('nova:farmer-log-clear', () => { sales = []; saveSales(); return { ok: true }; });

module.exports = handlers;
process.on('uncaughtException', e => manager.log('-', `Hata: ${e.message}`, 'error'));
