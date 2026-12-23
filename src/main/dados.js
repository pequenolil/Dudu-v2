'use strict';
/**
 * @module dados
 * @description Fase 0, parte 2: a camada única para ler e gravar os arquivos de dados do Du-Du (.json em %AppData%\dudu-v2).
 * Antes cada módulo gravava do seu jeito, e vários gravavam direto por cima do arquivo: se o PC desligasse no meio, o
 * arquivo ficava pela metade. Pior: na abertura seguinte o módulo não conseguia ler, começava do zero e, na primeira
 * gravação, apagava de vez o que estava lá (tarefas, gatilhos, frases aprendidas…).
 *
 * Gravar (gravar / gravarDepois): escreve "arquivo.tmp" inteiro, passa o atual para "arquivo.bak" e troca. Se o
 * Windows segurar o arquivo (antivírus, outro programa lendo) e a troca falhar, grava direto: nunca perde a gravação.
 *
 * Ler (ler): tenta o arquivo; se não der para ler, tenta o .bak. Se existir mas nenhum dos dois der para ler, guarda
 * uma cópia "arquivo.estragado-AAAAMMDD-HHMMSS" antes de qualquer gravação e devolve o padrão. O estragado nunca vira
 * .bak (o .bak bom continua lá).
 *
 *   const dados = require('./dados');                    // (de dentro de features/, um nível acima)
 *   const obj = dados.ler(caminho, { itens: [] });       // caminho absoluto (ou nome, relativo à pasta de dados)
 *   dados.gravar(caminho, obj);                          // agora (síncrono)
 *   dados.gravarDepois(caminho, () => obj, 1500);        // junta pedidos seguidos; grava ao fechar também
 *   dados.gravarTudo();                                  // grava o que estiver na fila (o Du-Du chama ao fechar)
 *   dados.apagar(caminho);                               // apaga o arquivo e o .bak (senão a cópia voltaria)
 *
 * Os erros vão para o log (utils/aviso-erro). Nada do conteúdo dos arquivos vai para o log.
 * O formato dos arquivos não muda: é o mesmo JSON de antes, no mesmo lugar.
 */
const fs = require('fs');
const path = require('path');
const { avisa: _avisaErro } = require('./utils/aviso-erro');

let _pasta = null;
function pasta() {
  if (!_pasta) {
    try { _pasta = process.env.DUDU_DADOS || require('electron').app.getPath('userData'); }
    catch (_) { _pasta = process.cwd(); }   /* esperado: fora do Electron (testes) não há app */
  }
  return _pasta;
}
const caminho = (alvo) => (path.isAbsolute(String(alvo)) ? String(alvo) : path.join(pasta(), String(alvo)));

const _estragados = new Set();   // arquivos que não deram para ler nesta sessão (não viram .bak)
const _carimbo = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

function _parse(txt) { return JSON.parse(String(txt).replace(/^\uFEFF/, '')); }

/** Lê um JSON; padrão se não existir ou se o arquivo e o .bak estiverem estragados. */
function ler(alvo, padrao) {
  const f = caminho(alvo);
  let existe = false;
  for (const p of [f, f + '.bak']) {
    let txt;
    try { txt = fs.readFileSync(p, 'utf8'); } catch (e) { if (e && e.code !== 'ENOENT') _avisaErro('dados:51', e); continue; }
    if (p === f) existe = true;
    try {
      const o = _parse(txt);
      if (p !== f) { _avisaErro('dados:55', new Error(path.basename(f) + (existe ? ' ilegível' : ' faltando') + ': usei a cópia anterior (.bak)')); _estragados.add(f); _guardaEstragado(f); }
      return o;
    } catch (e) { if (p === f) _avisaErro('dados:57', new Error(path.basename(f) + ' ilegível: ' + e.message)); }
  }
  if (existe) { _estragados.add(f); _guardaEstragado(f); }
  return typeof padrao === 'function' ? padrao() : padrao;
}

function _guardaEstragado(f) {
  try {
    if (!fs.existsSync(f)) return;
    const destino = f + '.estragado-' + _carimbo();
    if (!fs.existsSync(destino)) fs.copyFileSync(f, destino);
    console.warn('[dados] ' + path.basename(f) + ' estava estragado: guardei uma cópia em ' + path.basename(destino));
  } catch (e) { _avisaErro('dados:69', e); }
}

/** Grava agora, de forma atômica. Devolve true se gravou. */
function gravar(alvo, obj, opc) {
  const f = caminho(alvo);
  _filas.delete(f);
  let txt;
  try { txt = JSON.stringify(obj, null, (opc && opc.espaco) || undefined); }
  catch (e) { _avisaErro('dados:78', e); return false; }
  if (typeof txt !== 'string') return false;
  const tmp = f + '.tmp';
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(tmp, txt, 'utf8');
  } catch (e) { _avisaErro('dados:84', e); return _direto(f, txt); }
  try {
    if (!_estragados.has(f) && fs.existsSync(f)) fs.renameSync(f, f + '.bak');   // o atual (bom) vira a cópia anterior
    fs.renameSync(tmp, f);
    _estragados.delete(f);
    return true;
  } catch (e) {
    _avisaErro('dados:91', e);
    try { fs.unlinkSync(tmp); } catch (_) { /* esperado: o .tmp pode já ter sumido */ }
    return _direto(f, txt);
  }
}
function _direto(f, txt) {
  try { fs.writeFileSync(f, txt, 'utf8'); _estragados.delete(f); return true; }
  catch (e) { _avisaErro('dados:98', e); return false; }
}

/* ---- gravar depois (junta pedidos seguidos) ---- */
const _filas = new Map();   // caminho -> { timer, pega, opc }
function gravarDepois(alvo, pega, ms, opc) {
  const f = caminho(alvo);
  const ant = _filas.get(f);
  if (ant) clearTimeout(ant.timer);
  const item = { pega, opc, timer: setTimeout(() => { if (_filas.get(f) === item) { _filas.delete(f); _grava(f, item); } }, ms == null ? 500 : ms) };
  if (item.timer.unref) item.timer.unref();
  _filas.set(f, item);
  _ligaSaida();
}
function _grava(f, item) {
  let obj;
  try { obj = item.pega(); } catch (e) { _avisaErro('dados:114', e); return false; }
  if (obj === undefined) return false;
  return gravar(f, obj, item.opc);
}
function gravarTudo() {
  const lista = [..._filas.entries()];
  for (const [f, item] of lista) { clearTimeout(item.timer); _filas.delete(f); _grava(f, item); }
  return lista.length;
}
const pendente = (alvo) => _filas.has(caminho(alvo));

/** Apaga o arquivo e a cópia anterior (.bak): sem isso, o ler() traria de volta a cópia de algo que foi apagado. */
function apagar(alvo) {
  const f = caminho(alvo);
  const item = _filas.get(f); if (item) { clearTimeout(item.timer); _filas.delete(f); }
  let ok = true;
  for (const p of [f, f + '.bak', f + '.tmp']) {
    try { fs.unlinkSync(p); } catch (e) { if (e && e.code !== 'ENOENT') { ok = false; _avisaErro('dados:131', e); } }
  }
  _estragados.delete(f);
  return ok;
}
let _saida = false;
function _ligaSaida() {
  if (_saida) return; _saida = true;
  process.once('exit', gravarTudo);   // último recurso; o Du-Du também chama gravarTudo() no before-quit
}

module.exports = { ler, gravar, gravarDepois, gravarTudo, pendente, apagar, caminho, pasta, _teste: { estragados: _estragados, define: (p) => { _pasta = p; _estragados.clear(); } } };
