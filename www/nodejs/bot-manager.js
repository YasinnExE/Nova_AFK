const mineflayer = require('mineflayer');

const sleep = ms => new Promise(res => setTimeout(res, ms));
const reasonText = r => { try { return typeof r === 'string' ? r : JSON.stringify(r); } catch { return String(r); } };

// ---- Çiftçi satış mesajı ayrıştırma ----
// Sunucu mesajı küçük harf Unicode ile yazıyor; önce normal harflere çeviriyoruz.
const SMALLCAPS = {
  '\u1D00': 'a', '\u0299': 'b', '\u1D04': 'c', '\u1D05': 'd', '\u1D07': 'e', '\uA730': 'f', '\u0262': 'g',
  '\u029C': 'h', '\u026A': 'i', '\u1D0A': 'j', '\u1D0B': 'k', '\u029F': 'l', '\u1D0D': 'm', '\u0274': 'n',
  '\u1D0F': 'o', '\u1D18': 'p', '\u01EB': 'q', '\u0280': 'r', '\uA731': 's', '\u1D1B': 't', '\u1D1C': 'u',
  '\u1D20': 'v', '\u1D21': 'w', '\u028F': 'y', '\u1D22': 'z'
};
const normText = s => String(s || '')
  .replace(/[\u1D00-\u1D2F\u0250-\u02AF\uA730-\uA73F\u01EB]/g, c => SMALLCAPS[c] || c)
  .replace(/\u0131/g, 'i')
  .toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const SUFFIX = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
function parseAmount(num, suffix) {
  if (suffix) return Math.round(parseFloat(num.replace(',', '.')) * SUFFIX[suffix]);
  if (/^\d{1,3}([.,]\d{3})+$/.test(num)) return Number(num.replace(/[.,]/g, ''));
  return Math.round(parseFloat(num.replace(',', '.')));
}
function parseSale(message) {
  const m = normText(message).match(/([\d.,]+)\s*adet\s*urun\s*satildi[^\d]*([\d.,]+)\s*([kmbt]?)\s*₺/);
  if (!m) return null;
  const items = Number(m[1].replace(/[.,]/g, ''));
  const amount = parseAmount(m[2], m[3]);
  if (!(items >= 0) || !(amount >= 0) || Number.isNaN(amount)) return null;
  return { items, amount };
}

