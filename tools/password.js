'use strict';
// Пароль страницы модератора. node tools/password.js <папка данных> [пароль]: без пароля придумает сам. Старые входы гаснут, перезапуск не нужен
const crypto = require('crypto'), fs = require('fs'), dir = process.argv[2];
const A = 'abcdefghkmnprstuvwxyz23456789', pw = process.argv[3] || Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join('')).join('-');
const salt = crypto.randomBytes(16).toString('hex');
fs.writeFileSync(dir + '/admin.json.tmp', JSON.stringify({ salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex'), secret: crypto.randomBytes(32).toString('hex') }), { mode: 0o600 });
fs.renameSync(dir + '/admin.json.tmp', dir + '/admin.json');
console.log(pw);
