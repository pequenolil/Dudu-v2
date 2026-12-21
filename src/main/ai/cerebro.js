'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ai/cerebro
 * @description O "cérebro" da barra: a IA entende o pedido pelo contexto e escolhe o que fazer chamando FERRAMENTAS
 * (tool calling), em vez de depender de uma regra fixa para cada frase. As ferramentas são as mesmas funções que a
 * barra já tinha (comandos do executor, Spotify, sites, leitor); a IA só decide quais chamar e com quais valores.
 *
 * Funciona com OpenRouter (qualquer modelo com tool calling), Claude direta e Gemini (inclusive o plano grátis),
 * pela mesma cadeia/disjuntores do ai-router. Sem IA na nuvem, sem crédito ou com a cota acabada: devolve null e a
 * barra segue pelo caminho antigo (regras fixas), então nada quebra.
 *
 * Economia de chamadas (importa no Gemini grátis):
 *  - atalhos exatos ("notas", "mixer", "volume 30"...) nem chegam aqui (executor.atalhoRapido);
 *  - frase que deu certo fica guardada (userData/cerebro-frases.json) e da próxima vez roda direto, sem IA;
 *  - depois de agir, não chama a IA de novo só para "narrar": a resposta é o resultado das ferramentas.
 *
 *   disponivel()                      -> boolean
 *   pensar(texto, { persona, hist })  -> Promise<{ msg, humor } | { error, humor } | null>
 *   naoEraIsso(texto)                 -> { msg } | null   ("não era isso" logo depois apaga a frase guardada)
 */
const fs = require('fs');
const path = require('path');
const X = require('../utils/extras');
const { MARCA_DIN } = require('./prompt-builder');

const MAX_VOLTAS = 4;            // idas e vindas com a IA num pedido (ver álbuns -> escolher -> tocar)
const TEMPO_TOTAL_MS = 30000;

/* ------------------------------------------------------------------ ferramentas */
/* Cada uma: nome, desc (para a IA), params (JSON Schema simples: serve para OpenAI, Anthropic e Gemini),
 * info (true = só consulta; a IA precisa ver o resultado para continuar) e run(args) -> { ok, msg, dados? }. */
const exec = () => require('../utils/v1-command-executor');
const spotify = () => require('../features/spotify-bridge');

