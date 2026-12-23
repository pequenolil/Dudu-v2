'use strict';
/**
 * Fase 0, parte 2 — camada única de dados (src/main/dados.js) e os módulos que passaram a usá-la.
 *   node tests/dados.js       (pasta temporária; não toca nos dados do Du-Du)
 * Confere: gravação atômica com .bak; leitura que cai no .bak; arquivo estragado guardado (e nunca virando .bak);
 * troca que falha grava direto; gravarDepois junta pedidos e gravarTudo esvazia a fila; apagar leva o .bak junto;
 * state.json estragado NÃO volta para o padrão por cima das tarefas; e a torneira das gravações diretas de JSON.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

/* gravações de JSON direto (sem a camada) que ainda sobram em src/main: não pode subir. Baixe ao migrar mais. */
const LIMITE_GRAVACOES_DIRETAS = 15;   // 23/12/2026 (quase todas já com .tmp + troca; ficam para a parte 2b)

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-dados-'));
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP, isPackaged: false, getVersion: () => '0.0.0', on() {}, once() {} } };
  return original.call(this, req, parent, ...r);
};
const avisos = [];
const _warn = console.warn; console.warn = (...a) => avisos.push(a.join(' '));
const D = require(path.join(RAIZ, 'src/main/dados.js'));
D._teste.define(TMP);
const ler = (n) => fs.readFileSync(path.join(TMP, n), 'utf8');
const existe = (n) => fs.existsSync(path.join(TMP, n));

