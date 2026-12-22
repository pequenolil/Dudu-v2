'use strict';
/**
 * Avisos dos lembretes (pedido da めいか): tocam mesmo com o quadro fechado (fica vivo escondido), aparecem sempre
 * (barra + mascote + notificação do Windows, não só o mascote), e o aviso único repete se não for marcado e some
 * depois de feito.   node tests/avisos-lembretes.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };

/* temAvisos: lê o lembretes.json de verdade (pasta temporária) */
const L = require(path.join(RAIZ, 'src/main/features/lembretes-arquivo'));
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-avisos-'));
L._teste.setDir(D);
checa('sem lembretes: nada para manter aberto', L.temAvisos() === false);
L.gravar([{ id: 'a', kind: 'dur', name: 'estudar', target: 60 }]); L._teste.gravaAgora();
checa('meta de tempo não conta como aviso', L.temAvisos() === false);
L.gravar([{ id: 'b', kind: 'sch', name: 'água', start: '09:00', end: '21:00', every: 60 }]); L._teste.gravaAgora();
checa('aviso repetido mantém o quadro vivo', L.temAvisos() === true);
L.gravar([{ id: 'c', kind: 'sch', name: 'remédio', once: true, quando: Date.now() + 60000, doneDate: '2026-12-22' }]); L._teste.gravaAgora();
checa('aviso único já feito não conta', L.temAvisos() === false);
try { fs.rmSync(D, { recursive: true, force: true }); } catch (_) {}

/* avisar: barra (fora de jogo) + notificação; em jogo só a notificação */
let jogo = false, mandados = [], notifs = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return { Notification: Object.assign(function (o) { notifs.push(o); return { on() {}, show() {} }; }, { isSupported: () => true }) };
  if (base === 'game-overlay') return { isGameMode: () => jogo };
  if (base === 'windows') return { showCommand() {}, getCommand: () => ({ isDestroyed: () => false, webContents: { isLoading: () => false, send: (ch, t) => mandados.push([ch, t]) } }) };
  if (base === 'companion') return { say() {} };
  return original.call(this, req, parent, ...r);
};
const A = require(path.join(RAIZ, 'src/main/features/avisar'));
let f = A.avisar({ titulo: 'Hora de: beber água', corpo: 'Marque como feito' });
checa('fora de jogo: aparece na barra (balão e voz) e na notificação do Windows', f.barra && f.notificacao && mandados[0][0] === 'cmd:greet' && /beber água/.test(mandados[0][1]) && /Du-Du/.test(notifs[0].title));
jogo = true; mandados = []; f = A.avisar({ titulo: 'Hora de: x' });
checa('em jogo: não abre a barra (tomaria o foco), só a notificação', !f.barra && f.notificacao && !mandados.length);
Module._load = original;

const js = R('src/main/ipc/janelas-send.js'), win = R('src/main/windows.js'), idx = R('src/main/index.js'), notes = R('src/renderer/notes.html');
checa('o quadro usa o aviso completo (não só o mascote)', /on\(SEND\.ALERT,\s+\(titulo, corpo\) => require\('\.\.\/features\/avisar'\)\.avisar/.test(js));
checa('com aviso, fechar no X só esconde; e o quadro sobe escondido ao abrir o Du-Du', /if \(_temAvisos\(\)\) \{ e\.preventDefault\(\); _notes\.hide\(\); \}/.test(win) && /app\.isQuitting\) return/.test(win) && /windows\.garanteNotas\(\)/.test(idx));
checa('aviso único: repete a cada 5 min (até 6x) se não marcar; os antigos não voltam a tocar', /var REP_MIN=5,REP_MAX=6/.test(notes) && /notify\(t,true\)/.test(notes) && /now-\(\+t\.quando\)<\(REP_MAX\*REP_MIN\+2\)\*60000/.test(notes));
checa('aviso único: feito some sozinho (dá pra desfazer) e não volta no dia seguinte', /function isDone\(t\)\{return t\.once\?!!t\.doneDate:/.test(notes) && /t\.someEm=Date\.now\(\)\+SOME_MS/.test(notes) && /function limpaUnicos\(\)/.test(notes));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
