const $ = id => document.getElementById(id);
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
};
const pad = n => String(n).padStart(2, '0');
const fmtTime = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`; };
const stamp = () => new Date().toLocaleTimeString('tr-TR');
const cleanErr = e => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const IDS = ['1', '2', '3', '4', '5'];

const states = new Map();   // canlı bot durumları
const saved = new Map();    // kayıtlı hesaplar (şifresiz)
const cards = new Map();
const AFK_MODES = ['Skyblock', 'Survival', 'Lobby', 'Diğer'];

// Skin kaynakları: biri açılmazsa sıradaki denenir
const SKIN_SRC = [
  n => `https://mc-heads.net/avatar/${n}/64`,
  n => `https://minotar.net/helm/${n}/64.png`
];
function setSkin(img, name) {
  img.dataset.n = name;
  img.dataset.i = '0';
  img.style.visibility = 'visible';
  img.src = SKIN_SRC[0](encodeURIComponent(name));
}
function skinFallback(e) {
  const img = e.target;
  const i = Number(img.dataset.i || 0) + 1;
  if (i < SKIN_SRC.length) {
    img.dataset.i = String(i);
    img.src = SKIN_SRC[i](encodeURIComponent(img.dataset.n));
  } else {
    img.style.visibility = 'hidden'; // hiçbiri olmazsa harf görünür
  }
}

// ---------- Kayıtlar / küçük konsol ----------
function log(msg, type = 'info') {
  const text = `[${stamp()}] ${msg}`;
  const el = document.createElement('div');
  el.className = 'log ' + type;
  el.textContent = text;
  $('logs').prepend(el);
  while ($('logs').children.length > 300) $('logs').lastChild.remove();
  const last = $('lastlog');
  last.textContent = text;
  last.className = 'last ' + type;
}
function setDock(min) {
  $('logdock').classList.toggle('min', min);
  document.body.classList.toggle('dock-open', !min);
  $('dockToggle').textContent = min ? '▴' : '▾';
  LS.set('nova.dockmin', min ? '1' : '0');
}
$('dockhead').onclick = () => setDock(!$('logdock').classList.contains('min'));
$('dockToggle').onclick = e => { e.stopPropagation(); setDock(!$('logdock').classList.contains('min')); };
$('clear').onclick = e => { e.stopPropagation(); $('logs').innerHTML = ''; $('lastlog').textContent = 'Temizlendi.'; $('lastlog').className = 'last'; };

// ---------- Canlı oyun sohbeti ----------
// Sohbette görmek istemediğin spam mesajlar (küçük/büyük harf fark etmez); yeni satır ekleyerek çoğaltabilirsin
const CHAT_HIDE = [/uçuş süreniz/i];
function addChat(id, text, cls = '') {
  if (!String(text).trim()) return;
  if (cls !== 'me' && CHAT_HIDE.some(re => re.test(String(text)))) return;
  const feed = $('chatfeed');
  const row = document.createElement('div'); row.className = 'msg ' + cls;
  const t = document.createElement('span'); t.className = 't'; t.textContent = stamp();
  const tag = document.createElement('span'); tag.className = 'tag a' + id; tag.textContent = 'H' + id;
  const body = document.createElement('span'); body.className = 'txt'; body.textContent = text;
  row.append(t, tag, body);
  feed.append(row);
  while (feed.children.length > 300) feed.firstChild.remove();
  feed.scrollTop = feed.scrollHeight; // her mesajda en alta kay
  requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
}

