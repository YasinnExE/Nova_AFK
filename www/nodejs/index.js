// Başlatıcı: GitHub'da değişiklik var mı bakar, sonra uygulamayı yükler
const { app: mobile, channel } = require('bridge');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.join(mobile.datadir(), 'update');
const FILES = ['app.js', 'bot-manager.js', 'index.html', 'style.css', 'mobile.css', 'mobile.js', 'renderer.js'];
const marker = path.join(root, 'current.txt');

const current = () => {
  try {
    const dir = path.join(root, fs.readFileSync(marker, 'utf8').trim());
    return FILES.every(f => fs.existsSync(path.join(dir, f))) ? dir : null;
  } catch { return null; }
};

async function get(url) {
  const r = await fetch(url, { headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'nova-afk' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.text();
}

async function update() {
  try {
    const { repo, branch } = require('./update.json');
    const sha = (await get(`https://api.github.com/repos/${repo}/commits/${branch}`)).trim();
    const dir = path.join(root, sha);
    if (current() !== dir) {
      const texts = await Promise.all(FILES.map(f => get(`https://raw.githubusercontent.com/${repo}/${sha}/${f}`)));
      fs.mkdirSync(dir, { recursive: true });
      FILES.forEach((f, i) => fs.writeFileSync(path.join(dir, f), texts[i]));
      fs.writeFileSync(marker, sha);
    }
  } catch (e) { console.error('Güncelleme alınamadı:', e.message); } // internet yoksa eldekiyle devam
  return current();
}

// İndirilen dosyalar da APK içindeki kütüphaneleri (mineflayer, bridge) bulsun
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (parent?.filename?.startsWith(root) && !request.startsWith('.')) parent = module;
  return resolve.call(this, request, parent, ...rest);
};

const ready = (async () => {
  try { require('./seed')(mobile.datadir()); } catch (e) { console.error('Hazır hesap eklenemedi:', e.message); }
  const dir = await update();
  if (dir) {
    try { return { dir, handlers: require(path.join(dir, 'app.js')) }; }
    catch (e) { console.error('Güncelleme bozuk, APK sürümü açılıyor:', e.message); }
  }
  return { dir: null, handlers: require('./app') };
})();

channel.on('call', async (rid, method, arg) => {
  try {
    const { dir, handlers } = await ready;
    const out = method === 'updateDir' ? dir : await handlers[method](null, arg);
    channel.post('res', rid, true, out ?? null);
  } catch (e) { channel.post('res', rid, false, String(e.message || e)); }
});
