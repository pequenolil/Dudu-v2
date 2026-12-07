'use strict';
/**
 * Calibração do SIM_MIN do roteador semântico local (D7).
 *
 * Uso (na pasta do projeto, com as dependências instaladas):
 *   node tests/ml-calibrar.js
 *
 * Usa o mesmo modelo e as mesmas intents do app (src/main/ai/ml-intents.js + extras.CATALOGO).
 * O modelo (~120 MB) vem do cache do Du-Du (%APPDATA%\dudu-v2\ml-cache) ou é baixado em tests/_tmp/ml-cache.
 * Mostra, para cada limiar, quantas frases foram para o comando certo, quantas foram para um comando
 * ERRADO (o pior caso: executa algo que a pessoa não pediu) e quantas caíram na IA sem precisar.
 */
const path = require('path');
const fs = require('fs');
const X = require('../src/main/utils/extras');
const intents = require('../src/main/ai/ml-intents');

const MODEL_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/* [frase, comando esperado | null (deve ir para a IA)] */
const CASOS = [
  ['quero escrever como foi meu dia', 'abrir diário'],
  ['abre o diário aí', 'abrir diário'],
  ['bota o mixer de sons', 'mixer'],
  ['para com esse barulho de chuva', 'parar som'],
  ['desliga os sons de fundo', 'parar som'],
  ['aparece do meu lado', 'companheiro'],
  ['vai embora da tela', 'desligar companheiro'],
  ['olha minha tela e me diz o que acha', 'olhar minha tela'],
  ['pode voltar a comentar a tela', 'ligar comentários da tela'],
  ['para de comentar minha tela', 'desligar comentários da tela'],
  ['quanto eu gastei de ia esse mês', 'tokens da claude'],
  ['o que você sabe fazer', 'todos os comandos'],
  ['qual ia você tá usando', 'status ia'],
  ['mostra meus lembretes', 'abrir notas'],
  ['abre o youtube music', 'abrir youtube music'],
  ['abre o spotify', 'spotify'],
  ['cancela o pomodoro', 'sair do modo foco'],
  ['como tá meu foco', 'status do foco'],
  ['quais avisos eu marquei', 'avisos marcados'],
  ['liga um cronômetro', 'cronômetro'],
  ['quais são minhas tarefas', 'tarefas'],
  ['pula essa música', 'pular música'],
  ['volta a música anterior', 'música anterior'],
  ['pausa a música', 'pausar'],
  ['me surpreenda com um estilo', 'me surpreende'],
  ['muda o papel de parede pro horário', 'wallpaper do momento'],
  ['liga os cursores personalizados', 'ativar cursores'],
  ['o que eu fiz hoje no diário', 'diário hoje'],
  ['lê o que eu copiei', 'ler o que copiei'],
  ['testa sua voz', 'teste voz'],
  ['tira um print', 'captura de tela'],
  ['fica quieto', 'cala a boca'],
  ['pode voltar a falar', 'pode falar'],
  ['lê a tela pra mim', 'ler a tela'],
  ['resume o que tá na tela', 'resumir a tela'],
  ['me ensina a usar você', 'tutorial'],
  ['quero conversar com você', 'conversar'],
  ['comenta essa música', 'comentar a música agora'],
  // devem ir para a IA (conversa / pedido com argumento / nada a ver)
  ['quem ganhou a copa de 2002', null],
  ['me conta uma piada', null],
  ['qual a capital da austrália', null],
  ['abre o discord', null],
  ['toca lofi no spotify', null],
  ['me lembra de pagar a luz amanhã às 9', null],
  ['quanto é 15% de 300', null],
  ['o que você acha do messi', null],
  ['escreve um poema sobre gatos', null],
  ['desliga o pc', null],
  ['como faço pra cozinhar arroz', null],
  ['qual a diferença entre ram e ssd', null]
];

function cacheDir() {
  const app = process.env.APPDATA ? path.join(process.env.APPDATA, 'dudu-v2', 'ml-cache') : '';
  if (app && fs.existsSync(app)) return app;
  const local = path.join(__dirname, '_tmp', 'ml-cache');
  fs.mkdirSync(local, { recursive: true });
  return local;
}

(async () => {
  const tf = await import('@huggingface/transformers');
  tf.env.cacheDir = cacheDir();
  tf.env.allowLocalModels = false;
  console.log('Carregando o modelo (cache: ' + tf.env.cacheDir + ')…');
  const ex = await tf.pipeline('feature-extraction', MODEL_ID, { dtype: 'q8' });
  const embed = async (t) => Float32Array.from((await ex(String(t).slice(0, 300), { pooling: 'mean', normalize: true })).data);
  const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

  const base = [];
  for (const it of intents.todas(X.CATALOGO)) {
    if (!X.comandoSeguro(it.cmd)) continue;
    for (const f of it.frases) base.push({ cmd: it.cmd, vec: await embed(f) });
  }
  console.log(base.length + ' frases de intents, ' + CASOS.length + ' casos de teste.\n');

  const res = [];
  for (const [frase, esperado] of CASOS) {
    const v = await embed(frase);
    const porCmd = new Map();
    for (const b of base) { const sc = cos(v, b.vec); if (!porCmd.has(b.cmd) || sc > porCmd.get(b.cmd)) porCmd.set(b.cmd, sc); }
    const ord = Array.from(porCmd.entries()).sort((a, b) => b[1] - a[1]);
    res.push({ frase, esperado, cmd: ord[0][0], score: ord[0][1], segundo: ord[1] ? ord[1][1] : 0 });
  }

  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  console.log('limiar  certos  errados(executa outra coisa)  perdidos(foi pra IA)  ia-ok');
  let melhor = null;
  for (let th = 0.50; th <= 0.901; th += 0.02) {
    let certos = 0, errados = 0, perdidos = 0, iaOk = 0;
    for (const r of res) {
      const pred = r.score >= th ? r.cmd : null;
      if (r.esperado === null) { if (pred) errados++; else iaOk++; continue; }
      if (!pred) perdidos++;
      else if (norm(pred) === norm(r.esperado)) certos++;
      else errados++;
    }
    const nota = certos + iaOk - 3 * errados;   // executar a coisa errada pesa 3x
    if (!melhor || nota > melhor.nota) melhor = { th, nota };
    console.log(th.toFixed(2).padEnd(8) + String(certos).padEnd(8) + String(errados).padEnd(30) + String(perdidos).padEnd(22) + iaOk);
  }
  console.log('\nLimiar sugerido para SIM_MIN: ' + melhor.th.toFixed(2) + ' (atual no app: 0.74)\n');

  console.log('Detalhe por frase (score do melhor comando):');
  for (const r of res.sort((a, b) => b.score - a.score)) {
    const ok = r.esperado === null ? '(IA)' : (norm(r.cmd) === norm(r.esperado) ? 'ok ' : 'ERR');
    console.log(r.score.toFixed(3) + '  ' + ok.padEnd(5) + r.frase.padEnd(44) + ' -> ' + r.cmd + (r.esperado && norm(r.cmd) !== norm(r.esperado) ? '   (esperado: ' + r.esperado + ')' : ''));
  }
})().catch((e) => { console.error('Falhou:', e && e.message); process.exit(1); });