const FERRAMENTAS = [
  {
    nome: 'executar_comando',
    desc: 'Roda um comando da barra do Du-Du escrito no formato canônico da lista COMANDOS (sons do mixer, modos, abrir jogos e programas, volume do PC, foco/pomodoro, diário, lembretes e avisos, aparência, tela, voz, companheiro...). Um comando por chamada; para vários, chame várias vezes.',
    params: { type: 'object', properties: { texto: { type: 'string', description: 'O comando exatamente no formato da lista, ex.: "som chuva", "modo foco 30 com chuva", "iniciar rocket league", "me lembre de beber água às 15h".' } }, required: ['texto'] },
    async run(a) {
      const tx = String(a.texto || '').trim().slice(0, 160);
      if (!tx) return { ok: false, msg: 'Comando vazio.' };
      if (!X.comandoSeguro(tx)) return { ok: false, msg: 'Desligar, reiniciar ou suspender o PC eu não faço pela IA: peça direto na barra.' };
      const r = await exec().execLocal(tx, 'cerebro');
      if (!r) return { ok: false, msg: 'Nenhum comando da barra entendeu "' + tx + '". Use um formato da lista COMANDOS.' };
      if (r.error) return { ok: false, msg: String(r.error) };
      return { ok: true, msg: String(r.msg || 'Feito.') };
    }
  },
  {
    nome: 'spotify_tocar',
    desc: 'Toca música no Spotify da pessoa. o_que="album_salvo": um álbum aleatório da biblioteca dela ("toca um álbum meu", "algum álbum do meu spotify"). o_que="curtidas": as músicas curtidas embaralhadas ("qualquer coisa", "minhas músicas"). o_que="busca": procura e toca (artista, música, álbum ou playlist); informe "tipo" quando a pessoa disser.',
    params: { type: 'object', properties: {
      o_que: { type: 'string', enum: ['album_salvo', 'curtidas', 'busca'] },
      busca: { type: 'string', description: 'O que procurar (só para o_que="busca"), ex.: "Jão", "Memórias Póstumas", "lofi para estudar".' },
      tipo: { type: 'string', enum: ['musica', 'album', 'artista', 'playlist'], description: 'Só se a pessoa disser o tipo.' }
    }, required: ['o_que'] },
    async run(a) { return await spotify().tocar(a); }
  },
  {
    nome: 'spotify_meus_albuns',
    desc: 'Lista os álbuns salvos no Spotify da pessoa (nome — artista). Use quando ela pedir um álbum dela com algum critério ("um álbum calmo meu", "algum álbum de rock que eu salvei"); depois toque o escolhido com spotify_tocar (o_que="busca", tipo="album").',
    info: true,
    params: { type: 'object', properties: { limite: { type: 'integer', description: 'Quantos listar (até 50).' } } },
    async run(a) {
      const r = await spotify().meusAlbuns(a.limite || 50);
      return r.ok ? { ok: true, msg: r.total + ' álbuns salvos. Primeiros: ' + r.albuns.join(' | ') } : r;
    }
  },
  {
    nome: 'spotify_controle',
    desc: 'Controla o que já está tocando no Spotify: pausar, continuar, próxima, anterior, curtir a música atual ou mudar o volume do Spotify.',
    params: { type: 'object', properties: {
      acao: { type: 'string', enum: ['pausar', 'continuar', 'proxima', 'anterior', 'curtir', 'volume'] },
      volume: { type: 'integer', description: '0 a 100 (só para acao="volume").' }
    }, required: ['acao'] },
    async run(a) {
      const sp = spotify();
      if (!sp.conectado()) return { ok: false, msg: 'O Spotify não está conectado no Du-Du: abra o mini player do Spotify e entre na sua conta.' };
      const mapa = { pausar: 'toggle', continuar: 'toggle', proxima: 'next', anterior: 'prev', curtir: 'like', volume: 'volume' };
      const cmd = mapa[a.acao];
      if (!cmd) return { ok: false, msg: 'Ação desconhecida.' };
      if (a.acao === 'pausar' || a.acao === 'continuar') {   // toggle às cegas inverteria o estado errado
        const agora = await sp.getState();
        const tocando = agora && agora.st === 'ok' && agora.playing;
        if ((a.acao === 'pausar') !== !!tocando) return { ok: true, msg: a.acao === 'pausar' ? 'Já estava pausado.' : 'Já está tocando.' };
      }
      const r = await sp.command(cmd, a.volume);
      const ok = { toggle: a.acao === 'pausar' ? 'Pausei.' : 'Continuando.', next: 'Próxima.', prev: 'Voltei uma.', like: (r && r.msg) || 'Curtida.', volume: 'Volume do Spotify em ' + Math.max(0, Math.min(100, +a.volume || 0)) + '%.' }[cmd];
      return r && r.ok ? { ok: true, msg: ok } : { ok: false, msg: (r && r.msg) || 'O Spotify não respondeu.' };
    }
  },
  {
    nome: 'abrir_site',
    desc: 'Abre um site no navegador. Informe a URL só se tiver certeza dela; o navegador só se a pessoa citar um.',
    params: { type: 'object', properties: {
      nome: { type: 'string', description: 'Nome do site como a pessoa disse.' },
      url: { type: 'string', description: 'Endereço https completo, se tiver certeza.' },
      navegador: { type: 'string', enum: ['vivaldi', 'chrome', 'edge', 'firefox', 'opera', 'opera gx', 'brave', 'arc'] }
    }, required: ['nome'] },
    async run(a) {
      const r = await exec().abrirSite(a);
      return r && !r.error ? { ok: true, msg: String((r && r.msg) || 'Abrindo ' + a.nome + '…') } : { ok: false, msg: String((r && r.error) || 'Não consegui abrir o site.') };
    }
  },
  {
    nome: 'abrir_leitor',
    desc: 'Abre um mangá, livro ou PDF no leitor do Du-Du. Só quando a pessoa falar de ler, mangá, livro, volume ou capítulo, ou citar uma série da BIBLIOTECA.',
    params: { type: 'object', properties: { serie: { type: 'string' }, volume: { type: 'integer' } }, required: ['serie'] },
    async run(a) {
      const s = String(a.serie || '').trim().slice(0, 80), v = parseInt(a.volume, 10);
      if (!s) return { ok: false, msg: 'Faltou o nome.' };
      require('../windows').openLeitor(s, v >= 1 && v <= 9999 ? v : null);
      return { ok: true, msg: 'Abrindo ' + s + (v >= 1 && v <= 9999 ? ' volume ' + v : '') + ' no leitor…' };
    }
  },
  {
    nome: 'galeria',
    desc: 'Galeria do Du-Du (imagens de referência das pastas da pessoa e da biblioteca do Eagle). Busca pelo sentido ("mão segurando espada"), tag, artista (@fulano), cor ou estilo. acao: "mostrar" (padrão) abre a galeria com a busca; "abrir" abre direto a melhor imagem no visualizador ("abre uma ref de…", "me mostra aquela imagem de…"); "board" põe as melhores no Board ("manda pro board refs de…"); "pureref" manda as melhores direto pro PureRef ("abre no PureRef refs de…"); "ver_board" mostra o Board. Use quando a pessoa falar de refs, referências, imagens, galeria, board, PureRef ou Eagle.',
    params: { type: 'object', properties: {
      busca: { type: 'string', description: 'O que procurar, nas palavras da pessoa. Vazio = só abrir.' },
      acao: { type: 'string', enum: ['mostrar', 'abrir', 'board', 'pureref', 'ver_board'], description: 'O que fazer com o resultado. Padrão: mostrar.' },
      quantidade: { type: 'number', description: 'Quantas imagens para board/pureref (padrão 12, até 60).' }
    } },
    async run(a) {
      const q = String(a.busca || '').trim().slice(0, 200);
      const acao = ['mostrar', 'abrir', 'board', 'pureref', 'ver_board'].includes(a.acao) ? a.acao : 'mostrar';
      const gal = require('../features/galeria');
      const win = require('../windows');
      if (acao === 'ver_board') { win.openGaleria('', { vista: 'board' }); return { ok: true, msg: 'Abrindo o board…' }; }
      if (!q) {
        if (acao !== 'mostrar') return { ok: false, msg: 'Faltou dizer que imagem procurar.' };
        win.openGaleria(''); return { ok: true, msg: 'Abrindo a galeria…' };
      }
      const qtd = Math.max(1, Math.min(60, Math.round(+a.quantidade) || 12));
      let r = { itens: [], total: 0 };
      try { r = await gal.buscar({ texto: q, limite: acao === 'abrir' ? 1 : (acao === 'mostrar' ? 1 : qtd) }); } catch (_e) { _avisaErro('cerebro:138', _e); }
      const ids = (r.itens || []).map((i) => i.id);
      if (!ids.length) {
        win.openGaleria(q);
        return { ok: true, msg: 'Não achei nada para "' + q + '" ainda (as imagens podem estar sendo marcadas). Abri a galeria com a busca.' };
      }
      if (acao === 'abrir') {
        win.openGaleria(q, { abrir: ids[0] });
        return { ok: true, msg: 'Abrindo "' + ((r.itens[0] && r.itens[0].nome) || 'a imagem') + '" — a melhor para "' + q + '". As setas mostram as próximas.' };
      }
      if (acao === 'board') {
        const b = require('../features/galeria/board').poe(ids);
        if (!b.ok) return b;
        win.openGaleria('', { vista: 'board' });
        return { ok: true, msg: (b.novos === 1 ? '1 imagem' : b.novos + ' imagens') + ' de "' + q + '" no board (' + b.n + ' no total).' };
      }
      if (acao === 'pureref') {
        const p = require('../features/galeria/board').mandarPureRef(ids);
        if (!p.ok && p.precisaExe) { require('../features/galeria/board').poe(ids); win.openGaleria('', { vista: 'board' }); return { ok: false, msg: 'Não achei o PureRef. Pus as imagens no board: abra o board e clique em "Mandar pro PureRef" para escolher o PureRef.exe uma vez.' }; }
        return p.ok ? { ok: true, msg: p.n + ' imagens de "' + q + '" no PureRef.' } : p;
      }
      win.openGaleria(q);
      return { ok: true, msg: 'Abrindo a galeria com "' + q + '"' + (r.total ? ' — ' + r.total + (r.total === 1 ? ' imagem.' : ' imagens.') : '…') };
    }
  },
  {
    nome: 'resposta_elaborada',
    desc: 'Para perguntas que pedem explicação mais longa, raciocínio, código ou conhecimento detalhado. Passa a pergunta para um modelo mais forte e devolve a resposta pronta para a pessoa. Papo simples você mesmo responde, sem ferramenta.',
    params: { type: 'object', properties: { pergunta: { type: 'string', description: 'A pergunta completa, com o contexto necessário.' } }, required: ['pergunta'] },
    async run(a, ctx) {
      const ai = require('./ai-router');
      const t = await ai.callText(ctx.persona, (ctx.hist || []).concat([{ role: 'user', content: String(a.pergunta || ctx.texto).slice(0, 2000) }]), { tarefa: 'conversa', maxTokens: 600 });
      return { ok: true, msg: String(t || '').trim(), final: true };
    }
  }
];
const POR_NOME = Object.fromEntries(FERRAMENTAS.map((f) => [f.nome, f]));
const TOOLS = FERRAMENTAS.map((f) => ({ nome: f.nome, desc: f.desc, params: f.params }));