// ---------- Hesap kartları ----------
function makeCard(id) {
  const el = document.createElement('article');
  el.className = 'acc';
  el.innerHTML = `
    <div class="acc-top">
      <div class="avatar"><img alt=""><span class="skinhead"></span></div>
      <div class="who"><b class="name"></b><small class="srv"></small></div>
      <button class="editbtn" title="Hesabı düzenle">✏️</button>
      <button class="kick" title="Hesabı sil (kayıttan da kaldırır)">🗑</button>
    </div>
    <div class="status"><i class="dot"></i><span class="st"></span></div>
    <div class="meter"><span class="ic">❤</span><div class="bar"><div class="fill hp"></div></div><b class="val hpv"></b></div>
    <div class="meter"><span class="ic">🍖</span><div class="bar"><div class="fill fd"></div></div><b class="val fdv"></b></div>
    <div class="meter"><span class="ic">🎒</span><div class="bar"><div class="fill iv"></div></div><b class="val ivv"></b></div>
    <div class="meta"><span class="pos"></span><span class="ping"></span></div>
    <div class="uptime"></div>
    <div class="afk-row"><span>AFK SUNUCUSU</span><select class="afk"></select></div>
    <button class="ghost small invbtn">🎒 Envanter</button>
    <button class="disc">Bağlan</button>`;
  const sel = el.querySelector('.afk');
  for (const m of AFK_MODES) sel.add(new Option(m, m));
  sel.value = LS.get('nova.afk.' + id, 'Skyblock');
  sel.onchange = () => LS.set('nova.afk.' + id, sel.value);
  el.querySelector('.avatar img').onerror = skinFallback;
  el.querySelector('.invbtn').onclick = () => openInventory(String(id));
  el.querySelector('.editbtn').onclick = () => openEdit(String(id));
  el.querySelector('.disc').onclick = () => {
    const st = el.dataset.state;
    if (st === 'online' || st === 'connecting' || st === 'reconnecting') window.nova.disconnect(String(id));
    else connectSaved(String(id));
  };
  el.querySelector('.kick').onclick = async () => {
    const name = (saved.get(String(id)) || states.get(String(id)) || {}).username || 'Hesap ' + id;
    if (!confirm(`${name} kayıtlı hesaplardan silinsin mi?`)) return;
    try {
      await window.nova.forget(String(id));
      saved.delete(String(id)); states.delete(String(id));
      render();
      log(`${name} silindi.`, 'warning');
    } catch (e) { log(cleanErr(e), 'error'); }
  };
  return el;
}

function updateCard(el, x) {
  const map = {
    online: ['Bağlı', 'online'], connecting: ['Bağlanıyor…', 'connecting'],
    offline: ['Çevrimdışı', 'offline'], saved: ['Kayıtlı · bağlı değil', 'saved'],
    reconnecting: ['Yeniden bağlanıyor…', 'connecting']
  };
  const [label, cls] = map[x.state] || ['—', ''];
  el.className = 'acc ' + cls;
  el.dataset.state = x.state;
  const q = s => el.querySelector(s);
  q('.name').textContent = x.username;
  q('.srv').textContent = `${x.host}:${x.port}`;
  const av = q('.avatar'), img = q('.avatar img');
  av.dataset.l = (x.username[0] || '?').toUpperCase();
  if (img.dataset.n !== x.username) setSkin(img, x.username);
  // Sunucudan gelen gerçek skin varsa kafa (yüz + şapka katmanı) onun üzerinden çizilir
  const sh = q('.skinhead');
  if (x.skinUrl && /^https?:\/\//.test(x.skinUrl)) {
    if (sh.dataset.u !== x.skinUrl) {
      sh.dataset.u = x.skinUrl;
      sh.style.cssText = `position:absolute;inset:0;image-rendering:pixelated;background-repeat:no-repeat;` +
        `background-image:url("${x.skinUrl}"),url("${x.skinUrl}");background-size:320px 320px,320px 320px;` +
        `background-position:-40px -40px,-200px -40px;display:block`;
    }
    sh.style.display = 'block'; img.style.display = 'none';
  } else {
    sh.style.display = 'none'; img.style.display = '';
  }
  q('.st').textContent = label;
  const hp = Math.max(0, Math.min(20, x.health ?? 0));
  const fd = Math.max(0, Math.min(20, x.food ?? 0));
  q('.hp').style.width = hp / 20 * 100 + '%'; q('.hpv').textContent = `${Math.round(hp)}/20`;
  q('.fd').style.width = fd / 20 * 100 + '%'; q('.fdv').textContent = `${Math.round(fd)}/20`;
  q('.iv').style.width = (x.inv || 0) / 36 * 100 + '%'; q('.ivv').textContent = `${x.inv || 0}/36`;
  q('.ping').textContent = x.ping == null ? '📶 —' : `📶 ${x.ping}ms`;
  q('.pos').textContent = x.pos ? `📍 X:${x.pos.x} Y:${x.pos.y} Z:${x.pos.z}` : '📍 —';
  el.dataset.started = x.startedAt || '';
  const live = x.state === 'online' || x.state === 'connecting' || x.state === 'reconnecting';
  q('.disc').textContent = live ? 'Bağlantıyı Kes' : (x.state === 'offline' ? 'Yeniden Bağlan' : 'Bağlan');
  q('.disc').classList.toggle('go', !live);
  q('.invbtn').disabled = x.state !== 'online';
}