// ---- Envanter: eşya özel adı (varsa) ----
const flatText = x => {
  if (x == null) return '';
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) return x.map(flatText).join('');
  if (typeof x === 'object') {
    if (x.type && 'value' in x) return flatText(x.value);
    return flatText(x.text) + flatText(x.extra);
  }
  return '';
};
function customName(it) {
  try {
    let n = it.customName;
    if (!n) return '';
    if (typeof n === 'string' && /^\s*[\[{"]/.test(n)) { try { n = JSON.parse(n); } catch {} }
    return flatText(n).replace(/§./g, '').trim();
  } catch { return ''; }
}

// Zararlı / istenmeyen yiyecekler: otomatik yemek bunları asla seçmez.
const BAD_FOODS = new Set([
  'rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken',
  'golden_apple', 'enchanted_golden_apple', 'suspicious_stew', 'chorus_fruit'
]);

// Registry boş/eksik gelirse kullanılacak yedek yiyecek listesi (isim -> doyurma puanı)
const FALLBACK_FOODS = {
  cooked_beef: 8, cooked_porkchop: 8, cooked_mutton: 6, cooked_chicken: 6, cooked_rabbit: 5,
  cooked_cod: 5, cooked_salmon: 6, steak: 8, bread: 5, baked_potato: 5, carrot: 3,
  golden_carrot: 6, apple: 4, melon_slice: 2, sweet_berries: 2, glow_berries: 2,
  cookie: 2, pumpkin_pie: 8, mushroom_stew: 6, beetroot_soup: 6, rabbit_stew: 10,
  dried_kelp: 1, beetroot: 1, potato: 1, beef: 3, porkchop: 3, mutton: 2, rabbit: 3,
  cod: 2, salmon: 2, tropical_fish: 1, honey_bottle: 6, cake: 2
};

class BotManager {
  constructor(emit) {
    this.emit = emit;
    this.bots = new Map();
    this.features = { antiAfk: true, autoEat: true, eatBelow: 17, autoReconnect: true, reconnectDelay: 5 };
    this.farmer = { enabled: false, command: '/çiftçi', intervalMinutes: 10, chestSlot: 10, goldSlot: 53 };
    // Panelde canlı değerler (can, açlık, ping, koordinat) için durum yayını
    setInterval(() => { if (this.bots.size) this.emit({ kind: 'status', data: this.status() }); }, 2000);
  }

  log(id, message, type = 'info') {
    this.emit({ kind: 'log', id, message, type, time: new Date().toLocaleTimeString() });
  }

  status() {
    return [...this.bots.entries()].map(([id, r]) => {
      const b = r.bot;
      const p = b && b.entity && b.entity.position;
      let inv = 0;
      try { inv = b.inventory.slots.slice(9, 45).filter(Boolean).length; } catch {}
      // Sunucunun oyuncu listesinde gönderdiği gerçek skin (SkinsRestorer vb. dahil)
      let skinUrl = null;
      try {
        const sd = b && b.player && b.player.skinData;
        skinUrl = (sd && (sd.url || (sd.textures && sd.textures.SKIN && sd.textures.SKIN.url))) || null;
      } catch {}
      return {
        id, username: r.username, host: r.host, port: r.port, state: r.state, skinUrl,
        health: b && b.health != null ? b.health : null,
        food: b && b.food != null ? b.food : null,
        inv,
        ping: b && b.player && b.player.ping != null ? b.player.ping : null,
        pos: p ? { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) } : null,
        startedAt: r.state === 'online' ? r.startedAt : null
      };
    });
  }

  async connect(cfg) {
    const id = String(cfg.id);
    if (!cfg.host || !cfg.username) throw new Error('Sunucu adresi ve oyuncu adı gerekli.');
    const existing = this.bots.get(id);
    if (existing && existing.state !== 'offline') throw new Error('Bu hesap zaten bağlı.');
    if (existing) this.disconnect(id);

    const record = {
      username: cfg.username, host: cfg.host, port: Number(cfg.port || 25565),
      password: cfg.password || '', afterLogin: cfg.afterLogin || '',
      afterLogin2: cfg.afterLogin2 || '', afterLogin2Delay: Math.max(1, Number(cfg.afterLogin2Delay) || 5),
      authTries: 0, lastAuth: 0,
      state: 'connecting', bot: null, busy: false, timer: null, startedAt: null,
      waitingFor: null, waitTimer: null, nextFarmer: 0, nextAfk: Date.now() + 15000, noFoodUntil: 0,
      cfg: { ...cfg, id }, manual: false,
      attempts: Number(cfg._attempts) || 0, reconnectTimer: null
    };
    this.bots.set(id, record);

    let bot;
    try {
      bot = mineflayer.createBot({
        host: record.host, port: record.port, username: record.username,
        auth: 'offline', version: cfg.version || '1.21.4'
      });
    } catch (e) {
      this.bots.delete(id);
      throw e;
    }
    record.bot = bot;

    bot.once('login', () => {
      record.state = 'online';
      record.startedAt = Date.now();
      record.nextFarmer = Date.now() + 20000;
      this.log(id, `${record.username} sunucuya bağlandı.`, 'success');
      this.emit({ kind: 'status', data: this.status() });
    });
    bot.once('spawn', () => {
      // Giriş sonrası komutlar: 1. komut 5 sn sonra, 2. komut ayarlanan süre kadar sonra
      const steps = [];
      if (record.afterLogin) steps.push({ cmd: record.afterLogin, wait: 5000, label: 'Giriş sonrası komut' });
      if (record.afterLogin2) steps.push({ cmd: record.afterLogin2, wait: steps.length ? record.afterLogin2Delay * 1000 : 5000, label: '2. giriş sonrası komut' });
      let at = 0;
      for (const s of steps) {
        at += s.wait;
        setTimeout(() => {
          if (record.state === 'online') {
            try { bot.chat(s.cmd); this.log(id, `${s.label} gönderildi: ${s.cmd}`); } catch {}
          }
        }, at);
      }
    });
    bot.on('kicked', reason => this.log(id, `Sunucudan atıldı: ${reasonText(reason)}`, 'error'));
    bot.on('error', err => this.log(id, `Bağlantı hatası: ${err.message}`, 'error'));
    bot.on('end', reason => {
      const wasOnlineFor = record.startedAt ? Date.now() - record.startedAt : 0;
      record.state = 'offline';
      record.startedAt = null;
      record.waitingFor = null;
      if (record.timer) clearInterval(record.timer);
      if (record.waitTimer) clearTimeout(record.waitTimer);
      this.log(id, `Bağlantı kapandı: ${String(reason || '')}`, 'warning');
      if (wasOnlineFor > 60000) record.attempts = 0;
      if (!record.manual && this.features.autoReconnect && this.bots.get(id) === record) {
        this.scheduleReconnect(id, record);
      }
      this.emit({ kind: 'status', data: this.status() });
    });
    bot.on('messagestr', message => {
      this.emit({ kind: 'chat', id, message });
      this.handleAuth(id, message);
      const sale = parseSale(message);
      if (sale) {
        this.emit({ kind: 'sale', id, t: Date.now(), items: sale.items, amount: sale.amount });
        this.log(id, `Çiftçi satışı: ${sale.items.toLocaleString('tr-TR')} adet ürün → +${sale.amount.toLocaleString('tr-TR')} ₺`, 'success');
      }
    });
    bot.on('windowOpen', window => this.handleWindow(id, window));
    // Teşhis: sunucu menü paketi gönderiyor mu?
    bot._client.on('open_window', p => {
      if (record.waitingFor) this.log(id, `Sunucudan menü paketi geldi (tip ${p.inventoryType}).`);
    });
    record.timer = setInterval(() => this.tick(id).catch(() => {}), 2000);
    this.emit({ kind: 'status', data: this.status() });
    return { ok: true, id };
  }

  configureFeatures(cfg) {
    this.features.antiAfk = !!cfg.antiAfk;
    this.features.autoEat = !!cfg.autoEat;
    this.features.autoReconnect = cfg.autoReconnect !== false;
    this.features.reconnectDelay = Math.max(2, Number(cfg.reconnectDelay) || 5);
    this.log('system', `Anti-AFK: ${this.features.antiAfk ? 'açık' : 'kapalı'} · Otomatik yemek: ${this.features.autoEat ? 'açık' : 'kapalı'} · Otomatik yeniden bağlan: ${this.features.autoReconnect ? 'açık' : 'kapalı'}`);
    if (!this.features.autoReconnect) {
      for (const r of this.bots.values()) {
        if (r.reconnectTimer) { clearTimeout(r.reconnectTimer); r.reconnectTimer = null; r.state = 'offline'; }
      }
      this.emit({ kind: 'status', data: this.status() });
    }
    return { ok: true };
  }

  // ---- Otomatik yeniden bağlanma (üstel bekleme: 5, 10, 20, 40, 60 sn) ----
  scheduleReconnect(id, record) {
    record.attempts++;
    const base = this.features.reconnectDelay;
    const delay = Math.min(60, base * 2 ** Math.min(record.attempts - 1, 4));
    record.state = 'reconnecting';
    this.log(id, `${delay} sn sonra yeniden bağlanılacak (deneme ${record.attempts}).`, 'warning');
    record.reconnectTimer = setTimeout(async () => {
      record.reconnectTimer = null;
      if (record.manual || this.bots.get(id) !== record || !this.features.autoReconnect) return;
      record.state = 'offline';
      try {
        await this.connect({ ...record.cfg, _attempts: record.attempts });
        this.log(id, 'Yeniden bağlanılıyor…');
      } catch (e) {
        this.log(id, `Yeniden bağlanma başarısız: ${e.message}`, 'error');
        const rec = this.bots.get(id) || record;
        if (!rec.manual && this.features.autoReconnect) {
          this.bots.set(id, rec);
          this.scheduleReconnect(id, rec);
        }
      }
    }, delay * 1000);
    this.emit({ kind: 'status', data: this.status() });
  }

  configureFarmer(cfg) {
    this.farmer = {
      enabled: !!cfg.enabled,
      command: String(cfg.command || '/çiftçi'),
      intervalMinutes: Math.max(1, Number(cfg.intervalMinutes || 10)),
      chestSlot: Number(cfg.chestSlot),
      goldSlot: Number(cfg.goldSlot)
    };
    for (const r of this.bots.values()) {
      if (this.farmer.enabled) r.nextFarmer = Date.now() + 5000; // ilk çalıştırma 5 sn sonra
    }
    this.log('system', this.farmer.enabled ? 'Çiftçi otomasyonu etkinleştirildi.' : 'Çiftçi otomasyonu kapatıldı.');
    this.farmerNote('system', this.farmer.enabled ? 'Çiftçi açık' : 'Çiftçi kapalı');
    return { ok: true };
  }

  // ---- Otomatik /login ve /register ----
  handleAuth(id, message) {
    const r = this.bots.get(id);
    if (!r || !r.password) return;
    const now = Date.now();
    if (now - r.lastAuth > 60000) r.authTries = 0;
    if (r.authTries >= 3 || now - r.lastAuth < 3000) return;
    const m = message.toLowerCase();
    if (m.includes('/register') || m.includes('/kayıt') || m.includes('/kayit')) {
      r.lastAuth = now; r.authTries++;
      r.bot.chat(`/register ${r.password} ${r.password}`);
      this.log(id, 'Kayıt komutu gönderildi.');
    } else if (m.includes('/login') || m.includes('/giriş') || m.includes('/giris')) {
      r.lastAuth = now; r.authTries++;
      r.bot.chat(`/login ${r.password}`);
      this.log(id, 'Giriş komutu gönderildi.');
    }
  }

  // ---- Ana döngü ----
  async tick(id) {
    const r = this.bots.get(id);
    if (!r || r.state !== 'online' || r.busy || r.waitingFor) return;
    if (this.features.autoEat && await this.autoEat(id, r)) return;
    if (this.farmer.enabled && Date.now() >= r.nextFarmer) { this.runFarmer(id, r); return; }
    if (this.features.antiAfk && Date.now() >= r.nextAfk) await this.antiAfk(id, r);
  }

  // ---- Otomatik yemek: envanterin TÜM slotlarındaki yiyecekleri tarar ----
  foodPoints(bot, item) {
    const reg = bot.registry || {};
    if (reg.foods && reg.foods[item.type]) return reg.foods[item.type].foodPoints;
    if (reg.foodsByName && reg.foodsByName[item.name]) return reg.foodsByName[item.name].foodPoints;
    return FALLBACK_FOODS[item.name] || 0;
  }

  async autoEat(id, r) {
    const bot = r.bot;
    if (bot.food == null || bot.food > this.features.eatBelow) return false;
    if (Date.now() < r.noFoodUntil) return false;

    // Tüm slotlar: hotbar + çanta + offhand (null olanları atla)
    const all = bot.inventory.slots.filter(Boolean);
    const candidates = all
      .filter(i => !BAD_FOODS.has(i.name) && this.foodPoints(bot, i) > 0)
      .sort((a, b) => this.foodPoints(bot, b) - this.foodPoints(bot, a));

    if (!candidates.length) {
      const names = [...new Set(all.map(i => i.name))].join(', ') || 'boş';
      this.log(id, `Yenebilir yiyecek bulunamadı. Envanter: ${names}`, 'warning');
      r.noFoodUntil = Date.now() + 30000;
      return false;
    }

    const item = candidates[0];
    const prev = bot.heldItem;
    r.busy = true;
    try {
      await bot.equip(item, 'hand');
      await bot.consume();
      this.log(id, `${item.displayName || item.name} yendi (açlık ${bot.food}/20).`, 'success');
      if (prev && prev.type !== item.type) {
        const again = bot.inventory.items().find(i => i.type === prev.type);
        if (again) await bot.equip(again, 'hand');
      }
    } catch (e) {
      this.log(id, `Yemek yenemedi (${item.name}): ${e.message}`, 'warning');
      r.noFoodUntil = Date.now() + 10000;
    } finally {
      r.busy = false;
    }
    return true;
  }

  // ---- Gelişmiş Anti-AFK: zıplama, bakış, eğilme, minik adım ----
  async antiAfk(id, r) {
    const bot = r.bot;
    r.nextAfk = Date.now() + 20000 + Math.random() * 25000;
    r.busy = true;
    try {
      const act = Math.floor(Math.random() * 4);
      if (act === 0) {
        bot.setControlState('jump', true); await sleep(250); bot.setControlState('jump', false);
      } else if (act === 1) {
        await bot.look(bot.entity.yaw + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6, true);
      } else if (act === 2) {
        bot.setControlState('sneak', true); await sleep(500); bot.setControlState('sneak', false);
      } else {
        const dir = Math.random() < 0.5 ? 'left' : 'right';
        bot.setControlState(dir, true); await sleep(180); bot.setControlState(dir, false);
      }
    } catch {} finally {
      try { bot.clearControlStates(); } catch {}
      r.busy = false;
    }
  }

  // ---- Çiftçi: komut -> sandık -> altın külçesi -> menüyü kapat -> sağ/sol ----
  farmerNote(id, status) {
    const r = this.bots.get(id);
    this.emit({ kind: 'farmer', id, username: r ? r.username : '', status });
  }

  farmerWait(r, ms, fn) {
    if (r.waitTimer) clearTimeout(r.waitTimer);
    r.waitTimer = setTimeout(fn, ms);
  }

  farmerFail(id, r, why) {
    if (r.waitTimer) clearTimeout(r.waitTimer);
    r.waitingFor = null;
    try { if (r.bot.currentWindow) r.bot.closeWindow(r.bot.currentWindow); } catch {}
    this.log(id, `Çiftçi: ${why}`, 'warning');
    this.farmerNote(id, `Hata: ${why}`);
  }

  runFarmer(id, r, attempt = 1) {
    r.nextFarmer = Date.now() + this.farmer.intervalMinutes * 60000;
    try {
      if (r.bot.currentWindow) r.bot.closeWindow(r.bot.currentWindow); // açık kalan menüyü temizle
      r.waitingFor = 'chest';
      r.bot.chat(this.farmer.command);
      this.log(id, `${this.farmer.command} komutu gönderildi (deneme ${attempt}/3).`);
    } catch (e) {
      return this.farmerFail(id, r, `komut gönderilemedi (${e.message})`);
    }
    this.farmerWait(r, 10000, () => {
      if (r.waitingFor !== 'chest' || r.state !== 'online') return;
      if (attempt < 3) this.runFarmer(id, r, attempt + 1);
      else this.farmerFail(id, r, 'komuttan sonra menü açılmadı. Komutu ve hesabın doğru sunucuda olduğunu kontrol et.');
    });
  }

  async handleWindow(id, window) {
    const r = this.bots.get(id);
    if (!r) return;
    if (r.waitingFor === 'gold') return this.clickGold(id, r, false);
    if (r.waitingFor !== 'chest') return;
    r.waitingFor = 'chestClick';
    if (r.waitTimer) clearTimeout(r.waitTimer);
    const slot = this.farmer.chestSlot;
    await sleep(800); // menü içeriğinin yüklenmesini bekle
    if (r.waitingFor !== 'chestClick' || r.state !== 'online') return;
    if (!(slot >= 0)) return this.farmerFail(id, r, 'sandık slotu ayarlanmamış.');
    r.waitingFor = 'gold';
    r.bot.clickWindow(slot, 0, 0).catch(e => this.log(id, `Tıklama hatası: ${e.message}`, 'warning'));
    this.log(id, `Menü sandık slotuna tıklandı (${slot}).`);
    // Bazı sunucular yeni menü açmaz, aynı menünün içini değiştirir
    this.farmerWait(r, 3000, () => this.clickGold(id, r, true));
  }

  async clickGold(id, r, sameWindow) {
    if (r.waitingFor !== 'gold') return;
    r.waitingFor = 'closing';
    if (r.waitTimer) clearTimeout(r.waitTimer);
    const slot = this.farmer.goldSlot;
    try {
      await sleep(800);
      if (r.waitingFor !== 'closing' || r.state !== 'online') return;
      const window = r.bot.currentWindow;
      if (!window) return this.farmerFail(id, r, 'sandığa tıklayınca menü kapandı. Sandık slotunu kontrol et.');
      const item = window.slots[slot];
      // Menü değişmediyse yanlış eşyaya basmamak için altın olduğunu kontrol et
      if (sameWindow && (!item || item.name !== 'gold_ingot')) {
        return this.farmerFail(id, r, `${slot}. slotta altın yok (${item ? item.name : 'boş'}). Slot numaralarını kontrol et.`);
      }
      r.bot.clickWindow(slot, 0, 0).catch(e => this.log(id, `Tıklama hatası: ${e.message}`, 'warning'));
      this.log(id, `Altın külçesi slotuna tıklandı (${slot}).`);
      await sleep(600);
      try { if (r.bot.currentWindow) r.bot.closeWindow(r.bot.currentWindow); } catch {}
      await sleep(200);
      await this.strafe(id);
      r.waitingFor = null;
      this.farmerNote(id, 'Çiftçi turu tamamlandı');
    } catch (e) {
      this.farmerFail(id, r, `menü işlemi başarısız (${e.message})`);
    }
  }

  async strafe(id) {
    const r = this.bots.get(id);
    if (!r || r.state !== 'online') return;
    r.busy = true;
    try {
      r.bot.setControlState('left', true); await sleep(600);
      r.bot.setControlState('left', false); await sleep(200);
      r.bot.setControlState('right', true); await sleep(600);
      r.bot.setControlState('right', false);
      this.log(id, 'Sağ-sol hareket tamamlandı.');
    } catch (e) {
      this.log(id, `Hareket hatası: ${e.message}`, 'warning');
    } finally {
      try { r.bot.clearControlStates(); } catch {}
      r.busy = false;
    }
  }

  // ---- Envanter görüntüleme (eşya adına göre toplanmış) ----
  inventory(id) {
    const r = this.bots.get(String(id));
    if (!r || r.state !== 'online' || !r.bot || !r.bot.inventory) throw new Error('Hesap bağlı değil.');
    const slots = r.bot.inventory.slots;
    const groups = new Map();
    let total = 0, mainUsed = 0;
    for (let i = 5; i <= 45; i++) {          // 5-8: zırh, 9-35: çanta, 36-44: hotbar, 45: sol el
      const it = slots[i];
      if (!it) continue;
      total += it.count;
      if (i >= 9 && i <= 44) mainUsed++;
      const custom = customName(it);
      const key = it.name + '|' + custom;
      let g = groups.get(key);
      if (!g) { g = { name: it.name, display: it.displayName || it.name, custom, count: 0, stacks: 0, worn: false }; groups.set(key, g); }
      g.count += it.count; g.stacks++;
      if ((i >= 5 && i <= 8) || i === 45) g.worn = true;
    }
    const items = [...groups.values()].sort((a, b) => b.count - a.count || a.display.localeCompare(b.display));
    return { id: String(id), username: r.username, items, totalItems: total, usedSlots: mainUsed, freeSlots: 36 - mainUsed };
  }

  chat(id, message) {
    const r = this.bots.get(String(id));
    if (!r || r.state !== 'online') throw new Error('Hesap bağlı değil.');
    r.bot.chat(String(message));
    return { ok: true };
  }

  disconnect(id) {
    id = String(id);
    const r = this.bots.get(id);
    if (!r) return { ok: true };
    r.manual = true;
    if (r.timer) clearInterval(r.timer);
    if (r.waitTimer) clearTimeout(r.waitTimer);
    if (r.reconnectTimer) { clearTimeout(r.reconnectTimer); r.reconnectTimer = null; }
    try { r.bot.quit('NOVA disconnect'); } catch {}
    this.bots.delete(id);
    this.emit({ kind: 'status', data: this.status() });
    return { ok: true };
  }

  stopAll() { for (const id of [...this.bots.keys()]) this.disconnect(id); }
}
module.exports = { BotManager };
