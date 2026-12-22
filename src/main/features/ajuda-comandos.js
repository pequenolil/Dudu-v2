'use strict';
/**
 * @module features/ajuda-comandos
 * @description "Como faço X?" na barra: acha o comando certo na lista de funções (renderer/funcoes-dados.js, a mesma
 * da janela Funções e das lições) e diz qual é, abrindo a lição daquele grupo no passo do comando.
 * A lista é lida uma vez (o arquivo é um script de janela: window.FUNCOES = [...]), rodado num contexto isolado.
 * Cada grupo vira uma lição "g-<slug>" com passos de até PASSO comandos (aprender.html monta do mesmo jeito).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PASSO = 3;
let _lista = null;

const _sem = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slug = (s) => _sem(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function lista() {
  if (_lista) return _lista;
  try {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'renderer', 'funcoes-dados.js'), 'utf8');
    const ctx = { window: {} };
    vm.runInNewContext(src, ctx, { timeout: 500 });
    _lista = Array.isArray(ctx.window.FUNCOES) ? ctx.window.FUNCOES : [];
  } catch (e) { console.error('[ajuda] não li a lista de funções:', e && e.message); _lista = []; }
  return _lista;
}

/* palavras que não ajudam a achar (perguntas, artigos, "du-du") */
const VAZIAS = new Set('como faco faz fazer eu um uma o a os as de do da dos das no na nos nas em para pra pro por que e se me te lhe ao aos com sobre isso esse essa coisa jeito usar uso dudu du ajuda aprender quero queria posso consigo da pode'.split(' '));
const _palavras = (s) => _sem(s).split(/[^a-z0-9%+]+/).filter((w) => w.length > 1 && !VAZIAS.has(w));
/* jeitos de pedir que não aparecem na lista: viram as palavras que aparecem */
const SINONIMOS = { quieto: 'cala falar', silencio: 'cala falar', mudo: 'cala falar', calar: 'cala', memoria: 'desempenho', ram: 'desempenho', lento: 'desempenho', travando: 'desempenho',
  print: 'captura tela', printar: 'captura tela', screenshot: 'captura tela', musica: 'tocar musica', manga: 'abrir leitor', pdf: 'pdf', imagem: 'galeria imagem', imagens: 'galeria imagem', referencia: 'refs galeria', referencias: 'refs galeria',
  tema: 'estilo', visual: 'estilo', aparencia: 'estilo', arquivo: 'acha', arquivos: 'acha', procurar: 'acha procura', achar: 'acha', encontrar: 'acha', alarme: 'lembrar avise', avisar: 'avise', aviso: 'avise', timer: 'timer', escrever: 'querido escreve' };
const _expande = (ws) => ws.concat(...ws.map((w) => (SINONIMOS[w] ? SINONIMOS[w].split(' ') : [])));
/* raiz simples (lembretes/lembrete, tocar/toca, abrir/abre) */
const _raiz = (w) => (w.length > 4 ? w.replace(/(oes|aes|es|s|ar|er|ir|ando|endo|ado|ido)$/, '') : w).slice(0, 6);

/**
 * Melhor comando para o pedido. null se nada bate o bastante.
 * @returns {{ grupo: string, licao: string, passo: number, comando: string, desc: string, pontos: number } | null}
 */
function buscar(texto) {
  const q = _expande(_palavras(texto));
  if (!q.length) return null;
  const qr = q.map(_raiz);
  let melhor = null;
  lista().forEach((g, gi) => {
    const nomeG = _palavras(g[0]).map(_raiz);
    (g[1] || []).forEach((c, ci) => {
      const cmd = _palavras(c[0]).map(_raiz), desc = _palavras(c[1]).map(_raiz);
      let p = 0;
      for (const w of qr) {
        if (cmd.includes(w)) p += 3;
        else if (cmd.some((x) => x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x)))) p += 2;
        if (desc.includes(w)) p += 2;
        if (nomeG.includes(w)) p += 1;
      }
      p = p / Math.sqrt(qr.length);   // pedido longo não ganha só por ter mais palavras
      if (p > 0 && (!melhor || p > melhor.pontos)) {
        /* "pausar | tocar | pular música": mostra a variação que tem mais a ver com o pedido */
        const vars = String(c[0]).split(' | ');
        const qual = vars.map((v) => _palavras(v).map(_raiz).filter((x) => qr.includes(x)).length);
        const comando = vars[qual.indexOf(Math.max(...qual))] || vars[0];
        melhor = { grupo: g[0], licao: 'g-' + slug(g[0]), passo: Math.floor(ci / PASSO), comando, desc: c[1], pontos: +p.toFixed(2), gi };
      }
    });
  });
  return melhor && melhor.pontos >= 2 ? melhor : null;
}

module.exports = { buscar, lista, slug, PASSO };