// ---- Hesap düzenleme penceresi ----
const EDIT_FIELDS = ['host', 'port', 'username', 'afterLogin', 'afterLogin2', 'afterLogin2Delay'];
let editId = null;
function openEdit(id) {
  const s = saved.get(id);
  if (!s) return;
  editId = id;
  for (const k of EDIT_FIELDS) $('e-' + k).value = s[k] ?? '';
  $('e-password').value = '';
  $('e-error').textContent = '';
  $('editModal').hidden = false;
}
const closeEdit = () => { $('editModal').hidden = true; editId = null; };
$('e-close').onclick = closeEdit;
$('e-save').onclick = async () => {
  const cfg = { id: editId, password: $('e-password').value };
  for (const k of EDIT_FIELDS) cfg[k] = $('e-' + k).value.trim();
  try {
    await window.nova.update(cfg);
    closeEdit();
    await refreshSaved();
    render();
    fillForm(cfg.id);
  } catch (e) { $('e-error').textContent = e.message; }
};

function render() {
  const ids = [...new Set([...states.keys(), ...saved.keys()])].sort((a, b) => Number(a) - Number(b));
  const online = [...states.values()].filter(x => x.state === 'online').length;
  $('count').innerHTML = `${online} <em>/ 5</em>`;
  $('accTitle').textContent = `Hesaplarınız (${ids.length} / 5)`;
  $('empty').hidden = ids.length > 0;

  for (const [id, el] of cards) if (!ids.includes(id)) { el.remove(); cards.delete(id); }
  let added = false;
  for (const id of ids) {
    const live = states.get(id), s = saved.get(id);
    const x = live || { id, username: s.username, host: s.host, port: s.port, state: 'saved' };
    let el = cards.get(id);
    if (!el) { el = makeCard(id); cards.set(id, el); added = true; }
    updateCard(el, x);
  }
  if (added) for (const id of ids) $('accounts').append(cards.get(id));

  // Hesap seçim listeleri
  for (const sel of [$('chatAccount'), $('account')]) {
    [...sel.options].forEach(o => {
      const n = (states.get(o.value) || saved.get(o.value) || {}).username;
      const txt = `Hesap ${o.value}${n ? ' · ' + n : ''}`;
      if (o.textContent !== txt) o.textContent = txt;
    });
  }
}

setInterval(() => {
  for (const el of cards.values()) {
    const s = Number(el.dataset.started);
    el.querySelector('.uptime').textContent = '🕒 Süre: ' + (s ? fmtTime(Date.now() - s) : '00:00:00');
  }
}, 1000);

// ---------- Kayıtlı hesaplar ----------
async function refreshSaved() {
  try {
    const list = await window.nova.accounts();
    saved.clear();
    for (const a of list) saved.set(String(a.id), a);
  } catch (e) { log(cleanErr(e), 'error'); }
  render();
}

function fillForm(id) {
  const s = saved.get(id);
  $('host').value = s ? s.host : LS.get('nova.host', '');
  $('port').value = s ? s.port : LS.get('nova.port', '25565');
  $('username').value = s ? s.username : '';
  $('password').value = '';
  $('password').placeholder = s && s.hasPassword ? '•••••• (kayıtlı — değiştirmek için yaz)' : 'Sadece şifre (/login otomatik yazılır)';
  $('afterLogin').value = s ? s.afterLogin || '' : '';
  $('afterLogin2').value = s ? s.afterLogin2 || '' : '';
  $('afterLogin2Delay').value = s && s.afterLogin2Delay ? s.afterLogin2Delay : 5;
}

async function connectSaved(id) {
  try {
    await window.nova.connectSaved(String(id));
    log(`Hesap ${id} kayıtlı bilgilerle bağlanıyor…`);
  } catch (e) { log(cleanErr(e), 'error'); }
}

function connectAll(onlyIdle = true) {
  const ids = [...saved.keys()].sort((a, b) => Number(a) - Number(b))
    .filter(id => !onlyIdle || !states.has(id) || states.get(id).state === 'offline');
  ids.forEach((id, i) => setTimeout(() => connectSaved(id), i * 4000)); // sunucu bağlantı sınırına takılmamak için aralıklı
  if (ids.length > 1) log(`${ids.length} hesap 4 sn arayla bağlanacak.`);
}