/* ------------------------------------------------------------------ contexto */
function _lista(t, a, n) { const v = (a || []).filter(Boolean).slice(0, n); return v.length ? t + ': ' + v.join(' | ') + '\n' : ''; }
function _catalogo() {
  /* os formatos canônicos já documentados no roteador antigo (extras.buildRouterPrompt): uma fonte só */
  try {
    const b = X.buildRouterPrompt({});
    const i = b.indexOf('   - som '), j = b.indexOf('CONTEXTO:');
    if (i >= 0 && j > i) return b.slice(i, j).replace(/^ {3}- Spotify:.*\n/m, '').trim();
  } catch (_e) { _avisaErro('cerebro:185', _e); }
  return '- som <nome> | parar som | modo <nome> | iniciar <jogo ou programa> | volume <0-100> | modo foco <min> com <som> | abrir diário | estilo <nome> | fechar <programa>';
}
function _ctxPC() {
  const c = {};
  try {
    const idx = require('../features/game-launcher').appsIndex().slice().sort((a, b) => (b.rank || 0) - (a.rank || 0));
    c.jogos = idx.filter((a) => a.steam || a.epic).map((a) => a.nome).slice(0, 40);
    c.programas = idx.filter((a) => !(a.steam || a.epic)).map((a) => a.nome).slice(0, 30);
  } catch (_e) { _avisaErro('cerebro:194', _e); }
  try { c.modos = Object.keys(require('../features/modos').ler()).slice(0, 20); } catch (_e) { _avisaErro('cerebro:195', _e); }
  try { const s = require('../features/sound-mixer').getState(); c.sons = (s.sons || []).map((x) => (typeof x === 'string' ? x : x && (x.nome || x.name))).filter(Boolean).slice(0, 30); } catch (_e) { _avisaErro('cerebro:196', _e); }
  try { c.biblioteca = Array.from(require('../features/leitor-pdf').nomesBiblioteca()).filter((n) => n.length >= 3 && n.length <= 40 && !/\b(?:vol|volume|cap|capitulo|ch)\s*\d/.test(n) && !/\.\w{2,4}$/.test(n)).slice(0, 40); } catch (_e) { _avisaErro('cerebro:197', _e); }
  return c;
}

