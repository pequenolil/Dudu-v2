'use strict';
/**
 * Escolher o microfone (pedido do Otaene, 23/12): Configurações → Voz do Du-Du → Microfone grava voz.microfone =
 * { id, nome }; a barra usa esse microfone no F1 e na escuta por "Dudu" (acha pelo id ou pelo nome; se sumiu, padrão).
 *   node tests/microfone.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const ler = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
const cmd = ler('src/renderer/command/renderer.js');
const ini = cmd.indexOf('  function audioDoMic(base) {'), fim = cmd.indexOf('  /* ---- Escuta contínua');
checa('a barra tem audioDoMic/pegaMic', ini > 0 && fim > ini);
const pedidos = [];
function roda(cfg, devices, falhaExato) {
  const ctx = {
    window: { api: { invoke: async () => ({ ok: true, data: cfg }) } },
    navigator: { mediaDevices: {
      enumerateDevices: async () => devices,
      getUserMedia: async (o) => { pedidos.push(o); if (falhaExato && o.audio && o.audio.deviceId) throw new Error('OverconstrainedError'); return { o }; }
    } },
    Promise, Object
  };
  vm.createContext(ctx);
  vm.runInContext(cmd.slice(ini, fim) + '\nthis.pegaMic = pegaMic;', ctx);
  return ctx.pegaMic;
}
const DEV = [{ kind: 'audioinput', deviceId: 'aaa', label: 'NVIDIA Broadcast' }, { kind: 'audioinput', deviceId: 'bbb', label: 'Microfone (HyperX)' }, { kind: 'audiooutput', deviceId: 'ccc', label: 'Fone' }];
(async () => {
  pedidos.length = 0; await roda(null, DEV)(true);
  checa('sem escolha: padrão do Windows (audio: true)', pedidos[0].audio === true);
  pedidos.length = 0; await roda({ id: 'bbb', nome: 'Microfone (HyperX)' }, DEV)(true);
  checa('escolhido: usa aquele microfone', pedidos[0].audio.deviceId.exact === 'bbb');
  pedidos.length = 0; await roda({ id: 'mudou', nome: 'Microfone (HyperX)' }, DEV)({ echoCancellation: true });
  checa('o id mudou: acha pelo nome e mantém as opções da escuta', pedidos[0].audio.deviceId.exact === 'bbb' && pedidos[0].audio.echoCancellation === true);
  pedidos.length = 0; await roda({ id: 'x', nome: 'Desconectado' }, DEV)(true);
  checa('escolhido desconectado: padrão', pedidos[0].audio === true);
  pedidos.length = 0; await roda({ id: 'bbb', nome: 'Microfone (HyperX)' }, DEV, true)(true);
  checa('o escolhido falhou ao abrir: tenta o padrão', pedidos.length === 2 && pedidos[1].audio === true);
  checa('F1 e escuta usam pegaMic', /pegaMic\(true\)\.then\(function\(stream\)/.test(cmd) && /pegaMic\(\{ echoCancellation: true/.test(cmd) && !/getUserMedia\(\{ audio: true \}\)\.then/.test(cmd));
  const html = ler('src/renderer/settings/index.html'), sr = ler('src/renderer/settings/renderer.js'), cs = ler('src/main/ipc/config-seguro.js');
  checa('Configurações: campo Microfone com "Padrão do Windows"', /<select id="mic"><option value="">Padrão do Windows<\/option><\/select>/.test(html) && /function listaMics\(pedirPermissao\)/.test(sr) && /salva\(\{ 'voz\.microfone': v \}/.test(sr));
  checa('o main aceita voz.microfone (limpo) e reabre a escuta ligada', /'voz\.microfone'/.test(cs) && /flatKey === 'voz\.microfone'/.test(cs) && /k === 'voz\.microfone' && config\.get\('voz\.wakeWord', false\) === true\) \{ setWakeWord\(false\); setWakeWord\(true\); \}/.test(cs));
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