// ---------- Bağlantı (formdan) ----------
async function connect() {
  const id = $('account').value;
  const host = $('host').value.trim(), username = $('username').value.trim();
  LS.set('nova.host', host); LS.set('nova.port', $('port').value);
  try {
    await window.nova.connect({
      id, username, host, port: $('port').value, version: '1.21.4',
      password: $('password').value.trim().replace(/^\/(login|giriş|giris|l)\s+/i, ''), // "/login şifre" yazılsa bile sadece şifre alınır
      afterLogin: $('afterLogin').value.trim(),
      afterLogin2: $('afterLogin2').value.trim(),
      afterLogin2Delay: Number($('afterLogin2Delay').value) || 5
    });
    log(`Hesap ${id} kaydedildi ve bağlanıyor…`);
    await refreshSaved();
    const free = IDS.find(n => !saved.has(n) && !states.has(n));
    const next = free || id;
    $('account').value = next;
    fillForm(next);
  } catch (e) { log(cleanErr(e), 'error'); }
}
$('add').onclick = connect;
$('account').onchange = () => fillForm($('account').value);
$('connectAll').onclick = () => connectAll(true);
$('autostart').onchange = () => LS.set('nova.autostart', $('autostart').checked ? '1' : '0');

// ---------- Anti-AFK / Auto-Eat ----------
function pushFeatures() {
  const a = $('antiafk').checked, e = $('autoeat').checked, r = $('autoreconnect').checked;
  LS.set('nova.antiafk', a ? '1' : '0'); LS.set('nova.autoeat', e ? '1' : '0');
  LS.set('nova.autoreconnect', r ? '1' : '0'); LS.set('nova.reconnectDelay', $('reconnectDelay').value);
  $('s-afk').textContent = a ? 'Açık' : 'Kapalı';
  $('s-eat').textContent = e ? 'Açık' : 'Kapalı';
  window.nova.configureFeatures({ antiAfk: a, autoEat: e, autoReconnect: r, reconnectDelay: Number($('reconnectDelay').value) || 5 });
}
$('antiafk').onchange = pushFeatures;
$('autoeat').onchange = pushFeatures;
$('autoreconnect').onchange = pushFeatures;
$('reconnectDelay').onchange = pushFeatures;

// ---------- Çiftçi ----------
const farmerCfg = () => ({
  enabled: $('farmer').checked, command: $('command').value,
  intervalMinutes: $('interval').value, chestSlot: $('chest').value, goldSlot: $('gold').value
});
async function applyFarmer(quiet = false) {
  const cfg = farmerCfg();
  LS.set('nova.f.enabled', cfg.enabled ? '1' : '0');
  ['command', 'interval', 'chest', 'gold'].forEach(k => LS.set('nova.f.' + k, $(k).value));
  try {
    await window.nova.configureFarmer(cfg);
    $('s-farmer').textContent = cfg.enabled ? 'Açık' : 'Kapalı';
    if (!quiet) log('Çiftçi ayarları kaydedildi.', 'success');
  } catch (e) { log(cleanErr(e), 'error'); }
}
$('save').onclick = () => applyFarmer();
$('farmer').onchange = () => applyFarmer();

// ---------- Sohbet ----------
async function sendMsg(msg) {
  const id = $('chatAccount').value;
  try {
    await window.nova.chat({ id, message: msg });
    addChat(id, '› ' + msg, 'me');
    return true;
  } catch (e) { log(cleanErr(e), 'error'); return false; }
}
async function sendChat() {
  const msg = $('chatInput').value.trim();
  if (!msg) return;
  if (await sendMsg(msg)) $('chatInput').value = '';
}
// Hızlı komutlar: index.html içindeki .chip butonları (data-cmd) seçili hesapla anında gönderilir
document.querySelectorAll('.chip[data-cmd]').forEach(b => { b.onclick = () => sendMsg(b.dataset.cmd); });
$('chatSend').onclick = sendChat;
$('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
$('clearChat').onclick = () => { $('chatfeed').innerHTML = ''; };

// ---------- Çiftçi kayıt ----------
let sales = [];
let sessionStart = Date.now();
const nf = n => Math.round(n).toLocaleString('tr-TR');
const money = n => nf(n) + ' ₺';
const compact = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n));
const sum = (arr, k) => arr.reduce((a, x) => a + (x[k] || 0), 0);