let _fixo = null, _fixoEm = 0, _fixoPersona = '';
function _parteFixa(persona) {
  if (_fixo && _fixoPersona === persona && Date.now() - _fixoEm < 10 * 60_000) return _fixo;
  const c = _ctxPC();
  _fixo = (persona || 'Você é Du-Du, assistente pessoal simpático, direto e levemente animado.') + `

VOCÊ CONTROLA O PC DA PESSOA PELAS FERRAMENTAS. Entenda o que ela quer pelo sentido e pelo contexto (o que está tocando, a conversa, o que existe no PC), não por palavras exatas.
- Pedido de ação: chame a ferramenta certa (pode chamar várias, na ordem). Não pergunte se pode: faça.
- Música no Spotify (tocar, álbum, artista, playlist, curtidas, pausar, pular, volume do Spotify): use spotify_tocar / spotify_controle / spotify_meus_albuns. Nunca use executar_comando para o Spotify.
- Sons ambiente do mixer (chuva, mar, lareira... da lista SONS): executar_comando "som <nome>".
- Jogos e programas: executar_comando "iniciar <nome da lista>". Sites: abrir_site. Mangá/livro/PDF: abrir_leitor. Imagens/refs/galeria/Eagle/board/PureRef: galeria (acao "abrir" para abrir uma imagem direto, "board" ou "pureref" para mandar várias).
- Lembretes, avisos, foco, modos, diário, aparência, volume do PC, tela, voz: executar_comando no formato da lista COMANDOS.
- Pedido relativo ("outro desse", "mais baixo", "de novo", "aquele que eu tava jogando"): use o CONTEXTO e a conversa.
- Conversa, papo ou pergunta: responda em texto, sem ferramenta. Pergunta que pede explicação longa, código ou raciocínio: resposta_elaborada.
- Se o pedido for ambíguo de verdade, pergunte em UMA frase curta. Se um sentido for bem mais provável, faça.
- Se uma ferramenta falhar, tente outra forma uma vez ou explique em uma frase.
- Resposta em texto: português do Brasil, 1 ou 2 frases curtas, sem listas, sem markdown e sem emojis. Não repita o pedido.
- Nunca desligue, reinicie ou suspenda o PC.

COMANDOS (formatos de executar_comando; use só nomes das listas abaixo):
${_catalogo()}
- lembretes: "me lembre de <coisa> às <hora>" | "lembrete <coisa> <hora>" | "me avise sobre <assunto> <hora>"
- telas do Du-Du: abrir modos | abrir tarefas | abrir folga | abrir configurações | abrir notas | abrir diário | abrir programas mapeados | abrir novidades | abrir leitor | abrir youtube music | spotify

${_lista('SONS', c.sons, 30)}${_lista('MODOS', c.modos, 20)}${_lista('JOGOS', c.jogos, 40)}${_lista('PROGRAMAS', c.programas, 30)}${_lista('BIBLIOTECA (mangás/livros)', c.biblioteca, 40)}`;
  _fixoEm = Date.now(); _fixoPersona = persona;
  return _fixo;
}
async function _parteDinamica() {
  let s = '';
  try { s += 'Agora: ' + new Date().toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '\n'; } catch (_e) { _avisaErro('cerebro:231', _e); }
  try { const sp = spotify(); s += 'Spotify: ' + (sp.conectado() ? ((await sp.tocandoAgora()) || 'nada tocando') : 'não conectado no Du-Du') + '\n'; } catch (_e) { _avisaErro('cerebro:232', _e); }
  try { const h = require('../state-store').get('cmdHist', []); if (Array.isArray(h) && h.length) s += _lista('Últimos pedidos (o último é o mais novo)', h.slice(-5), 5); } catch (_e) { _avisaErro('cerebro:233', _e); }
  return s || '.';
}

