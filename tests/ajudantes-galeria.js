'use strict';
/**
 * Ajudantes grátis da Galeria (src/main/features/galeria/ajudantes.js) — sem Electron e sem rede:
 * Gemini com várias imagens por pedido e parada pela cota do dia; NVIDIA uma por vez, troca de modelo no 404,
 * pausa no 429; o que cada um pega (sem marcação → fotos do WD → só a descrição) e que não pegam a mesma imagem.
 *   node tests/ajudantes-galeria.js        (roda também no `npm test`)
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-aj-'));
const noop = () => undefined;
const proxyVazio = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : proxyVazio()), apply: () => undefined, construct: () => ({}) });

/* banco falso: só o que os ajudantes e o marcador usam */
let ITENS = [];
const banco = { todos: () => ITENS, poe: noop, pega: (id) => ITENS.find((i) => i.id === id), versao: () => 1 };
/* Gemini falso */
const gem = { chamadas: [], modo: 'ok', uso: { 'gemini-3.5-flash-lite': 0, 'gemini-3.1-flash-lite': 0 }, limite: 500 };
const geminiFalso = {
  cotaHoje: (m) => ({ uso: gem.uso[m] || 0, limite: gem.limite, bloqueadoAte: 0 }),
  call: async (sys, msgs, o) => {
    gem.chamadas.push({ sys, o });
    if (gem.modo === 'dia') throw Object.assign(new Error('Gemini: limite do plano grátis por hoje.'), { user: true });
    if (gem.modo === 'minuto') throw Object.assign(new Error('Gemini: limite do plano grátis. Tente em instantes.'), { user: true });
    const n = o.images.length;
    const um = (k) => ({ tipo: 'ilustração', tags: ['menina', 'espada', 'cenário ' + k], en: ['girl'], sinonimos: [], descricao: 'Uma menina com espada ' + k });
    return JSON.stringify(n > 1 ? { imagens: Array.from({ length: n }, (_, k) => um(k)) } : um(0));
  }
};
const electron = new Proxy({
  app: { isPackaged: false, getPath: () => UD, getVersion: () => '0.0.0', on: noop, getAppPath: () => RAIZ },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => String(b) },
  ipcMain: { handle: noop, on: noop, removeHandler: noop }
}, { get: (t, k) => (k in t ? t[k] : proxyVazio()) });
class FakeStore {
  constructor(o) { this.d = JSON.parse(JSON.stringify((o && o.defaults) || {})); }
  _get(k) { return String(k).split('.').reduce((a, p) => (a == null ? undefined : a[p]), this.d); }
  get(k, def) { const v = this._get(k); return v === undefined ? def : v; }
  set(k, v) { if (typeof k === 'object') { Object.assign(this.d, k); return; } const ps = String(k).split('.'); let o = this.d; ps.slice(0, -1).forEach((p) => { o = o[p] = o[p] || {}; }); o[ps[ps.length - 1]] = v; }
  has(k) { return this._get(k) !== undefined; }
  delete(k) { this.set(k, undefined); }
  get store() { return this.d; }
}
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  const deGaleria = /galeria[\\/]/.test(String(parent && parent.filename));
  if (req === 'electron') return electron;
  if (req === 'electron-store') return FakeStore;
  if (base === 'banco' && deGaleria) return banco;
  if (base === 'gemini-client') return geminiFalso;
  if (base === 'game-overlay') return { isGameMode: () => false };
  if (base === 'index' && deGaleria) return { perfisPinterest: () => new Set(), contextoIa: () => '', aposMarcar: noop, arquivo: () => null };
  return original.call(this, req, parent, ...r);
};

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

