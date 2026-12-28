'use strict';
/**
 * Achar arquivos no PC (src/main/features/busca-arquivos): índice compacto de nomes, busca, frase → filtros,
 * processo separado (de verdade, com uma pasta de teste) e o comando da barra.
 *   node tests/busca-arquivos.js   (roda também no `npm test`)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
const N = require(path.join(RAIZ, 'src/main/features/busca-arquivos/nucleo'));
const E = require(path.join(RAIZ, 'src/main/features/busca-arquivos/espiar'));
const zlib = require('zlib');
/* arquivos de teste: docx (zip) e pdf feitos aqui mesmo */
function crc32(b) { let c, crc = 0xffffffff; for (let n = 0; n < b.length; n++) { c = (crc ^ b[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function zip(entradas) {
  const locais = [], centrais = []; let off = 0;
  for (const [nome, txt] of entradas) {
    const dados = Buffer.from(txt, 'utf8'), comp = zlib.deflateRawSync(dados), nb = Buffer.from(nome);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8); l.writeUInt32LE(crc32(dados), 14); l.writeUInt32LE(comp.length, 18); l.writeUInt32LE(dados.length, 22); l.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc32(dados), 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(dados.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    locais.push(l, nb, comp); centrais.push(c, nb); off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrais), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entradas.length, 8); e.writeUInt16LE(entradas.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locais, cd, e]);
}
function pdf(texto) { const comp = zlib.deflateSync(Buffer.from(texto, 'latin1')); return Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n4 0 obj<</Length ' + comp.length + '/Filter/FlateDecode>>stream\n'), comp, Buffer.from('\nendstream\nendobj\ntrailer<<>>\n%%EOF')]); }


let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
/* no Windows o disco não diferencia maiúsculas (o índice guarda minúsculas e o realpath devolve o nome certo); no Linux dos testes, tudo em minúsculas */
const WIN = process.platform === 'win32';
const C = (s) => (WIN ? s : s.toLowerCase());
const TMP = path.join(os.tmpdir(), 'dudu-arq-teste-' + process.pid);
fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
const SEP = path.sep;
const poe = (rel, dias) => { const p = path.join(TMP, ...C(rel).split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); if (dias) { const t = (Date.now() - dias * 86400000) / 1000; fs.utimesSync(p, t, t); } return p; };

(async () => {
  console.log('1) Frase → filtros');
  let q = N.interpreta('aquele vídeo do Rocket League da semana passada');
  checa('"aquele vídeo do Rocket League da semana passada" → vídeo, rocket+league, semana passada', q.tipo === 'video' && q.palavras.join(' ') === 'rocket league' && q.desde > 0 && q.ate > q.desde && q.ate <= Date.now(), JSON.stringify(q));
  q = N.interpreta('psd do personagem'); checa('"psd do personagem" → tipo psd, palavra personagem', q.tipo === 'psd' && q.palavras.join() === 'personagem');
  q = N.interpreta('pdf que baixei hoje'); checa('"pdf que baixei hoje" → pdf, desde hoje, sem palavras', q.tipo === 'pdf' && !q.palavras.length && q.desde > Date.now() - 86400000 - 1);
  q = N.interpreta('teste.mp4'); checa('"teste.mp4" fica como palavra (nome exato)', q.palavras[0] === 'teste.mp4' && !q.tipo);

  console.log('2) Varredura e índice');
  poe('Users/Lu/Desktop/teste.mp4', 1);
  poe('Users/Lu/Videos/Rocket League/Replay Insano.mp4', 9);
  poe('Users/Lu/Videos/Rocket League/clipe velho.mp4', 300);
  poe('Users/Lu/Documents/Artes/personagem_final.psd', 3);
  poe('Users/Lu/Documents/Artes/personagem_rascunho.png', 3);
  poe('Users/Lu/Documents/contrato aluguel.pdf', 40);
  poe('Projetos/site/node_modules/lixo/teste.mp4');
  poe('Projetos/site/.git/objects/teste.mp4');
  poe('Windows/System32/teste.mp4');
  poe('Users/Lu/AppData/Local/cache/teste.mp4');
  const ix = await N.varrer([TMP], {});
  const todos = []; for (let i = 0; i < ix.fins.length; i++) todos.push(N.pastaDe(ix, ix.dirDe[i]) + SEP + N.nomeDe(ix, i));
  /* olha só o caminho DENTRO da pasta de teste: no Windows a pasta temporária fica em ...\AppData\Local\Temp */
  const dentro = (t) => (t.toLowerCase().startsWith(TMP.toLowerCase()) ? t.slice(TMP.length) : t).toLowerCase();
  checa('pula node_modules, .git, Windows e AppData', todos.length === 6 && !todos.some((t) => /node_modules|\.git|windows|appdata/.test(dentro(t))), JSON.stringify(todos.map(dentro)));
  checa('guarda tudo em minúsculas, num bloco só', ix.nomes.toString().includes('replay insano.mp4') && Buffer.isBuffer(ix.nomes));
  const ix2 = N.desserializa(N.serializa(ix));
  checa('salva e carrega igual (abrir o Du-Du não varre de novo)', ix2 && ix2.fins.length === ix.fins.length && N.nomeDe(ix2, 3) === N.nomeDe(ix, 3) && N.pastaDe(ix2, 2) === N.pastaDe(ix, 2));

  { const T2 = fs.mkdtempSync(path.join(os.tmpdir(), 'bpasta-')); const mk = (r) => { const f = path.join(T2, r); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); };
    mk('Drawings/Projetos - Desenhos/Anos/2026/Dezembro/pickleball.clip'); mk('Drawings/Projetos - Desenhos/Anos/2026/Dezembro/xmas.png'); mk('Drawings/Projetos - Desenhos/Anos/2026/jan.png');
    const ixp = await N.varrer([T2], {}), rp = N.buscar(ixp, N.interpreta('desenhos 2026'), null, 10);
    const arqTop = rp.find((x) => !x.ehPasta);
    checa('"desenhos 2026": a pasta 2026 (dentro de Desenhos) vem antes dos arquivos dela, mesmo se eles forem de hoje (+18 de data)', rp.length && rp[0].ehPasta && /2026$/.test(rp[0].caminho) && (!arqTop || rp[0].pontos - arqTop.pontos > 18), JSON.stringify(rp.slice(0, 3).map((x) => x.nome)));
    try { fs.rmSync(T2, { recursive: true, force: true }); } catch (_) { /* esperado: Windows segurando a pasta */ } }
  { const T3 = fs.mkdtempSync(path.join(os.tmpdir(), 'bmuitos-')); fs.mkdirSync(path.join(T3, 'aaa', 'gravacoes'), { recursive: true }); fs.mkdirSync(path.join(T3, 'zzz', 'Anos', '2026'), { recursive: true });
    for (let i = 0; i < 6200; i++) fs.writeFileSync(path.join(T3, 'aaa', 'gravacoes', 'clip 2026.12.' + i + '.mp4'), '');
    const ix3 = await N.varrer([T3], {}), r3 = N.buscar(ix3, N.interpreta('2026'), null, 10);
    checa('palavra muito comum (6.200 arquivos com "2026" no nome): a pasta 2026 ainda aparece, e em primeiro', r3.length && r3[0].ehPasta && /2026$/.test(r3[0].caminho), JSON.stringify(r3.slice(0, 2).map((x) => x.nome)));
    checa('bateu no limite: a busca diz de qual pasta veio a maioria (vai pro log)', r3.cheio && r3.cheio.n > 5000, JSON.stringify(r3.cheio));
    try { fs.rmSync(T3, { recursive: true, force: true }); } catch (_) { /* esperado: Windows segurando a pasta */ } }
  console.log('3) Busca');
  let r = N.buscar(ix, N.interpreta('teste.mp4'), null, 10);
  checa('nome exato vem primeiro (e só o de fora das pastas puladas)', r.length === 1 && r[0].nome === 'teste.mp4' && /desktop/.test(r[0].caminho), JSON.stringify(r));
  r = N.buscar(ix, N.interpreta('vídeo do rocket'), null, 10);
  checa('palavra no nome da PASTA também acha ("rocket" → arquivos de Rocket League)', r.length === 2 && r.every((x) => /rocket league/.test(x.pasta)), JSON.stringify(r.map((x) => x.nome)));
  r = N.buscar(ix, N.interpreta('psd do personagem'), null, 10);
  checa('tipo filtra (psd, não o png)', r.length === 1 && r[0].nome === 'personagem_final.psd', JSON.stringify(r.map((x) => x.nome)));
  r = N.buscar(ix, N.interpreta('pasta rocket'), null, 10);
  checa('"pasta rocket" → a pasta', r.length === 1 && r[0].ehPasta && r[0].nome === 'rocket league', JSON.stringify(r));
  const novo = poe('Users/Lu/Downloads/teste novo.mp4');
  r = N.buscar(ix, N.interpreta('teste novo'), { add: new Map([[novo.toLowerCase(), 1]]), fora: new Set() }, 10);
  checa('arquivo criado depois da varredura aparece (aviso do Windows)', r.length === 1 && r[0].nome === 'teste novo.mp4');
  r = N.buscar(ix, N.interpreta('teste.mp4'), { add: new Map(), fora: new Set([todos.find((t) => /desktop/.test(t))]) }, 10);
  checa('arquivo apagado some', r.length === 0);

  console.log('3b) Palavras parecidas e erro de digitação');
  { const Cx = N.novoConstrutor();
    Cx.pasta(['c:', 'users', 'lu', 'documents'].join(SEP), ['orçamento 2024.xlsx', 'sketch_menina.png', 'bg_floresta.psd', 'abgdef.txt', 'desenho final.clip']);
    const ixs = N.desserializa(N.serializa(Cx.fecha()));
    const nomes = (l) => l.map((x) => x.nome).sort().join('|');
    checa('"desenho" também acha "sketch" (português/inglês), o nome exato primeiro', nomes(N.buscar(ixs, N.interpreta('desenho'), null, 10)) === 'desenho final.clip|sketch_menina.png' && N.buscar(ixs, N.interpreta('desenho'), null, 10)[0].nome === 'desenho final.clip');
    checa('"fundo" acha "bg_floresta" e palavra curta só inteira (não acha "abgdef")', nomes(N.buscar(ixs, N.interpreta('fundo'), null, 10)) === 'bg_floresta.psd');
    checa('"orçamento" com acento acha sem acento e vice-versa (aproximada)', N.alternativas('orçamento').includes('orcamento') && N.buscarAproximado(ixs, N.interpreta('orcamento'), null, 10)[0].nome === 'orçamento 2024.xlsx');
    checa('erro de digitação: "orcamneto" e "skecth menina"', N.buscarAproximado(ixs, N.interpreta('orcamneto'), null, 10)[0].nome === 'orçamento 2024.xlsx' && N.buscarAproximado(ixs, N.interpreta('skecth menina'), null, 10)[0].nome === 'sketch_menina.png');
    checa('distância com letras trocadas conta 1', N.distancia('skecth', 'sketch', 2) === 1 && N.distancia('kitten', 'sitting', 3) === 3 && N.distancia('abc', 'xyz', 1) === 2);
    { const l = [{ caminho: 'D:\\Documents\\Drawings\\a.png', nome: 'a.png', tamanho: 10, pontos: 9 }, { caminho: 'D:\\x\\b.png', nome: 'b.png', tamanho: 3, pontos: 4 }, { caminho: 'C:\\Art\\Drawings\\A.png', nome: 'A.png', tamanho: 10, pontos: 2 }, { caminho: 'D:\\Drawings', nome: 'Drawings', ehPasta: true }, { caminho: 'C:\\Drawings', nome: 'Drawings', ehPasta: true }];
      const t = N.tiraCopias(l).map((x) => x.caminho);
      checa('pasta duplicada noutro disco: o arquivo igual aparece uma vez só, o do C:, no lugar do melhor; as duas pastas continuam', t.join('|') === 'C:\\Art\\Drawings\\A.png|D:\\x\\b.png|D:\\Drawings|C:\\Drawings', JSON.stringify(t)); }
    checa('palavra que não tem nada a ver não acha', N.buscarAproximado(ixs, N.interpreta('foguete'), null, 10).length === 0); }

  console.log('4) Processo separado (o worker de verdade)');
  const msgs = [];
  let ouvinte = null;
  process.parentPort = { postMessage: (m) => msgs.push(m), on: (_e, f) => { ouvinte = f; } };
  require(path.join(RAIZ, 'src/main/features/busca-arquivos/indice-worker.js'));
  const arqIdx = path.join(TMP, 'dados', 'indice.bin');
  const espera = async (f, ms) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < (ms || 8000)) await new Promise((s) => setTimeout(s, 30)); return f(); };
  ouvinte({ data: { tipo: 'iniciar', arquivo: arqIdx, raizes: [path.join(TMP, C('Users'))], ignorar: [] } });
  const pronto = await espera(() => msgs.some((m) => m.tipo === 'estado' && m.fase === 'pronto'));
  checa('varre e fica pronto; salva o índice em arquivo', pronto && fs.existsSync(arqIdx), JSON.stringify(msgs.slice(-2)));
  ouvinte({ data: { tipo: 'buscar', id: 7, q: N.interpreta('vídeo do rocket da semana passada'), lim: 10 } });
  await espera(() => msgs.some((m) => m.id === 7));
  let res = msgs.find((m) => m.id === 7);
  { const sp = N.interpreta('semana passada'), t9 = Date.now() - 9 * 86400000, dentro = t9 >= sp.desde && t9 < sp.ate;
  checa('"vídeo do rocket da semana passada": filtra pela data (o de 300 dias nunca; o de 9 dias se cair na semana passada)', res && !res.itens.some((x) => /velho/i.test(x.nome)) && res.itens.length === (dentro ? 1 : 0), JSON.stringify(res && res.itens.map((x) => x.nome))); }
  ouvinte({ data: { tipo: 'buscar', id: 8, q: N.interpreta('replay insano'), lim: 10 } });
  await espera(() => msgs.some((m) => m.id === 8));
  res = msgs.find((m) => m.id === 8);
  checa('devolve o nome com as maiúsculas de verdade, data e tamanho', res && res.itens[0] && res.itens[0].nome === C('Replay Insano.mp4') && res.itens[0].quando > 0 && res.itens[0].tamanho === 1, JSON.stringify(res && res.itens[0]));
  fs.unlinkSync(path.join(TMP, C('Users'), C('Lu'), C('Desktop'), 'teste.mp4'));
  ouvinte({ data: { tipo: 'buscar', id: 9, q: N.interpreta('teste.mp4'), lim: 10 } });
  await espera(() => msgs.some((m) => m.id === 9));
  checa('arquivo apagado antes do aviso chegar não aparece (confere no disco)', msgs.find((m) => m.id === 9).itens.every((x) => !/Desktop/.test(x.pasta)));

  console.log('6) Espiar o conteúdo quando o nome não basta');
  const dx = path.join(TMP, C('Users'), C('Lu'), C('Documents'), C('Contrato Final.docx'));
  fs.writeFileSync(dx, zip([['[Content_Types].xml', '<Types/>'], ['word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Contrato de locação</w:t></w:r></w:p><w:p><w:r><w:t>O valor do aluguel é R$ 900 por mês.</w:t></w:r></w:p></w:body></w:document>']]));
  const pf = path.join(TMP, C('Users'), C('Lu'), C('Downloads'), C('Scan 0042.pdf'));
  fs.mkdirSync(path.dirname(pf), { recursive: true });
  fs.writeFileSync(pf, pdf('BT /F1 12 Tf 72 720 Td (Recibo de ) Tj [(pagamen) -20 (to do ) -400 (condom\\355nio)] TJ ET'));
  const tx = path.join(TMP, C('Users'), C('Lu'), C('Desktop'), C('notas.txt'));
  fs.writeFileSync(tx, 'lista de compras: arroz, feijão e café');
  const xl = path.join(TMP, C('Users'), C('Lu'), C('Documents'), C('planilha1.xlsx'));
  fs.writeFileSync(xl, zip([['xl/sharedStrings.xml', '<sst><si><t>Conta de luz</t></si><si><t>Mercado</t></si></sst>']]));
  checa('lê docx, xlsx, pdf e txt sem instalar nada', /aluguel/.test(await E.texto(dx)) && /Conta de luz/.test(await E.texto(xl)) && /condomínio/.test(await E.texto(pf)) && /arroz/.test(await E.texto(tx)));
  checa('trecho em volta da palavra (sem ligar para acento)', /aluguel é R\$ 900/.test(E.trecho('Contrato... O valor do aluguel é R$ 900 por mês.', ['aluguel'])) && E.trecho('condomínio', ['condominio']) === 'condomínio');
  ouvinte({ data: { tipo: 'revarrer' } });
  await espera(() => msgs.filter((m) => m.tipo === 'estado' && m.fase === 'pronto').length >= 2 && msgs[msgs.length - 1].fase === 'pronto');
  const pede = async (id, texto, espiar) => { ouvinte({ data: { tipo: 'buscar', id, q: N.interpreta(texto), lim: 10, espiar } }); await espera(() => msgs.some((m) => m.id === id)); return msgs.find((m) => m.id === id); };
  res = await pede(20, 'documento que fala de aluguel', true);
  { const d = res.itens.find((x) => x.nome === C('Contrato Final.docx'));
  checa('"documento que fala de aluguel" → acha pelo nome (contrato aluguel.pdf) e, pelo conteúdo, o docx com trecho', res.itens[0].nome === 'contrato aluguel.pdf' && d && d.porConteudo && /aluguel/.test(d.trecho), JSON.stringify(res.itens)); }
  res = await pede(21, 'pdf do condomínio', true);
  checa('"pdf do condomínio" → o pdf com nome sem graça (Scan 0042), pelo texto', res.itens[0] && res.itens[0].nome === C('Scan 0042.pdf') && res.itens[0].porConteudo, JSON.stringify(res.itens));
  res = await pede(22, 'cadê a lista de arroz', true);
  checa('txt pelo conteúdo ("arroz")', res.itens.some((x) => x.nome === 'notas.txt' && x.porConteudo), JSON.stringify(res.itens));
  res = await pede(23, 'documento que fala de aluguel', false);
  checa('enquanto digita (sem Enter) não espia: só pelo nome', !res.itens.some((x) => x.porConteudo) && !res.espiados);
  res = await pede(24, 'conta de luz', true);
  checa('planilha pelo conteúdo', res.itens.some((x) => x.nome === 'planilha1.xlsx'), JSON.stringify(res.itens));

  ouvinte({ data: { tipo: 'contar', id: 30, galeria: [] } });
  await espera(() => msgs.some((m) => m.id === 30));
  { const c = msgs.find((m) => m.id === 30).contagem;
    checa('"quantos arquivos": conta por tipo no PC todo e nas pastas pessoais', c && c.pronto && c.tudo.total > 0 && c.tudo.videos >= 1 && c.pessoais.total > 0 && c.pastasPessoais > 0 && c.tudo.total === Object.keys(c.tudo).filter((k) => k !== 'total').reduce((a, k) => a + c.tudo[k], 0), JSON.stringify(c)); }
  res = await pede(25, 'replay insamo', false);
  checa('worker: erro de digitação ("replay insamo") acha Replay Insano', res.itens.some((x) => x.nome === C('Replay Insano.mp4')), JSON.stringify(res.itens.map((x) => x.nome)));
  ouvinte({ data: { tipo: 'lerDocumentos' } });
  await espera(() => msgs.some((m) => m.tipo === 'docsLidos'), 15000);
  checa('lê os documentos antes de pedir e guarda (conteudo.json)', fs.existsSync(path.join(TMP, 'dados', 'conteudo.json')) && msgs.find((m) => m.tipo === 'docsLidos').n >= 4);
  res = await pede(26, 'feijao', false);
  checa('documento já lido aparece até enquanto digita, sem acento ("feijao" → notas.txt)', res.itens.some((x) => x.nome === 'notas.txt' && x.porConteudo), JSON.stringify(res.itens));

  console.log('5) Comando da barra');
  const orig = Module._load;
  Module._load = function (req, ...a) {
    if (req === 'electron') return { app: { getPath: () => TMP }, ipcMain: { handle() {}, removeHandler() {} }, shell: { openPath: async () => '', showItemInFolder() {} }, clipboard: { writeText() {} }, utilityProcess: {} };
    if (/config-store$/.test(req)) return { get: (k, d) => d };
    return orig.call(this, req, ...a);
  };
  const B = require(path.join(RAIZ, 'src/main/features/busca-arquivos'));
  Module._load = orig;
  const casos = [['acha teste.mp4', 'teste.mp4'], ['cadê o psd do personagem', 'psd do personagem'], ['onde tá aquele vídeo do rocket', 'aquele vídeo do rocket'], ['procura o pdf do contrato', 'pdf do contrato'], ['procura receita de bolo', null], ['acha refs de espada', null], ['procura imagens de gato', null], ['busca no google gatos', null], ['abrir clip studio', null]];
  for (const [t, esp] of casos) { const p = B.pedido(t); checa('"' + t + '" → ' + (esp ? 'busca "' + esp + '"' : 'não é comigo (internet/Galeria/programa)'), esp ? p && p.texto === esp : p === null, JSON.stringify(p)); }
  checa('"abre o arquivo X" abre o primeiro direto', B.pedido('abre o arquivo contrato.pdf').abrir === true);
  { const fonte = fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8');
    checa('resposta curta na barra ("Achei 12."), a lista mostra o resto', /'Achei ' \+ r\.itens\.length \+ '\.'/.test(fonte) && !/Clique na lista pra abrir/.test(fonte)); }
  { /* IA grátis entendendo o pedido e imagens da Galeria (com módulos de mentira) */
    let chamadas = 0, falha = false;
    const ft = path.join(TMP, 'menina.png'); fs.writeFileSync(ft, 'x');
    const o2 = Module._load;
    Module._load = function (req, ...a) {
      if (/ai\/livre-client$/.test(req)) return { tem: () => true, callJson: async () => { chamadas++; if (falha) throw new Error('Groq: limite do plano grátis (429).'); return { termos: ['Extrato', 'banco', 'statement'], tipo: 'pdf', periodo: 'mes passado' }; } };
      if (/\.\.\/galeria$/.test(req)) return { buscar: async (q) => ({ itens: q.texto === 'menina rosa' ? [{ id: 1, tags: ['menina', 'cabelo rosa'] }] : [] }), arquivo: () => ft };
      return o2.call(this, req, ...a);
    };
    const e1 = await B.entendeIA('aquele pdf do banco');
    const e2 = await B.entendeIA('aquele pdf do banco');
    checa('IA: termos em minúsculas, tipo e período; a mesma frase não chama de novo', e1 && e1.termos[0] === 'extrato' && e1.tipo === 'pdf' && e1.periodo === 'mes passado' && e2 === e1 && chamadas === 1, JSON.stringify(e1));
    falha = true;
    const e3 = await B.entendeIA('outra coisa');
    checa('IA: limite/erro → segue sem ela (e pausa)', e3 === null);
    const g = await B._teste.daGaleria({ palavras: ['menina', 'rosa'] }, 4);
    checa('Galeria: imagem achada pelas tags entra na lista', g.length === 1 && g[0].galeria && g[0].caminho === ft && g[0].tags.includes('cabelo rosa'), JSON.stringify(g));
    Module._load = o2;
    const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
    checa('barra: procura arquivos enquanto digita, mesmo sem "acha" (depois dos comandos)', /arquivosBuscar\(qq, \{ livre: true \}\)/.test(fr) && /_cortaAchados\(achados, out\.length \? 3 : 5, out\.length \? 1 : 3\)/.test(fr));
  }
  { /* pastas que abrem dentro da lista */
    const base = path.join(TMP, C('Users'), C('Lu'));
    const r0 = await B.listar(base);
    B._teste.mostrados.add(base.toLowerCase());
    const r1 = await B.listar(base);
    const nomes = r1.itens.map((x) => x.nome);
    checa('pasta: só lista a que veio da busca; depois, pastas primeiro e o que tem dentro fica liberado para abrir', r0.ok === false && r1.ok && r1.itens.length >= 3 && r1.itens[0].ehPasta && B._teste.mostrados.has(r1.itens[0].caminho.toLowerCase()), JSON.stringify(nomes));
    const r2 = await B.listar(r1.itens[0].caminho);
    checa('e a subpasta também abre (e assim por diante)', r2.ok, JSON.stringify(r2));
    const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
    checa('barra: parar o mouse numa pasta abre o que tem dentro; → abre, ← fecha', /mouseenter[\s\S]{0,260}expandir\(it\)/.test(fr) && /ArrowRight' && arqSel\.ehPasta/.test(fr) && /window\.api\.arquivosListar/.test(fr));
  }
  { const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
    const ini = fr.indexOf('function meioCorta'), fim = fr.indexOf('function _grupoDe');
    const meioCorta = new Function(fr.slice(ini, fim) + '; return meioCorta;')();
    const c = meioCorta('C:\\Drawings\\Projetos - Desenhos\\Anos\\2026\\Dezembro\\Clientes\\Fulano de Tal\\Rascunhos', 50);
    checa('caminho comprido corta no meio e guarda o fim (a pasta que importa)', c.startsWith('C:\\…\\') && c.endsWith('Fulano de Tal\\Rascunhos') && c.length <= 50, c);
    checa('lista: títulos de grupo, nome destacado, setinha que gira antes de abrir', /className = 'grp'/.test(fr) && /function escreveMarcado/.test(fr) && /classList\.add\('abrindo'\)/.test(fr) && /_linhas\.forEach/.test(fr));
    checa('miniatura vazia (uma cor só) vira o ícone do tipo', typeof B._semDesenho === 'function' && /!_semDesenho\(im\)/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8'))); }
  { const sd = B._saidas('pdf do banco do mês passado');
    const fills = sd.sugestoes.map((x) => x.fill);
    checa('"não achei" oferece saídas: sem a data, qualquer tipo, Galeria e internet', fills.join('|') === 'acha pdf banco|acha banco|procura refs de banco|pesquisa banco', JSON.stringify(fills));
    checa('"procura refs de…" e "pesquisa…" não caem na busca de arquivos (vão para a Galeria e a internet)', B.pedido('procura refs de banco') === null && B.pedido('pesquisa banco') === null);
    const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
    checa('barra: carregando (barrinha + linhas fantasma), botões de tipo, "ver mais" e ✓ ao copiar', /function carregando\(on\)/.test(fr) && /function mostraEsqueleto/.test(fr) && /function chipsDe/.test(fr) && /function carregarMais/.test(fr) && /classList\.add\('feito'\)/.test(fr));
    const css = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/styles.css'), 'utf8');
    checa('animações respeitam "reduzir movimento" do Windows', /prefers-reduced-motion:reduce\)\{\.pill\.carregando \.carga i/.test(css)); }
  { /* ícones de pasta/tipo no estilo de cada visual (renderer/command/icones.js, roda num "DOM" de mentira) */
    const fonte = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/icones.js'), 'utf8');
    const mkEl = (tag) => ({ tag, attrs: {}, kids: [], style: {}, classList: { add() {} }, setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); return c; }, set className(v) { this.attrs.class = v; }, get className() { return this.attrs.class; } });
    let sty = '';
    const win = {};
    const doc = { createElementNS: (_n, t) => mkEl(t), createElement: mkEl, getElementById: () => null, body: mkEl('body'), documentElement: { getAttribute: () => sty } };
    new Function('window', 'document', fonte)(win, doc);
    const I = win.duduIcones;
    checa('ícones: tipo certo para pasta, imagem, desenho, vídeo, pdf, zip e o resto', I.tipoDe({ ehPasta: true }) === 'pasta' && I.tipoDe({ nome: 'a.PNG' }) === 'imagem' && I.tipoDe({ nome: 'b.clip' }) === 'desenho' && I.tipoDe({ nome: 'c.mkv' }) === 'video' && I.tipoDe({ nome: 'd.pdf' }) === 'pdf' && I.tipoDe({ nome: 'e.rar' }) === 'zip' && I.tipoDe({ nome: 'f.xyz' }) === 'arquivo');
    sty = 'gameboy'; const px = I.elemento({ nome: 'x.png' }, 44);
    sty = 'xp'; const br = I.elemento({ ehPasta: true }, 44);
    sty = 'p5'; const bl = I.elemento({ nome: 'x.pdf' }, 44);
    checa('ícones seguem o visual: Game Boy em pontinhos, XP com brilho, P5 chapado', /fam-pixel/.test(px.className) && px.kids[0].attrs.viewBox === '0 0 12 12' && /fam-brilho/.test(br.className) && /fam-bloco/.test(bl.className));
    const ix = fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8');
    checa('ícone do Windows só para programa/atalho (o resto é desenhado no estilo da barra)', /if \(!url && \/\\\.\(exe\|lnk/.test(ix));
    const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
    checa('arrastar da lista: segurar e mexer começa o arrastar do Windows; clique solto abre', /function _segura\(it, e0, d\)/.test(fr) && /arquivosArrastar\(it\.caminho\)/.test(fr) && !/d\.draggable = true/.test(fr));
    checa('index.html carrega icones.js antes do renderer', /<script src="icones\.js"><\/script>\s*<script src="renderer\.js">/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/command/index.html'), 'utf8'))); }
  { const sim = ['rei17', 'orçamento 2024', 'magic girl', 'commissions', 'Dalphinas png'];
    const nao = ['oi', 'bom dia', 'abrir clip studio', 'como você tá?', 'volume 30', 'me conta uma piada', 'toca lofi', 'qual a hora', 'isso aqui é uma frase bem comprida demais', 'obrigado'];
    const s1 = sim.filter((x) => !B.pareceNomeSolto(x)), n1 = nao.filter((x) => B.pareceNomeSolto(x));
    checa('sem "acha": nome solto vai para a busca; conversa e comandos não', !s1.length && !n1.length, JSON.stringify({ naoPegou: s1, pegouErrado: n1 }));
    const reg = fs.readFileSync(path.join(RAIZ, 'src/main/ipc-registry.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
    checa('nome solto: checado antes da IA (cérebro), depois de atalhos/skills', reg.indexOf('nomeSolto(t)') > 0 && reg.indexOf('nomeSolto(t)') < reg.indexOf('cer.pensar(t') && /t = 'abrir ' \+ String\(t\)\.trim\(\)/.test(reg) && /_ehAtalho = !!skillEngine\.findByTrigger\(t\) \|\| !!v1CommandExecutor\.atalhoRapido\(t\)/.test(reg)); }
  { /* marcador: programas e pastas marcados pela IA (OpenRouter de mentira) */
    const o3 = Module._load;
    const pastaRef = path.join(TMP, C('Users'), C('Lu'), C('Documents'));
    let pedidos = 0;
    Module._load = function (req, ...a) {
      if (req === 'electron') return { app: { getPath: () => path.join(TMP, 'dados-marcas') } };
      if (/config-store$/.test(req)) return { get: (k, d) => d, set() {} };
      if (/ai\/openrouter-client$/.test(req)) return { chave: () => 'sk-teste' };
      if (/game-launcher$/.test(req)) return { appsIndex: () => [{ nome: 'OBS Studio', key: 'obs studio', lnk: 'C:\\x\\OBS Studio.lnk' }, { nome: 'Uninstall OBS', key: 'uninstall obs' }, { nome: 'Rocket League', key: 'rocket league', steam: '252950' }] };
      if (/galeria\/banco$/.test(req)) return { todos: () => [] };
      if (/ai\/ml-brain$/.test(req)) return { isEnabled: () => true, isReady: () => true, embed: async (t) => {   // "sentido" de mentira: grav/tela/aluguel viram eixos
        const s = String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); const v = new Float32Array(384);
        if (/grav/.test(s)) v[0] = 1; if (/tela|screen/.test(s)) v[1] = 1; if (/aluguel|apartamento|imovel/.test(s)) v[2] = 1; if (/carro|futebol/.test(s)) v[3] = 1; v[383] = 0.2;
        const n = Math.hypot(...v) || 1; return v.map((x) => x / n); } };
      if (/game-overlay$/.test(req)) return { isGameMode: () => false };
      return o3.call(this, req, ...a);
    };
    const M = require(path.join(RAIZ, 'src/main/features/busca-arquivos/marcador.js'));   // (os requires de dentro rodam depois: o falso fica até o fim)
    M._teste.setFetch(async (url, op) => {
      if (/\/models$/.test(url)) return { json: async () => ({ data: [{ id: 'google/gemini-2.5-flash-lite', pricing: { prompt: '0.0000001', completion: '0.0000004' } }] }) };
      pedidos++;
      const corpo = JSON.parse(op.body), u = corpo.messages[1].content;
      const itens = /OBS/.test(u) ? [{ i: 0, tags: ['Gravar Tela', 'streaming', 'live'], frase: 'grava a tela e transmite' }, { i: 1, tags: ['jogo', 'futebol de carro'], frase: 'jogo de carro' }]
        : [{ i: 0, tags: ['contratos', 'aluguel'], frase: 'documentos do apartamento' }];
      return { status: 200, ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ itens }) } }], usage: { cost: 0.0004, prompt_tokens: 900, completion_tokens: 120 } }) };
    });
    const r0 = await M.iniciar({ oque: 'tudo', limite: 1, pastas: async () => [{ k: pastaRef.toLowerCase(), p: pastaRef, n: 3, subs: [], arquivos: ['contrato.docx', 'recibo.pdf'], textos: ['valor do aluguel'] }] });
    const t0 = Date.now(); while (M.estado().rodando && Date.now() - t0 < 5000) await new Promise((s) => setTimeout(s, 20));
    const st = M.estado(), d = M.dados();
    checa('marcador: programas (sem o desinstalador) e pastas marcados, com custo somado', r0.ok && !st.rodando && d.programas['obs studio'] && d.programas['obs studio'].t.includes('gravar tela') && !d.programas['uninstall obs'] && d.pastas[pastaRef.toLowerCase()] && Math.abs(st.gasto - 0.0008) < 1e-9 && pedidos === 2, JSON.stringify({ st, d }));
    const ach = M.procura(['gravar', 'tela']), achP = M.procura(['aluguel']);
    checa('marcas na busca: "gravar tela" → OBS, "aluguel" → a pasta', ach.programas.length === 1 && ach.programas[0].nome === 'OBS Studio' && achP.pastas.length === 1 && achP.programas.length === 0);
    pedidos = 0;
    const r1 = await M.iniciar({ oque: 'tudo', limite: 1, pastas: async () => [{ k: pastaRef.toLowerCase(), p: pastaRef, n: 3, subs: [], arquivos: [], textos: [] }] });
    const t1 = Date.now(); while (M.estado().rodando && Date.now() - t1 < 5000) await new Promise((s) => setTimeout(s, 20));
    checa('marcar de novo não gasta com o que já foi marcado (só o que mudou)', r1.ok && pedidos === 0, String(pedidos));
    await M.preparaSentido();
    const sen = await M.procuraSentido('gravação da tela'), senP = await M.procuraSentido('papéis do imóvel alugado');
    checa('pelo sentido (ML local): "gravação da tela" → OBS; vetores guardados em arquivo', sen.programas[0] && sen.programas[0].nome === 'OBS Studio' && fs.existsSync(path.join(TMP, 'dados-marcas', 'busca-arquivos', 'marcas-vec.json')), JSON.stringify(sen));
    checa('pelo sentido não inventa: frase sem nada a ver não traz programa', senP.programas.length === 0, JSON.stringify(senP));
    Module._load = o3;
    { const ix = fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8');
      const dentro = await B._teste.deDentro(path.join(TMP, C('Users'), C('Lu'), C('Documents')), { tipo: '', desde: 0, ate: 0 }, 2);
      checa('arquivos herdam as tags da pasta: a pasta que bate traz os arquivos de dentro (os mais novos)', /f\.pelaPasta = true/.test(ix) && dentro.length === 2 && dentro.every((x) => !x.ehPasta) && dentro[0].quando >= dentro[1].quando, JSON.stringify(dentro.map((x) => x.nome))); }
    { const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
      const m = fr.match(/function _cortaAchados[\s\S]*?\n  \}/); const corta = new Function(m[0] + '; return _cortaAchados;')();
      const l = [1, 2, 3, 4].map((i) => ({ i })).concat([{ i: 5, ehPasta: true }], [6, 7, 8, 9].map((i) => ({ i, pelaPasta: true })));
      const r = corta(l, 5, 3);
      checa('digitando: os arquivos de dentro da pasta marcada ganham vagas (não somem atrás da Galeria)', r.length === 8 && r.filter((x) => x.pelaPasta).length === 3 && r[4].ehPasta, JSON.stringify(r)); }
    checa('ícone de programa: lê o atalho e usa o ícone/alvo dele (não a folha branca genérica)', /shell\.readShortcutLink\(f\)/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8')) && /return _iconeWin\(f\)/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8')));
    { const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8'), cs = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/styles.css'), 'utf8');
      checa('mini animações: apertar afunda, segurar treme, arrastar pula, abrir quica (e respeita "menos movimento")', /_segura\(it, e, d\)/.test(fr) && /classList\.add\('treme'\)/.test(fr) && /_anima\(d, 'voa'\)/.test(fr) && /_anima\(d, 'abre'\)/.test(fr) && /@keyframes arqTreme/.test(cs) && /#sg \.it\.treme \.mini,#sg \.it\.voa \.mini,#sg \.it\.abre \.mini(,#sg \.it\.pousa \.mini)?\{animation:none\}/.test(cs)); }
    { /* aprende com o que você abre */
      const T = B._teste; T.resetAbertos();
      const l = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => ({ caminho: 'C:\\x\\' + x + '.png', nome: x + '.png' }));
      checa('sem nada aberto: a ordem fica a mesma', T.ordenaPorUso(l).map((x) => x.nome).join() === l.map((x) => x.nome).join());
      T.lembraAberto(l[5].caminho);
      const r1 = T.ordenaPorUso(l).map((x) => x.nome);
      for (let i = 0; i < 6; i++) T.lembraAberto(l[4].caminho);
      const r2 = T.ordenaPorUso(l).map((x) => x.nome);
      checa('o que você abre sobe; o que abre mais sobe mais', r1.indexOf('f.png') < 5 && r1.indexOf('f.png') > 0 && r2[0] === 'e.png', JSON.stringify({ r1, r2 }));
      const agora = Date.now();
      checa('o peso cai pela metade a cada 30 dias sem abrir', Math.abs(T.peso({ n: 3, u: agora - 30 * 86400000 }, agora) - 1) < 0.01 && T.peso({ n: 3, u: agora }, agora) === 2);
      const ix = fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8');
      checa('abrir ou mostrar na pasta conta (copiar não); guardado em abertos.json', /if \(modo !== 'copiar' && modo !== 'abrircom'\) lembraAberto\(c\)/.test(ix) && /abertos\.json/.test(ix) && /itens = _ordenaPorUso\(itens\)/.test(ix));
      T.resetAbertos();
    }
    { const ix = fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8'), fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
      checa('logo depois de abrir: a lista salva carrega em 8 s e a barra espera com a barrinha (tenta de novo sozinha)', /setTimeout\(_inicia, temLista \? 8000 : 60000\)/.test(ix) && /carregando: true, estado/.test(ix) && /if \(livre && arq && arq\.carregando\) \{ carregando\(true\); setTimeout\(function\(\) \{ if \(n === seq\) askSug\(\); \}, 2500\); \}/.test(fr)); }
    { const fr = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8'), cs = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/styles.css'), 'utf8');
      checa('lista grande cabe na janela (até 560): encolhe e rola, com degradê quando tem mais embaixo', /var JANELA_MAX = 560;/.test(fr) && /cabeLista\(fx\);/.test(fr) && /sg\.addEventListener\('scroll', marcaMaisEmbaixo/.test(fr) && /#sg\.mais\{/.test(cs)); }
    checa('"abre o programa de gravar tela" é entendido', /programa/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/busca-arquivos/index.js'), 'utf8')) && /comandoPrograma\(t\)/.test(fs.readFileSync(path.join(RAIZ, 'src/main/ipc-registry.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8'))); }
  const ab = await B.abrir('C:\\Windows\\system32\\cmd.exe', 'abrir');
  checa('só abre caminho que a busca mostrou (o resto é recusado)', ab.ok === false);

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* temporário */ }
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(1); });