/* ------------------------------------------------------------------ frases guardadas */
const RELATIVO = /\b(?:outr[oa]s?|dess[ea]|desse|dessa|nest[ea]|ess[ea]|isso|aquel[ea]|aquilo|mesm[oa]|de novo|denovo|repete|mais|menos|anterior|ultim[oa]|agora|hoje|amanha|ontem)\b/;
const MAX_FRASES = 300;
let _frases = null, _ultimaChave = null, _ultimaEm = 0;
function _arq() { try { return path.join(require('electron').app.getPath('userData'), 'cerebro-frases.json'); } catch (_) { return null; } }
function _carrega() {
  if (_frases) return _frases;
  _frases = {};
  try { const a = _arq(); if (a && fs.existsSync(a)) { const j = JSON.parse(fs.readFileSync(a, 'utf8')); if (j && typeof j === 'object') _frases = j; } } catch (_e) { _avisaErro('cerebro:245', _e); }
  return _frases;
}
function _grava() {
  try {
    const a = _arq(); if (!a) return;
    const ks = Object.keys(_frases);
    if (ks.length > MAX_FRASES) ks.sort((x, y) => (_frases[x].t || 0) - (_frases[y].t || 0)).slice(0, ks.length - MAX_FRASES).forEach((k) => delete _frases[k]);
    fs.writeFileSync(a, JSON.stringify(_frases));
  } catch (_e) { _avisaErro('cerebro:254', _e); }
}
const _chave = (t) => X.norm(t).replace(/^(?:du ?du[, ]+)/, '').replace(/[.!?]+$/, '').trim().slice(0, 160);
function _podeGuardar(texto, chamadas) {
  const k = _chave(texto);
  if (!k || k.split(' ').length < 2 || RELATIVO.test(k)) return false;
  return chamadas.length > 0 && chamadas.every((c) => POR_NOME[c.nome] && !POR_NOME[c.nome].info && c.nome !== 'resposta_elaborada');
}
function naoEraIsso(texto) {
  const t = X.norm(texto).replace(/[.!?]+$/, '').trim();
  if (!/^(?:nao )?(?:nao (?:era|e|foi|eh) (?:isso|esse|essa|bem isso)|errou|errado|(?:ta|esta) errado|nao foi isso que eu pedi)$/.test(t)) return null;
  if (!_ultimaChave || Date.now() - _ultimaEm > 120_000) return null;
  const c = _carrega(); delete c[_ultimaChave]; _grava(); _ultimaChave = null;
  return { msg: 'Foi mal! Esqueci essa. Me diz de outro jeito que eu tento de novo.', humor: 'triste' };
}

