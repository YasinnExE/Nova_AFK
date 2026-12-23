// Electron'daki preload.js'in Android karşılığı: window.nova
(() => {
  const Node = window.Capacitor.Plugins.Nodejs;
  const waiting = new Map(); let rid = 0, onEvent = () => {}, ready;
  const whenReady = new Promise(r => ready = r);
  // Bildirim çubuğunda çiftçi özeti
  let status = '', lastSale = '';
  const money = n => Math.round(n).toLocaleString('tr-TR') + ' ₺';
  const clock = () => new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  async function notify(e) {
    if (e.kind === 'farmer') status = `${e.username ? e.username + ': ' : ''}${e.status} (${clock()})`;
    else if (e.kind === 'sale') lastSale = `Son satış: +${money(e.amount)} (${clock()})`;
    else return;
    const day = new Date().setHours(0, 0, 0, 0);
    const { sales } = await window.nova.farmerLog();
    const today = sales.filter(x => x.t >= day).reduce((a, x) => a + x.amount, 0);
    await window.Capacitor.Plugins.NovaNotify.set({ text: [status, lastSale, `Bugün: ${money(today)}`].filter(Boolean).join('\n') });
  }
  Node.addListener('message', ({ eventName, args }) => {
    if (eventName === 'event') { onEvent(args[0]); notify(args[0]).catch(() => {}); }
    if (eventName === 'res') {
      const [id, ok, val] = args, p = waiting.get(id); if (!p) return;
      waiting.delete(id); ok ? p.res(val) : p.rej(new Error(val));
    }
  });
  Node.addListener('ready', () => ready());
  Node.isReady().then(x => x.ready && ready());
  const call = async (method, arg) => {
    await whenReady;
    return new Promise((res, rej) => {
      waiting.set(++rid, { res, rej });
      Node.send({ eventName: 'call', args: [rid, method, arg ?? null] });
    });
  };
  const api = { onEvent: cb => { onEvent = cb; } };
  for (const m of ['accounts','connect','connectSaved','update','forget','disconnect','disconnectAll','chat','configureFarmer','configureFeatures','status','inventory','farmerLog','farmerLogClear'])
    api[m] = a => call(m, a);
  window.nova = api;
  // GitHub'dan yeni arayüz indiyse ona geç
  (async () => {
    const dir = await call('updateDir');
    const WebView = window.Capacitor.Plugins.WebView;
    if (dir && (await WebView.getServerBasePath()).path !== dir) await WebView.setServerBasePath({ path: dir });
  })().catch(e => console.error('Güncelleme:', e));
})();