(async () => {
  const config = require(path.join(RAIZ, 'src/main/config-store'));
  const marc = require(path.join(RAIZ, 'src/main/features/galeria/marcador'));
  const AJ = require(path.join(RAIZ, 'src/main/features/galeria/ajudantes'));
  const T = AJ._teste;
  marc._jpeg = async (i) => (i.semArquivo ? null : 'QUJD');   // "imagem" de mentira
  const salvas = [];
  marc._salvaIa = async (i, ia) => { i.ia = ia; salvas.push(i.id); };
  config.set('ai.gemini.key', 'AIza-teste');

  const novoBanco = () => {
    ITENS = [
      { id: 'a', add: 1 }, { id: 'b', add: 2 }, { id: 'c', add: 3 }, { id: 'd', add: 4 }, { id: 'e', add: 5 },
      { id: 'f', add: 0, ia: { por: 'wd', pt: ['x'], fotoPend: true, wdVisto: true, classe: 'foto' } },
      { id: 'g', add: 0, ia: { por: 'wd', pt: ['tag do wd'], descPend: true, wdVisto: true } },
      { id: 'h', add: 0, ia: { por: 'gemini', pt: ['pronta'] } }
    ];
  };

  console.log('1) O que pegam');
  novoBanco();
  let l = T._escolhe(8, 'gemini').map((i) => i.id).join('');
  checa('sem marcação (mais antigas primeiro), depois foto do WD, depois descrição', l === 'abcdefg', l);
  marc.ocupados.add('a');
  checa('não pega a que outro está marcando', !T._escolhe(1, 'gemini').some((i) => i.id === 'a'));
  marc.ocupados.delete('a');

  console.log('2) Gemini: várias por pedido');
  novoBanco(); T.reset(); config.set('galeria.ajuda.geminiLote', 4);
  const a = T.AJ.gemini;
  await T._rodadaGemini(a);
  const ch = gem.chamadas[0];
  checa('um pedido com 4 imagens', gem.chamadas.length === 1 && ch.o.images.length === 4, gem.chamadas.length + ' / ' + (ch && ch.o.images.length));
  checa('só nos modelos Flash-Lite', ch && JSON.stringify(ch.o.modelos) === JSON.stringify(AJ.GEMINI_MODELOS), ch && JSON.stringify(ch.o.modelos));
  checa('pede as N respostas na ordem', ch && /4 imagens/.test(ch.sys) && /"imagens"/.test(ch.sys));
  checa('as 4 foram marcadas pelo Gemini', ['a', 'b', 'c', 'd'].every((id) => banco.pega(id).ia && banco.pega(id).ia.por === 'gemini'), JSON.stringify(salvas));
  checa('conta no dia: 4 imagens, 1 pedido', a.hoje.imagens === 4 && a.hoje.pedidos === 1, JSON.stringify(a.hoje));
  checa('ninguém ficou "ocupado" depois', marc.ocupados.size === 0);
  gem.chamadas.length = 0;
  await T._rodadaGemini(a);
  const g = banco.pega('g');
  checa('foto do WD: marcação inteira nova (mantém a classe do WD)', banco.pega('f').ia.por === 'gemini' && banco.pega('f').ia.classe === 'foto');
  checa('só faltava a descrição: entra a descrição, as tags do WD ficam', g.ia.por === 'wd' && g.ia.pt[0] === 'tag do wd' && /menina/.test(g.ia.desc) && !g.ia.descPend, JSON.stringify(g.ia));

  console.log('3) Gemini: cota');
  novoBanco(); T.reset(); gem.chamadas.length = 0;
  gem.modo = 'dia';
  await T._rodadaGemini(a);
  checa('"por hoje" → para até depois da meia-noite do Pacífico', a.motivo === 'cota' && a.pausaAte - Date.now() > 60000, a.motivo + ' ' + (a.pausaAte - Date.now()));
  gem.modo = 'minuto'; T.reset();
  await T._rodadaGemini(a);
  checa('limite por minuto → espera ~1 min', a.motivo === 'minuto' && a.pausaAte - Date.now() <= 66000 && a.pausaAte - Date.now() > 50000);
  gem.modo = 'ok'; T.reset(); gem.chamadas.length = 0;
  gem.uso['gemini-3.5-flash-lite'] = 470; gem.uso['gemini-3.1-flash-lite'] = 459;   // reserva padrão: 40 (limite 500 → até 460)
  checa('modelo perto do limite do dia fica de fora (sobra para a conversa)', JSON.stringify(T._geminiLivres()) === '["gemini-3.1-flash-lite"]', JSON.stringify(T._geminiLivres()));
  gem.uso['gemini-3.1-flash-lite'] = 480;
  await T._rodadaGemini(a);
  checa('os dois no limite → nem pede, espera o dia seguinte', gem.chamadas.length === 0 && a.motivo === 'cota');
  gem.uso['gemini-3.5-flash-lite'] = 0; gem.uso['gemini-3.1-flash-lite'] = 0;
  const est = AJ.estado();
  checa('estado diz quantas ainda cabem hoje (pedidos × imagens por pedido)', est.gemini.restamPedidos === 920 && est.gemini.restamImagens === 3680, JSON.stringify(est.gemini));

  console.log('4) Resposta do lote');
  const lido = T._lerLote('{"imagens":[{"tags":["a"]},{"x":1},{"tags":["c"]}]}', 3);
  checa('lê na ordem e o que veio errado vira null', lido && lido[0] && lido[0].pt[0] === 'a' && lido[1] === null && lido[2].pt[0] === 'c', JSON.stringify(lido));
  checa('aceita também uma lista solta', (T._lerLote('aqui: [{"tags":["x"]}]', 1) || [])[0] !== null);

  console.log('5) NVIDIA');
  novoBanco(); T.reset();
  config.set('ai.nvidia.key', 'nvapi-' + 'x'.repeat(30));
  const pedidos = [];
  let respostas = [];
  T.setFetch(async (url, o) => {
    const b = JSON.parse(o.body); pedidos.push({ url, modelo: b.model, auth: o.headers.authorization, img: b.messages[1].content[0].image_url.url.slice(0, 23) });
    const r = respostas.shift() || { status: 200, j: { choices: [{ message: { content: '{"tipo":"foto","tags":["gato","sofá"],"en":["cat"],"descricao":"Um gato no sofá"}' } }] } };
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.j };
  });
  const n = T.AJ.nvidia;
  respostas = [{ status: 404, j: { detail: 'Function not found' } }];
  await T._rodadaNvidia(n);
  checa('404 → troca para o próximo modelo da lista', n.erro.includes(AJ.NVIDIA_MODELOS[0]) && !banco.pega('a').ia, n.erro);
  await T._rodadaNvidia(n);
  checa('marcou com o 2º modelo', pedidos[1].modelo === AJ.NVIDIA_MODELOS[1] && banco.pega('a').ia && banco.pega('a').ia.por === 'nvidia' && banco.pega('a').ia.modelo === AJ.NVIDIA_MODELOS[1], JSON.stringify(pedidos[1]));
  checa('pedido certo (URL, chave, imagem em base64)', pedidos[1].url === 'https://integrate.api.nvidia.com/v1/chat/completions' && /^Bearer nvapi-/.test(pedidos[1].auth) && pedidos[1].img === 'data:image/jpeg;base64,');
  respostas = [{ status: 429, j: {} }];
  await T._rodadaNvidia(n);
  checa('429 → espera 1 min', n.motivo === 'minuto' && n.pausaAte - Date.now() > 50000);
  respostas = [{ status: 401, j: { detail: 'Unauthorized' } }];
  T.reset(); await T._rodadaNvidia(n);
  checa('chave recusada → para e avisa', n.motivo === 'chave' && /não foi aceita/.test(n.erro));
  checa('chave inválida não é guardada', AJ.salvarChaveNvidia('abc').ok === false);

  console.log('6) Só nuvem: com um ajudante ligado a IA local para');
  config.set('galeria.ajuda.gemini', false); config.set('galeria.ajuda.nvidia', false);
  checa('os dois desligados → IA local pode rodar', AJ.algumLigado() === false);
  config.set('galeria.ajuda.gemini', true);
  checa('Gemini ligado (com chave) → IA local desligada', AJ.algumLigado() === true);
  config.set('ai.gemini.key', '');
  checa('ligado mas sem chave não conta (senão nada marcaria)', AJ.algumLigado() === false);
  config.set('ai.gemini.key', 'AIza-teste'); config.set('galeria.ajuda.gemini', false);
  const fonteM = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/marcador.js'), 'utf8');
  checa('WD e Ollama olham o "só nuvem"', /const _wdUsavel = [^\n]*!_soNuvem\(\)/.test(fonteM) && /const _ollamaUsavel = [^\n]*!_soNuvem\(\)/.test(fonteM));
  checa('o laço do marcador para e solta a placa', /if \(_soNuvem\(\) && !_prioridade\.length\) \{ _motivo = 'nuvem'; _soltaPlaca\(\); return; \}/.test(fonteM));

  checa('WD e Ollama vêm desligados por padrão (2.3.3)', /const _wdLigado = \(\) => config\(\)\.get\('galeria\.wd', false\) === true;/.test(fonteM) && /const _ollamaLigado = \(\) => config\(\)\.get\('galeria\.ollama', false\) === true;/.test(fonteM) && /get\('galeria\.wdAuto', false\) !== true/.test(fonteM));

  console.log('7) Chave do Gemini pela janela da Galeria');
  config.set('ai.gemini.key', '');
  checa('chave inválida recusada', AJ.salvarChaveGemini('abc').ok === false);
  checa('chave válida guardada quando não tinha nenhuma', AJ.salvarChaveGemini('AIza' + 'b'.repeat(35)).ok === true && config.get('ai.gemini.key', '') === 'AIza' + 'b'.repeat(35));
  config.set('ai.gemini.key', '');
  checa('aceita o formato novo do AI Studio (AQ.…)', AJ.salvarChaveGemini('AQ.Ab8RN6' + 'x_y-z'.repeat(8)).ok === true);
  config.set('ai.gemini.key', 'AIza' + 'b'.repeat(35));
  checa('não troca a chave que já existe', AJ.salvarChaveGemini('AIza' + 'c'.repeat(35)).ok === false && config.get('ai.gemini.key', '') === 'AIza' + 'b'.repeat(35));

  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) { /* pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