/* ------------------------------------------------------------------ execução */
async function _roda(c, ctx) {
  const f = POR_NOME[c.nome];
  if (!f) return { ok: false, msg: 'Ferramenta desconhecida: ' + c.nome };
  try { const r = await f.run(c.args || {}, ctx); return r && typeof r === 'object' ? r : { ok: true, msg: String(r || 'Feito.') }; }
  catch (e) { return { ok: false, msg: String((e && e.message) || e || 'erro') }; }
}
function _fim(resultados, texto) {
  const feitos = resultados.filter((r) => r.msg);
  const algumOk = resultados.some((r) => r.ok), algumErro = resultados.some((r) => !r.ok);
  const msg = feitos.length ? feitos.map((r) => r.msg).join(' ') : (texto || 'Pronto.');
  return algumOk || !algumErro ? { msg, humor: resultados.length ? 'feliz' : 'ok' } : { msg, humor: 'confuso' };
}

function disponivel() {
  try {
    if (require('../config-store').get('ai.cerebro', true) === false) return false;
    return require('./ai-router').temFerramentas();
  } catch (_) { return false; }
}

/**
 * Entende e executa o pedido. null = cérebro indisponível (sem IA, sem crédito, cota): a barra segue pelo caminho antigo.
 * @param {string} texto
 * @param {{ persona?: string, hist?: Array<{role:string,content:string}> }} [o]
 */
