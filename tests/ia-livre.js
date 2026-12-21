'use strict';
/**
 * IAs grátis (src/main/ai/livre-client.js + ai-router.js) — sem Electron e sem rede:
 * escolha dos modelos pelo /models, 429 e 404 pulam para o próximo modelo, ferramentas no formato do cérebro,
 * a cadeia do router põe as grátis com chave NA FRENTE e cai para o provedor pago quando elas falham,
 * e o "Testar" das Configurações acha os clientes de IA (caminho a partir de src/main/ipc/).
 *   node tests/ia-livre.js        (roda também no `npm test`)
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-livre-'));
const noop = () => undefined;
const proxyVazio = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : proxyVazio()), apply: () => undefined, construct: () => ({}) });
const electron = new Proxy({
  app: { isPackaged: false, getPath: () => UD, getVersion: () => '0.0.0', on: noop, getAppPath: () => RAIZ },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => String(b) },
  ipcMain: { handle: noop, on: noop, removeHandler: noop },
  utilityProcess: null   // sem processo de voz no teste: o Whisper "do PC" é o falso abaixo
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
/* OpenRouter falso: o "provedor pago" do teste */
const orChamadas = [];
let localChamado = 0;
const openrouterFalso = {
  hasKey: () => true, temChave: () => true,
  call: async () => { orChamadas.push('call'); return 'resposta do pago'; },
  callJson: async () => ({ pago: true }),
  callText: async () => { orChamadas.push('text'); return 'resposta do pago'; },
  callTools: async () => { orChamadas.push('tools'); return { texto: 'pago', chamadas: [], provedor: 'openrouter', modelo: 'x' }; }
};
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return electron;
  if (req === 'electron-store') return FakeStore;
  if (base === 'openrouter-client') return openrouterFalso;
  if (base === 'gemini-client') return { hasKey: () => false, call: async () => { throw new Error('sem chave'); }, callJson: noop, callText: noop, callTools: noop };
  if (base === 'claude-client' && !/livre-client/.test(String(parent && parent.filename))) {
    const real = original.call(this, req, parent, ...r);
    return Object.assign({}, real, { isBlocked: () => false, isServiceError: () => false });
  }
  if (base === 'ollama-client') return { isOff: () => true };
  if (base === 'whisper-nucleo') return { MODEL_ID: 'whisper-teste', criar: () => ({ transcrever: async () => { localChamado++; return { texto: 'texto do pc', ms: 5 }; }, promptIgnorado: () => false, carregado: () => true, liberar: async () => {} }) };
  if (base === 'game-launcher') return { appsIndex: () => [] };
  return original.call(this, req, parent, ...r);
};

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