(async () => {
  try {
    /* gravar / ler */
    D.gravar('a.json', { v: 1 });
    checa('grava o JSON no lugar', JSON.parse(ler('a.json')).v === 1 && !existe('a.json.tmp'));
    D.gravar('a.json', { v: 2 });
    checa('a versão anterior vira .bak', JSON.parse(ler('a.json')).v === 2 && JSON.parse(ler('a.json.bak')).v === 1);
    checa('ler devolve o que foi gravado', D.ler('a.json', null).v === 2);
    checa('arquivo que não existe: padrão (sem aviso)', D.ler('nao.json', { p: 1 }).p === 1 && !avisos.some((a) => /nao\.json/.test(a)));
    D.gravar(path.join(TMP, 'sub', 'b.json'), [1, 2], { espaco: 2 });
    checa('caminho absoluto, cria a pasta e aceita espaço', /\n  1/.test(ler('sub/b.json')));

    /* estragado com .bak bom */
    fs.writeFileSync(path.join(TMP, 'a.json'), '{"v": 3, "pela met');
    const r1 = D.ler('a.json', null);
    const estr = fs.readdirSync(TMP).filter((f) => /^a\.json\.estragado-/.test(f));
    checa('estragado: usa o .bak', r1 && r1.v === 1);
    checa('estragado: guarda uma cópia do arquivo quebrado', estr.length === 1 && /pela met/.test(ler(estr[0])));
    D.gravar('a.json', { v: 4 });
    checa('estragado não vira .bak (o .bak bom fica)', JSON.parse(ler('a.json')).v === 4 && JSON.parse(ler('a.json.bak')).v === 1);
    D.gravar('a.json', { v: 5 });
    checa('depois de uma gravação boa, volta a girar o .bak', JSON.parse(ler('a.json.bak')).v === 4);

    /* estragado sem .bak */
    fs.writeFileSync(path.join(TMP, 'c.json'), 'xx{');
    checa('estragado sem .bak: padrão, e a cópia guardada', D.ler('c.json', { pad: true }).pad === true && fs.readdirSync(TMP).some((f) => /^c\.json\.estragado-/.test(f)));

    /* faltando (troca interrompida) mas .bak existe */
    fs.writeFileSync(path.join(TMP, 'd.json.bak'), '{"v":9}');
    checa('arquivo sumiu no meio da troca: usa o .bak', D.ler('d.json', null).v === 9);

    /* BOM */
    fs.writeFileSync(path.join(TMP, 'e.json'), '\uFEFF{"v":7}');
    checa('lê arquivo com BOM', D.ler('e.json', null).v === 7);

    /* a troca falha (Windows segurando o arquivo): grava direto */
    const ren = fs.renameSync; let vezes = 0;
    fs.renameSync = (a, b) => { if (/f\.json\.tmp$/.test(a)) { vezes++; const e = new Error('EPERM: operation not permitted'); e.code = 'EPERM'; throw e; } return ren(a, b); };
    D.gravar('f.json', { v: 1 });
    fs.renameSync = ren;
    checa('troca falhou: grava direto e não perde', vezes === 1 && JSON.parse(ler('f.json')).v === 1 && !existe('f.json.tmp'));
    checa('e o erro vai para o log', avisos.some((a) => /\[erro ignorado\] dados:\d+: EPERM/.test(a)));

    /* não dá para transformar em JSON */
    const circ = {}; circ.eu = circ;
    checa('objeto que não vira JSON: não grava nem apaga o que tinha', D.gravar('a.json', circ) === false && JSON.parse(ler('a.json')).v === 5);

    /* gravarDepois / gravarTudo */
    let n = 0;
    D.gravarDepois('g.json', () => ({ n: ++n }), 60000);
    D.gravarDepois('g.json', () => ({ n: ++n }), 60000);
    checa('gravarDepois espera (nada gravado ainda)', !existe('g.json') && D.pendente('g.json'));
    checa('gravarTudo grava 1 vez só, a mais nova', D.gravarTudo() === 1 && JSON.parse(ler('g.json')).n === 1 && !D.pendente('g.json'));
    D.gravarDepois('h.json', () => ({ ok: 1 }), 20);
    await new Promise((r) => setTimeout(r, 80));
    checa('gravarDepois grava sozinho depois do tempo', existe('h.json'));

    /* apagar */
    D.gravar('i.json', { v: 1 }); D.gravar('i.json', { v: 2 });
    D.apagar('i.json');
    checa('apagar leva o .bak junto (não ressuscita)', !existe('i.json') && !existe('i.json.bak') && D.ler('i.json', null) === null);

    /* state-store: state.json estragado não volta para o padrão por cima das tarefas */
    const paths = require(path.join(RAIZ, 'src/main/utils/paths'));
    const sp = paths.statePath();
    fs.mkdirSync(path.dirname(sp), { recursive: true });
    fs.writeFileSync(sp + '.bak', JSON.stringify({ guarda: { tarefas: [{ t: 'comprar tinta' }] } }));
    fs.writeFileSync(sp, '{"guarda": {"tarefas": [{"t": "comp');
    const S = require(path.join(RAIZ, 'src/main/state-store.js'));
    S.init();
    checa('state.json estragado: as tarefas voltam do .bak', (S.get('guarda.tarefas') || [])[0] && S.get('guarda.tarefas')[0].t === 'comprar tinta');
    S.set('teste', 1); S.flush();
    const disco = JSON.parse(fs.readFileSync(sp, 'utf8'));
    checa('e a gravação seguinte mantém as tarefas', disco.guarda && disco.guarda.tarefas[0].t === 'comprar tinta' && disco.teste === 1);
    checa('o state.json quebrado ficou guardado', fs.readdirSync(path.dirname(sp)).some((f) => /^state\.json\.estragado-/.test(f)));

    /* módulos que passaram a usar a camada */
    const usa = (rel, re) => re.test(fs.readFileSync(path.join(RAIZ, rel), 'utf8'));
    const migrados = ['src/main/state-store.js', 'src/main/ai/cerebro.js', 'src/main/ai/intencao.js', 'src/main/ai/ml-brain.js', 'src/main/features/galeria/index.js', 'src/main/features/leitor-pdf.js', 'src/main/features/reader.js'];
    checa('state, cérebro, intenções, memórias do ML, pastas da Galeria, biblioteca e progresso do leitor usam a camada',
      migrados.every((f) => usa(f, /dados'\)|require\('\.\/dados'\)|require\('\.\.\/dados'\)|require\('\.\.\/\.\.\/dados'\)/)));
    checa('o Du-Du esvazia a fila da camada ao fechar', usa('src/main/index.js', /require\('\.\/dados'\)\.gravarTudo\(\)/));

    /* torneira */
    const diretas = [];
    (function anda(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) anda(p);
        else if (/\.js$/.test(e.name) && !/[\\/]src[\\/]main[\\/]dados\.js$/.test(p)) {
          fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (/(?:writeFileSync|writeFile)\([^;]*JSON\.stringify/.test(l)) diretas.push(path.relative(RAIZ, p) + ':' + (i + 1)); });
        }
      }
    })(path.join(RAIZ, 'src', 'main'));
    checa('gravações diretas de JSON fora da camada: ' + diretas.length + ' (limite ' + LIMITE_GRAVACOES_DIRETAS + ')', diretas.length <= LIMITE_GRAVACOES_DIRETAS, 'use require(\'dados\').gravar — novas: ' + diretas.slice(-3).join(', '));
  } catch (e) { checa('o teste rodou sem quebrar', false, e && e.stack); }
  console.warn = _warn;
  Module._load = original;
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