async function pensar(texto, o = {}) {
  texto = String(texto || '').trim();
  if (!texto || texto.length > 600 || !disponivel()) return null;
  const ctx = { texto, persona: o.persona || '', hist: Array.isArray(o.hist) ? o.hist.slice(-8) : [] };

  /* frase já resolvida antes: roda as mesmas ferramentas, sem IA */
  const k = _chave(texto), g = _carrega()[k];
  if (g && Array.isArray(g.c) && g.c.length) {
    const rs = [];
    for (const c of g.c) rs.push(await _roda(c, ctx));
    if (rs.every((r) => r.ok)) { g.t = Date.now(); _grava(); _ultimaChave = k; _ultimaEm = Date.now(); return _fim(rs); }
    delete _frases[k]; _grava();   // deixou de funcionar: pergunta para a IA de novo
  }

  const ai = require('./ai-router');
  const system = _parteFixa(ctx.persona) + MARCA_DIN + (await _parteDinamica());
  const msgs = ctx.hist.concat([{ role: 'user', content: texto }]);
  const limite = Date.now() + TEMPO_TOTAL_MS;
  const passos = [];   // { nome, args, res } de cada ferramenta chamada
  const acoes = () => passos.filter((p) => !(POR_NOME[p.nome] && POR_NOME[p.nome].info)).map((p) => p.res);
  let voltas = 0, textoFinal = '', prov = null;   // prov: provedor da 1ª resposta; as próximas etapas ficam nele
  for (; voltas < MAX_VOLTAS; voltas++) {
    let r;
    try {
      r = await ai.callTools(system, msgs, TOOLS, { tarefa: 'acoes', preferir: prov || undefined, maxTokens: 500, timeout: Math.max(4000, Math.min(20000, limite - Date.now())) });
      prov = prov || r.provedor;
    } catch (e) {
      console.warn('[cerebro] IA:', e && e.message);
      if (acoes().length) return _fim(acoes());   // já fez alguma coisa: conta o que fez
      return null;                                // nada feito: deixa o caminho antigo tentar
    }
    if (!r.chamadas.length) { textoFinal = r.texto; break; }
    msgs.push({ role: 'assistant', content: r.texto || '', calls: r.chamadas, provedor: r.provedor, bruto: r.bruto });
    let precisaVer = false, falhou = false, final = null;
    for (const c of r.chamadas) {
      const res = await _roda(c, ctx);
      passos.push({ nome: c.nome, args: c.args || {}, res });
      msgs.push({ role: 'tool', id: c.id, nome: c.nome, content: (res.ok ? '' : 'ERRO: ') + String(res.msg || '') });
      if (res.final && res.ok) final = res;
      if (POR_NOME[c.nome] && POR_NOME[c.nome].info && res.ok) precisaVer = true;
      if (!res.ok) falhou = true;
    }
    if (final) return { msg: final.msg, humor: 'ok' };
    /* agiu e deu certo: a resposta é o resultado (sem outra chamada só para narrar) */
    if (!precisaVer && !falhou) {
      const feitas = passos.map((p) => ({ nome: p.nome, args: p.args }));
      if (voltas === 0 && _podeGuardar(texto, feitas)) { _carrega()[k] = { c: feitas, t: Date.now() }; _grava(); _ultimaChave = k; _ultimaEm = Date.now(); }
      return _fim(acoes());
    }
    if (falhou && voltas >= 1) return _fim(acoes().length ? acoes() : passos.map((p) => p.res));   // já tentou corrigir uma vez
    if (Date.now() > limite - 3000) return _fim(acoes());
  }
  /* terminou falando (conversa, pergunta, ou explicando depois de uma falha) */
  const fez = acoes();
  if (textoFinal) return fez.length && fez.every((x) => x.ok) ? _fim(fez) : { msg: textoFinal, humor: fez.some((x) => !x.ok) ? 'confuso' : 'ok' };
  return fez.length ? _fim(fez) : null;
}

module.exports = { disponivel, pensar, naoEraIsso, FERRAMENTAS, _parteFixa };
