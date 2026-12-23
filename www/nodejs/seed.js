// Hazır test hesabı. Bu dosya şifre içerir: güncelleme (public) reposuna KOYMA.
const fs = require('fs');
const path = require('path');
module.exports = dir => {
  const file = path.join(dir, 'accounts.json');
  let store;
  try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { store = {}; }
  if (store.seeded) return;
  store.accounts = store.accounts || {};
  const username = 'YasinExE_AFK';
  let acc = Object.values(store.accounts).find(a => a.username === username);
  const id = ['1', '2', '3', '4', '5'].find(n => !store.accounts[n]);
  if (!acc && id) acc = store.accounts[id] = { id, username, port: 25565,
    password: 'raw:' + Buffer.from('yasinaga123').toString('base64') };
  if (acc) Object.assign(acc, { host: acc.host || 'play.minertown.net',
    afterLogin: acc.afterLogin || '/skyblock', afterLogin2: acc.afterLogin2 || '/is go', afterLogin2Delay: acc.afterLogin2Delay || 5 });
  store.seeded = true;
  fs.writeFileSync(file, JSON.stringify(store, null, 2));
};
