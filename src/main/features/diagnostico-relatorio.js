'use strict';
/**
 * @module features/diagnostico-relatorio
 * @description O que vai junto, sozinho, quando alguém manda um bug pelo Du-Du ("reportar bug …"): um resumo para
 * achar o problema sem pedir arquivo nenhum (pedido do Lucas, 23/12: o Otaene com a Galeria a 4 fps).
 *   - Galeria: quantas imagens, quantas sem miniatura (a grade carrega a original, pesada), quantas do Eagle
 *   - Travadas: resumo do galeria/lentidao.log (quantas, a maior, o que mais aparece) e as da janela
 *   - Placa de vídeo: fabricante, se a aceleração está ligada
 *   - Memória por parte do Du-Du (a mesma conta do comando "memória")
 *   - Últimos avisos do log
 * Tudo passa pelo limpa() (utils/aviso-erro): sai o que estava entre aspas (buscas digitadas, nomes de arquivo, trechos
 * de conversa), chaves e o nome do usuário. O usuário vê tudo na tela de confirmação antes de enviar.
 *   coletar() -> Promise<[[titulo, texto], …]>   (cada texto com no máximo 800 letras: campo de embed do Discord)
 */
const fs = require('fs');
const path = require('path');
const { avisa: _avisaErro, limpa } = require('../utils/aviso-erro');

const MAX = 800;   // 5 campos × 800 + o resto do embed cabe no limite de 6.000 letras do Discord
const corta = (t) => { t = String(t || '').trim(); return t.length > MAX ? t.slice(0, MAX - 1) + '…' : (t || '—'); };
const limpaLinhas = (t) => String(t || '').split('\n').map((l) => limpa(l)).join('\n');

/* ---------- Galeria ---------- */
function galeria() {
  /* só se a Galeria já carregou nesta sessão: carregar 50 mil itens só para o relatório pesaria */
  const chave = Object.keys(require.cache).find((k) => /[\\/]galeria[\\/]banco\.js$/.test(k));
  if (!chave) return 'não foi aberta desde que o Du-Du abriu';
  try {
    const banco = require.cache[chave].exports;
    const t = banco.todos();
    let pasta = 0, semMini = 0, eagle = 0, ia = 0, grandes = 0;
    for (const i of t) {
      if (i.fonte === 'eagle') eagle++; else pasta++;
      if (i.semMini) semMini++;
      if (i.ia) ia++;
      if ((i.w || 0) * (i.h || 0) > 12e6) grandes++;
    }
    return t.length + ' imagens (' + pasta + ' de pastas, ' + eagle + ' do Eagle) · sem miniatura: ' + semMini +
      ' · maiores que 12 MP: ' + grandes + ' · marcadas pela IA: ' + ia;
  } catch (e) { _avisaErro('diag-relatorio:40', e); return 'não consegui ler'; }
}

/* ---------- travadas (galeria/lentidao.log) ---------- */
function travadas(arq) {
  let txt = '';
  try {
    const f = arq || path.join(require('electron').app.getPath('userData'), 'galeria', 'lentidao.log');
    const st = fs.statSync(f);
    const fd = fs.openSync(f, 'r');
    try {
      const n = Math.min(st.size, 200 * 1024), buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, st.size - n);
      txt = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch (e) { if (e && e.code === 'ENOENT') return 'nenhuma anotada'; _avisaErro('diag-relatorio:55', e); return 'não consegui ler'; }
  /* só a última sessão (desde o último "--- Du-Du aberto ---") */
  const k = txt.lastIndexOf('--- Du-Du aberto ---');
  const linhas = (k >= 0 ? txt.slice(k) : txt).split('\n');
  let nP = 0, maxP = 0, nJ = 0, maxJ = 0, semTarefa = 0;
  const causas = new Map();
  for (const l of linhas) {
    let m = /TRAVOU (\d+)ms · (.*)$/.exec(l);
    if (m && !/janela TRAVOU/.test(l)) {
      const ms = +m[1]; nP++; if (ms > maxP) maxP = ms;
      if (/sem tarefa marcada/.test(m[2])) { semTarefa++; continue; }
      for (const parte of m[2].split(' | ')) {
        const nome = limpa(parte.replace(/\s+\d+ms(?:, ainda\))?\)?$/, '').replace(/\s*\(\d+ms, ainda\)$/, '')).replace(/\d{3,}/g, 'N').slice(0, 40);
        causas.set(nome, (causas.get(nome) || 0) + 1);
      }
      continue;
    }
    m = /janela TRAVOU (\d+)ms/.exec(l);
    if (m) { const ms = +m[1]; nJ++; if (ms > maxJ) maxJ = ms; }
  }
  if (!nP && !nJ) return 'nenhuma nesta sessão';
  const top = [...causas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => n + ' (' + c + 'x)');
  return 'Du-Du parado: ' + nP + 'x (maior ' + maxP + ' ms' + (semTarefa ? ', ' + semTarefa + ' sem tarefa marcada' : '') + ')' +
    (top.length ? '\nmais comuns: ' + top.join(', ') : '') +
    '\njanela da Galeria travou: ' + nJ + 'x' + (nJ ? ' (maior ' + maxJ + ' ms)' : '');
}

/* ---------- placa de vídeo ---------- */
const FAB = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x1022: 'AMD', 0x8086: 'Intel', 0x1414: 'Microsoft (sem placa: modo básico)', 0x5143: 'Qualcomm' };
async function placa() {
  try {
    const { app } = require('electron');
    const info = await app.getGPUInfo('basic');
    const devs = (info && info.gpuDevice) || [];
    const nomes = devs.map((d) => (FAB[d.vendorId] || ('fabricante 0x' + Number(d.vendorId || 0).toString(16))) + (d.active ? ' (em uso)' : ''));
    const st = app.getGPUFeatureStatus ? app.getGPUFeatureStatus() : {};
    const acel = st.gpu_compositing ? String(st.gpu_compositing).replace(/_/g, ' ') : '?';
    return (nomes.join(', ') || 'não informou') + ' · aceleração: ' + acel;
  } catch (e) { _avisaErro('diag-relatorio:93', e); return 'não consegui ler'; }
}

async function memoria() {
  try { return limpaLinhas(await require('./uso-memoria').texto()); }
  catch (e) { _avisaErro('diag-relatorio:98', e); return 'não consegui medir'; }
}

function avisos() {
  try {
    const L = require('../utils/logger');
    const l = L.ultimasLinhas(8, 'erro').map((x) => x.replace(/^\[[^\]]+\]\s*/, ''));
    return l.length ? limpaLinhas(l.join('\n')) : 'nenhum';
  } catch (e) { _avisaErro('diag-relatorio:106', e); return 'não consegui ler'; }
}

async function coletar() {
  const [gpu, mem] = await Promise.all([placa(), memoria()]);
  return [
    ['Galeria', corta(galeria())],
    ['Travadas', corta(travadas())],
    ['Placa de vídeo', corta(gpu)],
    ['Memória por parte', corta(mem)],
    ['Últimos avisos', corta(avisos())]
  ];
}

module.exports = { coletar, galeria, travadas, placa, memoria, avisos };
