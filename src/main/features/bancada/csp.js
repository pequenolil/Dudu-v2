'use strict';
/**
 * Importar pincéis do Clip Studio Paint (27/12, pedido do Lucas: "importar do CSP, e o programa acha sozinho onde isso
 * fica"). Os pincéis do CSP são arquivos .sut, que por dentro são bancos SQLite com a imagem da ponta e as
 * configurações (lidos com ./sqlite-leitor, sem dependência). Onde procurar sozinho:
 *   - %APPDATA%\CELSYSUserData\CELSYS (CSP 1.10.13 em diante) e Documentos\CELSYS (versões antigas, e a cópia do OneDrive);
 *   - Downloads e Área de trabalho (pincéis baixados de sites).
 * O que vem de cada pincel: nome, tamanho, opacidade, espaçamento, dureza e a imagem da ponta (PNG), quando houver.
 * O resto (texturas duplas, cor variável…) o motor da Bancada ainda não tem; o pincel entra parecido, não idêntico.
 * Os importados ficam em Documentos\Bancada Du-Du\Pinceis\importados.json (com a ponta em base64).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { avisa: _avisaErro } = require('../../utils/aviso-erro');

function _pastasCsp() {
  const casa = os.homedir(), L = [];
  const appdata = process.env.APPDATA || path.join(casa, 'AppData', 'Roaming');
  let docs = path.join(casa, 'Documents');
  try { docs = require('electron').app.getPath('documents'); } catch (e) { /* esperado: fora do Electron (testes) */ }
  L.push(path.join(appdata, 'CELSYSUserData', 'CELSYS'), path.join(docs, 'CELSYS'), path.join(casa, 'OneDrive', 'Documents', 'CELSYS'), path.join(casa, 'OneDrive', 'Documentos', 'CELSYS'));
  L.push(path.join(casa, 'Downloads'), path.join(casa, 'Desktop'));
  return [...new Set(L)];
}
/* procura .sut (até 7 níveis, no máximo 400 arquivos, pula pastas de sistema e arquivos enormes) */
function procurar(pastas) {
  const achados = [], vistos = new Set();
  const anda = (dir, nivel, raso) => {
    if (achados.length >= 400 || nivel > (raso ? 2 : 7)) return;
    let itens = [];
    try { itens = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; /* esperado: pasta que não existe ou sem permissão */ }
    for (const it of itens) {
      const f = path.join(dir, it.name);
      if (it.isDirectory()) { if (!/^(node_modules|\.git|Cache|cache|Temp|tmp)$/.test(it.name)) anda(f, nivel + 1, raso); }
      else if (/\.sut$/i.test(it.name)) {
        let st = null; try { st = fs.statSync(f); } catch (e) { continue; /* esperado: arquivo sumiu no meio */ }
        if (st.size > 40 * 1024 * 1024 || vistos.has(f.toLowerCase())) continue;
        vistos.add(f.toLowerCase());
        achados.push({ caminho: f, nome: it.name.replace(/\.sut$/i, ''), pasta: path.basename(dir), tamanho: st.size });
      }
    }
  };
  for (const p of (pastas || _pastasCsp())) anda(p, 0, /Downloads$|Desktop$/i.test(p));
  return achados;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), IEND = Buffer.from('IEND');
function _png(b) {
  const i = b.indexOf(PNG); if (i < 0) return null;
  const f = b.indexOf(IEND, i); if (f < 0) return null;
  return b.subarray(i, f + 8);
}
const _num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'bigint' ? Number(v) : null);
function _acha(linha, nomes) { const ks = Object.keys(linha); for (const n of nomes) { const k = ks.find((x) => x.toLowerCase() === n.toLowerCase()); if (k && _num(linha[k]) != null) return _num(linha[k]); } return null; }