function renderFarmLog() {
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const today = sales.filter(x => x.t >= dayStart.getTime());
  const session = sales.filter(x => x.t >= sessionStart);
  const setCard = (id, amount, list, extra) => {
    $(id).textContent = money(amount);
    $(id + '-sub').textContent = extra || `${nf(list.length)} satış · ${nf(sum(list, 'items'))} adet ürün`;
  };
  setCard('fl-today', sum(today, 'amount'), today);
  setCard('fl-session', sum(session, 'amount'), session);
  setCard('fl-total', sum(sales, 'amount'), sales);
  const hours = Math.max((Date.now() - sessionStart) / 3600000, 1 / 60);
  const rate = sum(session, 'amount') / hours;
  $('fl-rate').textContent = money(rate) + '/sa';
  $('fl-rate-sub').textContent = `≈ ${compact(rate * 24)} ₺ / gün · ${fmtTime(Date.now() - sessionStart)} süredir açık`;

  // Hesap bazında bugünkü kazanç
  const by = $('flByAcc'); by.innerHTML = '';
  const ids = [...new Set(today.map(x => x.id))].sort((a, b) => Number(a) - Number(b));
  for (const id of ids) {
    const mine = today.filter(x => x.id === id);
    const n = (states.get(id) || saved.get(id) || {}).username || 'Hesap ' + id;
    const d = document.createElement('div'); d.className = 'acct';
    d.append(`${n}: `);
    const b = document.createElement('b'); b.textContent = money(sum(mine, 'amount'));
    d.append(b, ` · ${nf(sum(mine, 'items'))} adet`);
    by.append(d);
  }

  // Son satışlar (en yeni üstte)
  const list = $('flList'); list.innerHTML = '';
  $('flEmpty').hidden = sales.length > 0;
  list.hidden = sales.length === 0;
  const todayStr = new Date().toDateString();
  for (const x of sales.slice(-300).reverse()) {
    const d = new Date(x.t);
    const row = document.createElement('div'); row.className = 'sale';
    const t = document.createElement('span'); t.className = 't';
    t.textContent = (d.toDateString() === todayStr ? '' : d.toLocaleDateString('tr-TR') + ' ') + d.toLocaleTimeString('tr-TR');
    const tag = document.createElement('span'); tag.className = 'tag a' + x.id; tag.textContent = 'H' + x.id;
    const n = document.createElement('span'); n.className = 'n'; n.textContent = `${nf(x.items)} adet ürün satıldı`;
    const m = document.createElement('span'); m.className = 'm'; m.textContent = '+' + money(x.amount);
    row.append(t, tag, n, m);
    list.append(row);
  }
}
$('flClear').onclick = async () => {
  if (!confirm('Tüm çiftçi satış kayıtları silinsin mi? (Geri alınamaz)')) return;
  try { await window.nova.farmerLogClear(); sales = []; renderFarmLog(); log('Çiftçi kayıtları sıfırlandı.', 'warning'); }
  catch (e) { log(cleanErr(e), 'error'); }
};
setInterval(() => { if ($('view-farmlog').classList.contains('active')) renderFarmLog(); }, 30000);

