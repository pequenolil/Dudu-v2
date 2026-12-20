// Lógica pura da barra de comando (sem Electron): sugestões, calculadora, ações do PC, modos e lembretes locais.
// Testada por tests/extras.test.js (npm test).
'use strict';

const strip = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (s) => strip(s).toLowerCase().replace(/[“”"'`]/g, ' ').replace(/[,;:!?]+/g, ' ').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
const keyOf = (s) => strip(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const cap = (s) => { s = String(s).trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; };

// ================= sugestões ao digitar =================
const SEARCH_VERBS = ['pesquisar', 'procurar', 'buscar', 'tocar', 'assistir', 'ouvir', 'ver', 'perguntar'];
// cand: [{label, cmd, tag}]   uso: { "comando": {n, last} }   sites: [{key, nome}] (só os que têm busca)
function rankSuggestions(q, cand, uso, sites, max) {
  max = max || 6; uso = uso || {}; cand = cand || []; sites = sites || [];
  const raw = String(q || '').trim();
  const recents = () => Object.keys(uso).sort((a, b) => (uso[b].n - uso[a].n) || (uso[b].last - uso[a].last))
    .slice(0, max - 1).map((c) => ({ label: c, cmd: c, fill: c, tag: 'recente' }));
  if (!raw) return recents();

  const out = [], seen = new Set();
  const push = (it) => { if (!seen.has(it.cmd)) { seen.add(it.cmd); out.push(it); } };

  // "pesquisar gatinhos no yo" -> completa com os sites que têm busca
  const m = raw.match(new RegExp('^(' + SEARCH_VERBS.join('|') + ')\\s+(.+?)\\s+(?:no|na|em)\\s+(\\S*)$', 'i'));
  if (m) {
    const part = keyOf(m[3]);
    for (const s of sites) {
      const k = keyOf(s.nome), kk = keyOf(s.key);
      if (!part || k.startsWith(part) || kk.startsWith(part)) {
        const cmd = m[1].toLowerCase() + ' ' + m[2] + ' no ' + s.nome.toLowerCase();
        push({ label: m[1].toLowerCase() + ' ' + m[2] + ' no ' + s.nome, cmd, fill: cmd, tag: 'site' });
      }
    }
  }

  const k = keyOf(raw);
  if (k) {
    const scored = [];
    const consider = (label, cmd, tag, bonus) => {
      const lk = keyOf(label);
      let s = 0;
      if (lk === k) s = 100;
      else if (lk.startsWith(k)) s = 80;
      else if (lk.split(' ').some((w) => w.startsWith(k))) s = 60;
      else if (k.length >= 2 && lk.includes(k)) s = 40;
      else if (k.includes(' ') && k.split(' ').every((w) => lk.includes(w))) s = 35;
      if (!s) return;
      const u = uso[cmd] ? uso[cmd].n : 0;
      scored.push({ s: s + Math.min(20, Math.log2(1 + u) * 6) + (bonus || 0), it: { label, cmd, fill: cmd, tag } });
    };
    for (const c of cand) consider(c.label, c.cmd, c.tag);
    for (const c of Object.keys(uso)) consider(c, c, 'recente', -5);
    scored.sort((a, b) => b.s - a.s);
    for (const x of scored) push(x.it);
  }
  return out.slice(0, max);
}

// ================= calculadora e conversões =================
function fmt(n) {
  if (!isFinite(n)) return null;
  let s = (Math.abs(n) >= 1e15 || (Math.abs(n) < 1e-6 && n !== 0)) ? n.toExponential(4) : String(+n.toPrecision(10));
  return s.replace('.', ',');
}
function evalExpr(s) {
  // shunting-yard: números, + - * / ^ ( ) e menos unário
  const tk = []; const re = /\s*(\d+(?:\.\d+)?|[()+\-*/^])/y; let m, pos = 0;
  while (pos < s.length) {
    re.lastIndex = pos; m = re.exec(s);
    if (!m) { if (/^\s*$/.test(s.slice(pos))) break; return null; }
    tk.push(m[1]); pos = re.lastIndex;
  }
  if (!tk.length) return null;
  const prec = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4, 'u': 3 }, right = { '^': 1, 'u': 1 };
  const outq = [], st = []; let prev = null;
  for (const t of tk) {
    if (/^\d/.test(t)) { outq.push(+t); prev = 'n'; continue; }
    if (t === '(') { st.push(t); prev = '('; continue; }
    if (t === ')') { while (st.length && st[st.length - 1] !== '(') outq.push(st.pop()); if (!st.length) return null; st.pop(); prev = 'n'; continue; }
    let op = t;
    if (t === '-' && (prev === null || prev === '(' || prev === 'o')) op = 'u';
    else if (prev === null || prev === '(' || prev === 'o') { if (t === '+') continue; return null; }
    while (st.length) {
      const top = st[st.length - 1];
      if (top === '(') break;
      if (prec[top] > prec[op] || (prec[top] === prec[op] && !right[op])) outq.push(st.pop()); else break;
    }
    st.push(op); prev = 'o';
  }
  if (prev === 'o') return null;
  while (st.length) { const t = st.pop(); if (t === '(') return null; outq.push(t); }
  const v = [];
  for (const t of outq) {
    if (typeof t === 'number') { v.push(t); continue; }
    if (t === 'u') { if (!v.length) return null; v.push(-v.pop()); continue; }
    if (v.length < 2) return null;
    const b = v.pop(), a = v.pop();
    v.push(t === '+' ? a + b : t === '-' ? a - b : t === '*' ? a * b : t === '/' ? a / b : Math.pow(a, b));
  }
  return v.length === 1 ? v[0] : null;
}
const TIME = { s: 1, seg: 1, segundo: 1, segundos: 1, min: 60, mins: 60, minuto: 60, minutos: 60, h: 3600, hr: 3600, hrs: 3600, hora: 3600, horas: 3600, d: 86400, dia: 86400, dias: 86400, semana: 604800, semanas: 604800 };
const LIN = { m: 1, metro: 1, metros: 1, km: 1000, quilometro: 1000, quilometros: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, milha: 1609.344, milhas: 1609.344, ft: 0.3048, pe: 0.3048, pes: 0.3048, polegada: 0.0254, polegadas: 0.0254, in: 0.0254 };
const MASS = { kg: 1, quilo: 1, quilos: 1, g: 0.001, grama: 0.001, gramas: 0.001, lb: 0.45359237, libra: 0.45359237, libras: 0.45359237, oz: 0.028349523, onca: 0.028349523, oncas: 0.028349523 };
const unitOf = (tbl, u) => (u in tbl ? tbl[u] : null);

function calc(text) {
  let t = strip(String(text).replace(/(\d),(\d)/g, '$1.$2')).toLowerCase().replace(/[“”"'`;:!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:quanto e|quanto da|calcular|calcula|calcule|calc|resultado de)\s+/, '').replace(/^=\s*/, '').replace(/\s*=\s*\??$/, '').trim();
  if (!t) return null;

  // conversões de tempo: "2h30 em minutos", "90 min em horas"
  let m = t.match(/^(\d+(?:\.\d+)?)\s*(h|hr|hrs|horas?|min|mins|minutos?|s|seg|segundos?|d|dias?|semanas?)(?:\s*e?\s*(\d+)\s*(?:min|mins|minutos?|m)?)?\s+(?:em|para|pra)\s+([a-z]+)$/);
  if (m) {
    const u1 = unitOf(TIME, m[2]), u2 = unitOf(TIME, m[4]);
    if (u1 && u2) {
      let secs = +m[1] * u1; if (m[3] != null) secs += +m[3] * 60;
      return { expr: t, valor: fmt(secs / u2), texto: fmt(secs / u2) + ' ' + m[4] };
    }
  }
  // temperatura
  m = t.match(/^(-?\d+(?:\.\d+)?)\s*(?:graus\s*)?(c|celsius|f|fahrenheit)\s+(?:em|para|pra)\s+(?:graus\s*)?(c|celsius|f|fahrenheit)$/);
  if (m) {
    const a = m[2][0], b = m[3][0], x = +m[1];
    if (a !== b) { const r = a === 'c' ? x * 9 / 5 + 32 : (x - 32) * 5 / 9; return { expr: t, valor: fmt(r), texto: fmt(r) + (b === 'c' ? ' °C' : ' °F') }; }
  }
  // comprimento e massa
  m = t.match(/^(-?\d+(?:\.\d+)?)\s*([a-z]+)\s+(?:em|para|pra)\s+([a-z]+)$/);
  if (m) {
    for (const tbl of [LIN, MASS]) {
      const a = unitOf(tbl, m[2]), b = unitOf(tbl, m[3]);
      if (a && b) { const r = +m[1] * a / b; return { expr: t, valor: fmt(r), texto: fmt(r) + ' ' + m[3] }; }
    }
  }
  // porcentagens: "20% de 350", "350 + 10%", "350 - 15%"
  m = t.match(/^(\d+(?:\.\d+)?)\s*%\s*(?:de|do|da)\s*(\d+(?:\.\d+)?)$/);
  if (m) { const r = +m[1] / 100 * +m[2]; return { expr: t, valor: fmt(r), texto: fmt(r) }; }
  m = t.match(/^(\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%$/);
  if (m) { const r = +m[1] * (1 + (m[2] === '-' ? -1 : 1) * +m[3] / 100); return { expr: t, valor: fmt(r), texto: fmt(r) }; }

  // expressão aritmética
  let e = t.replace(/\bmais\b/g, '+').replace(/\bmenos\b/g, '-').replace(/\bvezes\b/g, '*').replace(/\bdividido por\b/g, '/').replace(/\belevado a\b/g, '^')
    .replace(/(\d)\s*x\s*(?=[\d(])/g, '$1*').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^').replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)');
  if (!/[0-9]/.test(e) || !/[+\-*/^]/.test(e.replace(/^-/, ''))) return null;
  if (!/^[0-9+\-*/^().\s]+$/.test(e)) return null;
  const r = evalExpr(e);
  if (r == null || !isFinite(r)) return null;
  return { expr: t, valor: fmt(r), texto: fmt(r) };
}

// ================= ações do PC =================
const FOLDERS = { downloads: 'downloads', download: 'downloads', documentos: 'documents', documento: 'documents', imagens: 'pictures', fotos: 'pictures', musicas: 'music', musica: 'music', videos: 'videos', desktop: 'desktop', 'area de trabalho': 'desktop' };
function parseSystem(text, pastasCfg) {
  // "veja comigo": assistir junto (filme, episódio, vídeo) com resumo corrido salvo em cache
  { const raw0 = String(text == null ? '' : text).trim(); let q;
    if (raw0.length <= 120) {
      const v = raw0.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
      // uso do plano grátis: "quanto de api grátis eu tenho", "cota grátis", "api grátis", "uso grátis"
      if (/^(?:du ?du )?(?:(?:cota|quota|limite|uso|saldo|status) (?:da |das |de |do )?(?:api |apis )?(?:gratis|gratuita|gratuitas|free|gemini)|(?:api|apis) (?:gratis|gratuitas?|free)|quanto (?:de )?(?:api|apis|gemini|free)(?: gratis| gratuita| gratuitas| free)?(?: eu)?(?: ainda)?(?: tenho| tem| resta| restou| sobrou)?|(?:ainda )?(?:tenho|tem) (?:api|apis) (?:gratis|gratuitas?|free)|uso da ia)$/.test(v)) return { tipo: 'apiGratis' };
      { let iw;
        if ((iw = v.match(/^(?:du ?du )?(?:iniciar|abrir|comecar|começar|ligar) (?:com o |junto com o |no )windows(?: (ligar|ligado|ativar|desligar|desligado|desativar|status))?$/)) || (iw = v.match(/^(?:du ?du )?(ligar|ativar|desligar|desativar) (?:inicio|início|iniciar) (?:com o |no )?windows$/))) {
          const t = iw[1] || 'status'; return { tipo: 'iniciarWindows', op: /^(ligar|ligado|ativar)$/.test(t) ? 'ligar' : /^(desligar|desligado|desativar)$/.test(t) ? 'desligar' : 'status' };
        }
      }
      { let mn;
        if ((mn = raw0.match(/^(?:du-?du[ ,]+)?(?:me chama(?:r)? de|me chame de|pode me chamar de|meu nome (?:e|é)|eu sou (?:o |a )?)\s+(.{1,30})$/i))) return { tipo: 'meuNome', op: 'definir', nome: mn[1].replace(/[.!?]+$/, '') };
        if (/^(?:du ?du )?(?:esquecer|esquece|apagar|apaga) (?:o )?meu nome$|^(?:du ?du )?nao me chama de nada$/.test(v)) return { tipo: 'meuNome', op: 'esquecer' };
        if (/^(?:du ?du )?(?:como )?(?:voce )?me chama(?:s|r)?$|^meu nome$/.test(v)) return { tipo: 'meuNome', op: 'ver' };
      }
      { let ps;   // "dudu dormindo" / "pose feliz": mostra a imagem daquele estado do personagem na barra
        const EST = 'dormindo|dormir um pouco|cochilar|cochilando|sono|pensando|feliz|ok|erro|surpresa|confuso|animado|triste|bravo|timido|orgulhoso';
        if ((ps = v.match(new RegExp('^(?:du ?du )?(?:pose|estado|imagem|mostrar|mostra|ver) (' + EST + ')$'))) || (ps = v.match(/^(?:du ?du )?(dormindo|cochilando|dormir um pouco|cochilar)$/)))
          return { tipo: 'pose', estado: /^(?:dormindo|dormir um pouco|cochilar|cochilando)$/.test(ps[1]) ? 'sono' : ps[1] };
      }
      { // "repouso" / "manda o dudu hibernar" / "acordar": o Du-Du fica quieto (sem avisos por conta própria, sem olhar a tela) até ser chamado.
        // "hibernar" sozinho continua sendo o comando de hibernar o PC (mais abaixo).
        if (/^(?:du ?du )?(?:repouso|modo repouso|entrar em repouso|entra em repouso|entre em repouso|vai descansar|pode descansar)$/.test(v) || /^(?:du ?du|dudu) (?:hibernar|hiberna|hiberne|dormir|dorme|durma|descansar)$/.test(v) || /^(?:manda|mandar|mande|pede|pedir|pode mandar) (?:o )?(?:du ?du|dudu) (?:hibernar|dormir|descansar|ficar quieto|repousar)$/.test(v)) return { tipo: 'repouso', op: 'hibernar' };
        if (/^(?:du ?du )?(?:acordar|acorda|acorde|desperta|despertar|sair do repouso|sai do repouso|voltar do repouso|volta do repouso|pode acordar)$/.test(v) || /^(?:acorda|acordar|acorde|desperta) (?:o )?(?:du ?du|dudu)$/.test(v)) return { tipo: 'repouso', op: 'acordar' };
      }
      // playlists do YouTube / YouTube Music
      { let pl;
        if (/^(?:du ?du )?(?:salvar|salva|guardar|guarda|adicionar|adiciona|cadastrar|cadastra|anotar|anota) (?:a |uma |minha |nova )?playlist\b/.test(v)) {
          const link = (raw0.match(/https?:\/\/\S+/) || raw0.match(/\b(?:PL|OLAK5uy_|RDCLAK|UU|LL|FL)[A-Za-z0-9_-]{8,}\b/) || [''])[0];
          const nome = raw0.replace(link, ' ').replace(/^(?:du-?du[ ,]+)?(?:salvar|salva|guardar|guarda|adicionar|adiciona|cadastrar|cadastra|anotar|anota)\s+(?:a\s+|uma\s+|minha\s+|nova\s+)?playlist\s*(?:como\s+|chamada\s+|de nome\s+)?/i, '').replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
          return { tipo: 'playlist', op: 'salvar', nome, link };
        }
        if ((pl = v.match(/^(?:du ?du )?(?:apagar|apaga|remover|remove|esquecer|esquece|deletar|deleta) (?:a )?playlist (.+)$/))) return { tipo: 'playlist', op: 'apagar', nome: pl[1] };
        if (/^(?:minhas |du ?du )?(?:playlists?|youtube music|yt music)(?: salvas?)?$/.test(v) || /^(?:listar|lista|ver) (?:as |minhas )?playlists$/.test(v)) return { tipo: 'playlist', op: 'listar' };
        if ((pl = v.match(/^(?:du ?du )?(?:playlist|youtube music|yt music|ytmusic) (.{1,40})$/)) && !/^(?:salvar|salva|guardar|guarda|adicionar|adiciona|cadastrar|anotar|apagar|apaga|remover|remove|esquecer|listar|lista|ver)\b/.test(pl[1])) return { tipo: 'playlist', op: 'tocar', nome: pl[1] };
      }
      // LoL: "mid gastou flash", "flash do mid inimigo", "cooldowns", "limpar cooldowns"
      { let ls; const SPW = 'flash|teleporte|tp|ignite|incendiar|exaustao|cura|curar|barreira|purificar|fantasma|ghost|golpear|smite';
        if ((ls = v.match(new RegExp('^(?:o |a )?(.{2,24}?)(?: inimigo| inimiga)? (?:gastou|usou|queimou|soltou|sem) (?:o |a )?(' + SPW + ')$')))) return { tipo: 'lolSpell', op: 'usou', quem: ls[1], spell: ls[2] };
        if ((ls = v.match(new RegExp('^(' + SPW + ') (?:do |da |de |dele |dela )(.{2,24}?)(?: inimigo| inimiga)?(?: gastou| usado| usada| foi usado| foi usada)?$')))) return { tipo: 'lolSpell', op: 'usou', quem: ls[2], spell: ls[1] };
        if (/^(?:cooldowns?|cooldown das spells|spells inimigas|quais spells inimigas|tempo das spells)$/.test(v)) return { tipo: 'lolSpell', op: 'listar' };
        if (/^(?:limpar|zerar|apagar) (?:os )?cooldowns?$/.test(v)) return { tipo: 'lolSpell', op: 'limpar' }; }
      if ((q = v.match(/^(?:du ?du )?(?:veja|ve|ver|assista|assiste|assistir|vamos (?:ver|assistir)) (?:isso |esse |este )?(?:(?:o |um )?(?:filme|episodio|anime|video) )?(?:comigo|juntos?)(?: a cada (\d{1,3}) (?:s|seg|segundos?))?(?: (.{2,70}))?$/))) {
        let tit = (q[2] || '').trim(); const m2 = raw0.match(/(?:comigo|juntos?)(?:\s+a cada\s+\d+\s*(?:s|seg|segundos?))?\s+(.{2,70})$/i); if (tit && m2) tit = m2[1].trim();
        return { tipo: 'vejaComigo', op: 'ligar', seg: q[1] ? +q[1] : 0, titulo: tit };
      }
      if (/^(?:du ?du )?(?:parar|para|pare|chega|acabou|terminei|terminamos|fim) (?:de |do |o )?(?:ver|assistir|filme|episodio|anime|video)(?: comigo)?$/.test(v) || /^(?:veja|assista) comigo (?:desligar|parar|encerrar)$/.test(v)) return { tipo: 'vejaComigo', op: 'desligar' };
      if (/^(?:o que (?:ja )?(?:eu )?(?:assisti|assistimos|vimos|vi)(?: juntos)?|meus assistidos|assistidos|filmes assistidos|o que (?:a gente|nos) ja (?:viu|assistiu))$/.test(v)) return { tipo: 'vejaComigo', op: 'listar' };
      if (/^(?:resumo|resume|resuma) (?:do )?(?:que vimos|que assistimos|filme|episodio|anime|video)(?: ate agora)?$|^o que (?:aconteceu|rolou) ate agora$/.test(v)) return { tipo: 'vejaComigo', op: 'resumo', arg: '' };
      if ((q = v.match(/^(?:resumo|resume|resuma) (?:de |do |da |dos |das )?(?:filme |episodio |anime )?(.{2,60})$/)) && !/^(?:dia|hoje|do dia|de hoje|da tela|tela|ate agora|semana|mes|ontem|da semana|do mes)$/.test(q[1]) && /^(?:resumo|resume|resuma) (?:de|do|da)\b/.test(v) && !/(?:livro|pdf)/.test(q[1])) return { tipo: 'vejaComigo', op: 'resumo', arg: q[1].trim() };
      if ((q = v.match(/^(?:o que )?(?:a gente |nos |eu )?(?:viu|assistiu|vimos|assistimos|vi|assisti) (?:de|do|da|em) (.{2,60})$/))) return { tipo: 'vejaComigo', op: 'resumo', arg: q[1].trim() };
      if ((q = v.match(/^(?:esquecer|esquece|apagar|apaga|remover|remove) (?:o )?(?:assistido|filme assistido|episodio assistido)(?: (.{1,60}))?$/))) return { tipo: 'vejaComigo', op: 'esquecer', arg: (q[1] || '').trim() };
    } }
  // biblioteca de livros (PDF): "estudar o livro X", "consultar nos livros Y", "livros", "esquecer livro X", "instalar leitor de pdf"
  { const raw = String(text == null ? '' : text).trim(); let q;
    if (raw.length <= 300) {
      if ((q = raw.match(/^(?:du-?du[,:]?\s+)?(?:estudar|estuda|estude|aprender|aprende|aprenda|indexar|indexa)\s+(?:(?:o|a)\s+)?(?:livro|pdf|arquivo)(?:\s+pdf)?\s+(.{2,})$/i)) || (q = raw.match(/^(?:du-?du[,:]?\s+)?(?:estudar|estuda|estude|aprender|aprende|aprenda)\s+(.+\.pdf)$/i))) return { tipo: 'biblioteca', op: 'estudar', arg: q[1].trim() };
      if ((q = raw.match(/^(?:du-?du[,:]?\s+)?(?:consultar|consulta|consulte|buscar|busca|procurar|procura|pesquisar|pesquisa)\s+(?:(?:n[oa]s?|nos)\s+)?(?:livros?|biblioteca)\s*(?:sobre|:|,)?\s*(.{2,})$/i)) || (q = raw.match(/^(?:du-?du[,:]?\s+)?o que (?:os? )?livros? (?:diz|dizem|fala|falam) (?:sobre|d[aeo]s?)\s+(.{2,})$/i))) return { tipo: 'biblioteca', op: 'consultar', q: q[1].replace(/[?!.\s]+$/, '') };
      if ((q = raw.match(/^(?:du-?du[,:]?\s+)?(?:esquecer|esquece|apagar|apaga|remover|remove)\s+(?:o\s+)?livro\s+(.{1,})$/i))) return { tipo: 'biblioteca', op: 'esquecer', arg: q[1].trim() };
    }
    const n1 = norm(raw);
    if (/^(?:meus livros|livros estudados|biblioteca de livros|lista(?:r)? (?:os |meus )?livros(?: estudados)?|quais livros (?:voce )?(?:estudou|sabe)|livros)$/.test(n1)) return { tipo: 'biblioteca', op: 'listar' };
    if (/^(?:progresso|andamento|status) (?:do )?(?:livro|estudo)|^como (?:esta|vai|anda) (?:o )?(?:livro|estudo)(?: do livro)?$/.test(n1)) return { tipo: 'biblioteca', op: 'progresso' };
    if (/^instalar (?:o )?leitor de pdf$/.test(n1)) return { tipo: 'biblioteca', op: 'instalar' };
    if (/^instalar (?:o )?(?:ocr|leitor de (?:pdf )?escaneado|reconhecimento de texto)$/.test(n1)) return { tipo: 'biblioteca', op: 'instalarOcr' };
  }
  // memória do Du-Du: "memoriza que eu ...", "o que você sabe de mim", "esquece tudo" / "esquece 3" / "esquece <trecho>"
  { const raw = String(text == null ? '' : text).trim(); let q;
    if (raw.length <= 220) {
      if ((q = raw.match(/^(?:du-?du[,:]?\s+)?(?:memoriza(?:r)?|memorize|aprende|aprenda|anota|anote|fica sabendo|fique sabendo|saiba|guarda|guarde)(?:\s+(?:que|isso|ai|aí))?[:,]?\s+(.{4,})$/i)) && !/^(?:a|o|um|uma)?\s*(?:nota|lembrete)\b/i.test(q[1]) && !/^(?:anota|anote|guarda|guarde)$/i.test(q[1])) {
        if (/^(?:anota|anote|guarda|guarde)/i.test(raw) && !/^(?:anota|anote|guarda|guarde)\s+(?:que\s+)?(?:eu|meu|minha|me|o lil|pra mim)\b/i.test(raw)) { /* "anota/guarda" solto: deixa para as outras regras */ }
        else return { tipo: 'memoria', op: 'add', texto: q[1].replace(/\s+/g, ' ').replace(/[.!\s]+$/, '') };
      }
      if ((q = raw.match(/^(?:du-?du[,:]?\s+)?lembra(?:r)?\s+que\s+((?:eu|meu|minha|meus|minhas|o lil|a gente)\b.{3,})$/i))) return { tipo: 'memoria', op: 'add', texto: q[1].replace(/\s+/g, ' ').replace(/[.!\s]+$/, '') };
    }
    const n0 = norm(raw);
    if (/^(?:o que (?:voce|vc|tu) (?:sabe|lembra|aprendeu)(?: (?:de|sobre) mim)?|o que (?:voce|vc) ja aprendeu|minha memoria|memoria do du ?du|memoria|lista(?:r)? (?:a )?memoria)$/.test(n0)) return { tipo: 'memoria', op: 'listar' };
    if (/^(?:esquece|esquecer|apaga|apagar) (?:tudo|toda (?:a )?memoria|tudo que (?:voce )?(?:sabe|aprendeu)(?: de mim)?)$/.test(n0)) return { tipo: 'memoria', op: 'limpar' };
    if ((q = n0.match(/^(?:esquece|esquecer|apaga|apagar) (?:o )?(?:fato |item |numero |n )?(\d{1,2})$/))) return { tipo: 'memoria', op: 'del', n: +q[1] };
    if ((q = n0.match(/^(?:esquece|esquecer) (?:que |de |sobre |o fato (?:de |que )?)(.{3,})$/))) return { tipo: 'memoria', op: 'del', trecho: q[1] };
  }
  const t = norm(text);
  if (!t || t.length > 80) return null;
  let m;
  // volume
  if ((m = t.match(/^(?:volume|som)\s+(?:no\s+|em\s+|para\s+|pra\s+)?(\d{1,3})\s*%?$/))) return { tipo: 'volume', op: 'set', n: Math.min(100, +m[1]) };
  if ((m = t.match(/^(?:aumentar|aumenta|aumente|subir|sobe|suba)\s+(?:o\s+)?(?:volume|som)(?:\s+(?:em|para|pra)\s+(\d{1,3}))?$/))) return m[1] ? { tipo: 'volume', op: 'set', n: Math.min(100, +m[1]) } : { tipo: 'volume', op: 'up', n: 10 };
  if ((m = t.match(/^(?:diminuir|diminui|diminua|abaixar|abaixa|abaixe|baixar|baixa|baixe)\s+(?:o\s+)?(?:volume|som)(?:\s+(?:em|para|pra)\s+(\d{1,3}))?$/))) return m[1] ? { tipo: 'volume', op: 'set', n: Math.min(100, +m[1]) } : { tipo: 'volume', op: 'down', n: 10 };
  if (/^(?:mutar|muta|mute|silenciar|silencia|silencie|desmutar|desmuta|desmute)(?:\s+(?:o\s+)?(?:volume|som|audio|pc))?$/.test(t) || /^(?:volume|som)\s+(?:mudo|mute)$/.test(t)) return { tipo: 'volume', op: 'mute' };
  // trocar a IA pelo nome: "gemini", "claude", "ollama", "usar gemini", "ia claude", "api" (ver), "ia automático"
  { const NM = '(claude|gemini|ollama|openai|chatgpt|gpt|deepseek|openrouter|grok|mistral)';
    let mm;
    if ((mm = t.match(new RegExp('^' + NM + '$'))) && /^(claude|gemini|ollama)$/.test(mm[1])) return { tipo: 'provedorIa', nome: mm[1] };
    if ((mm = t.match(new RegExp('^(?:usar|use|usa|trocar para|troca para|trocar pra|mudar para|muda para|mudar pra|ligar|liga|ativar|ativa|colocar|coloca|botar|bota)\\s+(?:a |o |no |na |a api |a ia |o provedor |a api d[aeo] |o modelo )?' + NM + '(?:\\s+(?:na frente|como principal|agora))?$')))) return { tipo: 'provedorIa', nome: mm[1] };
    if ((mm = t.match(new RegExp('^(?:ia|api|provedor|modelo)\\s+(?:com\\s+|d[aeo]\\s+)?' + NM + '$')))) return { tipo: 'provedorIa', nome: mm[1] };
    if (/^(?:ia|api|provedor)\s+(?:autom[aá]tic[oa]|padr[aã]o)$/.test(t)) return { tipo: 'provedorIa', op: 'auto' };
    if (/^(?:api|provedor|qual (?:api|ia|modelo)(?: (?:estou|to|tou|esta|está) (?:usando|ativa|ativo))?)(?: atual)?$/.test(t)) return { tipo: 'provedorIa', op: 'ver' };
  }
  // avisos proativos (regras locais, sem IA)
  if ((m = t.match(/^(?:avisos?\s+)?proativos?(?:\s+(jogo|uso|noite))?(?:\s+(ligar|liga|ligue|ligado|desligar|desliga|desligue|desligado|listar|lista|status|ver))?$/))) {
    const on = m[2] ? /^(?:ligar|liga|ligue|ligado)$/.test(m[2]) : null;
    if (m[1] && on !== null) return { tipo: 'proativo', regra: m[1], on };
    if (!m[1]) return { tipo: 'proativo', op: m[2] ? (on === null && !/^(?:desligar|desliga|desligue|desligado)$/.test(m[2]) ? 'listar' : on ? 'ligar' : 'desligar') : 'listar' };
  }
  // steam com flags de depuração (fecha a Steam, espera, e abre de novo com -cef-enable-debugging -dev)
  if (/^(?:reabrir|reabre|reinicia|reiniciar|reinicie|abrir|abre|abra|iniciar|inicia|inicie)\s+(?:a\s+)?steam\s+(?:com\s+)?(?:as\s+)?(?:flags?|debug|depura[cç][aã]o|devtools|modo\s+(?:debug|depura[cç][aã]o|dev))$/.test(t)) return { tipo: 'steamDebug' };
  // bloquear
  if (/^(?:bloquear|bloqueia|bloqueie|travar|trava|trave)(?:\s+(?:a\s+)?(?:tela|pc|computador))?$/.test(t)) return { tipo: 'bloquear' };
  // desligar (só com tempo; nunca na hora) e cancelar
  if (/^(?:cancelar|cancela|cancele)\s+(?:o\s+)?(?:desligamento|desligar)/.test(t)) return { tipo: 'cancelar-desligar' };
  if ((m = t.match(/^(?:desligar|desliga|desligue)\s+(?:o\s+)?(?:pc|computador)\s+(?:em|daqui a|daqui)\s+(\d{1,4})\s*(min|mins|minutos?|h|horas?)$/))) {
    const min = /^h/.test(m[2]) ? +m[1] * 60 : +m[1];
    return min >= 1 && min <= 1440 ? { tipo: 'desligar', min } : { tipo: 'recusa', msg: 'Escolha entre 1 minuto e 24 horas.' };
  }
  if ((m = t.match(/^(?:desligar|desliga|desligue)(?:\s+(?:o\s+)?(?:pc|computador))?(?:\s+agora)?$/))) return { tipo: 'desligar', seg: 30 };
  if ((m = t.match(/^(?:reiniciar|reinicia|reinicie)(?:\s+(?:o\s+)?(?:pc|computador))?(?:\s+agora)?$/))) return { tipo: 'reiniciar', seg: 30 };
  if (/^(?:descansar|descansa|descanse|suspender|suspende|suspenda)(?:\s+(?:o\s+)?(?:pc|computador))?$/.test(t) || /^(?:colocar|coloca|poe|por)\s+(?:o\s+)?(?:pc|computador)\s+(?:pra|para)\s+(?:dormir|descansar)$/.test(t)) return { tipo: 'descansar' };
  if (/^(?:hibernar|hiberna|hiberne)(?:\s+(?:o\s+)?(?:pc|computador))?$/.test(t)) return { tipo: 'hibernar' };
  // pastas
  if ((m = t.match(/^(?:abrir\s+|abre\s+|abra\s+)?(?:a\s+)?pasta\s+(?:de\s+|do\s+|da\s+|dos\s+|das\s+)?(.+)$/))) {
    const nome = keyOf(m[1]);
    for (const k of Object.keys(pastasCfg || {})) if (keyOf(k) === nome) return { tipo: 'pasta', caminho: pastasCfg[k], nome: k };
    if (FOLDERS[nome]) return { tipo: 'pasta', known: FOLDERS[nome], nome };
    return { tipo: 'recusa', msg: 'Não conheço a pasta “' + m[1] + '”. Cadastre em "pastas" no config.json.' };
  }
  // captura de tela
  if (/^(?:captura de tela|print|printscreen|screenshot|tirar print|tirar captura|recortar tela|recorte)$/.test(t)) return { tipo: 'print' };
  return null;
}

// ================= modos =================
function parseModo(text, modos) {
  const m = norm(text).match(/^(?:(?:ativar|ativa|ative|entrar no|entra no|iniciar|inicie|colocar no|coloca no)\s+)?modo\s+(.+)$/);
  if (!m) return null;
  const nome = keyOf(m[1]);
  for (const k of Object.keys(modos || {})) {
    if (keyOf(k) === nome && Array.isArray(modos[k])) return { nome: k, itens: modos[k].map(String) };
  }
  return { nome: m[1], itens: null };
}

// ================= lembretes sem IA =================
const hhmm = (h, mi) => (+h >= 0 && +h <= 23 && +(mi || 0) >= 0 && +(mi || 0) <= 59) ? String(+h).padStart(2, '0') + ':' + String(+(mi || 0)).padStart(2, '0') : null;
const AMOUNT = '(\\d+(?:[.,]\\d+)?)\\s*(h|hr|hrs|horas?|min|mins|minutos?)(?:\\s*(?:e\\s*)?(\\d+)\\s*(?:min|mins|minutos?)?)?';
const DAILY = '(?:por dia|todo dia|todos os dias|diariamente|ao dia|por dia util)';
const toMin = (n, u, extra) => Math.round(+String(n).replace(',', '.') * (/^h/.test(u) ? 60 : 1) + (extra ? +extra : 0));
function parseLembrete(text) {
  const t = norm(text);
  if (!t || t.length > 120) return null;
  let m;
  // meta diária: "ler 1h por dia", "estudar 2 horas por dia", "meta de 30 min de desenho por dia"
  if ((m = t.match(new RegExp('^(?:meta\\s+de\\s+)?' + AMOUNT + '\\s+(?:de|para|pra)\\s+(.+?)\\s+' + DAILY + '$')))) {
    const target = toMin(m[1], m[2], m[3]); if (target >= 1 && target <= 1439) return { kind: 'dur', name: cap(m[4]).slice(0, 60), target };
  }
  if ((m = t.match(new RegExp('^(?:(?:me\\s+)?(?:lembra|lembrar|lembre)\\s+(?:de\\s+)?)?(.+?)\\s+' + AMOUNT + '\\s+' + DAILY + '$')))) {
    const target = toMin(m[2], m[3], m[4]); const name = m[1].replace(/^(?:meta\s+de\s+)/, '');
    if (target >= 1 && target <= 1439 && name) return { kind: 'dur', name: cap(name).slice(0, 60), target };
  }
  // meta de tempo sem dizer "por dia": "me lembrar de ler 30 minutos de Bleach", "lembrar de estudar 1h", "ler 30 minutos de Bleach"
  const VERBOS = 'ler|estudar|treinar|praticar|desenhar|escrever|meditar|assistir|correr|caminhar|programar|revisar|cantar|pintar|jogar|codar|trabalhar';
  const ate = (v, objeto, a1, a2, a3) => { const target = toMin(a1, a2, a3); if (target < 1 || target > 1439) return null; return { kind: 'dur', name: cap((v + (objeto ? ' ' + objeto : '')).trim()).slice(0, 60), target }; };
  if ((m = t.match(new RegExp('^(?:meta\\s+de\\s+)?(?:me\\s+)?(?:lembra|lembrar|lembre)\\s+(?:de\\s+|para\\s+|pra\\s+)?([a-z]{3,20})\\s+' + AMOUNT + '(?:\\s+(?:de|do|da|dos|das|no|na|em)\\s+(.+?))?(?:\\s+' + DAILY + ')?$')))) { const r = ate(m[1], m[5], m[2], m[3], m[4]); if (r) return r; }
  if ((m = t.match(new RegExp('^(?:meta\\s+de\\s+)?(' + VERBOS + ')\\s+' + AMOUNT + '(?:\\s+(?:de|do|da|dos|das|no|na|em)\\s+(.+?))?(?:\\s+' + DAILY + ')?$')))) { const r = ate(m[1], m[5], m[2], m[3], m[4]); if (r) return r; }
  // aviso repetido: "me lembra de beber água a cada 1 hora das 9 às 18"
  if ((m = t.match(/^(?:me\s+)?(?:lembra|lembrar|lembre|avisa|avisar|avise)\s+(?:de\s+|para\s+|pra\s+)?(.+?)\s+a cada\s+(\d+(?:[.,]\d+)?)\s*(min|mins|minutos?|h|horas?)(?:\s+(?:das?|entre)\s+(\d{1,2})(?:[:h](\d{2}))?\s*h?\s+(?:as|a|ate|e)\s+(\d{1,2})(?:[:h](\d{2}))?\s*h?)?$/))) {
    const every = toMin(m[2], m[3]); const s = hhmm(m[4] != null ? m[4] : 9, m[5]), e = hhmm(m[6] != null ? m[6] : 21, m[7]);
    if (every >= 1 && every <= 720 && s && e && m[1]) return { kind: 'sch', name: cap(m[1]).slice(0, 60), start: s, end: e, every };
  }
  return null;
}


// ================= sons de fundo (pasta "sons") =================
function parseSom(text) {
  const t = norm(text); let m;
  if (!t || t.length > 80) return null;
  if (/^(?:sons|som|musicas|ambientes|lista de sons)$/.test(t)) return { tipo: 'lista' };
  if (/^(?:abrir\s+)?(?:o\s+)?(?:mixer|mixador|misturador)(?:\s+de\s+(?:sons?|musicas?|audio))?$/.test(t) || /^(?:controle|controlar|painel|ajustar|ajuste)\s+(?:de\s+|dos\s+|do\s+)?(?:volume|sons?|musicas?)(?:\s+(?:dos\s+)?sons?)?$/.test(t)) return { tipo: 'mixer' };
  const UN = (n, u) => Math.min(600, Math.max(1, +n * (/^h/.test(u || '') ? 60 : 1)));
  if (/^(?:presets?|mixes|combos)(?:\s+de\s+sons?)?$/.test(t)) return { tipo: 'preset-lista' };
  if ((m = t.match(/^(?:salvar|guardar|gravar|criar)\s+(?:o\s+|um\s+)?(?:preset|mix|combo|combinacao)\s+(?:como\s+|de\s+|chamado\s+)?(.+)$/))) return { tipo: 'preset-salvar', q: m[1] };
  if ((m = t.match(/^(?:apagar|excluir|remover|deletar)\s+(?:o\s+)?(?:preset|mix|combo)\s+(.+)$/))) return { tipo: 'preset-apagar', q: m[1] };
  if ((m = t.match(/^(?:preset|mix|combo|combinacao)\s+(.+)$/))) return { tipo: 'preset', q: m[1] };
  if (/^(?:cancelar|cancela|cancele)\s+(?:o\s+)?(?:timer de\s+|temporizador de\s+)?sono$/.test(t)) return { tipo: 'sono-cancelar' };
  if ((m = t.match(/^(?:parar|para|pare|desligar|desliga|desligue|apagar)\s+(?:o\s+|a\s+)?(?:todos os sons|tudo|som|sons|musica|ambiente|audio)\s+(?:em|daqui a|daqui)\s+(\d{1,3})\s*(min|minutos?|h|horas?)?$/))
    || (m = t.match(/^(?:dormir|sono|timer de sono|temporizador de sono)\s+(?:em\s+)?(\d{1,3})\s*(min|minutos?|h|horas?)?$/))) return { tipo: 'sono', min: UN(m[1], m[2]) };
  if ((m = t.match(/^(?!(?:som|ambiente|tocar|toca|toque|colocar|coloca|ouvir|poe|volume|parar|para|pare|desligar|desliga|desligue|tirar|tira|so|somente|apenas|trocar|troca|foco|pomodoro|sono|dormir|preset|mix|combo|abrir|iniciar|pesquisar)\b)([a-z0-9 ]{2,30}?)\s+(?:para\s+|pra\s+|em\s+)?(\d{1,3})\s*%$/)) || (m = t.match(/^(?!(?:som|ambiente|tocar|toca|toque|colocar|coloca|ouvir|poe|volume|parar|para|pare|desligar|desliga|desligue|tirar|tira|so|somente|apenas|trocar|troca|foco|pomodoro|sono|dormir|preset|mix|combo|abrir|iniciar|pesquisar)\b)([a-z][a-z ]{1,28}?)\s+(\d{1,3})$/))) return { tipo: 'vol', q: m[1], n: Math.min(100, +m[2]) };
  if (/^(?:parar|para|pare|desligar|desliga|desligue|tirar|tira)\s+(?:o\s+|a\s+)?(?:todos os sons|tudo|som|sons|musica|ambiente|audio)$/.test(t) || /^(?:silencio|chega de som)$/.test(t)) return { tipo: 'parar' };
  if ((m = t.match(/^volume\s+(?:do|da|de)\s+(?:som|musica|ambiente)\s+(?:para\s+|pra\s+|em\s+)?(\d{1,3})\s*%?$/))) return { tipo: 'vol', n: Math.min(100, +m[1]) };
  if ((m = t.match(/^volume\s+(?:do|da|de)\s+(.+?)\s+(?:para\s+|pra\s+|em\s+)?(\d{1,3})\s*%?$/)) && !/^(?:som|musica|ambiente)$/.test(m[1])) return { tipo: 'vol', n: Math.min(100, +m[2]), q: m[1] };
  if ((m = t.match(/^(?:parar|para|pare|desligar|desliga|desligue|tirar|tira)\s+(?:o\s+|a\s+)?(?:som\s+(?:de\s+|da\s+|do\s+)?)?(.+)$/))) return { tipo: 'parar', q: m[1] };
  if ((m = t.match(/^(?:so|somente|apenas|trocar para|troca para|trocar pra|troca pra)\s+(?:o\s+|a\s+)?(?:som\s+(?:de\s+|da\s+|do\s+)?)?(.+)$/))) return { tipo: 'tocar', q: m[1], explicito: false, solo: true };
  if ((m = t.match(/^(?:som|ambiente)\s+(?:de\s+|da\s+|do\s+)?(.+)$/)) && !/^\d+\s*%?$/.test(m[1])) return { tipo: 'tocar', q: m[1], explicito: true };
  if ((m = t.match(/^(?:tocar|toca|toque|colocar|coloca|ouvir|poe)\s+(?:o\s+|a\s+|um\s+|uma\s+)?(?:som\s+(?:de\s+|da\s+|do\s+)?)?(.+?)(?:\s+(?:junto|tambem|ao mesmo tempo))?$/))) return { tipo: 'tocar', q: m[1], explicito: false };
  return null;
}
function matchSom(q, nomes) {
  const k = keyOf(q); if (!k) return null;
  let best = null, bs = 0;
  for (const n of nomes || []) {
    const nk = keyOf(n); let s = 0;
    if (nk === k) s = 4; else if (nk.startsWith(k)) s = 3; else if (nk.includes(k)) s = 2;
    else if (k.split(' ').every((w) => nk.includes(w))) s = 1;
    if (s > bs) { bs = s; best = n; }
  }
  return best;
}


// ================= foco (pomodoro) e resumo do dia =================
function parsePomodoro(text) {
  const t = norm(text); let m;
  if (!t || t.length > 60) return null;
  if (/^(?:parar|cancelar|encerrar|pare|cancela)\s+(?:o\s+)?(?:foco|pomodoro)$/.test(t)) return { tipo: 'parar' };
  if (/^(?:status|tempo|quanto falta)(?:\s+(?:do|de))?\s*(?:foco|pomodoro)$/.test(t) || /^(?:foco|pomodoro)\s+status$/.test(t)) return { tipo: 'status' };
  if (/^(?:(?:ligar|ativar|iniciar|comecar|ligue|ative|inicie|entrar no|entrar em)\s+)?(?:o\s+)?modo pomodoro(?:\s+(?:ligar|ativar|ligado|on))?$/.test(t)) return { tipo: 'iniciar', modo: true };   // "modo pomodoro": 25 min + pausa de 5, 3ª pausa de 15, e recomeça
  if (/^(?:(?:desligar|desativar|sair do|sair de|parar|pare|encerrar|cancelar)\s+)(?:o\s+)?modo pomodoro$/.test(t) || /^modo pomodoro\s+(?:desligar|desligado|off|parar)$/.test(t)) return { tipo: 'parar' };
  if (/^(?:pular|pule|pula)\s+(?:a\s+)?(?:pausa|rodada|fase)$/.test(t)) return { tipo: 'pular' };
  m = t.match(/^(?:foco|pomodoro)(?:\s+(\d{1,3}))?(?:\s*min(?:utos)?)?(?:\s+(?:pausa|descanso)?\s*(\d{1,3}))?(?:\s*min(?:utos)?)?(?:\s+(\d{1,2})\s*(?:ciclos?|x|vezes))?$/);
  if (!m) return null;
  if (!m[1] && !/^pomodoro/.test(t)) return null;   // "foco" sozinho pode ser o nome de um modo
  const cl = (v, d, a, b) => { const n = v ? +v : d; return Math.min(b, Math.max(a, n)); };
  return { tipo: 'iniciar', foco: cl(m[1], 25, 1, 180), pausa: cl(m[2], 5, 1, 60), ciclos: cl(m[3], 4, 1, 12) };
}
function parseResumo(text) {
  const t = norm(text);
  return /^(?:resumo|balanco)(?:\s+(?:do|de)\s+(?:dia|hoje))?$/.test(t) || /^como foi (?:meu|o) dia$/.test(t) ? { tipo: 'resumo' } : null;
}

function parseSpotify(text) {
  const t = norm(text); let m;
  if (!t || t.length > 90) return null;
  if (/^(?:(?:tocar|toca|toque|ouvir|colocar|coloca|poe|bota|botar) )?(?:(?:uma|1) )?(?:musica |faixa )?(?:aleatori[oa]s? )?(?:d?as |d?os |de |nas |nos )?(?:minhas|meus|minha) (?:musicas|curtidas|favoritas|salvas|biblioteca|faixas)(?: aleatori[oa]s?| no spotify)?$/.test(t) || /^(?:(?:tocar|toca|toque|ouvir) )?(?:uma )?(?:musica |faixa )?aleatori[oa] (?:d?as |d?os |das )?(?:curtidas|favoritas|salvas)(?: no spotify)?$/.test(t)) return { tipo: 'play', kind: 'liked', q: 'curtidas', shuffle: true };
  { const ALE = /\b(aleatori[oa]s?|shuffle|embaralhad[oa]s?)\b/;
    if ((m = t.match(/^(?:(?:tocar|toca|toque|ouvir|colocar|coloca|poe|bota|botar) )?(?:(?:uma|1) )?(?:musica|faixa)?\s*(?:aleatori[oa]|shuffle)s? (?:de |da |do |dos |das )?(.+?)(?: (?:no|pelo|na|do|em) spotify)?$/)) && !/^(?:de|da|do)$/.test(m[1])) return { tipo: 'play', q: m[1], kind: 'artist', shuffle: true };
    if (ALE.test(t) && /^(?:tocar|toca|toque|ouvir|colocar|coloca|poe|bota|botar|spotify) /.test(t)) { const t2 = t.replace(ALE, ' ').replace(/\s+/g, ' ').trim(), r2 = parseSpotify(t2); if (r2 && r2.tipo === 'play') { if (r2.kind === 'track' && !/ (?:no|pelo|na|do|em) spotify$/.test(t2) && !/(?:musica|faixa) /.test(t2)) r2.kind = 'artist'; return Object.assign(r2, { shuffle: true }); } } }
  { const kd = (w) => /^(album|disco)$/.test(w) ? 'album' : w === 'playlist' ? 'playlist' : /^(artista|banda|cantor|cantora)$/.test(w) ? 'artist' : 'track';
    if ((m = t.match(/^(?:tocar|toca|toque|ouvir|colocar|coloca|poe|bota|botar) (?:(?:o|a|um|uma) )?(?:(musica|faixa|album|disco|playlist|artista|banda|cantor|cantora) )?(?:de |da |do )?(.+?) (?:no|pelo|na|do|em) spotify$/))) return { tipo: 'play', q: m[2], kind: kd(m[1] || '') };
    if ((m = t.match(/^spotify (?:tocar|toca|toque|ouvir|colocar|coloca|poe) (?:(?:o|a|um|uma) )?(?:(musica|faixa|album|disco|playlist|artista|banda|cantor|cantora) )?(?:de |da |do )?(.+)$/))) return { tipo: 'play', q: m[2], kind: kd(m[1] || '') };
    if ((m = t.match(/^(?:tocar|toca|toque|ouvir|colocar|coloca|poe|bota|botar) (?:(?:o|a|um|uma) )?(musica|faixa|album|disco|playlist|artista|banda|cantor|cantora) (?:de |da |do )?(.+)$/))) return { tipo: 'play', q: m[2], kind: kd(m[1]) }; }
  if (t.length > 40) return null;
  if (/^(?:minimizar|encolher|reduzir|esconder os controles d[oa]|so o nome d[ae]) (?:o |a )?(?:spotify|player|widget|gadget)(?: do spotify)?$|^(?:spotify|player) (?:minimizado|mini|compacto)$/.test(t)) return { tipo: 'mini', on: true };
  if (/^(?:expandir|maximizar|aumentar|restaurar|ampliar) (?:o |a )?(?:spotify|player|widget|gadget)(?: do spotify)?$|^(?:spotify|player) (?:expandido|completo|grande)$/.test(t)) return { tipo: 'mini', on: false };
  if (/^(?:spotify|player|mini player|tocando agora|musica atual|que musica e essa)$/.test(t)) return { tipo: 'widget' };
  if (/^(?:proxima(?: musica)?|pular(?: musica)?|pula(?: musica)?|passar(?: musica)?)$/.test(t)) return { tipo: 'next' };
  if (/^(?:musica anterior|anterior|voltar musica|volta musica)$/.test(t)) return { tipo: 'prev' };
  if (/^(?:pausar|pausa|pause|continuar|continua|retomar)(?: a)? (?:musica|spotify)$/.test(t) || /^play pause$/.test(t)) return { tipo: 'toggle' };
  if ((m = t.match(/^(?:(ligar|ativar|desligar|desativar) )?(?:a )?(?:cor|barra) (?:da|pela|com a) (?:musica|capa)(?: (ligar|ativar|desligar|desativar|on|off))?$/))) { const w = m[1] || m[2] || ''; return { tipo: 'capatema', on: !/^(desligar|desativar|off)$/.test(w) }; }
  if (/^(?:curtir|curte)(?: a| essa)?(?: musica)?$/.test(t) || /^(?:salvar|salva)(?: a| essa)? musica$/.test(t)) return { tipo: 'like' };
  return null;
}

// "fechar discord", "forçar fechar rocket league", "confirmar ao fechar sempre|auto|nunca"
function parseFechar(text) {
  const t = norm(text).replace(/^(?:pode|poderia|consegue|da pra|voce pode|quero que voce|quero que|por favor|pf)\s+/, '').replace(/^(?:pode|poderia)\s+/, ''); let m;
  if (!t || t.length > 60) return null;
  if ((m = t.match(/^(?:confirmar|confirmacao|confirma)(?: ao| antes de| para)? fechar(?: programas?)? (sempre|auto|automatico|automatica|nunca|nao)$/))) return { tipo: 'modo', modo: /^auto/.test(m[1]) ? 'auto' : /^(nunca|nao)$/.test(m[1]) ? 'nunca' : 'sempre' };
  if (/^(?:modo de fechar|confirmacao (?:ao )?fechar|como fecha)$/.test(t)) return { tipo: 'modo', modo: null };
  m = t.match(/^(forcar |forcado )?(?:fechar|fecha|feche|encerrar|encerra|encerre|matar|mata)(?: (?:o|a|os|as|esse|essa|o programa|o jogo do|o app))?\s*(forcar )?(.+)$/)
    || t.match(/^(forcar|forcado) (?:fechar|fecha|encerrar|matar) (?:o |a )?()(.+)$/);
  if (!m) return null;
  const q = String(m[3] || '').replace(/\s+(?:agora|por favor|pf|pfv)$/, '').trim(), forcar = !!(m[1] || m[2] || /^forcar\b/.test(t));
  if (!q || /^(?:foco|pomodoro|modo foco|som|sons|o som|timer|cronometro|tudo|todos|windows|o windows|pc|computador|o pc|o computador|janela|a janela|aba|a aba|nota|notas|o du-?du|du-?du|barra|a barra|leitor|o leitor|player|o player|mixer|o mixer|config|configuracoes)$/.test(q)) return null;
  return { tipo: 'fechar', q: q.replace(/^(?:o |a |os |as )/, ''), forcar };
}

// modo companheiro: "companheiro", "desligar companheiro", "companheiro esquerdo", "companheiro grande"
function parseCompanheiro(text) {
  const t = norm(text); let m;
  if (!t || t.length > 50) return null;
  if (/^(?:desligar|desativar|parar|sair do|esconder|tirar|fechar|desabilitar|encerrar)(?: os| o)?(?: modo)? (?:companheiros?|mascotes?|companions?)$|^(?:companheiro|mascote|companion)s? (?:desligar|desligado|off|desativar)$/.test(t)) return { tipo: 'off' };
  if ((m = t.match(/^(?:companheiro|mascote|companion)(?: (?:para|pro|no|do))?(?: lado)?(?: o)? (esquerdo|direito|esquerda|direita)$/))) return { tipo: 'side', lado: /^esq/.test(m[1]) ? 'left' : 'right' };
  if ((m = t.match(/^(?:companheiro|mascote|companion) (pequeno|pequena|medio|media|grande)$/))) return { tipo: 'size', tam: /^peq/.test(m[1]) ? 'p' : /^g/.test(m[1]) ? 'g' : 'm' };
  if (/^(?:(?:ligar|ativar|abrir|iniciar|entrar no|colocar|por|virar)(?: o)? )?(?:modo )?(?:companheiro|mascote|companion)(?: (?:ligar|ligado|on|ativar))?$/.test(t)) return { tipo: 'on' };
  return null;
}

// diário: "abrir diário", "diário <texto>", "diário hoje|ontem", "diário buscar X", "diário automático ligar|desligar", "resumo do dia no diário"
function parseDiario(text) {
  const raw = String(text || '').trim(); if (!raw || raw.length > 700) return null;
  const t = norm(raw); let m;
  if (/^(?:aparencia|visual|estilo) do diario$|^diario (?:aparencia|visual|estilo)$/.test(t)) return { tipo: 'look', ver: true };
  if ((m = t.match(/^(?:meu )?diario (?:papel )?(pautado|liso|quadriculado|pontilhado)$|^papel do diario (?:e |para |pra )?(pautado|liso|quadriculado|pontilhado)$|^diario papel (pautado|liso|quadriculado|pontilhado)$/))) return { tipo: 'look', papel: m[1] || m[2] || m[3] };
  if ((m = t.match(/^(?:letra|fonte) do diario (?:e |para |pra )?(serifada|manuscrita|maquina)$|^diario (?:letra|fonte) (serifada|manuscrita|maquina)$/))) return { tipo: 'look', letra: m[1] || m[2] };
  if (/^diario (?:segue|seguir|usar|com|no) (?:o |a )?(?:estilo (?:da )?)?barra$|^diario (?:no )?estilo (?:da )?barra$/.test(t)) return { tipo: 'look', segue: true };
  if (/^diario (?:classico|proprio|de caderno|estilo proprio)$|^diario (?:nao|sem) (?:segue|seguir) (?:a )?barra$/.test(t)) return { tipo: 'look', segue: false };
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  if (/^(?:(?:abrir|abre|abra|ir (?:para|pro)|mostrar|mostra) )?(?:o |meu |o meu )?diario$/.test(t)) return { tipo: 'abrir' };
  if (/^(?:diario (?:novo|nova entrada)|nova entrada(?: no diario)?|(?:escrever|escreve|quero escrever) no (?:meu )?diario)$/.test(t)) return { tipo: 'novo' };
  if ((m = t.match(/^(?:diario|registro) (?:automatico|auto)(?: (ligar|ligado|ativar|ativado|on|desligar|desligado|desativar|desativado|off))?$/)) || (m = t.match(/^(ligar|ativar|desligar|desativar) (?:o )?(?:diario|registro) automatico$/)))
    return { tipo: 'auto', on: m[1] ? /^(?:lig|ativ|on)/.test(m[1]) && !/^des/.test(m[1]) : null };
  if (/^(?:diario (?:de )?hoje|o que (?:eu )?escrevi hoje)$/.test(t)) return { tipo: 'hoje', data: ymd(new Date()) };
  if (/^diario (?:de )?ontem$/.test(t)) return { tipo: 'hoje', data: ymd(new Date(Date.now() - 864e5)) };
  if ((m = raw.match(/^di[aá]rio\s+(?:buscar|busca|procurar|procura|achar)\s+(.{1,60})$/i)) || (m = raw.match(/^(?:buscar|procurar|busca|procura)\s+(.{1,60}?)\s+no\s+(?:meu\s+)?di[aá]rio$/i))) return { tipo: 'buscar', q: m[1].trim() };
  if (/^(?:diario sequencia|sequencia do diario|diario streak)$/.test(t)) return { tipo: 'seq' };
  if (/^(?:resumo do dia no diario|diario resumo(?: do dia)?|resumir meu dia|escrever (?:o )?resumo do dia(?: no diario)?)$/.test(t)) return { tipo: 'resumo' };
  m = raw.match(/^(?:querido\s+di[aá]rio|di[aá]rio|(?:anotar|anota|escrever|escreve|registrar|registra)\s+no\s+(?:meu\s+)?di[aá]rio)\s*[,:\-–]?\s+(.+)$/i);
  if (m) { const x = m[1].trim(); if (x) return { tipo: 'add', texto: x.replace(/^que\s+/i, '').slice(0, 600) }; }
  return null;
}


// guarda de foco: tarefas, horário de folga e lista de programas vigiados
const DIA_IDX = { domingo: 0, dom: 0, segunda: 1, seg: 1, terca: 2, ter: 2, quarta: 3, qua: 3, quinta: 4, qui: 4, sexta: 5, sex: 5, sabado: 6, sab: 6 };
function parseDiasFolga(s) {
  const t = ' ' + s + ' ';
  if (/ (?:fim de semana|fds|finais de semana) /.test(t)) return [6, 0];
  if (/ (?:todo dia|todos os dias|todo|todos) /.test(t) && !/ (?:segunda|terca|quarta|quinta|sexta|sabado|domingo) /.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  if (/ (?:dias uteis|dia util|semana) /.test(t)) return [1, 2, 3, 4, 5];
  let m = s.match(/\b(domingo|dom|segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab)\s+(?:a|ate|à|ate a)\s+(domingo|dom|segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab)\b/);
  if (m) { const a = DIA_IDX[m[1]], b = DIA_IDX[m[2]], r = []; for (let d = a, n = 0; n < 7; n++, d = (d + 1) % 7) { r.push(d); if (d === b) break; } return r; }
  const r = []; (s.match(/\b(domingo|dom|segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab)\b/g) || []).forEach((x) => { if (!r.includes(DIA_IDX[x])) r.push(DIA_IDX[x]); });
  return r;
}
function horaMin(h, mi) { return Math.min(24, +h) * 60 + (+mi || 0); }
function parseGuarda(text) {
  const raw = String(text || '').trim(); if (!raw || raw.length > 200) return null;
  const t = norm(raw); let m;
  // tarefas
  if (/^(?:minhas tarefas|tarefas|lista de tarefas|ver tarefas|mostrar tarefas|o que falta(?: fazer)?|quais (?:sao )?(?:as )?minhas tarefas)$/.test(t)) return { tipo: 'tList' };
  if (/^(?:limpar|apagar|zerar) (?:todas as |as )?tarefas (?:feitas|concluidas|prontas)$/.test(t)) return { tipo: 'tLimpa', so: 'feitas' };
  if (/^(?:limpar|apagar|zerar) (?:todas as |as )?tarefas$/.test(t)) return { tipo: 'tLimpa' };
  if (/^(?:(?:abrir|abre|ver|gerenciar|editar) )?(?:a )?(?:janela (?:de |das )?tarefas|tarefas janela|(?:abrir|abre|gerenciar|editar) (?:as |minhas )?tarefas|painel de tarefas)$/.test(t)) return { tipo: 'tAbrir' };
  if ((m = t.match(/^(?:mandar|manda|enviar|envia|jogar|joga|passar|passa|levar|leva|colocar|coloca|por|bota|botar|criar lembrete d[ea]|virar lembrete)\s+(?:a |essa )?tarefa\s+(.{1,60}?)\s+(?:pro|para o|no|pros|para os|nos|em)\s+lembretes?(?:\s+(.*))?$/)) || (m = t.match(/^(?:tarefa\s+(.{1,60}?)\s+(?:vira|virar)\s+lembrete)(?:\s+(.*))?$/))) {
    const rest = (m[2] || '').trim(); let h;
    if ((h = rest.match(/(?:das?|de)\s*(\d{1,2})(?:h|:)?(\d{2})?\s*(?:as|a|ate|ate as)\s*(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h)?\s*(?:,)?\s*(?:a cada|cada|de)\s*(\d{1,3})\s*(min|minutos|m|h|hora|horas)\b/)) && +h[1] <= 23 && +h[3] <= 23) {
      const p2 = (n) => String(n).padStart(2, '0'), every = /^h/.test(h[6]) ? +h[5] * 60 : +h[5];
      if (every >= 1 && every <= 720) return { tipo: 'tLemb', ref: m[1].trim(), kind: 'sch', start: p2(h[1]) + ':' + p2(h[2] || 0), end: p2(h[3]) + ':' + p2(h[4] || 0), every };
    }
    if ((h = rest.match(/(?:meta (?:de )?|com |por )?(\d{1,4}(?:[.,]\d)?)\s*(min|minutos|m|h|hora|horas)\b/))) { const n = +h[1].replace(',', '.'), min = Math.round(/^h/.test(h[2]) ? n * 60 : n); if (min >= 1 && min <= 1439) return { tipo: 'tLemb', ref: m[1].trim(), kind: 'dur', target: min }; }
    if (!rest || /^(?:simples|so|apenas|normal)$/.test(rest)) return { tipo: 'tLemb', ref: m[1].trim(), kind: 'dur', target: 30 };
  }
  if (/^(?:minhas listas|listas(?: de tarefas)?|ver listas|quais (?:sao )?(?:as )?(?:minhas )?listas)$/.test(t)) return { tipo: 'lList' };
  if ((m = t.match(/^(?:criar|nova|adicionar|add) lista (?:de tarefas )?(.{2,30}?)(?: (opcional|obrigatoria|sem obrigacao|que segura|livre))?$/))) return { tipo: 'lNova', nome: m[1].trim(), obrig: !/^(?:opcional|sem obrigacao|livre)$/.test(m[2] || '') };
  if ((m = t.match(/^(?:tornar |deixar |marcar )?(?:a )?lista (.{2,30}?) (?:como |ser |e )?(opcional|obrigatoria|livre)$/)) || (m = t.match(/^(?:tornar|deixar|marcar) (?:a )?lista (.{2,30}?) (?:como )?(opcional|obrigatoria|livre)$/))) return { tipo: 'lModo', nome: m[1].trim(), obrig: m[2] === 'obrigatoria' };
  if ((m = t.match(/^(?:apagar|excluir|remover|deletar) (?:a )?lista (.{2,30})$/))) return { tipo: 'lDel', nome: m[1].trim() };
  if ((m = t.match(/^(?:(?:nova |adicionar |add |criar |anotar )tarefa|tarefa)(?: (diaria|todo dia|recorrente))?\s*[:\-]?\s+(.{2,})$/)) && !/^(?:feita|feito|\d+ feit)/.test(m[2])) {
    const orig = raw.replace(/^(?:nova\s+|adicionar\s+|add\s+|criar\s+|anotar\s+)?tarefa\s*(?:di[aá]ria|todo\s+dia|recorrente)?\s*[:\-]?\s+/i, '').trim();
    let texto = orig || m[2], lista = null, talvez = false, q;
    if ((q = texto.match(/^@(\S{1,25})\s+(.+)$/))) { lista = q[1]; texto = q[2]; }
    else if ((q = texto.match(/^(.+?)\s+(?:na|em|para a|pra|no)\s+lista\s+(?:de\s+)?(.{1,25})$/i))) { texto = q[1]; lista = q[2]; }
    else if ((q = texto.match(/^(.+?)\s*\(([^()]{1,25})\)$/))) { texto = q[1]; lista = q[2]; talvez = true; }
    else if ((q = texto.match(/^([^\s:]{2,25})\s*:\s*(.{2,})$/))) { lista = q[1]; texto = q[2]; talvez = true; }
    return { tipo: 'tAdd', texto: texto.trim(), rep: !!m[1], lista: lista ? lista.trim() : null, talvez };
  }
  if ((m = t.match(/^(?:feito|feita|pronto|concluido|concluida|concluir|terminei|completei|fiz)(?: a| o)?(?: tarefa)?\s+(.{1,60})$/)) || (m = t.match(/^(?:concluir|completar|finalizar|marcar) (?:a )?tarefa\s+(.{1,60})$/)) || (m = t.match(/^tarefa\s+(.{1,60}?)\s+(?:feita|feito|concluida|pronta)$/))) return { tipo: 'tFeito', ref: m[1].replace(/^(?:a |o )?(?:tarefa )?(?:de )?/, '').trim() };
  if ((m = t.match(/^(?:desfazer|desmarcar|reabrir) (?:a )?tarefa\s+(.{1,60})$/))) return { tipo: 'tDesfaz', ref: m[1].trim() };
  if ((m = t.match(/^(?:apagar|excluir|remover|deletar|tirar) (?:a )?tarefa\s+(.{1,60})$/))) return { tipo: 'tDel', ref: m[1].trim() };
  // modo automático ao começar o trabalho: "ao começar o trabalho ativar modo desenho", "modo do trabalho desenho", "sem modo no trabalho"
  if ((m = t.match(/^(?:ao (?:comecar|iniciar|entrar no|dar a hora d[eo]) (?:o |a )?(?:trabalh\w+|expediente)|na hora (?:de|do) trabalh\w+|quando (?:comecar|der a hora d[eo]) (?:o )?trabalh\w+) (?:ativar |ative |ativa |entrar no |colocar no )?modo ([a-z0-9 _-]{1,30})$/)) || (m = t.match(/^modo (?:do|de) (?:trabalho|expediente) ([a-z0-9 _-]{1,30})$/))) return { tipo: 'mTrab', nome: m[1].trim() };
  if (/^(?:sem modo (?:no|ao) (?:trabalho|comecar o trabalho)|tirar modo (?:do )?trabalho|remover modo (?:do )?trabalho)$/.test(t)) return { tipo: 'mTrab', nome: null };
  if (/^modo (?:do|de) (?:trabalho|expediente)$/.test(t)) return { tipo: 'mTrab', ver: true };
  // avisos dos horários: "avisos de horário", "desligar avisos de horário", "avisar 10 min antes"
  if ((m = t.match(/^(?:(ligar|ativar|desligar|desativar) )?(?:os )?avisos? (?:de |dos )?horarios?(?: (ligar|ligado|ativar|on|desligar|desligado|desativar|off))?$/)) || (m = t.match(/^(?:(ligar|ativar|desligar|desativar) )?(?:o )?avisar (?:os )?horarios?(?: (ligar|ligado|ativar|on|desligar|desligado|desativar|off))?$/))) { const v = m[1] || m[2]; return v ? { tipo: 'aOn', on: !/^(?:des|off)/.test(v) } : { tipo: 'aStatus' }; }
  if ((m = t.match(/^avisar (?:com )?(\d{1,2})\s*(?:min|minutos|m)\s*(?:de antecedencia|antes)(?: (?:dos|de cada) horarios?)?$/)) && +m[1] >= 1 && +m[1] <= 60) return { tipo: 'aLead', min: +m[1] };
  // pausas: "pausa 12h às 13h", "pausa almoço 12h às 13h", "intervalo seg a sex 15h às 15h30", "sem pausas", "pausas"
  if (/^(?:pausas|minhas pausas|ver pausas)$/.test(t)) return { tipo: 'pList' };
  if (/^(?:sem pausas?|limpar pausas|apagar pausas|remover pausas|tirar pausas)$/.test(t)) return { tipo: 'pLimpa', dias: [] };
  if ((m = t.match(/^(?:(?:adicionar|nova|criar|colocar|por) )?(pausa|intervalo|almoco|janta|jantar|lanche|cafe|descanso)\s+(.{3,70})$/))) {
    const resto = m[2], h = resto.match(/(?:das?|de)?\s*(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h|horas)?\s*(?:as|a|ate as|ate|-)\s*(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h|horas)?(?=\s|$)/);
    if (h && +h[1] <= 23 && +h[3] <= 24) {
      const a = horaMin(h[1], h[2]), b = horaMin(h[3], h[4]); let nome = '';
      const NM = { almoco: 'Almoço', janta: 'Janta', jantar: 'Jantar', lanche: 'Lanche', cafe: 'Café', descanso: 'Descanso' };
      if (NM[m[1]]) nome = NM[m[1]];
      else { const w = (resto.slice(0, h.index) + ' ' + resto.slice(h.index + h[0].length)).replace(/\b(?:seg|ter|qua|qui|sex|sab|dom|segunda|terca|quarta|quinta|sexta|sabado|domingo|a|ate|todo|todos|dia|dias|fim|de|semana|fds|uteis|util|da|das|do|dos|as|na|no)\b/g, ' ').replace(/\s+/g, ' ').trim(); nome = w ? w.replace(/\balmoco\b/g, 'almoço').replace(/\bcafe\b/g, 'café').replace(/\bjanta\b/g, 'janta').replace(/^./, (c) => c.toUpperCase()) : ''; }
      return { tipo: 'pAdd', dias: parseDiasFolga(resto.slice(0, h.index) + ' ' + resto.slice(h.index + h[0].length)), a, b, nome };
    }
  }
  if ((m = t.match(/^(?:trabalho|expediente)\s+(.{0,40}?)\s*(?:termina|acaba|encerra)\s+(?:as |a partir das? )?(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h|horas)?$/)) && +m[2] <= 23) return { tipo: 'wFim', dias: parseDiasFolga(m[1]), min: horaMin(m[2], m[3]) };
  // fim do trabalho (= começo da folga): "trabalho termina às 18h", "fim do trabalho seg a sex 17h30", "paro de trabalhar às 18h", "saio do trabalho às 18h"
  if ((m = t.match(/^(?:(?:fim|final|termino|saida) (?:do )?(?:trabalho|expediente)|(?:trabalho|expediente) (?:termina|acaba|encerra|fim)|(?:paro|termino|saio|largo|encerro|acabo)(?: de| do| o)?(?: trabalhar| trabalho| expediente)?)\s+(.{1,60})$/))) {
    const resto = m[1], h = resto.match(/(?:^|\s|as |a partir das? )(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h|horas)?$/);
    if (h && +h[1] <= 23 && (h[2] == null || +h[2] <= 59)) return { tipo: 'wFim', dias: parseDiasFolga(resto.slice(0, h.index)), min: horaMin(h[1], h[2]) };
  }
  // começo do trabalho: "trabalho 9h", "começo a trabalhar às 9h", "trabalho seg a sex 8h30", "sem horário de trabalho"
  if (/^(?:sem|remover|tirar|limpar|apagar) (?:o )?(?:horario de trabalho|expediente|inicio do trabalho)$/.test(t)) return { tipo: 'wSet', dias: [], min: null };
  if ((m = t.match(/^(?:comeco (?:a )?trabalhar|inicio (?:do )?(?:trabalho|expediente)|horario de trabalho|trabalho|expediente)\s+(.{1,60})$/))) {
    const resto = m[1], h = resto.match(/(?:^|\s|as |a partir das? )(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h|horas)?$/);
    if (h && +h[1] <= 23 && (h[2] == null || +h[2] <= 59)) return { tipo: 'wSet', dias: parseDiasFolga(resto.slice(0, h.index)), min: horaMin(h[1], h[2]) };
  }
  // folga
  if (/^(?:(?:abrir|abre|editar|mudar|configurar|definir) )?(?:o |meu |minha |a )?(?:horario de folga|horarios de folga|folgas?)(?: janela)?$/.test(t) && /^(?:abrir|abre|editar|mudar|configurar|definir)/.test(t)) return { tipo: 'fAbrir' };
  if (/^(?:folga|horario de folga|meu horario de folga|minha folga|quando (?:e|eh|sao) (?:minha|minhas) folgas?)$/.test(t)) return { tipo: 'fStatus' };
  if (/^(?:folga|horario de folga) (?:padrao|resetar|reset|original)$/.test(t)) return { tipo: 'fReset' };
  if ((m = t.match(/^(?:folga|minha folga|horario de folga)\s+(.{3,90})$/)) || (m = t.match(/^(?:definir|mudar|configurar|colocar) (?:a |minha )?folga\s+(.{3,90})$/))) {
    const resto = m[1]; const dias = parseDiasFolga(resto);
    if (/\b(?:nenhuma|sem folga|nao tenho)\b/.test(resto)) return { tipo: 'fSet', dias, faixa: null };
    if (/\bo dia todo\b|\bdia inteiro\b|\btodo o dia\b/.test(resto)) return { tipo: 'fSet', dias, faixa: [0, 1440] };
    let h = resto.match(/(?:das?|de|a partir das?|apos as?|depois das?)?\s*(\d{1,2})(?:h|:)?(\d{2})?\s*(?:h|horas)?\s*(?:as|a|ate as?|ate|-)\s*(\d{1,2})(?:h|:)?(\d{2})?\b/);
    if (h && +h[1] <= 24 && +h[3] <= 24) return { tipo: 'fSet', dias, faixa: [horaMin(h[1], h[2]), horaMin(h[3], h[4])] };
    h = resto.match(/(?:a partir d[ae]s?|apos as?|depois das?|desde as?|das?)\s*(\d{1,2})(?:h|:)?(\d{2})?/);
    if (h && +h[1] <= 24) return { tipo: 'fSet', dias, faixa: [horaMin(h[1], h[2]), 1440] };
    h = resto.match(/\b(\d{1,2})(?:h|:(\d{2}))(?!\d)/);   // só um horário ("folga seg a sex 18h"): vale a partir dele
    if (h && +h[1] <= 24) return { tipo: 'fSet', dias, faixa: [horaMin(h[1], h[2]), 1440] };
    if (dias.length) return { tipo: 'fSet', dias, faixa: [0, 1440] };
    return null;
  }
  if ((m = t.match(/^sem folga (?:na |no |de |em )?(.{3,40})$/))) { const dias = parseDiasFolga(m[1]); if (dias.length) return { tipo: 'fSet', dias, faixa: null }; }
  // guarda
  if (/^(?:guarda|guardiao|vigia)(?: de foco)?(?: status| situacao)?$|^(?:posso|ja posso) (?:jogar|usar o discord|abrir (?:jogos?|o discord))$/.test(t)) return { tipo: 'gStatus' };
  if ((m = t.match(/^(ligar|ativar|desligar|desativar) (?:a )?(?:guarda|guardiao|vigia)(?: de foco)?$/)) || (m = t.match(/^(?:guarda|guardiao|vigia)(?: de foco)? (ligar|ligada|ativar|on|desligar|desligada|desativar|off)$/))) return { tipo: 'gOn', on: !/^(?:des|off)/.test(m[1]) };
  if ((m = t.match(/^(?:guarda|guardiao|vigia)(?: de foco)? modo (avisar|aviso|perguntar|pergunta|fechar)$/))) return { tipo: 'gModo', modo: /^av/.test(m[1]) ? 'avisar' : /^perg/.test(m[1]) ? 'perguntar' : 'fechar' };
  if ((m = t.match(/^(?:vigiar|vigie|bloquear|segurar) (.{2,30})$/))) return { tipo: 'gVigiar', nome: m[1].replace(/^(?:o |a )/, '') };
  if ((m = t.match(/^(?:parar de vigiar|nao vigiar|desvigiar|tirar da guarda|liberar) (?:o |a )?([a-z0-9 ]{2,30})$/)) && !/^\d+ ?(?:min|minutos|h|hora|horas)?$/.test(m[1]) && !/^(?:agora|por )/.test(m[1])) return { tipo: 'gVigiar', nome: m[1].trim(), sair: true };
  if (/^(?:o que (?:voce )?vigia|o que (?:voce )?esta vigiando|lista de vigiados|programas vigiados)$/.test(t)) return { tipo: 'gLista' };
  if ((m = t.match(/^(?:liberar|libera|soltar|me libera)(?: (?:a guarda|geral|tudo))?(?: por| pra| para)?(?: (\d{1,3}) ?(min|minutos|m|h|hora|horas))?(?: agora)?$/)) && (m[1] || /^(?:liberar|libera|soltar|me libera)(?: agora)?$/.test(t))) return { tipo: 'gLibera', min: m[1] ? (/^h/.test(m[2]) ? +m[1] * 60 : +m[1]) : 30 };
  if (/^(?:voltar a vigiar|reativar (?:a )?guarda|travar de novo|guarda voltar)$/.test(t)) return { tipo: 'gTrava' };
  return null;
}

// "modo foco 50 com chuva" / "sair do modo foco": pomodoro + Spotify baixinho + som ambiente
function parseFoco(text) {
  const t = norm(text); let m;
  if (!t || t.length > 60) return null;
  if (/^(?:sair do|parar|encerrar|desligar|fim do|acabar com o|cancelar)\s+modo foco$/.test(t) || /^modo foco\s+(?:off|desligar|parar|sair)$/.test(t)) return { tipo: 'off' };
  m = t.match(/^(?:ligar |ativar |entrar no )?modo foco(?:\s+(\d{1,3}))?(?:\s*min(?:utos)?)?(?:\s+(?:com|ouvindo|usando|som(?: de)?|de))?\s*(.*)$/);
  if (!m) return null;
  const min = m[1] ? Math.max(5, Math.min(180, +m[1])) : 25, som = (m[2] || '').replace(/^(?:com|de|o|a)\s+/, '').trim();
  return { tipo: 'on', min, som: som || '' };
}

// "modelo leve" / "modelo grande" / "modelo automático" / "qual modelo": escolhe a IA local (gemma3 12b x 4b)
function parseModeloIA(text) {
  const t = norm(text);
  if (!t || t.length > 40) return null;
  if (/^(?:ia (?:desligar|desligada|off)|desligar(?: a)? ia)$/.test(t)) return { tipo: 'off' };
  if (/^(?:ia (?:ligar|ligada|on)|ligar(?: a)? ia)$/.test(t)) return { tipo: 'on' };
  if (/^(?:descarregar|descarrega|descarregue|liberar|libera|libere|tirar|tira|soltar|solta)(?: a| o| da| do)? (?:ia|modelo|ollama|gemma|vram|memoria da placa)(?: local)?(?: da (?:memoria|vram|placa))?$/.test(t) || /^(?:descarregar|liberar|libera)(?: a)? (?:vram|memoria de video)$/.test(t)) return { tipo: 'descarregar' };
  if (/^(?:quanto(?: de)? |ver |mostrar |mostra |qual (?:o )?)?(?:uso (?:de |da )?)?vram(?: do jogo| agora| em uso| usada)?$/.test(t) || /^quanto (?:o |meu )?(?:jogo|programa|pc) (?:esta |ta )?(?:puxando|usando|gastando)(?: de)? vram$/.test(t) || /^uso (?:da )?(?:gpu|placa)(?: de video)?$/.test(t)) return { tipo: 'vram' };
  let m = t.match(/^(?:usar |trocar para |mudar para |ia )?modelo(?: da ia)?(?: local)? (grande|12b|gemma 12b|gemma3 12b|leve|pequeno|4b|gemma 4b|gemma3 4b|auto|automatico)$/);
  if (m) { const w = m[1]; return { tipo: 'set', modo: /grande|12b/.test(w) ? 'grande' : /auto/.test(w) ? 'auto' : 'leve' }; }
  if (/^(?:qual )?(?:modelo|ia)(?: da ia)?(?: local)?(?: atual| agora)?$/.test(t) || /^status (?:da )?ia$/.test(t)) return { tipo: 'status' };
  return null;
}

// "ativar beber água" / "pausar beber água": liga ou desliga um lembrete que já existe (a barra confere se há um lembrete com esse nome)
function parseLembLigar(text) {
  const t = norm(text); let m;
  if (!t || t.length > 70) return null;
  if ((m = t.match(/^(?:puxar|puxa|destacar|destaca|soltar|solta|abrir|abre|mostrar|mostra)\s+(?:o\s+)?(?:timer|cronometro)\s+(?:de\s+|do\s+|da\s+)?(.+)$/))) return { acao: 'timer', q: m[1] };
  const alvo = '(?:o\\s+|a\\s+)?(?:lembrete\\s+|meta\\s+|tarefa\\s+|timer\\s+(?:de\\s+)?)?(.+)';
  if ((m = t.match(new RegExp('^(?:ativar|ativa|ative|ligar|liga|ligue|iniciar|inicia|comecar|comeca|retomar|reativar)\\s+' + alvo + '$')))) return { acao: 'on', q: m[1] };
  if ((m = t.match(new RegExp('^(?:desativar|desativa|desative|desligar|desliga|desligue|pausar|pausa|pause|parar|para|pare|silenciar)\\s+' + alvo + '$')))) return { acao: 'off', q: m[1] };
  return null;
}

// "timer 10 minutos", "timer 25 estudo", "cronometro": timer independente das metas
function parseTimerSolto(text) {
  const t = norm(text); let m;
  if (!t || t.length > 50) return null;
  if (/^(?:cronometro|iniciar cronometro|abrir cronometro)$/.test(t)) return { min: 0, name: '' };
  m = t.match(/^(?:iniciar |abrir |criar |novo )?(?:timer|temporizador)(?:\s+(?:de|para|por)?\s*(\d{1,4})\s*(h|horas?|min|minutos?|m|s|seg|segundos?)?)?(?:\s+(?:de |para |pra )?([a-z][a-z0-9 ]{0,30}))?$/);
  if (!m) return null;
  if (!m[1]) return m[3] ? null : { min: 0, name: '' };   // "timer" sozinho = cronômetro
  const n = +m[1], u = m[2] || 'min';
  const min = /^h/.test(u) ? n * 60 : /^s/.test(u) ? n / 60 : n;
  if (!(min > 0 && min <= 1440)) return null;
  return { min, name: (m[3] || '').trim() };
}

// aviso pontual: "me avise sobre o trabalho 14h", "me lembra de ligar pro João às 15h30", "me avisa do almoço em 20 minutos"
// devolve { texto, ts } (ts = epoch ms) | { listar:true } | { cancelar:'texto'|'todos' }
function parseAvisoPontual(text, now) {
  const t = norm(text).replace(/[.!?]+$/, '').trim(); let m;
  if (!t || t.length > 120) return null;
  if (/^(?:meus |ver |listar |quais (?:sao )?(?:os )?)?(?:avisos|lembretes) (?:marcados|agendados|pontuais|pendentes)$/.test(t)) return { listar: true };
  if ((m = t.match(/^(?:cancelar|cancela|cancele|apagar|apaga|apague|remover|remove|remova|tirar) (?:o |os |todos os |todos )?(?:aviso|avisos|lembrete|lembretes)(?: marcados?| agendados?)?(?: (?:sobre|do|da|de|pra|para) (.+))?$/))) return { cancelar: m[1] ? m[1].trim() : 'todos' };
  if (/\b(?:a cada|todo dia|todos os dias|por dia|diari\w*|das? \d{1,2}(?:h|:)?\d{0,2}\s*(?:as|ate|a)\b)/.test(t)) return null;
  m = t.match(/^(?:me )?(?:avis(?:e|a|ar)|lembr(?:e|a|ar)|chame|chama|chamar)(?: (?:me|a mim))?(?:\s+(?:sobre|do|da|dos|das|de|pra|para|que|no|na|o|a))*\s+(.+)$/);
  if (!m) return null;
  let r = m[1].trim(), dia = 0, min = null, em = null, x;
  if ((x = r.match(/^(.*?)\s*(?:daqui a|daqui|em)\s+(\d{1,3})\s*(h|horas?|min|mins|minutos?)$/))) { em = +x[2] * (/^h/.test(x[3]) ? 60 : 1); r = x[1]; }
  else {
    if (/\bamanha\b/.test(r)) { dia = 1; r = r.replace(/\bamanha\b/, ' '); }
    else if (/\bhoje\b/.test(r)) r = r.replace(/\bhoje\b/, ' ');
    if ((x = r.match(/^(.*?)\s*(?:(?:as|a)\s+)?(\d{1,2})\s*(?:h|:)\s*(\d{2})?(?:\s*(?:horas?|hrs?|min))?\s*$/)) || (x = r.match(/^(.*?)\s+(?:as|a)\s+(\d{1,2})()$/))) {
      const h = +x[2], mi = x[3] ? +x[3] : 0; if (h > 23 || mi > 59) return null; min = h * 60 + mi; r = x[1];
    } else if ((x = r.match(/^(.*?)\s*(?:as\s+)?(\d{1,2})\s*(?:da\s+)?(manha|tarde|noite)\s*$/))) {
      let h = +x[2]; if (h > 12 || h < 1) return null; if (x[3] !== 'manha' && h < 12) h += 12; min = h * 60; r = x[1];
    } else return null;
  }
  r = r.replace(/\s+(?:as|a|para|pra|de|do|da|no|na|em)$/, '').replace(/\s+/g, ' ').trim();
  if (!r || r.length > 60) return null;
  const n = now ? new Date(now) : new Date(); let ts;
  if (em != null) { if (!(em >= 1 && em <= 1440)) return null; ts = n.getTime() + em * 60000; }
  else { const d = new Date(n); d.setHours(Math.floor(min / 60), min % 60, 0, 0); d.setDate(d.getDate() + dia); if (d.getTime() <= n.getTime() + 15000) { if (dia) return null; d.setDate(d.getDate() + 1); } ts = d.getTime(); }
  const texto = text.trim().replace(/[.!?]+$/, '');   // preserva a grafia original do assunto
  const sub = (() => { const o = norm(texto); const i = o.indexOf(r); return i >= 0 ? texto.slice(i, i + r.length) : r; })();
  return { texto: sub.charAt(0).toUpperCase() + sub.slice(1), ts };
}

// ================= roteador de IA com contexto =================
const ENERGIA = new Set(['desligar', 'reiniciar', 'descansar', 'hibernar', 'cancelar-desligar', 'bloquear']);
const lim = (a, n) => (a || []).map((x) => String(x).replace(/[\r\n"]+/g, ' ').slice(0, 60)).filter(Boolean).slice(0, n);
// ctx: { sons[], modos[], programas[], jogos[], tocando, volSom, recentes[] }
const MARCA_DIN = '\n<<DIN>>\n';   // daqui para baixo o prompt muda a cada pedido; o que vem antes pode ficar em cache na API
function buildRouterPrompt(ctx) {
  ctx = ctx || {};
  const L = (t, a, n) => { const v = lim(a, n); return v.length ? t + ': ' + v.join(' | ') + '\n' : ''; };
  return `Você é o roteador de uma barra de comando em português. Responda só JSON puro, sem markdown e sem texto extra.
Escolha UMA das opções:
1) Abrir/ler livro, mangá ou volume: {"app":"leitor","serie":"nome","volume":número ou null}
2) Criar lembrete, tarefa ou meta de tempo: {"app":"lembretes","kind":"sch"|"dur","name":"até 60 caracteres","start":"HH:MM","end":"HH:MM","every":minutos,"target":minutos}
   dur = meta diária (ex.: "ler 1h por dia" -> target 60). sch = aviso a cada "every" minutos entre start e end.
3) Qualquer outra coisa que a barra saiba fazer: {"app":"comando","texto":"<comando exato>"}
   O "texto" deve ser UM destes formatos, usando só nomes das listas abaixo:
   - som <nome do som> | parar som | volume do som <0-100>
   - modo <nome do modo>
   - iniciar <jogo ou programa> | pesquisar <termo> no <site>
   - volume <0-100> | mutar | pasta <nome> | captura de tela
   - Spotify: tocar <música ou artista> no spotify | tocar álbum <nome> | tocar playlist <nome> | tocar artista <nome> | música aleatória do <artista> | tocar uma aleatória das minhas músicas | próxima | música anterior | pausar música | continuar música | curtir | cor da capa | desligar cor da capa | spotify
   - aparência: estilo <nome de um dos Estilos listados>
   - foco: modo foco <minutos> com <som> | sair do modo foco
   - fechar <programa ou jogo> (ex.: fechar discord; "forçar fechar X" só se a pessoa pedir à força)
   - modo companheiro (mascote pequeno na lateral da tela): "companheiro", "desligar companheiro", "companheiro esquerdo|direito", "companheiro pequeno|médio|grande"
   - diário: "abrir diário", "diário <texto a anotar>", "diário hoje", "diário ontem", "diário buscar <palavra>", "diário automático ligar|desligar", "resumo do dia no diário"
   - computador e IA: vram | status ia | descarregar ia | ia desligar | ia ligar | tour
   - avisos: "me avise sobre <assunto> <hora>" (ex.: me avise sobre o trabalho 14h) | "avisos marcados" | "cancelar avisos"
   - timers: "timer <minutos> min" | "pomodoro" | cor da capa | "desligar cor da capa"
   - voz: "voz português" | "voz japonês" | "voz português e japonês" | "voz ligar" | "voz desligar"
   - Claude: "tokens da claude" | "saldo da claude <valor>" | "zerar contagem da claude"
   - ajuda: "todos os comandos" | "reiniciar du-du"
   - tela: "olhar minha tela" (comenta o que a pessoa está fazendo) | "ligar comentários da tela" | "desligar comentários da tela" | "comentar a tela a cada <min> a <max> min"
   - ler/resumir a tela: "ler a tela" (lê em voz alta o texto que está na tela) | "ler a tela e comentar" (lê e dá uma opinião) | "ler a tela em japonês" (traduz e lê em japonês) | "resumir a tela"
   - música: "comentar a música agora" (o Du-Du comenta a música que está tocando) | "comentar música <porcentagem>%" | "comentar música desligar"
   - silêncio: "cala a boca" (para de falar e fica quieto nas respostas) | "pode falar" (volta a falar)
   - voz aleatória: "voz aleatória <porcentagem>%" | "voz aleatória automática" | "voz aleatória desligar"
   - resumo falado: "falar o resumo do dia" | "resumo do dia às <hora>h" | "resumo do dia desligar"
CONTEXTO: se a pessoa disser "de novo", "repete", "o mesmo", "mais um", "mais alto/baixo" ou algo que dependa do que ela acabou de fazer, use os "Últimos comandos" (no fim do prompt) e o que está tocando para montar o comando canônico completo.
IMPORTANTE: a pessoa costuma digitar um comando conhecido com erro de digitação, sem acento, abreviado, com palavras a mais ou em outra ordem (ex.: "spotfy", "modu foco", "abri o discord pra mim", "volume som 20"). Nesse caso devolva o comando canônico dos formatos acima, corrigindo o erro.
4) Conversa: se a pessoa NÃO estiver pedindo uma ação do computador (papo, pergunta, cumprimento, desabafo, opinião, qualquer frase que não seja um comando), responda como o Du-Du: {"app":"conversa","resposta":"<1 a 3 frases curtas, até 280 caracteres, em português, sem listas e sem emojis>"}. Na dúvida entre comando e conversa, escolha conversa.
Nunca invente nomes que não estejam nas listas (exceto nomes de músicas, artistas, álbuns e playlists do Spotify, que podem ser exatamente o que a pessoa disse). Nunca escolha desligar, reiniciar ou suspender o PC.
Exemplos:
"quero algo calmo pra ler" -> {"app":"comando","texto":"som mar"}
"abaixa a música" (volume 40) -> {"app":"comando","texto":"volume do som 25"}
"vou jogar" -> {"app":"comando","texto":"modo jogo"}
"toca radiohead pra mim" -> {"app":"comando","texto":"tocar radiohead no spotify"}
"quero ouvir qualquer coisa das minhas curtidas" -> {"app":"comando","texto":"tocar uma aleatória das minhas músicas"}
"coloca um álbum do daft punk" -> {"app":"comando","texto":"tocar álbum daft punk"}
"toca radioead no spotfy" -> {"app":"comando","texto":"tocar radiohead no spotify"}
"modu foco 30 com chuvva" -> {"app":"comando","texto":"modo foco 30 com chuva"}
"volume do som pra 20 por favor" -> {"app":"comando","texto":"volume do som 20"}
"quantos tokens eu gastei" -> {"app":"comando","texto":"tokens da claude"}
"mostra todos os comando" -> {"app":"comando","texto":"todos os comandos"}
"me avisa do trabalho às 14" -> {"app":"comando","texto":"me avise sobre o trabalho 14h"}
"pula essa" -> {"app":"comando","texto":"próxima"}
"gostei dessa música" -> {"app":"comando","texto":"curtir"}
"deixa a barra com cara de anos 80" -> {"app":"comando","texto":"estilo Miami Vice"}
"vou estudar por uma hora" -> {"app":"comando","texto":"modo foco 60 com chuva"}
"quanto de placa de vídeo o jogo tá usando?" -> {"app":"comando","texto":"vram"}
"libera a memória da placa" -> {"app":"comando","texto":"descarregar ia"}
"me mostra tudo que você faz" -> {"app":"comando","texto":"tour"}
"pode fechar o discord" -> {"app":"comando","texto":"fechar discord"}
"fecha o jogo" -> {"app":"comando","texto":"fechar o jogo"}
"fica do meu lado na tela" -> {"app":"comando","texto":"companheiro"}
"quero escrever no meu diário" -> {"app":"comando","texto":"abrir diário"}
"anota no diário que hoje terminei o tour" -> {"app":"comando","texto":"diário hoje terminei o tour"}
"lê isso pra mim" -> {"app":"comando","texto":"ler a tela"}
"o que você achou do meu texto?" -> {"app":"comando","texto":"ler a tela e comentar"}
"traduz isso pra japonês e lê" -> {"app":"comando","texto":"ler a tela em japonês"}
"do que se trata isso aqui?" -> {"app":"comando","texto":"resumir a tela"}
"o que acha dessa música?" -> {"app":"comando","texto":"comentar a música agora"}
"fica quieto um pouco" -> {"app":"comando","texto":"cala a boca"}
"pode voltar a falar" -> {"app":"comando","texto":"pode falar"}
"como foi meu dia?" -> {"app":"comando","texto":"falar o resumo do dia"}
"de novo" (último comando: "som chuva") -> {"app":"comando","texto":"som chuva"}
${L('Estilos', ctx.estilos, 45)}${L('Sons disponíveis', ctx.sons, 30)}${L('Modos', ctx.modos, 20)}${L('Programas e sites', ctx.programas, 30)}${L('Jogos', ctx.jogos, 40)}${MARCA_DIN}${ctx.tocando ? 'Tocando agora: ' + lim([ctx.tocando], 1)[0] + (ctx.volSom != null ? ' (volume ' + ctx.volSom + '%)' : '') + '\n' : ''}${L('Comandos recentes (o último é o mais novo)', ctx.recentes, 5)}Use os comandos recentes para entender pedidos relativos: "mais baixo", "outro", "de novo", "o próximo".`;
}
// o que a IA decidiu não pode mexer na energia do PC
function comandoSeguro(texto) {
  const sy = parseSystem(texto);
  return !(sy && ENERGIA.has(sy.tipo));
}

const parseTour = (text) => /^(?:(?:modo|iniciar|comecar|começar)\s+)?tour(?:\s+guiado)?$/.test(norm(text));

// ================= saudação (bom dia ao ligar o PC) =================
function saudacao(d, nome) {
  d = d || new Date(); const h = d.getHours();
  const g = h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  let dia = ''; try { dia = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) {}
  const n = String(nome || '').trim();
  return g + (n ? ', ' + cap(n) : '') + '!' + (dia ? ' Hoje é ' + dia + '.' : '');
}
const parseSaudacao = (text) => /^(?:bom dia|boa tarde|boa noite|boa madrugada)$/.test(norm(text));

// "wallpaper de bleach", "papel de parede de gatos 4k", "wallpaper paisagem no pinterest e no google", "wallpaper de carros em todos"
const WP_SITES = {
  wallhaven: 'Wallhaven', google: 'Google Imagens', pinterest: 'Pinterest', bing: 'Bing Imagens', wallpaperscraft: 'WallpapersCraft',
  alphacoders: 'Wallpaper Abyss', deviantart: 'DeviantArt', unsplash: 'Unsplash', zerochan: 'Zerochan'
};
const WP_ALIAS = { alphacoder: 'alphacoders', 'alpha coders': 'alphacoders', abyss: 'alphacoders', 'wallpaper abyss': 'alphacoders', 'wallpapers craft': 'wallpaperscraft', 'wallpaper craft': 'wallpaperscraft', wallpapercraft: 'wallpaperscraft', 'google imagens': 'google', 'google images': 'google', imagens: 'google', 'bing imagens': 'bing', 'deviant art': 'deviantart', 'wall haven': 'wallhaven', zero: 'zerochan' };
const WP_TODOS = ['wallhaven', 'pinterest', 'google'];
function wpSites(tail) {   // "pinterest e no google" -> ['pinterest','google'] (ou null se sobrar palavra que não é site)
  let s = ' ' + tail.replace(/,/g, ' ') + ' ';
  const out = [];
  if (/\s(?:todos|todas|tudo|varios|v[aá]rios)\s/.test(s) || /\s(?:principais|todos os sites)\s/.test(s)) return WP_TODOS.slice();
  for (const k of Object.keys(WP_ALIAS).sort((a, b) => b.length - a.length)) if (s.includes(' ' + k + ' ')) { out.push(WP_ALIAS[k]); s = s.split(' ' + k + ' ').join('  '); }
  for (const k of Object.keys(WP_SITES)) if (s.includes(' ' + k + ' ')) { out.push(k); s = s.split(' ' + k + ' ').join('  '); }
  const rest = s.replace(/\s(?:e|no|na|nos|em|pelo|pela|site|sites|o|os|a|as|do|da|dos|das)(?=\s)/g, ' ').trim();
  return out.length && !rest ? Array.from(new Set(out)).slice(0, 6) : null;
}
function parseWallpaper(text) {
  let t = norm(text);
  if (!t || t.length > 100) return null;
  const m = t.match(/^(?:(?:pesquisar|pesquisa|pesquise|procurar|procura|procure|buscar|busca|busque|achar|acha|ache|encontrar|encontra|encontre|me\s+(?:ache|acha|mostra|mostre|d[aeê]))\s+)?(?:(?:um|uns|umas|uma|o|os)\s+)?(?:wallpapers?|papel(?:eis)?\s+de\s+parede|fundos?\s+de\s+tela)(?:\s+(?:de|do|da|dos|das|sobre|com|para|pra))?(?:\s+(.*))?$/);
  if (!m) return null;
  let q = (m[1] || '').trim(), sites = null, w = null, h = null, x;
  const pr = /\s*\b(?:no|na|nos|em|pelo|pela)\s+/g;
  let mm;   // procura a última preposição cujo resto são só nomes de sites
  while ((mm = pr.exec(q))) { const s = wpSites(q.slice(mm.index + mm[0].length)); if (s) { sites = s; q = q.slice(0, mm.index).trim(); break; } }
  if ((x = q.match(/(?:^|\s)(\d{3,4})\s*x\s*(\d{3,4})(?=\s|$)/))) { w = +x[1]; h = +x[2]; q = q.replace(x[0], ' ').trim(); }
  else if ((x = q.match(/(?:^|\s)(4k|uhd|2k|qhd|1440p|1080p|fullhd|full hd|8k)(?=\s|$)/))) {
    const R = { '4k': [3840, 2160], uhd: [3840, 2160], '2k': [2560, 1440], qhd: [2560, 1440], '1440p': [2560, 1440], '1080p': [1920, 1080], fullhd: [1920, 1080], 'full hd': [1920, 1080], '8k': [7680, 4320] };
    [w, h] = R[x[1]]; q = q.replace(x[0], ' ').trim();
  }
  q = q.replace(/\s+/g, ' ').replace(/^(?:de|do|da|sobre)\s+/, '').slice(0, 80);
  return { tipo: 'wallpaper', q, w, h, sites };
}
// endereço da busca em cada site, já filtrado pela resolução quando o site permite (sempre conteúdo seguro)
function wallpaperUrl(a, w, h, site) {
  site = WP_SITES[site] ? site : 'wallhaven';
  const W = a.w || w, H = a.h || h, raw = a.q || '', q = encodeURIComponent(raw), qw = encodeURIComponent((raw ? raw + ' ' : '') + 'wallpaper');
  switch (site) {
    case 'google': return 'https://www.google.com/search?tbm=isch&safe=active&q=' + qw + '&tbs=isz:ex,iszw:' + W + ',iszh:' + H;
    case 'pinterest': return 'https://www.pinterest.com/search/pins/?q=' + encodeURIComponent((raw ? raw + ' ' : '') + 'wallpaper ' + W + 'x' + H);
    case 'bing': return 'https://www.bing.com/images/search?q=' + qw + '&qft=' + encodeURIComponent('+filterui:imagesize-custom_' + W + '_' + H) + '&adlt=strict';
    case 'wallpaperscraft': return 'https://wallpaperscraft.com/search/?query=' + q + '&size=' + W + 'x' + H;
    case 'alphacoders': return 'https://wall.alphacoders.com/search.php?search=' + q;
    case 'deviantart': return 'https://www.deviantart.com/search?q=' + encodeURIComponent((raw ? raw + ' ' : '') + 'wallpaper ' + W + 'x' + H);
    case 'unsplash': return raw ? 'https://unsplash.com/s/photos/' + encodeURIComponent(raw.replace(/\s+/g, '-')) + '?orientation=landscape' : 'https://unsplash.com/t/wallpapers';
    case 'zerochan': return raw ? 'https://www.zerochan.net/' + encodeURIComponent(raw).replace(/%20/g, '+') : 'https://www.zerochan.net/';
    default: return 'https://wallhaven.cc/search?q=' + q + '&categories=111&purity=100&atleast=' + W + 'x' + H + '&sorting=' + (raw ? 'relevance' : 'toplist');
  }
}

// ================= aparência por comando =================
const ESTILO_ALIAS = {
  'aero 2000': 'w7', 'windows 7': 'w7', 'win7': 'w7', 'seven': 'w7', 'w7': 'w7',
  'frutiger aero': 'aero', 'aero': 'aero', 'aqua': 'aqua', 'frutiger aqua': 'aqua', 'eco': 'eco', 'frutiger eco': 'eco',
  'dark aero': 'dark', 'dark': 'dark', 'escuro': 'dark', 'technozen': 'technozen', 'zen': 'technozen', 'metro': 'metro', 'frutiger metro': 'metro',
  'dorfic': 'dorfic', 'aurora': 'aurora', 'frutiger aurora': 'aurora',
  'cyber': 'cyber', 'cyberpunk': 'cyber', 'edgerunners': 'cyber', 'cyber minimo': 'cmin', 'cyberpunk minimo': 'cmin', 'minimo': 'cmin',
  'papel': 'papel', 'kraft': 'papel', 'bocchi': 'bocchi', 'bocchi claro': 'bocchil', 'bocchi branco': 'bocchil', 'bocchi light': 'bocchil', 'tatami': 'tatami', 'tatami galaxy': 'tatami', 'mosaico': 'mosaico', 'mononoke': 'mononoke', 'miami': 'miami', 'miami vice': 'miami', 'game boy': 'gameboy', 'gameboy': 'gameboy', 'gb': 'gameboy', 'dmg': 'gameboy', 'vhs': 'vhs', 'fita': 'vhs', 'fita vhs': 'vhs', 'videocassete': 'vhs', 'windows 11': 'w11', 'windows onze': 'w11', 'eagle': 'eagle', 'win11': 'w11', 'w11': 'w11', 'retrowave': 'retrowave', 'retro wave': 'retrowave', 'outrun': 'retrowave', 'cmin olho capri': 'cmin2', 'cyber minimo capri': 'cmin2', 'cyber minimalista capri': 'cmin2', 'olho capri': 'cmin2', 'capri': 'capri', 'capri hud': 'capri', 'hud': 'capri', 'edgerunners 2': 'capri', 'capri edgerunners': 'capri', 'skull': 'p5skull', 'ryuji': 'p5skull', 'persona 5 skull': 'p5skull', 'p5 skull': 'p5skull', 'mona': 'p5mona', 'morgana': 'p5mona', 'persona 5 mona': 'p5mona', 'p5 mona': 'p5mona', 'panther': 'p5panther', 'ann': 'p5panther', 'persona 5 panther': 'p5panther', 'p5 panther': 'p5panther', 'fox': 'p5fox', 'yusuke': 'p5fox', 'persona 5 fox': 'p5fox', 'p5 fox': 'p5fox', 'queen': 'p5queen', 'makoto': 'p5queen', 'persona 5 queen': 'p5queen', 'p5 queen': 'p5queen', 'oracle': 'p5oracle', 'futaba': 'p5oracle', 'persona 5 oracle': 'p5oracle', 'p5 oracle': 'p5oracle', 'noir': 'p5noir', 'haru': 'p5noir', 'persona 5 noir': 'p5noir', 'p5 noir': 'p5noir', 'crow': 'p5crow', 'akechi': 'p5crow', 'goro akechi': 'p5crow', 'persona 5 crow': 'p5crow', 'p5 crow': 'p5crow', 'violet': 'p5violet', 'sumire': 'p5violet', 'persona 5 violet': 'p5violet', 'p5 violet': 'p5violet', 'joker': 'p5', 'persona 5 joker': 'p5', 'p5 joker': 'p5', 'ren amamiya': 'p5', 'persona 5': 'p5', 'persona5': 'p5', 'persona': 'p5', 'p5': 'p5', 'phantom': 'p5', 'vice': 'miami', 'neon': 'miami', 'anos 80': 'miami', 'synthwave': 'miami', 'vaporwave': 'miami', 'monoke': 'mononoke', 'vector garden': 'garden', 'garden': 'garden', 'jardim': 'garden', 'metal heart': 'metal', 'metal': 'metal', 'cromado': 'metal', 'aero 7 transparente': 'w7t', 'windows 7 transparente': 'w7t', 'win7 transparente': 'w7t', 'aero transparente': 'w7t', 'balao': 'mosaico', 'balão': 'mosaico', 'flor': 'mosaico', 'quadra': 'quadra', 'tenis': 'quadra', 'chaveiro': 'chaveiro', 'acrilico': 'chaveiro', 'acrílico': 'chaveiro', 'chaveirinho': 'chaveiro',
  'dmc': 'dmc', 'dmc3': 'dmc', 'dmc 3': 'dmc', 'devil may cry': 'dmc', 'xp': 'xp', 'windows xp': 'xp', 'luna': 'xp',
  'jojo': 'jojo', 'jojos': 'jojo', 'pop': 'pop', 'pop fever': 'pop', 'fever': 'pop', 'puyo': 'pop', 'vidro': 'vidro', 'vidro fosco': 'vidro', 'fosco': 'vidro', 'simples': 'vidro'
};
const CORES = {
  vermelho: '#e8203f', vermelha: '#e8203f', rosa: '#ff4fa3', pink: '#ff4fa3', laranja: '#ff7a1a', amarelo: '#f5c400', amarela: '#f5c400',
  verde: '#2fbf4a', limao: '#9be000', azul: '#2a7de1', celeste: '#4db8ff', ciano: '#19b6c4', turquesa: '#19b6c4', roxo: '#8a4fe0', roxa: '#8a4fe0',
  lilas: '#b48cf0', magenta: '#d61fa8', marrom: '#8a5a2b', cinza: '#7a8594', coral: '#ff6b5e', dourado: '#d4a017'
};
const COR_DICA = 'vermelho, rosa, laranja, amarelo, verde, azul, ciano, roxo, lilás, magenta';
const COR_AUTO = /^(?:automatic[ao]|auto|padrao|original|do wallpaper|do papel de parede|do fundo)$/;
function achaEstilo(nome, ids) {
  const k = norm(nome).replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  const id = ESTILO_ALIAS[k] || (ids && ids.includes(k) ? k : null);
  return id && (!ids || ids.includes(id)) ? id : null;
}
function achaCor(nome) {   // -> {cor:'#hex'|null} (null = automática) ou undefined
  const k = norm(nome).replace(/-/g, ' ').trim();
  if (COR_AUTO.test(k)) return { cor: null };
  const hx = k.match(/^#?([0-9a-f]{6})$/); if (hx) return { cor: '#' + hx[1] };
  if (CORES[k]) return { cor: CORES[k] };
}
// "estilo jojo", "cor rosa", "cor do olho verde", "me surpreende", "estilo por horário", "ligar ícone flutuante", "aparência"
function parseAparencia(text, ids) {
  const t = norm(text).replace(/-/g, ' ').trim();
  if (!t || t.length > 80) return null;
  if (/\bdiario\b/.test(t)) return null;
  let ma = t.match(/^(?:estilo|tema|visual|aparencia) aleatori[oa](?: (?:a cada vez|toda vez|sempre|ao abrir|a cada abertura))?(?: (ligar|ligado|ativar|on|desligar|desligado|desativar|off))?$|^(?:ligar|ativar|desligar|desativar) (?:o )?(?:estilo|tema|visual) aleatori[oa]$/);
  if (ma) { const v = ma[1] || (t.match(/^(ligar|ativar|desligar|desativar)/) || [])[1]; return { tipo: 'aleatorio', on: v ? /^(?:ligar|ligado|ativar|on)$/.test(v) : null }; }
  if (/^(?:me )?surpreend[ae](?: me)?$|^surpresa$|^(?:estilo|tema|visual|aparencia) surpresa$|^sort(?:eia|eie|ear) (?:um )?(?:estilo|tema|visual)$/.test(t)) return { tipo: 'surpresa' };
  if (/^(?:abrir |mostrar |editar )?(?:aparencias?|estilos|temas|visual)(?: da barra)?$/.test(t)) return { tipo: 'janela' };
  // atalhos de aparência (sem abrir a janela): estilo atual / próximo / anterior / lista, opacidade, vidro, japonês, estilo nos menus e nas notas
  if (/^(?:qual (?:e )?(?:o )?(?:estilo|tema|visual)(?: atual| que (?:estou|to|eu estou) usando)?|(?:estilo|tema|visual) atual)$/.test(t)) return { tipo: 'atual' };
  if (/^(?:proximo|seguinte) (?:estilo|tema|visual)$|^(?:estilo|tema|visual) (?:proximo|seguinte)$|^trocar (?:de )?(?:estilo|tema|visual)$/.test(t)) return { tipo: 'passo', n: 1 };
  if (/^(?:estilo|tema|visual) anterior$|^(?:estilo|tema|visual) (?:de )?antes$|^voltar (?:o )?(?:estilo|tema|visual)$/.test(t)) return { tipo: 'passo', n: -1 };
  if (/^(?:listar|lista de|quais (?:sao )?(?:os )?|mostrar os )\s*(?:estilos|temas|visuais)(?: disponiveis)?$|^quais estilos (?:tem|existem|disponiveis)$/.test(t)) return { tipo: 'lista' };
  let mo = t.match(/^opacidade(?: da barra)?(?: (?:para|pra|em|de))? (\d{2,3}) ?%?$/);
  if (mo && +mo[1] >= 25 && +mo[1] <= 100) return { tipo: 'opac', v: +mo[1] / 100 };
  if (/^opacidade(?: da barra)? (?:automatica|auto|padrao)$/.test(t)) return { tipo: 'opac', v: 0 };
  if ((mo = t.match(/^barra mais (transparente|opaca|solida)$/))) return { tipo: 'opac', d: mo[1] === 'transparente' ? -0.1 : 0.1 };
  mo = t.match(/^(?:(ligar|ativar|desligar|desativar) )?(?:o |os |a )?(vidro(?: real)?|japones|textos? em japones|menus? com estilo|estilo (?:nos|nos meus) menus|estilo (?:nas|nas minhas) notas|estilo (?:no|nos) lembretes?|notas? com estilo)(?: (ligar|ligado|ativar|on|desligar|desligado|desativar|off))?$/);
  if (mo && (mo[1] || mo[3])) { const k = /vidro/.test(mo[2]) ? 'tela' : /japones/.test(mo[2]) ? 'ja' : /menu/.test(mo[2]) ? 'menus' : 'nota'; return { tipo: 'toggle', k, on: !/^(?:des|off)/.test(mo[1] || mo[3]) }; }
  let m = t.match(/^(ligar|ativar|mostrar|exibir|desligar|desativar|ocultar|esconder|tirar)(?: o)? icone(?: flutuante)?$|^icone flutuante(?: (ligar|ativar|mostrar|desligar|desativar|esconder|ocultar))?$/);
  if (m) { const v = m[1] || m[2]; return { tipo: 'icone', on: v ? /^(?:ligar|ativar|mostrar|exibir)$/.test(v) : null }; }
  m = t.match(/^(?:estilo|tema|visual) da noite (?:para |pra |de |do |da )?(.+)$/);
  if (m) { const id = achaEstilo(m[1], ids); return id ? { tipo: 'horario', on: true, noite: id } : { tipo: 'erro', msg: 'Não conheço esse estilo para a noite.' }; }
  m = t.match(/^(?:estilo|tema|visual) (?:por horario|automatico|dia e noite|do dia e da noite)(?: (ligar|ligado|ativar|on|desligar|desligado|desativar|off))?$/);
  if (m) return { tipo: 'horario', on: !(m[1] && /^(?:desligar|desligado|desativar|off)$/.test(m[1])) };
  if (/^(?:desligar|desativar) (?:estilo|tema|visual) (?:por horario|automatico)$/.test(t)) return { tipo: 'horario', on: false };
  m = t.match(/^(?:mudar |trocar |usar |colocar )?(?:a )?cor (?:do|de|da) (?:olho|detalhe|destaque|acento)(?: (?:para|pra))? (.+)$/);
  if (m) { const c = achaCor(m[1]); return c ? { tipo: 'cor2', cor: c.cor } : { tipo: 'erro', msg: 'Não conheço essa cor. Tente: ' + COR_DICA + ' ou um código como #ff4fa3.' }; }
  m = t.match(/^(?:mudar |trocar |usar |colocar )?(?:a )?cor(?: principal)?(?: (?:para|pra|de|do|da))? (.+)$/);
  if (m) { const c = achaCor(m[1]); return c ? { tipo: 'cor', cor: c.cor } : { tipo: 'erro', msg: 'Não conheço essa cor. Tente: ' + COR_DICA + ', “automática” ou um código como #ff4fa3.' }; }
  m = t.match(/^(?:mudar |trocar |usar |colocar |ativar )?(?:o |a )?(?:estilo|aparencia|tema|visual)(?: da barra)?(?: (?:para|pra|de|do|da))? (.+)$/);
  if (m) { const id = achaEstilo(m[1], ids); return id ? { tipo: 'estilo', id } : { tipo: 'erro', msg: 'Não conheço esse estilo. Diga o nome como aparece na janela Aparência, por exemplo “estilo jojo”.' }; }
  return null;
}
// ================= hora do dia =================
const periodo = (d) => { const h = (d || new Date()).getHours(); return h < 6 ? 'madrugada' : h < 12 ? 'manha' : h < 18 ? 'tarde' : 'noite'; };
const bucketHora = (d) => ['madrugada', 'manha', 'tarde', 'noite'].indexOf(periodo(d));
const ehNoite = (d, ini, fim) => { const h = (d || new Date()).getHours(); ini = ini == null ? 19 : ini; fim = fim == null ? 6 : fim; return ini > fim ? (h >= ini || h < fim) : (h >= ini && h < fim); };
const WP_MOMENTO = {
  madrugada: ['dark night sky stars', 'moonlit forest', 'neon rain night city'],
  manha: ['sunrise landscape', 'morning light forest', 'misty mountains sunrise'],
  tarde: ['golden hour city', 'blue sky clouds landscape', 'summer afternoon field'],
  noite: ['night city lights', 'starry night sky', 'moon over ocean night']
};
// "wallpaper do momento": tema pela hora do dia
function parseWpMomento(text, d, rnd) {
  if (!/^(?:wallpaper|papel de parede|fundo(?: de tela)?)\s+(?:do momento|da hora|de agora|pra agora|para agora|do dia|por horario|do clima)$/.test(norm(text))) return null;
  const p = periodo(d), pool = WP_MOMENTO[p];
  return { q: pool[Math.floor((rnd || Math.random)() * pool.length)], periodo: p };
}
// ================= saudação com personalidade =================
const FRASES = {
  madrugada: ['Já é tarde, hein? Se precisar, tô por aqui.', 'Madrugada produtiva ou insônia? Eu faço companhia.', 'O mundo dorme, mas a gente não.'],
  manha: ['Bora começar o dia?', 'Café primeiro, depois o resto.', 'Dia novo, lista nova.', 'Eu sou o Du-Du. O que vai ser hoje?'],
  tarde: ['Como está indo a tarde?', 'Que tal uma pausa para beber água?', 'Eu sou o Du-Du. Precisa de alguma coisa?'],
  noite: ['Hora de desacelerar um pouco.', 'Um capítulo de mangá antes de dormir?', 'Eu sou o Du-Du. Pode pedir.']
};
const FRASE_DIA = { 1: 'Segunda-feira: coragem!', 5: 'Sextou!', 6: 'Fim de semana, sem pressa.', 0: 'Domingo é dia de descansar.' };
function saudacaoFrase(d, rnd) {
  d = d || new Date(); rnd = rnd || Math.random;
  const pool = FRASES[periodo(d)];
  if (FRASE_DIA[d.getDay()] && rnd() < 0.4) return FRASE_DIA[d.getDay()];
  return pool[Math.floor(rnd() * pool.length)];
}
const humorSaudacao = (d) => (periodo(d) === 'madrugada' ? 'sono' : 'feliz');
// ================= ajuda =================
const parseAjuda = (text) => /^(?:o que (?:voce|vc|tu) (?:faz|sabe(?: fazer)?|pode fazer)|ajuda|help|comandos|como (?:te )?uso|me ajuda)$/.test(norm(text));
const parseAjudaCompleta = (text) => /^(?:(?:mostrar|mostra|ver|listar|lista|abrir|abre|quais sao) )?(?:(?:todos )?(?:os )?comandos(?: completos| da barra| do dudu| do du du| disponiveis)?|todos os comandos|lista de comandos|lista completa de comandos|manual|guia de comandos)$/.test(norm(text).replace(/-/g,' ')) && norm(text) !== 'comandos';
const AJUDA_EXEMPLOS = [
  ['abrir Bleach volume 3', 'mangá'], ['lembrar de pagar a luz amanhã às 9', 'lembrete'], ['som chuva', 'som'], ['350 + 10%', 'conta'],
  ['wallpaper de chuva', 'papel de parede'], ['estilo jojo', 'aparência'], ['me surpreende', 'aparência'], ['fixar modo jogo', 'favorito'], ['ler o que copiei', 'voz'], ['mixer de sons', 'som'], ['foco 25 pausa 5', 'foco'], ['resumo do dia', 'resumo'], ['parar som em 30 minutos', 'som'], ['salvar preset estudo', 'som'], ['preset estudo', 'som'], ['chuva 50', 'som'], ['desativar cursores', 'aparência'], ['ativar cursores', 'aparência']
];
// ================= favoritos =================
function parseFavorito(text) {
  const t = String(text || '').trim(); if (!t || t.length > 120) return null;
  let m = t.match(/^(?:desafixar|desfixar|desfavoritar|(?:tirar|remover)\s+(?:o\s+)?favorito)(?:\s+(.+))?$/i);
  if (m) return { tipo: 'desafixar', cmd: (m[1] || '').trim() || null };
  m = t.match(/^(?:fixar|favoritar)(?:\s+(.+))?$/i);
  if (m) return { tipo: 'fixar', cmd: (m[1] || '').trim() || null };
  if (/^(?:favoritos|meus favoritos|fixados)$/i.test(t)) return { tipo: 'lista' };
  return null;
}
// lista da barra vazia: favoritos primeiro; depois o que você mais usa nesta hora do dia
// uso: { cmd: {n, last, h:[madrugada,manha,tarde,noite]} }
function sugestoesVazias(uso, favs, d, max) {
  max = max || 6; uso = uso || {}; favs = favs || [];
  const out = [], seen = new Set(), b = bucketHora(d), agora = (d || new Date()).getTime();
  for (const c of favs.slice(0, max - 1)) { out.push({ label: '★ ' + c, cmd: c, fill: c, tag: 'favorito' }); seen.add(c); }
  const sc = (e) => (e.n || 0) + 4 * ((e.h || [])[b] || 0) + (agora - (e.last || 0) < 7 * 864e5 ? 1 : 0);
  const keys = Object.keys(uso).filter((k) => !seen.has(k)).sort((x, y) => (sc(uso[y]) - sc(uso[x])) || ((uso[y].last || 0) - (uso[x].last || 0)));
  for (const c of keys) { if (out.length >= max - 1) break; out.push({ label: c, cmd: c, fill: c, tag: ((uso[c].h || [])[b] || 0) >= 2 ? 'agora' : 'recente' }); }
  return out;
}

// ================= voz da Du-Du: idioma da fala (pt / en / ja) =================
const TR_FRASES = {
  'Já é tarde, hein? Se precisar, tô por aqui.': ["It's late, huh? I'm here if you need me.", '遅いですね。必要なら、ここにいますよ。'],
  'Madrugada produtiva ou insônia? Eu faço companhia.': ["Productive night, or insomnia? I'll keep you company.", '夜更かしですか？私がお供しますよ。'],
  'O mundo dorme, mas a gente não.': ["The world sleeps, but we don't.", '世界は眠っていても、私たちは起きています。'],
  'Bora começar o dia?': ['Shall we start the day?', '今日も始めましょうか？'],
  'Café primeiro, depois o resto.': ['Coffee first, then the rest.', 'まずコーヒー、それから他のことです。'],
  'Dia novo, lista nova.': ['New day, new list.', '新しい一日、新しいリストです。'],
  'Eu sou o Du-Du. O que vai ser hoje?': ["I'm Du-Du. What's it going to be today?", 'ドゥドゥです。今日は何にしますか？'],
  'Como está indo a tarde?': ["How's the afternoon going?", '午後はいかがですか？'],
  'Que tal uma pausa para beber água?': ['How about a break for some water?', '水を飲んで一息つきませんか？'],
  'Eu sou o Du-Du. Precisa de alguma coisa?': ["I'm Du-Du. Need anything?", 'ドゥドゥです。何か必要ですか？'],
  'Hora de desacelerar um pouco.': ['Time to slow down a little.', '少しペースを落としましょう。'],
  'Um capítulo de mangá antes de dormir?': ['A chapter of manga before bed?', '寝る前に漫画を一話どうですか？'],
  'Eu sou o Du-Du. Pode pedir.': ["I'm Du-Du. Go ahead and ask.", 'ドゥドゥです。どうぞ頼んでください。'],
  'Segunda-feira: coragem!': ['Monday: courage!', '月曜日、がんばりましょう！'],
  'Sextou!': ["It's Friday!", '金曜日です！'],
  'Fim de semana, sem pressa.': ['Weekend, no rush.', '週末です。ゆっくりいきましょう。'],
  'Domingo é dia de descansar.': ['Sunday is for resting.', '日曜日は休む日です。'],
  'Oi! Essa é a minha voz. Eu sou o Du-Du.': ["Hi! This is my voice. I'm Du-Du.", 'こんにちは！これが私の声です。ドゥドゥです。'],
  'Tema aleatório desligado. Fica o estilo que você escolheu.': ['Random theme off. Your chosen style stays.', 'ランダムテーマをオフにしました。選んだスタイルのままです。'],
  'Estilo por horário desligado.': ['Style by time of day is off.', '時間帯スタイルをオフにしました。'],
  'Voz ligada.': ['Voice on.', '音声をオンにしました。'],
  'Voz do ElevenLabs.': ['ElevenLabs voice.', 'ElevenLabsの音声にしました。'],
  'Voz do Windows.': ['Windows voice.', 'Windowsの音声にしました。'],
  'Voz infantil.': ['Kid voice.', '子どもの声にしました。'],
  'Voz normal.': ['Normal voice.', '普通の声にしました。'],
  'Voz estilo Killua.': ['Killua-style voice.', 'キルア風の声にしました。'],
  'Voz mais rápida.': ['Faster voice.', '話す速さを上げました。'],
  'Voz mais lenta.': ['Slower voice.', '話す速さを下げました。'],
  'Voz mais aguda.': ['Higher voice.', '声を高くしました。'],
  'Voz mais grave.': ['Lower voice.', '声を低くしました。'],
  'Voz em português.': ['Portuguese voice.', 'ポルトガル語の音声にしました。'],
  'Voz em inglês.': ['English voice.', '英語の音声にしました。'],
  'Voz em japonês.': ['Japanese voice.', '日本語の音声にしました。']
};
const TR_SAUD = { 'Boa madrugada': ['Good night', 'こんばんは'], 'Bom dia': ['Good morning', 'おはようございます'], 'Boa tarde': ['Good afternoon', 'こんにちは'], 'Boa noite': ['Good evening', 'こんばんは'] };
const LOCALE = { en: 'en-US', ja: 'ja-JP' };
// tradução sem IA das falas mais comuns; null = não sei (o main tenta a IA e, sem ela, fala em português)
function traduzFala(t, lang, d) {
  t = String(t || '').trim(); const i = lang === 'en' ? 0 : lang === 'ja' ? 1 : -1;
  if (i < 0) return t;
  if (TR_FRASES[t]) return TR_FRASES[t][i];
  let m = t.match(/^(Boa madrugada|Bom dia|Boa tarde|Boa noite)(?:, ([^!]+))?!(?: Hoje é [^.]+\.)?\s*(.*)$/);
  if (m && TR_SAUD[m[1]]) {
    const resto = m[3] ? (TR_FRASES[m[3].trim()] ? TR_FRASES[m[3].trim()][i] : null) : '';
    if (resto === null) return null;
    let dia = ''; try { dia = (d || new Date()).toLocaleDateString(LOCALE[lang], lang === 'ja' ? { month: 'long', day: 'numeric', weekday: 'long' } : { weekday: 'long', month: 'long', day: 'numeric' }); } catch (e) {}
    const n = m[2] ? m[2].trim() : '';
    return lang === 'en' ? TR_SAUD[m[1]][0] + (n ? ', ' + n : '') + '!' + (dia ? ' Today is ' + dia + '.' : '') + (resto ? ' ' + resto : '')
      : (n ? n + 'さん、' : '') + TR_SAUD[m[1]][1] + '。' + (dia ? '今日は' + dia + 'です。' : '') + (resto ? resto : '');
  }
  m = t.match(/^Abrindo (.+?)(?: \([^)]+\))?(?:, ([^,…]{1,20}))?…$/);
  if (m) return lang === 'en' ? 'Opening ' + m[1] + (m[2] ? ', ' + m[2] : '') + '.' : (m[2] ? m[2] + 'さん、' : '') + m[1] + 'を開きます。';
  m = t.match(/^Estilo (.+?)( \(para a noite\))?\.$/);
  if (m) return lang === 'en' ? 'Style: ' + m[1] + (m[2] ? ' for the night.' : '.') : 'スタイルは' + m[1] + (m[2] ? '、夜用です。' : 'です。');
  return null;
}
// ler documentos (.odt, .docx, .txt, .md): o .odt e o .docx são zips; o texto fica em content.xml / word/document.xml
function zipEntrada(buf, nome) {
  const zlib = require('zlib');
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) return null;
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const met = buf.readUInt16LE(p + 10), csz = buf.readUInt32LE(p + 20), usz = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const nm = buf.toString('utf8', p + 46, p + 46 + nl);
    if (nm === nome) {
      if (usz > 60 * 1024 * 1024) return null;   // proteção contra zip bomb
      const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), raw = buf.subarray(ds, ds + csz);
      return met === 0 ? raw : met === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 60 * 1024 * 1024 }) : null;
    }
    p += 46 + nl + el + cl;
  }
  return null;
}
function xmlParaTexto(xml, tipo) {
  let x = String(xml);
  x = tipo === 'odt' ? x.replace(/<text:(?:tab|s)\b[^>]*\/>/g, ' ').replace(/<text:line-break\/>/g, '\n').replace(/<\/text:(?:p|h)>/g, '\n') : x.replace(/<w:(?:tab|br)\b[^>]*\/>/g, ' ').replace(/<\/w:p>/g, '\n');
  x = x.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
  return x.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
function lerDocumento(buf, ext) {
  ext = String(ext || '').toLowerCase().replace('.', '');
  if (ext === 'txt' || ext === 'md') return buf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (ext === 'odt') { const c = zipEntrada(buf, 'content.xml'); return c ? xmlParaTexto(c.toString('utf8'), 'odt') : null; }
  if (ext === 'docx') { const c = zipEntrada(buf, 'word/document.xml'); return c ? xmlParaTexto(c.toString('utf8'), 'docx') : null; }
  return null;
}
// ler textos em voz alta: "ler o que copiei", "ler em voz alta <texto>", "leia: <texto>" ("ler <nome>" sozinho continua sendo mangá)
function parseLeitura(text) {
  const t = String(text || '').trim(); if (!t) return null;
  if (/^(?:ler|leia|lê|le)\s+(?:um\s+|o\s+)?(?:documento|arquivo|doc|texto\s+de\s+(?:um\s+)?arquivo)(?:\s+em\s+voz\s+alta)?$/i.test(t) || /^(?:escolher|abrir|selecionar)\s+(?:um\s+)?(?:documento|arquivo|texto)\s+(?:pra|para)\s+(?:ler|lerem?)$/i.test(t)) return { arquivo: true };
  const V = '(?:ler|leia|lê|le|lei)';
  if (new RegExp('^' + V + '(?:\\s+(?:isso\\s+)?em\\s+voz\\s+alta)?\\s*(?:o\\s+)?(?:que\\s+(?:eu\\s+)?copiei|texto\\s+copiado|copiado|isso\\s+que\\s+copiei|(?:a\\s+)?(?:area|área)\\s+de\\s+transfer[eê]ncia|clipboard)?$', 'i').test(t) && /voz\s+alta|copi|transfer|clipboard/i.test(t)) return { clip: true };
  let m = t.match(new RegExp('^' + V + '\\s+(?:isso\\s+)?(?:em\\s+voz\\s+alta|texto)\\s*[:\\-–]?\\s*(.+)$', 'i'));
  if (!m) m = t.match(new RegExp('^' + V + '\\s*:\\s*(.+)$', 'i'));
  if (m && m[1].trim()) return { texto: m[1].trim().slice(0, 6000) };
  return null;
}
// "voz ligar/desligar", "voz em inglês", "voz japonês", "voz teste"
// "ativar cursores", "desligar cursores personalizados", "cursor normal"...
function parseCursor(text) {
  const t = norm(text).replace(/-/g, ' ');
  if (/^(?:desativ\w*|desligu?\w*|tir\w*|pare\w*|parar)\s+(?:os\s+|o\s+)?cursor(?:es)?(?:\s+(?:personalizad\w+|do\s+du ?du|da\s+barra|custom))?$/.test(t)
    || /^cursor(?:es)?\s+(?:normal|normais|padrao|do windows)$/.test(t) || /^cursor(?:es)?\s+(?:off|desligad\w+|desativad\w+)$/.test(t)) return { on: false };
  if (/^(?:ativ\w*|ligu?\w*|lig\w*|coloc\w*|usar|use)\s+(?:os\s+|o\s+)?cursor(?:es)?(?:\s+(?:personalizad\w+|do\s+du ?du|da\s+barra|custom))?$/.test(t)
    || /^cursor(?:es)?\s+(?:on|ligad\w+|ativad\w+|personalizad\w+)$/.test(t)) return { on: true };
  return null;
}
// "tokens da claude", "uso da claude", "gasto da ia", "quanto gastei de claude"
// ================= conversa com o Du-Du (via API da Claude, com resumo para gastar pouco) =================
function parseConversa(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim();
  if (/^(?:(?:vamos|bora|quero|podemos|vem)\s+)?(?:conversar|bater (?:um )?papo|modo (?:conversa|papo)|conversa comigo|fala comigo|conversar comigo)$/.test(t)) return { tipo: 'ligar' };
  if (/^(?:parar de conversar|chega de (?:papo|conversa)|sair do modo (?:conversa|papo)|desligar (?:o )?modo (?:conversa|papo)|modo (?:conversa|papo) (?:off|desligar|desligado))$/.test(t)) return { tipo: 'desligar' };
  { const q = t.match(/^(?:lembrar|guardar|manter|usar) (?:so |apenas )?(\d{1,2}) (?:trocas?|mensagens?)(?: (?:inteiras?|da conversa))?$/); if (q && +q[1] <= 10) return { tipo: 'trocas', n: +q[1] }; }
  if (/^(?:esquecer|limpar|apagar|zerar) (?:a |essa |nossa )?(?:conversa|papo)$/.test(t)) return { tipo: 'esquecer' };
  if (/^(?:resumo da conversa|resumir (?:a )?conversa|do que (?:a gente|nos) (?:falou|conversou)|o que (?:a gente|nos) (?:falou|conversou))$/.test(t)) return { tipo: 'resumo' };
  return null;
}

// ================= lista de comandos por assunto ("lista som") =================
const CATALOGO = [["Abrir e fechar", [["abrir Bleach volume 3", "abre o mangá no leitor"], ["abrir discord", "abre apps, jogos e sites"], ["fechar discord", "fecha o programa (pergunta antes, se configurado)"], ["forçar fechar rocket league", "fecha à força"], ["fechar tudo", "fecha o que o Du-Du abriu"], ["confirmar ao fechar sempre | automático | nunca", "pergunta antes de fechar?"]]], ["Lembretes e avisos", [["lembrar de pagar a luz amanhã às 9", "lembrete"], ["me lembrar de ler 30 minutos de Bleach", "meta diária"], ["me avise sobre o trabalho 14h", "aviso único; avisa também 5 ou 10 min antes"], ["me avise do almoço em 20 minutos", "aviso daqui a pouco"], ["avisos marcados", "lista os avisos únicos"], ["cancelar aviso do trabalho", "cancela um aviso (ou: cancelar avisos)"], ["ativar beber água | pausar beber água", "liga/desliga um lembrete existente"], ["avisar 10 min antes", "antecedência dos avisos de horário e dos marcados"], ["timer 10 minutos", "timer solto"], ["cronômetro", "cronômetro"]]], ["Foco e tempo", [["foco 25 pausa 5", "pomodoro"], ["modo foco 50 com chuva", "foco + Spotify baixinho + som ambiente"], ["sair do modo foco", "encerra o foco"], ["status do foco", "como está o foco"], ["resumo do dia", "resumo do dia"], ["dormir 45", "som para dormir (‘cancelar sono’ cancela)"]]], ["Trabalho, folga e tarefas", [["trabalho 9h", "hora de começar o trabalho"], ["trabalho termina às 18h", "fim do trabalho"], ["folga das 18h às 23h", "horário de folga (todos os dias)"], ["folga de segunda a sexta das 18h às 24h", "dias específicos"], ["folga sexta a partir das 17h", "só a partir de uma hora"], ["folga sábado e domingo o dia todo", "dia inteiro"], ["sem folga domingo", "tira a folga do dia"], ["folga", "mostra como está (‘folga padrão’ reseta)"], ["pausa 12h às 13h almoço", "pausa do dia"], ["abrir folga", "janela do horário"], ["tarefa estudar inglês", "anota tarefa"], ["tarefas", "lista as tarefas"], ["feito 2", "marca como feita"], ["ao começar o trabalho ativar modo desenho", "modo automático na hora do trabalho"], ["ligar a guarda | desligar a guarda", "guarda de foco (hoje desligada)"], ["liberar 2h", "libera a guarda por um tempo"]]], ["Sons e música", [["som chuva", "som de fundo"], ["chuva 50", "volume do som"], ["parar som em 30 minutos", "desliga depois de um tempo"], ["mixer de sons", "abre o mixer"], ["salvar preset estudo | preset estudo", "presets de sons"], ["spotify", "abre o player do Spotify"], ["pausar | tocar | pular música | música anterior", "controle do Spotify"], ["curtir | salvar", "curte a música atual"], ["tocar aleatório rosalia no spotify", "toca aleatório"], ["spotify minimizar", "player em faixa fina (e ‘spotify maximizar’)"], ["cor da música", "tema segue a capa"]]], ["Aparência", [["estilo jojo", "troca o estilo da barra"], ["cor rosa", "cor do tema"], ["cor do olho verde", "cor do olho"], ["me surpreende", "estilo aleatório"], ["estilo por horário", "estilo muda conforme a hora"], ["aparência", "mostra o estilo atual"], ["wallpaper de chuva", "busca papel de parede"], ["wallpaper do momento", "tema pela hora do dia"], ["ativar cursores | desativar cursores", "cursores personalizados"], ["modo companheiro", "Du-Du no canto da tela"], ["companheiro esquerdo | direito | pequeno | médio | grande", "ajusta o companheiro"]]], ["Diário", [["abrir diário", "abre o diário"], ["diário hoje | diário ontem", "o que foi registrado"], ["querido diário hoje foi ótimo", "escreve uma entrada"], ["diário buscar bleach", "procura nas entradas"], ["diário automático ligar | desligar", "registro automático"], ["resumo do dia no diário", "escreve o resumo"], ["diário papel pautado | diário letra manuscrita", "aparência do diário"]]], ["Voz", [["voz ligar | voz desligar", "liga ou desliga a fala"], ["fala em português e japonês", "fala nos dois (ou só ‘japonês’, ‘inglês’)"], ["voz infantil | voz killua | voz mais rápida | voz mais lenta", "tom da voz"], ["voz gohan | voz fish", "voz do Fish Audio (2ª voz; precisa de fishKey e fishVoz no config.json)"], ["voz local", "voz que roda no seu PC (grátis; configure em Aparência > Voz). Se o servidor estiver desligado, cai no Fish e no ElevenLabs"], ["voz do windows | voz eleven", "motor da voz"], ["ler o que copiei", "lê o texto copiado em voz alta"], ["teste voz", "testa a fala"]]], ["Computador e IA", [["estudar o livro <nome do pdf> | consultar nos livros <assunto> | livros | esquecer livro <nome>", "biblioteca de PDFs: lê o livro uma vez e depois você consulta por página, mesmo sem API"], ["memoriza que eu gosto de X | o que você sabe de mim | esquece 2 | esquece tudo", "ensina o Dudu: os fatos entram nas conversas dele (até 40)"], ["gemini | claude | ollama", "troca a IA do Du-Du pelo nome (também “usar gemini”, “ia claude”); “api” mostra qual está em uso; “ia automático” volta ao config.json"], ["proativo listar | proativo ligar | proativo desligar", "o Du-Du avisa sozinho: muito tempo de jogo (3 h), de PC sem pausa (2 h) e madrugada (depois de 00:30), sem usar IA"], ["proativo jogo desligar | proativo uso ligar | proativo noite desligar", "liga ou desliga cada aviso"], ["steam com flags", "fecha a Steam e reabre com -cef-enable-debugging -dev (para depurar temas do Millennium)"], ["volume 40 | mutar", "volume do PC"], ["captura de tela", "tira um print"], ["desligar o pc em 30 minutos", "desligamento programado"], ["pasta downloads", "abre uma pasta"], ["status ia | ia ligar | ia desligar", "IA local"], ["tokens da claude | uso da claude", "tokens e gasto da IA da Claude no mês"], ["conversar | parar de conversar", "papo com o Du-Du pela Claude"], ["esquecer a conversa | resumo da conversa", "limpa ou mostra o resumo do papo"], ["lembrar 2 trocas", "quantas trocas inteiras ele guarda (o resto vira resumo)"], ["olhar minha tela", "a Claude olha a tela e comenta o que você faz"], ["cala a boca", "para de falar agora e fica quieto nas respostas dos comandos"], ["pode falar", "volta a falar nas respostas"], ["falar o resumo do dia", "o Du-Du resume o seu dia (pelo diário) e fala"], ["resumo do dia às 21h", "fala o resumo sozinho todo dia nesse horário (padrão 20h; “resumo do dia desligar” para)"], ["ler a tela e comentar", "lê o texto da tela em voz alta e, no fim, dá uma opinião curta"], ["comentar a música agora", "o Du-Du comenta a música que está tocando (Spotify ou YouTube)"], ["comentar música 30%", "nos comentários aleatórios, em 30% das vezes ele comenta a música em vez da tela"], ["comentar música desligar", "para de comentar a música ao acaso"], ["ler a tela em japonês", "olha a tela, traduz para japonês e lê em japonês (o português aparece embaixo)"], ["ler a tela | resumir a tela", "lê em voz alta o texto principal da tela, ou resume"], ["voz aleatória automática", "a cada dia sorteia sozinho a chance de falar, entre 40% e 80%"], ["voz aleatória diária 20 a 60", "o mesmo, com a faixa que você escolher"], ["voz aleatória 40%", "fala só em parte das vezes; nas outras só escreve e o balão fica mais tempo na tela"], ["voz aleatória desligar", "volta a falar sempre"], ["ligar comentários da tela a cada 20 a 40 min", "comenta sozinho, aleatório, na faixa que você escolher"], ["desligar comentários da tela | ver comentários da tela", "desliga ou mostra o estado"], ["modelo leve | modelo grande | modelo automático", "escolhe o modelo da IA"], ["350 + 10%", "contas"], ["fixar modo jogo | favoritos", "atalhos fixos na barra"], ["orçamento de voz 1500", "média diária de caracteres da voz: passou dela, o Du-Du fala menos no resto do dia (sem número = ver; “orçamento de voz automático” = saldo ÷ dias até renovar)"], ["limpar histórico", "apaga o histórico de comandos da barra (seta ↑ e sugestões recentes); favoritos e comandos continuam"], ["ajuda | comandos", "exemplos rápidos"]]]];
const _TERMO_PROIBIDO = new Set(['estilos', 'estilo', 'temas', 'visuais', 'comandos', 'todos', 'tudo', 'avisos', 'lembretes', 'modos']);
function achaComandos(termo) {
  const k = fold(termo).trim(); if (!k) return [];
  const out = [];
  for (const [cat, its] of CATALOGO) for (const [c, d] of its) if (fold(c + ' ' + d + ' ' + cat).includes(k)) out.push({ cmd: c, desc: d, cat });
  return out;
}
// "lista som" | "listar spotify" | "lista de comandos de foco" | "comandos de voz" -> { termo, n }
function parseListaCmd(text) {
  const t = fold(text).replace(/[.!?]+$/, '').trim(); let m;
  if (!(m = t.match(/^(?:listar|lista|liste|mostrar|mostra|ver)(?: os| as)?(?: (?:de )?comandos?)?(?: (?:de|do|da|dos|das|sobre|para|pra|com))? (.+)$/)) && !(m = t.match(/^comandos? (?:de |do |da |sobre )?(.+)$/))) return null;
  const termo = m[1].trim().replace(/^(?:de|do|da|dos|das) /, '');
  if (!termo || termo.length < 2 || _TERMO_PROIBIDO.has(termo) || /^(?:de |os |todos )?comandos$/.test(termo)) return null;
  const n = achaComandos(termo).length; return n ? { termo, n } : null;
}

// ================= estruturas dos comandos (a barra completa sozinha) =================
// [x] = lacuna a preencher. A barra sugere a estrutura, seleciona a primeira lacuna e, conforme você digita, completa o resto.
const ESTRUTURAS = [
  ['tocar [música] no spotify', 'spotify'], ['tocar álbum [álbum]', 'spotify'], ['tocar playlist [playlist]', 'spotify'], ['tocar artista [artista]', 'spotify'], ['música aleatória do [artista]', 'spotify'],
  ['som [som]', 'som'], ['volume do som [0-100]', 'som'], ['parar som em [minutos] minutos', 'som'],
  ['modo foco [minutos] com [som]', 'foco'], ['foco [minutos] pausa [minutos]', 'foco'], ['modo [modo]', 'modo'],
  ['abrir [programa ou jogo]', 'abrir'], ['fechar [programa]', 'fechar'], ['pesquisar [termo] no [site]', 'site'],
  ['lembrar de [assunto] amanhã às [hora]', 'lembrete'], ['me avise sobre [assunto] [hora]h', 'aviso'], ['timer [minutos] min', 'timer'],
  ['estilo [nome]', 'aparência'], ['wallpaper de [tema]', 'papel de parede'],
  ['diário [texto]', 'diário'], ['diário buscar [palavra]', 'diário'],
  ['volume [0-100]', 'pc'], ['pasta [nome]', 'pc'], ['desligar o pc em [minutos] minutos', 'pc'],
  ['voz [português|japonês|inglês]', 'voz'], ['companheiro [esquerdo|direito]', 'companheiro'],
  ['saldo da claude [valor]', 'claude'], ['ligar comentários da tela a cada [min] a [max] min', 'tela']
];
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ESTR_TOK = ESTRUTURAS.map(([t, tag]) => { const tk = []; t.split(/(\[[^\]]+\])/).forEach((p) => { if (p) tk.push({ slot: /^\[/.test(p), s: p }); }); return { t, tag, tk }; });
// completa o que foi digitado seguindo a estrutura; devolve o texto completo (com as lacunas restantes) ou null
function estruturaCompleta(q, E) {
  const qn = fold(q); let pos = 0; const tk = E.tk;
  for (let j = 0; j < tk.length; j++) {
    const t = tk[j], rest = () => tk.slice(j + 1).map((x) => x.s).join('');
    if (!t.slot) {
      const f = fold(t.s), r = qn.slice(pos);
      if (f.startsWith(r)) { if (j === 0 && r.length < 2) return null; return q.slice(0, pos) + t.s + rest(); }   // terminou dentro de um trecho fixo
      if (!r.startsWith(f)) return null;
      pos += f.length; continue;
    }
    const nx = tk[j + 1], r = qn.slice(pos);
    if (!nx) return r.trim() ? null : q.slice(0, pos) + t.s;   // estrutura já preenchida
    if (!r.trim()) return q.slice(0, pos) + t.s + rest();       // pronto para preencher esta lacuna
    const idx = qn.indexOf(fold(nx.s).replace(/^\s+/, ' '), pos + 1);
    if (idx < 0) {                                              // ainda digitando a lacuna: completa o resto
      const nf = fold(nx.s); let k = 0;
      for (let n = Math.min(nf.length - 1, r.length - 1); n >= 2; n--) if (r.endsWith(nf.slice(0, n))) { k = n; break; }   // já digitou o começo do trecho seguinte (ex.: " no")
      return q.slice(0, q.length - k).replace(/\s+$/, k ? '' : '') + rest();
    }
    pos = idx;
  }
  return null;
}
// q vazio -> as estruturas que você mais usa (pelo início do comando); senão as que completam o texto
function estruturaSug(q, uso, max) {
  max = max || 3; uso = uso || {}; const raw = String(q || '').replace(/^\s+/, ''), out = [], seen = new Set();
  if (!raw.trim()) {
    const sc = (E) => { const p = fold(E.tk[0].s).trim(); let n = 0; for (const k of Object.keys(uso)) if (fold(k).startsWith(p)) n += uso[k].n || 0; return n; };
    return ESTR_TOK.map((E, i) => ({ E, i, n: sc(E) })).sort((a, b) => (b.n - a.n) || (a.i - b.i)).slice(0, max).map(({ E }) => ({ label: E.t, cmd: E.t, fill: E.t, tag: E.tag, tpl: true }));
  }
  for (const E of ESTR_TOK) {
    const f = estruturaCompleta(raw, E);
    if (f && f !== raw && !seen.has(f)) { seen.add(f); out.push({ label: f, cmd: f, fill: f, tag: E.tag, tpl: true }); if (out.length >= max) break; }
  }
  return out;
}

// "cala a boca": para de falar agora e não fala mais nas respostas de comandos; "pode falar" volta
// "orçamento de voz" (mostra) | "orçamento de voz 1500" | "orçamento de voz automático" -> média diária de caracteres do ElevenLabs; passou dela, a chance de falar cai
function parseOrcVoz(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim(); let m;
  if (!/^(?:orcamento|media|limite) (?:diari[oa] )?(?:de |da )?(?:voz|fala|caracteres)(?: diari[oa])?\b/.test(t)) return null;
  if (/\b(?:automatic[oa]|auto|padrao|sozinho)\b/.test(t)) return { auto: true };
  if ((m = t.match(/(\d[\d.]*)\s*(?:k|mil)?\b/))) { let n = +m[1].replace(/\./g, ''); if (/\d\s*(?:k|mil)\b/.test(t) && n < 100) n *= 1000; if (n >= 100 && n <= 100000) return { n }; }
  return { ver: true };
}
// "limpar histórico" | "apagar pesquisas" | "limpar o histórico da barra" -> apaga só o histórico de comandos da barra (seta ↑ e sugestões recentes); favoritos e estruturas ficam
const parseLimparHist = (text) => /^(?:limpar|limpa|apagar|apaga|zerar|zera)\s+(?:todo\s+)?(?:o\s+|os\s+|as\s+)?(?:historico|pesquisas?|buscas?|comandos recentes|recentes)(?:\s+(?:da|de)\s+(?:barra|comandos|pesquisas?|buscas?))?$/.test(norm(text));
function parseCalar(text) {
  const t = norm(text).replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:cala(?:r)?(?: a)? boca|cala a boca (?:du ?du|dudu)|cale se|cala se|fica quieto|fique quieto|fica calado|fique calado|silencio|modo silencio|chega de falar|para de falar|pare de falar|nao fala mais|nao fale mais)$/.test(t)) return { on: true };
  if (/^(?:pode falar|pode voltar a falar|volta a falar|volte a falar|fala de novo|fale de novo|tira o silencio|pode falar de novo|desligar silencio|sair do silencio)$/.test(t)) return { on: false };
  return null;
}

// resumo do dia falado: "falar o resumo do dia" (agora), "resumo do dia às 21h" (horário automático), "resumo do dia desligar"
function parseResumoFalado(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim(); let m;
  if (/^(?:falar|fala|fale|ler|le|leia|me conta|conta|me fala|me fale)(?: o| meu| pra mim o| pra mim meu)? (?:resumo(?: do dia)?|dia)(?: falado)?$|^resumo(?: do dia)? falado$/.test(t)) return { agora: true };
  if (!/^(?:resumo(?: do dia)?(?: falado)?(?: automatico)?|(?:ligar|liga|ativar|ativa|desligar|desliga|desativar|desativa|parar) (?:o )?resumo(?: do dia)?(?: falado| automatico)?)\b/.test(t)) return null;
  if (!/falado|automatico|\b(?:as|a)\s+\d|\bdesligar|\bdesliga|\bdesativ|\bparar|\bligar|\bliga\b|\bativ/.test(t)) return null;
  if (/\b(?:desligar|desliga|desativar|desativa|parar|off)\b/.test(t)) return { on: false };
  if ((m = t.match(/(?:as|a)\s+(\d{1,2})(?:h(\d{2})|\s+(\d{2}))?\s*(?:h|horas?)?$/))) { const h = +m[1], mi = +(m[2] || m[3] || 0); if (h > 23 || mi > 59) return { erro: 'hora' }; return { on: true, h, min: mi }; }
  return { on: true };
}

// VPN: "minha vpn está ligada?", "diagnóstico da vpn", "avisar a vpn nos jogos / não avisar"
function parseVpn(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim();
  if (!/\bvpn\b/.test(t)) return null;
  if (/diagnostic|adaptador|detalhe/.test(t)) return { diag: true };
  if (/^(?:(?:minha|a) )?vpn (?:ta|esta|estah) (?:ligada|ativa|on|conectada)$|^(?:checar|checa|ver|veja|verificar|verifica|testar|teste|testa) (?:a |minha )?vpn$|^vpn$/.test(t)) return { agora: true };
  if (/avis|jogo/.test(t)) {
    if (/\b(?:desligar|desliga|desativar|desativa|parar|para|nao)\b/.test(t)) return { on: false };
    if (/\b(?:ligar|liga|ativar|ativa|avisar|avisa|aviso)\b/.test(t)) return { on: true };
  }
  return null;
}

// Reddit: "reddit link" (usa o link copiado), "ver o reddit agora", "reddit a cada 1 hora", "reddit desligar/ligar"
function parseReddit(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim(); let m;
  if (!/\breddit\b/.test(t)) return null;
  if (/\b(?:link|feed|rss|url)\b/.test(t) && /(?:usar|use|salvar|salva|guardar|guarda|configurar|configura|definir|define|colar|cola|area de transferencia|copiei|copiado)/.test(t)) return { link: true };
  if ((m = t.match(/a cada (?:(\d+) ?(min|minutos?|h|horas?)|hora)/))) { const n = m[1] ? +m[1] * (/^h/.test(m[2]) ? 60 : 1) : 60; if (n < 5 || n > 1440) return { erro: 'min' }; return { min: n }; }
  if (/\b(?:desligar|desliga|desativar|desativa|parar|para)\b/.test(t)) return { on: false };
  if (/\b(?:ligar|liga|ativar|ativa)\b/.test(t)) return { on: true };
  if (/(?:ver|veja|checar|checa|verificar|verifica|olhar|olha|tem|chegou|chegaram|novas?|novo|mensagens?|notificac)/.test(t)) return { agora: true };
  return null;
}

// League of Legends: "comentários do lol desligar/ligar", "analisa a composição", "qual minha função", "dica de build"
function parseLol(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim();
  { const m = t.match(/^(?:eu )?(?:(?:estou|to|tou) jogando|estou|to|tou|vou|sou|vou ficar|vou jogar|jogando)(?: de| no| na| como)? (top|topo|jungle|jungler|selva|mid|bot|bottom|adc|suporte|support|sup)(?: no lol| no league| hoje| agora)?$/);
    if (m) { const k = m[1]; return { pos: /^(?:top|topo)$/.test(k) ? 'TOP' : /^(?:jungle|jungler|selva)$/.test(k) ? 'JUNGLE' : k === 'mid' ? 'MIDDLE' : /^(?:bot|bottom|adc)$/.test(k) ? 'BOTTOM' : 'UTILITY' }; } }
  if (/\b(?:mayhem|cartinhas?|augments?)\b/.test(t) || (/\bcartas?\b/.test(t) && /\b(?:lol|league|aram)\b/.test(t))) return { cartas: true };
  if (!/\b(?:lol|league(?: of legends)?)\b/.test(t) && !/\b(?:composicao inimiga|composicao do time|minha funcao|funcao do meu (?:campeao|boneco))\b/.test(t)) return null;
  if (/\b(?:cala|calar|quieto|quieta|silencio|chega|para de falar|pare de falar|nao fale|nao fala)\b/.test(t) && /\b(?:lol|league)\b/.test(t)) return { mudo: true };
  if (/\b(?:pode falar|volta a falar|voltar a falar|pode comentar)\b/.test(t) && /\b(?:lol|league)\b/.test(t)) return { mudo: false };
  if (/\b(?:comentario|comentarios|aviso|avisos|dicas|comentar)\b/.test(t)) {
    if (/\b(?:desligar|desliga|desativar|desativa|parar|para|nao)\b/.test(t)) return { on: false };
    if (/\b(?:ligar|liga|ativar|ativa)\b/.test(t)) return { on: true };
  }
  if (/composicao|analis|minha funcao|funcao do meu|\bbuild\b|\bdica\b|\bitens?\b/.test(t)) return { agora: true };
  return null;
}


// Rocket League (comentário por tela): "comentários do rocket league ligar/desligar", "quieto no rocket league", "comenta o placar do rocket league"
function parseRl(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim();
  if (t.length > 90 || !/\b(?:rocket ?league|rl)\b/.test(t)) return null;
  if (/\b(?:cala|calar|quieto|quieta|silencio|chega|para de falar|pare de falar|nao fale|nao fala)\b/.test(t)) return { mudo: true };
  if (/\b(?:pode falar|volta a falar|voltar a falar|pode comentar)\b/.test(t)) return { mudo: false };
  if (/\b(?:comentario|comentarios|aviso|avisos|dicas|comentar)\b/.test(t)) {
    if (/\b(?:desligar|desliga|desativar|desativa|parar|para|nao)\b/.test(t)) return { on: false };
    if (/\b(?:ligar|liga|ativar|ativa)\b/.test(t)) return { on: true };
  }
  if (/\b(?:comenta|comente|olha|olhe|analisa|analise|ve|veja)\b/.test(t) && /\b(?:placar|tela|partida|agora|resultado)\b/.test(t)) return { agora: true };
  return null;
}

// Correção de inglês: "corrigir inglês: <frase>", "corrigir o inglês copiado", "modo inglês ligar/desligar"
function parseIngles(text) {
  const raw = String(text || ''), t = norm(raw).replace(/[.!?]+$/, '').trim(); let m;
  if (/\b(?:ver|mostrar|abrir|historico|lista)\b/.test(t) && /\b(?:correcoes|historico)\b/.test(t) && /\b(?:ingles|english)\b/.test(t) && t.length < 60) return { ver: true };
  if (/\bmodo (?:de )?(?:correcao (?:de |do )?)?(?:ingles|english)\b|\b(?:ingles|english) modo\b/.test(t) && t.length < 60) return { modo: !/\b(?:desligar|desliga|desativar|desativa|sair|parar|para|off)\b/.test(t) };
  if (/\b(?:corrig|arrum|revis|ajeit)\w*\b/.test(t) && /\b(?:ingles|english)\b/.test(t) && /(?:transferencia|copiei|copiado|clipboard|colei)/.test(t)) return { clip: true };
  if ((m = raw.match(/^\s*(?:corrig|arrum|revis|ajeit|melhor)\w*[^:\n]{0,40}?(?:ingl[eê]s|english|frase)[^:\n]{0,30}[:\n]\s*([\s\S]+)$/i))) return { texto: m[1].trim() };
  return null;
}

// comentários sobre a música (Spotify / YouTube): "comentar a música agora", "comentar música 40%", "comentar música desligar"
function parseMusicaCom(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim();
  if (!/^(?:comentar|comenta|comente|comentarios?|fale|fala|falar|diga|diz|opina|opine) (?:d[ae] |sobre |sobre a |sobre minha |a |minha |essa |esta |desta |dessa |da )?musicas?\b/.test(t) && !/^(?:o que )?(?:voce )?(?:acha|achou) d[ae]sta? musica$/.test(t) && !/^(?:o que )?(?:voce )?(?:acha|achou) da musica$/.test(t)) return null;
  if (/\b(?:desligar|desliga|desativar|desativa|parar|off|nunca)\b/.test(t)) return { on: false };
  const m = t.match(/(\d{1,3})\s*(?:%|por ?cento|porcento)?\s*$/);
  if (m) { const n = +m[1]; return (n < 1 || n > 100) ? { erro: 'faixa' } : { on: true, chance: n }; }
  if (/\b(?:ligar|liga|ativar|ativa|on|ao acaso|aleatori)/.test(t)) return { on: true };
  return { agora: true };
}

// voz aleatória: às vezes fala, às vezes só escreve (o balão fica até você fechar)
function parseVozAlea(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim(); let m;
  if (!/^(?:voz|falar|fala) aleatori/.test(t)) return null;
  if (/\b(?:desligar|desliga|desativar|desativa|parar|off)\b/.test(t)) return { on: false };
  if (/\b(?:diaria|diariamente|automatic[ao]|todo dia|sorteada|muda sozinha)\b/.test(t)) {   // a chance muda sozinha a cada dia, dentro de uma faixa (padrão 30 a 80)
    const r = t.match(/(\d{1,3})\s*(?:%|por ?cento)?\s*(?:a|ate|e|-)\s*(\d{1,3})/);
    let lo = r ? +r[1] : 40, hi = r ? +r[2] : 80; if (lo > hi) { const q = lo; lo = hi; hi = q; }
    if (lo < 1 || hi > 99) return { erro: 'faixa' };
    return { on: true, auto: { min: lo, max: hi } };
  }
  m = t.match(/(\d{1,3})\s*(?:%|por ?cento|porcento)?\s*$/);
  const n = m ? +m[1] : null;
  if (n != null && (n < 1 || n > 99)) return { erro: 'faixa' };
  return Object.assign({ on: true }, n != null ? { chance: n } : {});
}

// comentários da tela (a Claude olha um print e comenta)
// devolve { agora:true } | { on:bool, min?, max? } | { faixa:{min,max} } | { ver:true } | null
function parseEspiar(text) {
  const t = norm(text).replace(/[.!?]+$/, '').trim(); let m;
  if (!t || t.length > 90) return null;
  const T = '(?:a |minha |da |na )?(?:minha )?tela';
  if (new RegExp('^(?:(?:pode |quero que (?:voce )?|vem )?(?:olhar|olha|ver|veja|comentar|comenta|comente|espiar|espia|espie) (?:a |na |da |de )?(?:minha )?tela(?: agora)?|(?:o que|oq) (?:voce )?(?:acha|achou|vê|ve|esta vendo|ta vendo) (?:da|na|de) (?:minha )?tela|(?:o que|oq) (?:eu )?(?:to|estou|tou) fazendo|(?:comenta|comente) (?:o que eu (?:to|estou) fazendo|minha tela)|olha (?:aqui|isso)(?: ai)?)$').test(t)) return { agora: true };
  if (/^(?:(?:pode |quero que (?:voce )?)?(?:olhar|olha|ver|veja|comentar|comenta|comente|avaliar|avalia|avalie) (?:o |a )?(?:meu |minha )?(?:desenho|arte|ilustracao|rascunho|traco|pintura)(?: agora)?|(?:o que|oq) (?:voce )?(?:acha|achou) d[oa] (?:meu |minha )?(?:desenho|arte|ilustracao|rascunho|pintura))$/.test(t)) return { agora: true };
  if (/^(?:(?:pode |quero que (?:voce )?)?(?:comentar|comenta|comente|olhar|olha|ver|veja) (?:o |esse |este )?(?:video|youtube|filme|stream|live)(?: agora)?|(?:o que|oq) (?:voce )?(?:acha|achou|esta rolando|ta rolando) (?:d[oa]|n[oa]|desse|deste|nesse|neste) (?:esse |este |meu )?(?:video|youtube|filme|stream|live)|(?:o que|oq) (?:esta|ta) rolando(?: no video)?)$/.test(t)) return { agora: true };
  if (/^(?:ler|le|leia|traduzir|traduz|traduza) (?:a |minha )?tela (?:em|pra|para|no|p) (?:o )?japones(?: e (?:ler|falar|le))?$|^(?:traduzir|traduz|traduza) (?:a |minha )?tela (?:pra|para|em|p) (?:o )?japones e (?:ler|falar|le)$|^(?:ler|le|leia) (?:a |minha )?tela (?:traduzida )?(?:em|pra|para) japones$/.test(t)) return { agora: true, modo: 'ja' };
  if (/^(?:ler|le|leia) (?:a |minha )?tela e (?:comentar|comenta|comente|opinar|opina|opine|dar (?:uma )?opiniao|dar um feedback)(?: (?:o texto|sobre))?$|^(?:ler|le|leia) e (?:comentar|comenta|comente) (?:a |minha )?tela$/.test(t)) return { agora: true, modo: 'lercom' };
  if (/^(?:ler|le|leia|lê) (?:em voz alta )?(?:o texto d[ae] |o que (?:esta|ta) (?:escrito )?n[ae] )?(?:minha |a )?tela(?: em voz alta)?$|^(?:le|ler|leia) (?:pra|para) mim (?:a |o que (?:esta|ta) n[ae] )?(?:minha )?tela$|^o que (?:esta|ta) escrito (?:n[ae] )?(?:minha )?tela$/.test(t)) return { agora: true, modo: 'ler' };
  if (/^(?:resumir|resume|resuma|resumo d[ae]) (?:a |minha )?tela$/.test(t)) return { agora: true, modo: 'resumir' };
  if (/^(?:ver|status|como esta|quando) (?:os )?(?:comentarios?|olhar) (?:da |de |na )?tela$/.test(t) || /^comentarios? (?:da|de) tela(?: status)?$/.test(t)) return { ver: true };
  const faixa = (x) => { const r = x.match(/(?:a cada|entre|de) (\d{1,3})\s*(?:a|e|ate|-)\s*(\d{1,3})\s*(h|hora|horas|min|mins|minutos?)\b/); if (!r) return null; const k = /^h/.test(r[3]) ? 60 : 1; let lo = +r[1] * k, hi = +r[2] * k; if (lo > hi) [lo, hi] = [hi, lo]; if (lo < 5 || hi > 1440) return null; return { min: lo, max: hi }; };
  m = t.match(/^(ligar|liga|ativar|ativa|desligar|desliga|desativar|desativa|parar|para)(?: de)? (?:os )?(?:comentarios?|olhar|espiar|comentar)(?: (?:da|de|na|sobre a|sobre minha))? ?(?:minha )?tela(?: aleatori\w+| de vez em quando)?(.*)$/);
  if (m) { const on = /^(ligar|liga|ativar|ativa)$/.test(m[1]); const f = on ? faixa(m[2] || '') : null; return Object.assign({ on }, f || {}); }
  m = t.match(/^(?:comentar|comenta|comente|olhar|olha|espiar) (?:a |na |minha )?(?:minha )?tela (?:de vez em quando|aleatoriamente|as vezes)(.*)$/);
  if (m) return Object.assign({ on: true }, faixa(m[1] || '') || {});
  m = t.match(/^(?:comentarios?|olhar|comentar|espiar)(?: da| de| a| na)? tela (?:a cada|entre|de) .*$/);
  if (m) { const f = faixa(t); if (f) return { faixa: f, on: true }; }
  return null;
}

const parseUsoClaude = (text) => {
  const t = norm(text).replace(/[$]/g, ' ').replace(/\s+/g, ' ').trim(); let m;
  if ((m = t.match(/^(?:saldo|credito|creditos|orcamento) (?:da |de |na )?(?:claude|api|ia) (?:e |de |agora e )?(?:us )?(\d{1,5}(?:[.,]\d{1,2})?)(?: dolares?| usd| reais)?$/)) || (m = t.match(/^(?:recarreguei|coloquei|comprei|botei) (?:us )?(\d{1,5}(?:[.,]\d{1,2})?)(?: dolares?| usd)? (?:de |na |em )?(?:creditos? |saldo )?(?:na |da |de )?(?:claude|api)$/))) return { valor: parseFloat(m[1].replace(',', '.')) };
  if (/^(?:zerar|resetar|reiniciar) (?:a )?(?:contagem|tokens|gasto|saldo) (?:da |de |na )?(?:claude|api|ia)$/.test(t)) return { reset: true };
  if (/^(?:(?:tokens|uso|gasto|consumo|saldo|creditos) (?:da |de |do |na )?(?:claude|api|ia(?: da claude)?)|quanto (?:eu )?(?:gastei|usei|resta|sobrou|sobra)(?: de| da| do| na)? (?:tokens |credito |creditos )?(?:da |de |do )?(?:claude|api|ia))$/.test(t)) return { ver: true };
  return null;
};
function parseVoz(text) {
  const fr = String(text || '').trim().match(/^(?:teste|testar)\s+(?:de\s+|a\s+)?voz(?:\s*[:\-–]\s*|\s+)?(.*)$/i);   // "teste voz" ou "teste voz <frase>"
  if (fr) return { teste: true, frase: fr[1].trim().slice(0, 200) || null };
  const t = norm(text).replace(/-/g, ' ').trim();
  if (/^(?:(?:fala|fale|falar) (?:em |nos? |com )?(?:portugues e (?:em )?japones|japones e (?:em )?portugues|os dois idiomas|dois idiomas|ptbr e jp)|voz (?:em |de |do |no )?(?:portugues e (?:em )?japones|japones e (?:em )?portugues|bilingue|dois idiomas|os dois idiomas))$/.test(t)) return { lang: 'ptja', on: true };
  let m = t.match(/^(?:(?:fala|fale|falar) (?:em |no )?|voz (?:em |de |do |no )?)(portugues|ingles|japones)$/);
  if (m) return { lang: { portugues: 'pt', ingles: 'en', japones: 'ja' }[m[1]], on: true };
  m = t.match(/^voz (?:do |de |no |pelo |da )?(gohan|fish ?audio|fish)$/);
  if (m) return { motor: 'eleven', provedor: 'fish', on: true };
  if (/^voz (?:do |de |no |pelo |da )?(?:local|no pc|do pc|xtts)$/.test(t)) return { motor: 'eleven', provedor: 'local', on: true };
  m = t.match(/^voz (?:do |no |pelo |da )?(eleven ?labs|eleven|windows)$/);
  if (m) return { motor: m[1] === 'windows' ? 'windows' : 'eleven', on: true };
  m = t.match(/^voz (?:do |de |estilo |tipo )?(killua)$/);
  if (m) return { tom: 'killua', on: true };
  m = t.match(/^voz mais (rapida|lenta)$/);
  if (m) return { tom: m[1] === 'rapida' ? 'rapida' : 'lenta', on: true };
  m = t.match(/^voz (?:mais )?(infantil|crianca|de crianca|fofa|normal|aguda|grave)$/);
  if (m) return { tom: { infantil: 'infantil', crianca: 'infantil', 'de crianca': 'infantil', fofa: 'infantil', normal: 'normal', aguda: 'aguda', grave: 'grave' }[m[1]], on: true };
  if (/^(?:ligar|ativar) (?:a )?voz$|^voz (?:ligar|ligada|ativar|on)$/.test(t)) return { on: true };
  if (/^(?:desligar|desativar) (?:a )?voz$|^voz (?:desligar|desligada|desativar|off)$|^(?:fica|ficar|fique) (?:quieto|quieta|calado|calada)$/.test(t)) return { on: false };
  if (/^voz (?:teste|testar)$|^(?:fala|fale) comigo$/.test(t)) return { teste: true };
  if (/^(?:creditos|saldo|tokens|limite|quanto (?:resta|sobra|falta|tenho)(?: de)?(?: creditos| tokens)?)(?: d[aoe]s? )?(?:voz|eleven ?labs|eleven)?$|^(?:creditos|saldo|tokens) (?:d[aoe] )?(?:voz|eleven ?labs|eleven)$|^quanto (?:resta|sobra|tenho) (?:de |d[aoe] )?(?:voz|eleven ?labs|eleven|creditos|tokens)(?: (?:d[aoe] )?(?:voz|eleven ?labs|eleven))?$/.test(t) && /voz|eleven|creditos|tokens/.test(t)) return { creditos: true };
  if (t === 'voz') return { on: null };
  return null;
}

module.exports = { CATALOGO, parseOrcVoz, parseLimparHist, parseGuarda, parseCompanheiro, parseDiario, parseFechar, traduzFala, parseCursor, parseVoz, parseUsoClaude, parseEspiar, estruturaSug, ESTRUTURAS, parseVozAlea, parseMusicaCom, parseVpn, parseReddit, parseLol, parseRl, parseIngles, parseResumoFalado, parseCalar, parseListaCmd, achaComandos, MARCA_DIN, parseConversa, parseLeitura, lerDocumento, TR_FRASES, parseAparencia, achaEstilo, achaCor, periodo, bucketHora, ehNoite, parseWpMomento, saudacaoFrase, humorSaudacao, parseAjuda, parseAjudaCompleta, AJUDA_EXEMPLOS, parseFavorito, sugestoesVazias, CORES, saudacao, parseSaudacao, parseTour, buildRouterPrompt, comandoSeguro, parseSom, matchSom, parseSpotify, parseFoco, parseModeloIA, parseLembLigar, parseTimerSolto, parseAvisoPontual, parsePomodoro, parseResumo, rankSuggestions, calc, parseSystem, parseWallpaper, wallpaperUrl, WP_SITES, parseModo, parseLembrete, evalExpr, keyOf, norm };