(async () => {
  const config = require(path.join(RAIZ, 'src/main/config-store'));
  const L = require(path.join(RAIZ, 'src/main/ai/livre-client'));
  const pedidos = [];
  let roteiro = {};   // url+modelo -> lista de respostas
  const MODELOS = {
    'https://api.groq.com/openai/v1/models': ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'whisper-large-v3', 'meta-llama/llama-4-scout-17b-16e-instruct'],
    'https://api.cerebras.ai/v1/models': ['gpt-oss-120b', 'llama-3.3-70b'],
    'https://integrate.api.nvidia.com/v1/models': ['mistralai/mistral-small-4-119b-2603', 'meta/llama-3.3-70b-instruct', 'nvidia/nemotron-nano-12b-v2-vl']
  };
  const resp = (status, j) => ({ status, ok: status >= 200 && status < 300, json: async () => j });
  L._teste.setFetch(async (url, o) => {
    if (/\/models$/.test(url)) return MODELOS[url] ? resp(200, { data: MODELOS[url].map((id) => ({ id })) }) : resp(404, {});
    const b = JSON.parse(o.body);
    pedidos.push({ url, modelo: b.model, tools: !!b.tools, auth: o.headers.authorization, img: Array.isArray(b.messages[b.messages.length - 1].content) });
    const fila = roteiro[url + '|' + b.model];
    const r = fila && fila.length ? fila.shift() : resp(200, { choices: [{ message: { content: 'Oi! (' + b.model + ')' } }] });
    return r;
  });

  console.log('1) Cliente');
  config.set('ai.groq.key', 'gsk_teste');
  checa('tem(groq) com chave; sem chave da cerebras não', L.tem('groq') && !L.tem('cerebras'));
  checa('modelos de texto da Groq pelo /models, na ordem de preferência', JSON.stringify(await L.modelos('groq', 'texto')) === JSON.stringify(['openai/gpt-oss-120b', 'llama-3.3-70b-versatile']), JSON.stringify(await L.modelos('groq', 'texto')));
  checa('visão da Groq: llama-4-scout', (await L.modelos('groq', 'visao'))[0] === 'meta-llama/llama-4-scout-17b-16e-instruct');
  let t = await L.callText('groq', 'sys', [{ role: 'user', content: 'oi' }]);
  checa('responde pelo 1º modelo, com a chave no cabeçalho', /gpt-oss-120b/.test(t) && pedidos[0].auth === 'Bearer gsk_teste', t);
  roteiro['https://api.groq.com/openai/v1/chat/completions|openai/gpt-oss-120b'] = [resp(429, { error: { message: 'rate limit' } })];
  pedidos.length = 0;
  t = await L.callText('groq', 'sys', [{ role: 'user', content: 'oi' }]);
  checa('429 no 1º modelo → tenta o 2º', /llama-3\.3-70b/.test(t) && pedidos.length === 2, JSON.stringify(pedidos.map((x) => x.modelo)));
  t = await L.callText('groq', 'sys', [{ role: 'user', content: 'oi' }]);
  checa('o modelo do 429 fica de fora por 1 min', /llama-3\.3-70b/.test(t));
  L._teste.reset();
  roteiro = { 'https://api.groq.com/openai/v1/chat/completions|openai/gpt-oss-120b': [resp(404, { error: { message: 'model not found' } })] };
  t = await L.callText('groq', 'sys', [{ role: 'user', content: 'oi' }]);
  checa('404 → modelo sai da lista e vai pro próximo', /llama-3\.3-70b/.test(t));
  L._teste.reset(); roteiro = {};
  roteiro['https://api.groq.com/openai/v1/chat/completions|openai/gpt-oss-120b'] = [resp(200, { choices: [{ message: { content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'abrir_app', arguments: '{"nome":"discord"}' } }] } }] })];
  const rt = await L.callTools('groq', 'sys', [{ role: 'user', content: 'abre o discord' }], [{ nome: 'abrir_app', desc: 'abre', params: { type: 'object', properties: { nome: { type: 'string' } } } }]);
  checa('ferramentas: devolve a chamada no formato do cérebro', rt.provedor === 'groq' && rt.chamadas[0].nome === 'abrir_app' && rt.chamadas[0].args.nome === 'discord', JSON.stringify(rt));
  roteiro = {};
  await assertThrows(() => L.callText('cerebras', 's', [{ role: 'user', content: 'x' }]), /Sem chave/, 'sem chave → erro claro');
  config.set('ai.nvidia.key', 'nvapi-teste');
  checa('NVIDIA: texto pelo mistral-small-4', (await L.modelos('nvidia', 'texto'))[0] === 'mistralai/mistral-small-4-119b-2603');
  const lst = await new Promise((res) => { L._teste.setFetch(async () => { throw new Error('offline'); }); L._teste.reset(); L.modelos('cerebras', 'texto').then(res); });
  checa('sem conseguir ler o /models: usa a lista reserva', lst[0] === 'gpt-oss-120b', JSON.stringify(lst));

  console.log('2) Cadeia do ai-router');
  L._teste.reset(); roteiro = {};
  L._teste.setFetch(async (url, o) => {
    if (/\/models$/.test(url)) return MODELOS[url] ? resp(200, { data: MODELOS[url].map((id) => ({ id })) }) : resp(404, {});
    const b = JSON.parse(o.body); pedidos.push({ url, modelo: b.model });
    const fila = roteiro[url + '|' + b.model];
    return fila && fila.length ? fila.shift() : resp(200, { choices: [{ message: { content: 'grátis: ' + b.model } }] });
  });
  config.set('ai.provider', 'openrouter');
  config.set('ai.groq.key', 'gsk_teste'); config.set('ai.nvidia.key', 'nvapi-teste'); config.set('ai.cerebras.key', '');
  const router = require(path.join(RAIZ, 'src/main/ai/ai-router'));
  orChamadas.length = 0; pedidos.length = 0;
  let r = await router.callText('sys', [{ role: 'user', content: 'oi' }]);
  checa('conversa vai primeiro pra grátis (Groq), não pro pago', /^grátis: openai\/gpt-oss-120b/.test(r) && orChamadas.length === 0, r);
  const tudo429 = (url) => { for (const m of ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile']) roteiro[url + '|' + m] = [resp(429, {}), resp(429, {})]; };
  tudo429('https://api.groq.com/openai/v1/chat/completions');
  r = await router.callText('sys', [{ role: 'user', content: 'oi' }]);
  checa('Groq sem cota → NVIDIA (outra grátis)', /mistral-small-4/.test(r) && orChamadas.length === 0, r);
  config.set('ai.livres', false);
  r = await router.callText('sys', [{ role: 'user', content: 'oi' }]);
  checa('"IAs grátis primeiro" desligado → vai direto pro provedor escolhido', r === 'resposta do pago', r);
  config.set('ai.livres', true);
  config.set('ai.groq.key', ''); config.set('ai.nvidia.key', '');
  r = await router.callText('sys', [{ role: 'user', content: 'oi' }]);
  checa('sem nenhuma chave grátis → igual antes (pago)', r === 'resposta do pago', r);
  config.set('ai.groq.key', 'gsk_teste');
  const est = router.estadoProvedores();
  checa('estado mostra as grátis', est.groq && est.groq.configurado === true && est.cerebras && est.cerebras.configurado === false, JSON.stringify(est.groq));
  checa('o cérebro enxerga ferramentas com só a grátis', router.temFerramentas() === true);

  console.log('3) "Testar" das Configurações');
  const cs = require(path.join(RAIZ, 'src/main/ipc/config-seguro'));
  const tg = await cs._testaChave('gemini');
  checa('acha o cliente do Gemini (sem chave → avisa, não "módulo não encontrado")', tg.ok === false && /Sem chave do Gemini/.test(tg.msg), tg.msg);
  L._teste.reset(); roteiro = {};   // a parte 2 deixou os modelos da Groq em pausa (429)
  const tl = await cs._testaChave('groq');
  checa('Testar Groq responde pela grátis', tl.ok === true && /Groq respondeu/.test(tl.msg), tl.msg);
  const tc = await cs._testaChave('cerebras');
  checa('Testar Cerebras sem chave avisa', tc.ok === false && /Sem chave do Cerebras/.test(tc.msg), tc.msg);

  console.log('4) Voz pela Groq');
  const W = require(path.join(RAIZ, 'src/main/features/whisper-stt'));
  const pcm = new Float32Array(16000); for (let i = 0; i < pcm.length; i++) pcm[i] = Math.sin(i / 8) * 0.3;
  const bytes = Buffer.from(pcm.buffer);
  const vozPedidos = [];
  let vozResp = () => ({ status: 200, j: { text: ' abrir clip studio ' } });
  W._teste.setFetch(async (url, o) => { vozPedidos.push({ url, auth: o.headers.authorization, campos: [...o.body.keys()], modelo: o.body.get('model'), lang: o.body.get('language') }); const r = vozResp(); return { status: r.status, ok: r.status < 300, json: async () => r.j }; });
  config.set('ai.groq.key', 'gsk_teste');
  let tv = await W.transcrever(bytes);
  checa('com chave da Groq: transcreve na nuvem, em português, sem carregar o Whisper do PC', tv === 'abrir clip studio' && localChamado === 0 && vozPedidos[0].url === 'https://api.groq.com/openai/v1/audio/transcriptions' && vozPedidos[0].lang === 'pt' && vozPedidos[0].modelo === 'whisper-large-v3', JSON.stringify(vozPedidos[0]) + ' ' + tv);
  const wav = W._teste.wav(pcm);
  checa('áudio vai como WAV 16 bits 16 kHz', wav.toString('ascii', 0, 4) === 'RIFF' && wav.readUInt32LE(24) === 16000 && wav.readUInt16LE(34) === 16 && wav.length === 44 + pcm.length * 2);
  vozResp = () => ({ status: 429, j: {} });
  tv = await W.transcrever(bytes);
  checa('Groq sem cota (429) → usa o Whisper do PC', tv === 'texto do pc' && localChamado === 1, tv);
  vozResp = () => ({ status: 200, j: { text: 'nuvem' } });
  tv = await W.transcrever(bytes);
  checa('depois do 429 fica uns minutos no PC (não insiste)', tv === 'texto do pc' && localChamado === 2, tv);
  W._teste.reset(); config.set('voz.nuvem', false);
  tv = await W.transcrever(bytes);
  checa('voz pela nuvem desligada → só o PC', tv === 'texto do pc', tv);
  config.set('voz.nuvem', true); config.set('ai.groq.key', '');
  tv = await W.transcrever(bytes);
  checa('sem chave da Groq → só o PC (igual antes)', tv === 'texto do pc', tv);
  checa('"status voz" mostra a voz pela nuvem', typeof W.status().nuvem === 'string');

  console.log('5) Sonda da NVIDIA');
  const S = require(path.join(RAIZ, 'src/main/ai/nvidia-sonda'));
  const png = S._teste.png();
  checa('imagem de teste é um PNG válido', png.slice(1, 4).toString('ascii') === 'PNG' && png.readUInt32BE(16) === 256);
  const glbFalso = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(400, 1)]);
  checa('acha o .glb dentro da resposta', !!S._teste.achaGlb({ artifacts: [{ base64: glbFalso.toString('base64'), finishReason: 'SUCCESS' }] }) && !S._teste.achaGlb({ x: 'abc' }));
  const sPed = [];
  S._teste.setFetch(async (url, o) => {
    const corpo = o.body ? JSON.parse(o.body) : null; sPed.push({ url, corpo });
    const resp = (st, j) => ({ status: st, ok: st < 300, text: async () => JSON.stringify(j), headers: { get: () => 'application/json' } });
    if (url.endsWith('/models')) return resp(200, { data: [{ id: 'nvidia/llama-3.2-nv-embedqa-1b-v2' }, { id: 'nvidia/nemotron-3.5-embed-vl' }, { id: 'meta/llama-3.3-70b-instruct' }] });
    if (url.endsWith('/embeddings')) return corpo.model.includes('nemotron') ? resp(200, { data: [{ embedding: new Array(2048).fill(0.1) }] }) : resp(400, { detail: 'imagem não suportada' });
    if (url.endsWith('/trellis')) return corpo.image.includes('base64') ? resp(422, { detail: 'only example images' }) : resp(200, { artifacts: [{ base64: glbFalso.toString('base64') }] });
    return resp(404, { detail: 'not found' });
  });
  config.set('ai.nvidia.key', 'nvapi-teste-123456789012345678901234');
  const rs = await S.rodar();
  checa('sonda: chave ok e acha os modelos de embedding', rs.chaveOk === true && rs.modelos.embed.length === 2, JSON.stringify(rs.modelos));
  checa('sonda: testa embedding de texto e de imagem, preferindo o nemotron', rs.embed[0].modelo.includes('nemotron') && rs.embed[0].texto.ok && rs.embed[0].imagem.dim === 2048, JSON.stringify(rs.embed));
  checa('sonda: TRELLIS com imagem própria recusada → tenta a de exemplo e registra', rs.trellis[0].imagem === 'própria' && rs.trellis[0].ok === false && /only example/.test(rs.trellis[0].erro) && rs.trellis[1].ok === true, JSON.stringify(rs.trellis));
  checa('sonda: não manda nenhuma imagem da pessoa (só a bolinha gerada)', sPed.filter((p) => p.corpo && JSON.stringify(p.corpo).includes('base64')).every((p) => JSON.stringify(p.corpo).includes(png.toString('base64').slice(0, 40))));
  S._teste.setFetch(async () => ({ status: 401, ok: false, text: async () => '{"detail":"Unauthorized"}', headers: { get: () => '' } }));
  const rs2 = await S.rodar();
  checa('sonda: chave recusada para logo no começo', rs2.chaveOk === false && !rs2.embed);

  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) { /* pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);

  async function assertThrows(fn, re, nome) {
    let m = '';
    try { await fn(); } catch (e) { m = String(e && e.message); }
    checa(nome, re.test(m), m || '(não deu erro)');
  }
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