// ---------- Envanter penceresi ----------
let invId = null, invData = null, invTimer = null;
function renderInventory() {
  const list = $('invList'); list.innerHTML = '';
  if (!invData) return;
  const q = $('invSearch').value.trim().toLocaleLowerCase('tr-TR');
  $('invSub').textContent = `${nf(invData.totalItems)} eşya · ${invData.usedSlots}/36 slot dolu · ${invData.freeSlots} boş`;
  const items = invData.items.filter(i => !q || (i.display + ' ' + i.name + ' ' + i.custom).toLocaleLowerCase('tr-TR').includes(q));
  if (!items.length) {
    const e = document.createElement('div'); e.className = 'empty';
    e.textContent = invData.items.length ? 'Aramayla eşleşen eşya yok.' : 'Envanter boş.';
    list.append(e); return;
  }
  for (const i of items) {
    const row = document.createElement('div'); row.className = 'invrow';
    const nm = document.createElement('div'); nm.className = 'nm';
    nm.append(i.custom || i.display);
    if (i.worn) { const w = document.createElement('span'); w.className = 'worn'; w.textContent = 'takılı'; nm.append(w); }
    const sm = document.createElement('small');
    sm.textContent = (i.custom ? i.display + ' · ' : '') + `${i.stacks} yığın`;
    nm.append(sm);
    const ct = document.createElement('div'); ct.className = 'ct'; ct.textContent = '× ' + nf(i.count);
    row.append(nm, ct);
    list.append(row);
  }
}
async function loadInventory() {
  if (!invId) return;
  try { invData = await window.nova.inventory(invId); renderInventory(); }
  catch (e) {
    invData = null; $('invList').innerHTML = ''; $('invSub').textContent = cleanErr(e);
    clearInterval(invTimer); invTimer = null;
  }
}
function openInventory(id) {
  invId = id;
  const name = (states.get(id) || saved.get(id) || {}).username || 'Hesap ' + id;
  $('invTitle').textContent = `🎒 ${name} · Envanter`;
  $('invSub').textContent = 'Yükleniyor…'; $('invSearch').value = ''; $('invList').innerHTML = '';
  $('invModal').hidden = false;
  loadInventory();
  clearInterval(invTimer); invTimer = setInterval(loadInventory, 3000); // açıkken canlı yenilenir
}
function closeInventory() { $('invModal').hidden = true; invId = null; clearInterval(invTimer); invTimer = null; }
$('invClose').onclick = closeInventory;
$('invRefresh').onclick = loadInventory;
$('invSearch').oninput = renderInventory;
$('invModal').addEventListener('click', e => { if (e.target === $('invModal')) closeInventory(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('invModal').hidden) closeInventory(); });

// ---------- Gezinme (sayfalar) ----------
function showView(v) {
  if (!$('view-' + v)) v = 'accounts';
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  document.querySelectorAll('.sidebar nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  LS.set('nova.view', v);
  if (v === 'farmlog') renderFarmLog();
  if (v === 'chat') { const f = $('chatfeed'); requestAnimationFrame(() => { f.scrollTop = f.scrollHeight; }); }
}
document.querySelectorAll('.sidebar nav button').forEach(b => { b.onclick = () => showView(b.dataset.view); });

// ---------- Olaylar ----------
window.nova.onEvent(e => {
  if (e.kind === 'log') log(`[${e.id}] ${e.message}`, e.type);
  else if (e.kind === 'chat') addChat(e.id, e.message);
  else if (e.kind === 'sale') { sales.push({ t: e.t, id: String(e.id), items: e.items, amount: e.amount }); renderFarmLog(); }
  else if (e.kind === 'status') {
    states.clear();
    for (const x of e.data) states.set(String(x.id), x);
    render();
  }
});

// ---------- Başlangıç ----------
(async function init() {
  showView(LS.get('nova.view', 'accounts'));
  setDock(LS.get('nova.dockmin', '0') === '1');
  $('antiafk').checked = LS.get('nova.antiafk', '1') === '1';
  $('autoeat').checked = LS.get('nova.autoeat', '1') === '1';
  $('autoreconnect').checked = LS.get('nova.autoreconnect', '1') === '1';
  $('reconnectDelay').value = LS.get('nova.reconnectDelay', '5');
  $('farmer').checked = LS.get('nova.f.enabled', '0') === '1';
  $('autostart').checked = LS.get('nova.autostart', '0') === '1';
  for (const k of ['command', 'interval', 'chest', 'gold']) $(k).value = LS.get('nova.f.' + k, $(k).value);
  if ($('command').value === '/çifçi') $('command').value = '/çiftçi'; // eski yanlış varsayılanı düzelt

  try { for (const x of await window.nova.status()) states.set(String(x.id), x); } catch {}
  try { const fl = await window.nova.farmerLog(); sales = fl.sales || []; sessionStart = fl.sessionStart || sessionStart; } catch {}
  renderFarmLog();
  await refreshSaved();

  // Sunucu adresi girilmemiş hazır hesap varsa formda onu aç
  const noHost = [...saved.values()].find(a => !a.host);
  const first = noHost ? String(noHost.id) : IDS.find(n => !saved.has(n) && !states.has(n)) || '1';
  $('account').value = first;
  fillForm(first);

  pushFeatures();
  if ($('farmer').checked) applyFarmer(true); // yeniden açılışta çiftçi ayarı da geri yüklenir
  log('NOVA hazır.');

  if ($('autostart').checked && saved.size) {
    log('Açılışta otomatik bağlanma açık; kayıtlı hesaplar bağlanıyor…');
    connectAll(true);
  }
})();
