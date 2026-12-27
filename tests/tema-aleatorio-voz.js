'use strict';
/**
 * 27/12 (Lucas): "Tema aleatório a cada vez que a barra abre" era salvo e nada usava; e a seção de voz das respostas
 * saiu da Aparência para Configurações (sem apagar nada: mesmos campos, mesmo jeito de salvar).
 *   node tests/tema-aleatorio-voz.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { ipcMain: { handle() {}, on() {}, removeHandler() {} }, app: { getPath: () => require('os').tmpdir(), on() {} }, BrowserWindow: { getAllWindows: () => [] }, shell: {}, dialog: {}, screen: {} };
  if (/config-store$|state-store$/.test(req)) return { get: (k, d) => d, set() {} };
  if (/tts-manager$|cloud-provider$|companion$|sound-mixer$|diary$/.test(req)) return {};
  return original.call(this, req, parent, ...r);
};
const J = require(path.join(RAIZ, 'src/main/ipc/janelas-v1.js'));
Module._load = original;
const lista = J._estilosDaBarra();
checa('lê os estilos da barra (inclui Aero, Metro e Lâmina Verde)', lista.length >= 10 && lista.includes('metro') && lista.includes('lamina'), lista.length);
const vistos = new Set();
for (let i = 0; i < 200; i++) { const e = J._sorteiaEstilo('metro'); vistos.add(e); }
checa('sorteia sempre um estilo diferente do atual', !vistos.has('metro') && [...vistos].every((e) => lista.includes(e)));
checa('e varia (não cai sempre no mesmo)', vistos.size > 5, vistos.size);
const win = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
checa('a barra chama o sorteio antes de abrir (só quando estava fechada)', /function setAntesDeAbrirBarra/.test(win) && /!manter && _antesDeAbrir && !c\.isVisible\(\)/.test(win) && /setAntesDeAbrirBarra, toggleCommand/.test(win));
const jv = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/janelas-v1.js'), 'utf8');
checa('só sorteia com a opção ligada', /state\.get\('barAleat', false\) !== true\) return/.test(jv));
const ap = fs.readFileSync(path.join(RAIZ, 'src/renderer/aparencia.html'), 'utf8');
const st = fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8');
const vz = fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/voz-respostas.js'), 'utf8');
const ids = ['vozon', 'vozlang', 'vozsel', 'voztest', 'vozmotor', 'fishid', 'fishkey', 'elvsel', 'elvkey', 'vozrate', 'vozpitch', 'vozvol', 'vozlista'];
checa('a voz saiu da Aparência (fica só um aviso com botão para abrir)', ids.every((i) => !ap.includes('id="' + i + '"')) && /id="abreVoz"/.test(ap) && !/vozRender|elvRender/.test(ap));
checa('e está inteira em Configurações', ids.every((i) => st.includes('id="' + i + '"')) && /id="vozRespostas"/.test(st) && /<script src="voz-respostas\.js"><\/script>/.test(st));
checa('salva do mesmo jeito de antes (aparenciaGet/aparenciaSet {voz})', /aparenciaSet\(p\)/.test(vz) && /set\(\{ ?voz: ?p ?\}\)|set\(\{voz:p\}\)/.test(vz) && /function vozRender/.test(vz) && /function elvRender/.test(vz));
checa('o botão "Tema aleatório" continua na Aparência', /id="aleat"/.test(ap));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
