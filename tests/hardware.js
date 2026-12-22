'use strict';
/* Detector de hardware e teto de RAM (src/main/features/hardware.js): perfil, teto automático, modo economia que
 * solta o ML e pausa o trabalho em segundo plano, e volta sozinho quando a memória baixa. */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };

const cfg = new Map();
let usoKB = 500 * 1024, bateria = false, livre = 0.5, jogo = false, paradoSeg = 0, cpuUso = 0.1;
const cpuT = { idle: 0, user: 0 };
function passaCPU() { cpuT.user += 1000 * cpuUso; cpuT.idle += 1000 * (1 - cpuUso); }
const osReal = require('os');
const pausas = [];
const orig = Module._load;
Module._load = function (req, ...a) {
  if (req === 'electron') return { app: { getAppMetrics: () => [{ memory: { workingSetSize: usoKB } }, { name: 'Du-Du voz (Whisper)', memory: { workingSetSize: 900 * 1024 } }], getGPUInfo: async () => ({ auxAttributes: { glRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)' } }) }, powerMonitor: { isOnBatteryPower: () => bateria, getSystemIdleTime: () => paradoSeg } };
  if (/config-store$/.test(req)) return { get: (k, d) => (cfg.has(k) ? cfg.get(k) : d), set: (k, v) => cfg.set(k, v), onChange: () => () => {} };
  if (/ai\/ml-brain$/.test(req)) return { pausaMemoria: async (on) => { pausas.push(on); } };
  if (req === 'os') return Object.assign({}, osReal, { freemem: () => osReal.totalmem() * livre, cpus: () => { passaCPU(); return [{ model: 'CPU de teste', times: { user: cpuT.user, nice: 0, sys: 0, idle: cpuT.idle, irq: 0 } }]; } });
  if (/game\/game-overlay$/.test(req)) return { isGameMode: () => jogo };
  return orig.call(this, req, ...a);
};
const H = require(path.join(RAIZ, 'src/main/features/hardware.js'));
(async () => {
  const P = H._teste.perfilDe;
  checa('perfil: 8 GB ou 4 núcleos = leve; 16 GB e 8+ núcleos = forte; resto normal', P({ ramGB: 8, nucleos: 8 }) === 'leve' && P({ ramGB: 32, nucleos: 4 }) === 'leve' && P({ ramGB: 16, nucleos: 12 }) === 'forte' && P({ ramGB: 12, nucleos: 6 }) === 'normal');
  checa('teto automático pela RAM do PC (8 GB → 768 MB, 16 GB → 1,6 GB, 32 GB → 3 GB no máximo)', H.tetoAuto(8) === 768 && H.tetoAuto(16) === 1664 && H.tetoAuto(32) === 3072 && H.tetoAuto(128) === 3072 && H.tetoAuto(4) === 768);
  checa('nome da placa de vídeo pelo Chromium', H._teste.nomePlaca({ auxAttributes: { glRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)' } }) === 'NVIDIA GeForce RTX 3060');
  const h = await H.detectar();
  checa('detecta processador, núcleos, RAM e placa', h.nucleos >= 1 && h.ramGB > 0 && h.placa === 'NVIDIA GeForce RTX 3060' && h.marcaPlaca === 'NVIDIA' && ['leve', 'normal', 'forte'].includes(h.perfilDetectado), JSON.stringify(h));
  cfg.set('desempenho.tetoRamMB', 1000);
  checa('teto escolhido pela pessoa vale no lugar do automático', H.tetoMB() === 1000 && H.estado().tetoAuto === false);
  usoKB = 1200 * 1024; H.checar();
  checa('passou do teto → modo economia e solta o ML', H.economizando() === true && pausas[pausas.length - 1] === true && /teto/.test(H.estado().motivo));
  usoKB = 900 * 1024; H.checar(); H.checar();
  checa('entre 85% e 100% do teto: continua economizando (não fica liga-desliga)', H.economizando() === true);
  usoKB = 700 * 1024; H.checar();
  checa('abaixo de 85% só uma vez: ainda espera', H.economizando() === true);
  for (let i = 0; i < 5; i++) H.checar();
  checa('1 minuto abaixo: volta ao normal e carrega o ML de novo', H.economizando() === false && pausas[pausas.length - 1] === false);
  jogo = true; H.checar();
  checa('jogo aberto: pausa o segundo plano e mantém o ML (lembranças das partidas)', H.economizando() === true && /jogo/.test(H.estado().motivo) && pausas[pausas.length - 1] === false);
  livre = 0.08; H.checar();
  checa('jogo que puxa a RAM do PC: aí solta o ML também', H.economizando() === true && /pouca memória/.test(H.estado().motivo) && pausas[pausas.length - 1] === true);
  livre = 0.5; H.checar(); H.checar(); H.checar();
  jogo = false; H.checar();
  checa('fechou o jogo: volta na hora', H.economizando() === false);
  livre = 0.10; H.checar();
  checa('PC com pouca RAM livre (jogo pesado, Chrome…): economiza', H.economizando() === true && /pouca memória/.test(H.estado().motivo) && H.estado().livrePct === 10);
  livre = 0.18; H.checar(); H.checar(); H.checar(); H.checar();
  checa('entre 15% e 22% livre: continua economizando', H.economizando() === true);
  livre = 0.40; H.checar(); H.checar();
  checa('folgou só 20 s: ainda espera', H.economizando() === true);
  H.checar();
  checa('30 s com a memória folgada: volta', H.economizando() === false);
  bateria = true; H.checar();
  checa('na bateria: economiza', H.economizando() === true && /bateria/.test(H.estado().motivo));
  cfg.set('desempenho.economizarNaBateria', false); bateria = true; usoKB = 300 * 1024; for (let i = 0; i < 7; i++) H.checar();
  checa('dá pra desligar a economia na bateria', H.economizando() === false);
  cfg.set('desempenho.tetoRamMB', 0); cfg.set('desempenho.perfil', 'leve');
  checa('perfil leve escolhido: teto automático 20% menor', H.tetoMB() === Math.round(H.tetoAuto(h.ramGB) * 0.8 / 128) * 128);
  bateria = false; cfg.set('desempenho.economizarNaBateria', true); for (let i = 0; i < 7; i++) H.checar();
  paradoSeg = 10;
  checa('PC em uso: tarefa local pesada espera', H.economizando() === false && H.parado() === false && H.esperarParado() === true);
  paradoSeg = 200;
  checa('PC parado há mais de 2 min: tarefa local pesada roda', H.parado() === true && H.esperarParado() === false);
  cfg.set('desempenho.pesadoSoParado', false); paradoSeg = 5;
  checa('dá para desligar o "só com o PC parado"', H.esperarParado() === false);
  cfg.set('desempenho.pesadoSoParado', true);
  cpuUso = 0.95; H.checar(); H.checar();
  checa('processador ocupado só 20 s: ainda não pausa', H.economizando() === false);
  H.checar();
  checa('processador acima de 85% por 30 s: pausa o segundo plano (o ML fica)', H.economizando() === true && /processador/.test(H.estado().motivo) && H.estado().soltouML === false && H.estado().cpuPct >= 90, JSON.stringify(H.estado()));
  cpuUso = 0.7; H.checar(); H.checar(); H.checar();
  checa('entre 60% e 85%: continua esperando', H.economizando() === true);
  cpuUso = 0.2; H.checar(); H.checar(); H.checar();
  checa('30 s abaixo de 60%: volta', H.economizando() === false);
  checa('a voz (Whisper) não conta no teto: carrega só enquanto fala', H.medirMB() === 300);
  checa('texto do "desempenho": PC, perfil, teto e uso', /RTX 3060/.test(H.texto()) && /Teto de RAM/.test(H.texto()));
  Module._load = orig;

  const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
  checa('no modo economia param: lista de arquivos, vetores das marcas, marcação e vetores da Galeria', /require\('\.\.\/hardware'\)\.economizando\(\)/.test(ler('src/main/features/busca-arquivos/index.js')) && /require\('\.\.\/hardware'\)\.economizando\(\)/.test(ler('src/main/features/busca-arquivos/marcador.js')) && /_emJogo\(\) \|\| _economia\(\)/.test(ler('src/main/features/galeria/marcador.js')) && /_emJogo\(\) \|\| _economia\(\)/.test(ler('src/main/features/galeria/vetImg.js')));
  checa('ML: solta sem desligar a opção e não recarrega enquanto economiza', /if \(_pausaMem\) return Promise\.resolve\(false\)/.test(ler('src/main/ai/ml-brain.js')) && /pausaMemoria/.test(ler('src/main/ai/ml-brain.js')));
  checa('liga ao abrir o Du-Du; "desempenho" na barra mostra', /hardware'\)\.iniciar\(\)/.test(ler('src/main/index.js')) && /require\('\.\.\/features\/hardware'\)\.texto\(\)/.test(ler('src/main/ipc/barra.js')));
  checa('o log guarda o "uso de memória" (3 min depois de abrir, a cada 30 min e ao economizar por memória)', /registraUso\('3 min depois de abrir'\)/.test(ler('src/main/features/hardware.js')) && /if \(on && soltaML\) \{\s*registraUso/.test(ler('src/main/features/hardware.js')));
  checa('Configurações podem gravar o teto, o perfil e a bateria', /'desempenho\.tetoRamMB', 'desempenho\.perfil', 'desempenho\.economizarNaBateria'/.test(ler('src/main/ipc/config-seguro.js')));
  { const wk = ler('src/main/features/busca-arquivos/indice-worker.js'), ix = ler('src/main/features/busca-arquivos/index.js');
    checa('ler documentos, vetores das marcas e vetores das imagens esperam o PC parado (API não espera)', /await pausaDocs\(\);/.test(wk) && /m\.tipo === 'pausaDocs'/.test(wk) && /tipo: 'pausaDocs', on: d/.test(ix) && /esperarParado\(\)/.test(ler('src/main/features/busca-arquivos/marcador.js')) && /require\('\.\.\/hardware'\)\.esperarParado\(\)/.test(ler('src/main/features/galeria/vetImg.js')) && !/esperarParado/.test(ler('src/main/features/galeria/ajudantes.js'))); }
  { /* janelas escondidas sem uso fecham sozinhas (windows.js _fechaEscondidas) */
    const w = ler('src/main/windows.js');
    const m = /function _fechaEscondidas\(lista, agoraMesmo\) \{[\s\S]*?\n\}/.exec(w);
    const cfgF = new Map();
    const f = new Function('config', 'console', '_escondidaDesde', m[0] + '; return _fechaEscondidas;')({ get: (k, d) => (cfgF.has(k) ? cfgF.get(k) : d) }, { log() {} }, new Map());
    const jan = (vis, min, som) => { const o = { mortas: 0, isDestroyed: () => o.mortas > 0, isVisible: () => vis, isMinimized: () => min, webContents: { isCurrentlyAudible: () => som }, destroy: () => { o.mortas++; } }; return o; };
    const esc = jan(false, false, false), vis = jan(true, false, false), toca = jan(false, true, true);
    const real = Date.now; let t0 = real();
    Date.now = () => t0;
    f([['A', esc], ['B', vis], ['C', toca]]);
    t0 += 9 * 60000; f([['A', esc], ['B', vis], ['C', toca]]);
    const antes = esc.mortas;
    t0 += 61000; const fech = f([['A', esc], ['B', vis], ['C', toca]]);
    Date.now = real;
    checa('janela escondida há 10 min fecha sozinha; a visível e a que toca som ficam', antes === 0 && esc.mortas === 1 && vis.mortas === 0 && toca.mortas === 0 && fech.join() === 'A', JSON.stringify(fech));
    cfgF.set('desempenho.fecharEscondidas', false);
    const e2 = jan(false, false, false); Date.now = () => t0; f([['D', e2]]); t0 += 20 * 60000; f([['D', e2]]); Date.now = real;
    checa('dá para desligar o fechar sozinho', e2.mortas === 0);
    cfgF.delete('desempenho.fecharEscondidas');
    const e3 = jan(false, true, false); f([['E', e3]], true);
    checa('PC sem memória: fecha a escondida na hora (sem esperar 10 min)', e3.mortas === 1);
    const hw = ler('src/main/features/hardware.js');
    checa('economia por memória fecha as escondidas e o painel de arrastar pré-carregado', /liberaEscondidas\(\)/.test(hw) && /soltaPainel\(\)/.test(hw) && /function soltaPainel\(\)/.test(ler('src/main/features/arrastar-universal.js')));
    { /* sons do mixer: o player oculto fecha depois de 3 min sem som; pedido no meio da pergunta segura */
      const mp = /let _playerQuietoDesde = 0, _playerUsos = 0;\s*async function _fechaPlayerQuieto\(agoraMesmo\) \{[\s\S]*?\n\}/.exec(w);
      let ativos = 1, mortas = 0; const P = { isDestroyed: () => mortas > 0, destroy: () => { mortas++; }, webContents: { executeJavaScript: async () => ativos, isCurrentlyAudible: () => false } };
      const amb = { _player: P, _playerP: Promise.resolve(P) };
      const fp = new Function('config', 'console', 'S', 'let _player = S._player, _playerP = S._playerP; ' + mp[0] + '; return { f: _fechaPlayerQuieto, usa: () => { _playerUsos++; } };')({ get: (k, d) => d }, { log() {} }, amb);
      const real = Date.now; let t = real(); Date.now = () => t;
      await fp.f(); t += 4 * 60000; await fp.f(); const comSom = mortas;
      ativos = 0; await fp.f(); t += 2 * 60000; await fp.f(); const cedo = mortas;
      t += 61000; await fp.f(); Date.now = real;
      checa('sons do mixer: tocando não fecha; quieto há 3 min fecha (o próximo som recria)', comSom === 0 && cedo === 0 && mortas === 1);
      checa('a coluna de programas fecha uns min depois de a barra esconder e volta ao abrir', /_dockFechaT = setTimeout\(_fechaDockEscondida, min \* 60000\)/.test(w) && /function _mostraDock\(\) \{\s*clearTimeout\(_dockFechaT\)/.test(w) && /_playerUsos\+\+/.test(w));
    }
    checa('só a de chaves, a Galeria e o Leitor (barra, notas, Diário e players ficam)', /_fechaEscondidas\(\[\['IA, voz e chaves', _settings\], \['Galeria', _galeria\], \['Leitor', _leitor\]\]\)/.test(w));
  }
  { /* Configurações: grupos por tema, Desempenho e os sites das chaves */
    const cfg = ler('src/renderer/config.html'), st = ler('src/renderer/settings/index.html'), sr = ler('src/renderer/settings/renderer.js'), reg = ler('src/main/ipc-registry.js'), ob = ler('src/renderer/onboarding/renderer.js'), ap = ler('src/renderer/aparencia.html');
    const grupos = [...cfg.matchAll(/\["[^"]+","([^"]+)","[^"]+",\[/g)].map((x) => x[1]);
    checa('Configurações: poucos grupos por assunto, fechados por padrão (Aparência, Voz e inteligência… Desempenho, Sistema)', grupos.length >= 6 && grupos.length <= 9 && grupos.includes('Desempenho') && /details/.test(cfg) && /cfg\.abertos/.test(cfg), JSON.stringify(grupos));
    checa('Desempenho: uso agora, teto de RAM (dá para aumentar), perfil e bateria', /desempenho\.tetoRamMB/.test(cfg) && /\[8192,"8 GB"\]/.test(cfg) && /desempenho\.perfil/.test(cfg) && /desempenho\.economizarNaBateria/.test(cfg));
    const m = /const LINKS_AJUDA = (\{[\s\S]*?\n  \});/.exec(reg); let L = {}; try { L = new Function('return ' + m[1])(); } catch (_) {}
    const usados = [...(st + ap).matchAll(/data-link="([^"]+)"/g)].map((x) => x[1]).concat(['gemini', 'claude', 'openrouter', 'ollama']);
    checa('todo campo de chave de API tem o site para pegar (e o site existe na lista do main)', ['groq', 'cerebras', 'nvidia', 'eleven', 'discord-webhook', 'fish-chave'].every((k) => usados.includes(k) || /fish-abrir-chave/.test(st)) && usados.every((k) => /^https:\/\//.test(L[k] || '')) && /LINK_CHAVE/.test(sr) && /LINK_CHAVE/.test(ob), JSON.stringify(usados.filter((k) => !L[k])));
  }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
