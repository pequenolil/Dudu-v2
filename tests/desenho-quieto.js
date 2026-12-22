'use strict';
/* "Quieto enquanto desenho" (modo-desenho.concentrado + fila-fala): programa de desenho em tela cheia ou maximizado
 * segura os comentários automáticos; o que você pediu, alertas e os comentários do desenho continuam. */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };
const st = new Map();
let janela = null;
const orig = Module._load;
Module._load = function (req, ...a) {
  if (/state-store$/.test(req)) return { get: (k, d) => (st.has(k) ? st.get(k) : d), set: (k, v) => st.set(k, v) };
  if (/scheduler\/game-throttle$/.test(req)) return { ultimaJanela: () => janela };
  return orig.call(this, req, ...a);
};
const D = require(path.join(RAIZ, 'src/main/features/modo-desenho.js'));   // (o falso fica até o fim: o require de dentro é na hora)
const mon = { x: 0, y: 0, w: 1920, h: 1080 };
janela = { processName: 'CLIPStudioPaint', title: 'Clip Studio', rect: { x: -8, y: -8, w: 1936, h: 1048 }, monitor: mon, fullscreen: false, t: Date.now() };
checa('Clip Studio maximizado em foco: concentrado', D.concentrado() === true);
janela = Object.assign({}, janela, { rect: { x: 100, y: 100, w: 900, h: 700 } });
checa('janela pequena: não', D.concentrado() === false);
janela = Object.assign({}, janela, { fullscreen: true });
checa('tela cheia: sim', D.concentrado() === true);
janela = { processName: 'chrome', title: 'tutorial de Krita - YouTube', rect: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: mon, fullscreen: true, t: Date.now() };
checa('navegador com "Krita" no título: não é desenhar', D.concentrado() === false);
janela = { processName: 'krita', title: 'Krita', rect: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: mon, fullscreen: true, t: Date.now() - 60000 };
checa('visto há mais de 20 s (barra aberta): não', D.concentrado() === false);
janela.t = Date.now(); st.set('desenho.quieto', false);
checa('dá para desligar', D.concentrado() === false);
Module._load = orig;
const ff = fs.readFileSync(path.join(RAIZ, 'src/main/tts/fila-fala.js'), 'utf8');
checa('fila de falas: só comentário/ambiente esperam; resposta, alerta e o comentário do desenho passam', /if \(prio >= PRIO\.comentario && opts\.origem !== 'desenho'\)/.test(ff) && /motivo: 'desenhando'/.test(ff));
checa('comentário de arte sai com origem "desenho"', /origem: arte \? 'desenho' : 'tela' \}\);/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/screen-comments.js'), 'utf8')));
checa('chave nas Configurações (Tela e desenho)', /"desenhoQuieto"/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/config.html'), 'utf8')) && /desenhoQuieto:\{ get:/.test(fs.readFileSync(path.join(RAIZ, 'src/main/ipc/config-seguro.js'), 'utf8')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
