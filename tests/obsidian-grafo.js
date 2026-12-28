'use strict';
/**
 * Obsidian › grafo do Mural (28/12): notas Mural.md → <mural>.md → <mural>/<tópico>.md ligadas por [[links]], murais de
 * dentro ligados ao mural de cima, setas viram "ligado", cartão que some apaga a nota (se ninguém mexeu nela).
 *   node tests/obsidian-grafo.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const G = require('../src/main/features/obsidian-grafo');
const V = fs.mkdtempSync(path.join(os.tmpdir(), 'obsg-')), ES = {}, conflitos = [];
const limpaNome = (s) => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f#^[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sem nome';
const escreve = (abs, txt, rel, conf) => {
  const k = rel.toLowerCase();
  if (fs.existsSync(abs)) { const at = fs.readFileSync(abs, 'utf8'); if (at === txt) return false; if (!ES[k] || fs.statSync(abs).mtimeMs > ES[k] + 2000) { conf.push(rel); return false; } }
  fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, txt); ES[k] = fs.statSync(abs).mtimeMs; return true;
};
const DB = {
  geral: { nome: 'Planejamento 2026/2027', cartoes: [{ id: 'a', tipo: 'nota', texto: 'Quanto produzir peças de Beyblade?' }, { id: 'b', tipo: 'tarefas', titulo: 'Tasks (2026)', itens: [{ t: 'Comissões', f: true }] }, { id: 's', tipo: 'mural', alvo: 'm-x' }, { id: 'col', tipo: 'coluna', titulo: 'Refs', filhos: ['r'] }, { id: 'r', tipo: 'nota', texto: 'Kai' }, { id: 't', tipo: 'traco' }], linhas: [{ de: 'a', para: 'b' }] },
  'm-x': { nome: 'Personagens', cartoes: [{ id: 'k', tipo: 'nota', texto: 'Ray' }], linhas: [] }
};
const op = () => ({ PASTA: 'Du-Du', conflitos, limpaNome, nomes: { geral: 'Planejamento 20262027' }, lista: [{ id: 'geral' }], lerMural: (id) => DB[id], anexoRel: () => '', escreve, escritos: () => ES, gravaEscritos() {} });
const ler = (r) => fs.readFileSync(path.join(V, r), 'utf8');
let g = G.escreve(V, op());
checa('escreve a bolinha "Mural" ligada ao mural', /\[\[Du-Du\/Mural\/Planejamento 20262027\|Planejamento 20262027\]\]/.test(ler('Du-Du/Mural.md')));
const nm = ler('Du-Du/Mural/Planejamento 20262027.md');
checa('nota do mural: liga ao Mural, ao quadro, aos tópicos e ao mural de dentro', /pai: "\[\[Du-Du\/Mural\|Mural\]\]"/.test(nm) && /Planejamento 20262027\.canvas/.test(nm) && /Quanto produzir peças de Beyblade/.test(nm) && /\[\[Du-Du\/Mural\/Personagens\|Personagens\]\]/.test(nm));
const na = ler('Du-Du/Mural/Planejamento 20262027/Quanto produzir peças de Beyblade.md');
checa('tópico: liga ao mural e ao cartão da seta', /mural: "\[\[Du-Du\/Mural\/Planejamento 20262027\|/.test(na) && /ligado: \["\[\[Du-Du\/Mural\/Planejamento 20262027\/Tasks \(2026\)/.test(na));
checa('lista vira caixinhas', /- \[x\] Comissões/.test(ler('Du-Du/Mural/Planejamento 20262027/Tasks (2026).md')));
checa('cartão da coluna liga na coluna', /mural: "\[\[Du-Du\/Mural\/Planejamento 20262027\/Refs\|Refs\]\]"/.test(ler('Du-Du/Mural/Planejamento 20262027/Kai.md')));
checa('mural de dentro tem a nota dele, pai = mural de cima', /pai: "\[\[Du-Du\/Mural\/Planejamento 20262027\|/.test(ler('Du-Du/Mural/Personagens.md')) && fs.existsSync(path.join(V, 'Du-Du/Mural/Personagens/Ray.md')));
checa('traço não vira nota', fs.readdirSync(path.join(V, 'Du-Du/Mural/Planejamento 20262027')).length === 4);
/* cartão some → nota some; nota mexida fica */
const kai = path.join(V, 'Du-Du/Mural/Planejamento 20262027/Kai.md'); const fut = new Date(Date.now() + 60000); fs.utimesSync(kai, fut, fut);
DB.geral.cartoes = DB.geral.cartoes.filter((c) => c.id !== 'b' && c.id !== 'r'); DB.geral.linhas = [];
g = G.escreve(V, op());
checa('cartão apagado: a nota sai', !fs.existsSync(path.join(V, 'Du-Du/Mural/Planejamento 20262027/Tasks (2026).md')) && g.apagados >= 1);
checa('nota mexida no Obsidian fica', fs.existsSync(kai));
checa('rodar de novo sem mudança não reescreve nada', G.escreve(V, op()).notas === 0);
/* nomes curtos (28/12): corte local na hora, resumo da IA guardado para o próximo envio */
(async () => {
  checa('nome longo vira curto na hora (até 5 palavras)', G.curtoLocal('Não fazer vários personagens, mas tentar fazer uma pose interessante') === 'Não fazer vários personagens, mas…' && G.curtoLocal('Kai') === 'Kai');
  DB.geral.cartoes.push({ id: 'z', tipo: 'nota', texto: 'Gosto bastante dos personagens de Beyblade, especialmente o Kai e o Ray' });
  const o = op(); o.curtos = {}; const g2 = G.escreve(V, o);
  checa('texto longo fica pendente para a IA e a nota sai com o nome curto', g2.pendentes.length >= 1 && fs.existsSync(path.join(V, 'Du-Du/Mural/Planejamento 20262027/Gosto bastante dos personagens de….md')));
  const n = await G.resume(g2.pendentes, o.curtos, async () => '"Personagens favoritos."');
  const g3 = G.escreve(V, o);
  checa('com o resumo da IA: nome de 2–4 palavras, e a nota antiga sai', n >= 1 && fs.existsSync(path.join(V, 'Du-Du/Mural/Planejamento 20262027/Personagens favoritos.md')) && !fs.existsSync(path.join(V, 'Du-Du/Mural/Planejamento 20262027/Gosto bastante dos personagens de….md')) && g3.pendentes.length === 0);
  DB.geral.cartoes.push({ id: 'im', tipo: 'imagem', nome: 'gingka.png', src: 'x' });
  const o2 = op(); o2.curtos = o.curtos; o2.anexoRel = (c) => (c.id === 'im' ? 'Du-Du/Mural/anexos/ab12-gingka.png' : '');
  G.escreve(V, o2);
  const ni = ler('Du-Du/Mural/Planejamento 20262027/gingka.png.md');
  checa('imagem: propriedade image (Extended Graph) e a imagem dentro da nota', /image: "\[\[Du-Du\/Mural\/anexos\/ab12-gingka\.png\]\]"/.test(ni) && /!\[\[Du-Du\/Mural\/anexos\/ab12-gingka\.png\]\]/.test(ni));
  /* volta (28/12): nota de tópico editada → mudanças no cartão */
  const kai2 = ler('Du-Du/Mural/Planejamento 20262027/gingka.png.md');
  checa('nota de tópico traz o id do cartão e do mural', /id: "im"/.test(kai2) && /mural_id: "geral"/.test(kai2));
  const lt = (l) => { const m = /^\s*- \[( |x)\] (.*)$/.exec(l); return m ? { feito: m[1] === 'x', t: m[2].trim() } : null; };
  const tn = G.lerTopico('---\ntipo: nota\nid: "a"\nmural_id: "geral"\n---\n\nTexto novo\ncom duas linhas\n');
  checa('lê o id, o mural e o corpo', tn && tn.id === 'a' && tn.muralId === 'geral' && tn.corpo === 'Texto novo\ncom duas linhas');
  checa('nota: o texto novo vai para o cartão; igual não muda nada', G.mudancasDoTopico({ tipo: 'nota', texto: 'velho' }, tn, lt).texto === 'Texto novo\ncom duas linhas' && G.mudancasDoTopico({ tipo: 'nota', texto: 'Texto novo\ncom duas linhas' }, tn, lt) === null);
  const tl = G.lerTopico('---\nid: "b"\nmural_id: "geral"\n---\n### Tasks\n- [x] Comissões\n- [ ] Nova tarefa\n');
  const ml = G.mudancasDoTopico({ tipo: 'tarefas', titulo: 'Tasks', itens: [{ t: 'Comissões', f: false, prazo: '2027-01-02' }] }, tl, lt);
  checa('lista: caixinha marcada e tarefa nova voltam, o prazo antigo fica', ml && ml.itens.length === 2 && ml.itens[0].f === true && ml.itens[0].prazo === '2027-01-02' && ml.itens[1].t === 'Nova tarefa');
  checa('nota sem id (antiga) não vira mudança', G.lerTopico('---\ntipo: nota\n---\noi') === null);
  console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)'); process.exit(ruim ? 1 : 0);
})();