/* lê um .sut e devolve um pincel da Bancada */
function ler(caminho) {
  const db = require('./sqlite-leitor').abre(fs.readFileSync(caminho));
  const tabs = db.tabelas().map((t) => t.nome);
  let nome = '', tam = null, opac = null, espaco = null, dureza = null, ponta = null;
  if (tabs.includes('Node')) { const n = db.linhas('Node', 50).find((x) => typeof x.NodeName === 'string' && x.NodeName.trim()); if (n) nome = n.NodeName.trim(); }
  if (tabs.includes('Variant')) {
    const v = db.linhas('Variant', 5)[0];
    if (v) {
      tam = _acha(v, ['BrushSize', 'BrushSizeValue', 'Size']); opac = _acha(v, ['Opacity', 'BrushOpacity']);
      espaco = _acha(v, ['BrushInterval', 'BrushIntervalValue', 'Interval']); dureza = _acha(v, ['BrushHardness', 'Hardness']);
    }
  }
  /* a ponta: o primeiro PNG que aparecer num BLOB (normalmente em MaterialFile) */
  for (const t of ['MaterialFile', ...tabs.filter((x) => x !== 'MaterialFile')]) {
    if (ponta) break;
    let ls = []; try { ls = db.linhas(t, 200); } catch (e) { continue; /* esperado: tabela com formato que o leitor não conhece */ }
    for (const l of ls) { for (const v of Object.values(l)) { if (Buffer.isBuffer(v) && v.length > 60) { const p = _png(v); if (p && p.length < 6 * 1024 * 1024) { ponta = p; break; } } } if (ponta) break; }
  }
  if (!nome) nome = path.basename(caminho).replace(/\.sut$/i, '');
  const baixo = nome.toLowerCase();
  const ferr = /borrach|eraser|消し/.test(baixo) ? 'borracha' : /l[aá]pis|pencil|鉛筆|giz|crayon|pastel/.test(baixo) ? 'lapis' : /aer|air|aquarel|water|水彩|blend|brush|pincel|筆/.test(baixo) ? 'aero' : 'caneta';
  const id = 'csp_' + crypto.createHash('md5').update(caminho.toLowerCase()).digest('hex').slice(0, 10);
  const c = (x, a, b) => Math.max(a, Math.min(b, x));
  return {
    id, ferr, nome: nome.slice(0, 40), d: 'Importado do Clip Studio', csp: true, origem: caminho,
    tam: c(Math.round(tam || 10), 1, 200), opac: c(Math.round(opac != null ? (opac <= 1 ? opac * 100 : opac) : 100), 5, 100),
    dureza: dureza != null ? c(dureza > 1 ? dureza / 100 : dureza, 0, 1) : 1,
    espaco: espaco != null ? c((espaco > 1 ? espaco / 100 : espaco), 0.03, 1) : (ponta ? 0.15 : 0.12),
    pTam: ferr === 'aero' ? 0.4 : 0.7, pOpac: ferr === 'aero' ? 0.6 : 0, fluxo: ferr === 'aero' ? 0.4 : 1, afina: ferr === 'caneta' ? 1.5 : 0, grao: 0, minimo: 0.15,
    ponta: ponta ? 'data:image/png;base64,' + ponta.toString('base64') : ''
  };
}

function _arq() {
  const base = path.dirname(require('./index').raiz());   // Documentos\Bancada Du-Du
  return path.join(base, 'Pinceis', 'importados.json');
}
function importados() {
  try { const v = JSON.parse(fs.readFileSync(_arq(), 'utf8')); return Array.isArray(v) ? v : []; } catch (e) { return []; /* esperado: ainda não importou nada */ }
}
function _grava(L) {
  const f = _arq(); fs.mkdirSync(path.dirname(f), { recursive: true });
  require('../../dados').gravar(f, L);   // .tmp → .bak → troca, como todo JSON de usuário
}
function importar(caminhos) {
  const atuais = importados(), novos = [], erros = [];
  for (const c of (Array.isArray(caminhos) ? caminhos : []).slice(0, 200)) {
    try { const p = ler(String(c)); const i = atuais.findIndex((x) => x.id === p.id); if (i >= 0) atuais[i] = p; else atuais.push(p); novos.push(p); }
    catch (e) { _avisaErro('bancada-csp:107', e); erros.push(path.basename(String(c))); }
  }
  _grava(atuais);
  return { ok: novos.length > 0, novos, erros, msg: novos.length ? novos.length + ' pincel(is) importado(s)' + (erros.length ? ', ' + erros.length + ' não deu' : '') + '.' : 'Não consegui ler esses arquivos.' };
}
function apagar(id) { const L = importados().filter((x) => x.id !== id); _grava(L); return L; }

module.exports = { procurar, ler, importar, importados, apagar, _pastasCsp };
