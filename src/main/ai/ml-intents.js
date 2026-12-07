'use strict';
/**
 * @module ml-intents
 * @description Intents do roteador semântico local (D4). Só dados e funções puras: sem Electron,
 * para o script de calibração (tests/ml-calibrar.js) rodar com Node puro.
 *
 *   CURADAS            — frases-exemplo escritas à mão -> comando interno
 *   gerarIntents(cat)  — intents a partir da lista REAL de comandos do app (extras.CATALOGO):
 *                        exemplo do comando + descrição como frases. Só entram comandos SEM argumento
 *                        livre (rotear "abre o steam" para o exemplo "abrir discord" seria errado).
 *   todas()            — curadas + geradas, sem duplicar comando
 *
 * Nunca inclui desligar/reiniciar/bloquear o PC (energia só por comando direto: X.comandoSeguro filtra também).
 */

const CURADAS = [
  { cmd: 'abrir diário',               frases: ['quero escrever no meu diário', 'abre meu diário', 'vou anotar como foi meu dia'] },
  { cmd: 'mixer',                      frases: ['abre o mixer de sons', 'quero mexer no volume dos sons', 'painel dos sons de ambiente'] },
  { cmd: 'parar som',                  frases: ['para os sons', 'chega de barulho de fundo', 'desliga o som ambiente'] },
  { cmd: 'companheiro',                frases: ['fica do meu lado na tela', 'liga o mascote', 'quero você aqui na lateral'] },
  { cmd: 'desligar companheiro',       frases: ['some da minha tela', 'esconde o mascote', 'tira o companheiro daqui'] },
  { cmd: 'olhar minha tela',           frases: ['o que você acha disso que estou fazendo', 'dá uma olhada na minha tela', 'comenta o que está na tela'] },
  { cmd: 'ligar comentários da tela',  frases: ['pode ficar de olho na minha tela de vez em quando', 'volta a comentar minha tela'] },
  { cmd: 'desligar comentários da tela', frases: ['para de olhar minha tela', 'não quero mais comentários da tela', 'chega de espiar minha tela'] },
  { cmd: 'tokens da claude',           frases: ['quanto eu já gastei de inteligência artificial', 'quantos tokens eu usei', 'quanto sobrou de saldo da ia'] },
  { cmd: 'todos os comandos',          frases: ['mostra tudo que você sabe fazer', 'lista de comandos', 'o que você consegue fazer'] },
  { cmd: 'status ia',                  frases: ['qual inteligência artificial está ativa', 'qual modelo você está usando agora'] },
  { cmd: 'abrir notas',                frases: ['abre meus lembretes', 'mostra o quadro de lembretes', 'quero ver minhas notas'] },
  { cmd: 'abrir youtube music',        frases: ['abre o mini player do youtube music', 'quero ouvir música no youtube music'] },
  { cmd: 'spotify',                    frases: ['abre o spotify pra mim', 'quero o player do spotify'] },
  { cmd: 'sair do modo foco',          frases: ['cancela o foco', 'chega de concentração por hoje', 'para o pomodoro'] },
  { cmd: 'ativar machine learning',    frases: ['liga o aprendizado de máquina local'] },
  { cmd: 'desativar machine learning', frases: ['desliga o aprendizado de máquina local'] },
  { cmd: 'tutorial',                   frases: ['como eu uso você', 'me ensina a usar o du-du', 'abre o guia rápido'] }
];

/* Primeiras palavras de comandos que levam argumento livre (o exemplo do catálogo traz um valor qualquer). */
const COM_ARGUMENTO = new Set([
  'abrir', 'fechar', 'forcar', 'tocar', 'lembrar', 'me', 'cancelar', 'timer', 'foco', 'folga', 'sem', 'pausa',
  'tarefa', 'feito', 'liberar', 'ao', 'trabalho', 'som', 'chuva', 'salvar', 'preset', 'estilo', 'cor', 'wallpaper',
  'querido', 'memoriza', 'esquece', 'volume', 'pasta', 'orcamento', 'estudar', 'consultar', 'gemini', 'claude', 'ollama',
  'dormir', 'avisar', 'confirmar', 'lembrar', 'modelo', 'voz', 'companheiro', 'fixar', 'proativo', 'comentar',
  'falar', 'resumo', 'ler', 'diario', 'ligar', 'desligar', 'ativar', 'pausar', 'spotify', 'curtir', 'mutar'
]);
/* ...exceto estas frases exatas, que são comandos completos sem argumento */
const SEM_ARGUMENTO_OK = new Set([
  'abrir diario', 'abrir folga', 'mixer de sons', 'spotify', 'resumo do dia', 'status do foco', 'sair do modo foco',
  'avisos marcados', 'cronometro', 'tarefas', 'folga', 'aparencia', 'me surpreende', 'estilo por horario', 'cor da musica',
  'modo companheiro', 'wallpaper do momento', 'teste voz', 'ler o que copiei', 'livros', 'captura de tela', 'status ia',
  'tokens da claude', 'uso da claude', 'conversar', 'parar de conversar', 'esquecer a conversa', 'resumo da conversa',
  'olhar minha tela', 'cala a boca', 'pode falar', 'falar o resumo do dia', 'ler a tela e comentar', 'comentar a musica agora',
  'ler a tela', 'resumir a tela', 'limpar historico', 'ajuda', 'comandos', 'favoritos', 'diario hoje', 'diario ontem',
  'resumo do dia no diario', 'desligar comentarios da tela', 'ver comentarios da tela', 'ligar a guarda', 'desligar a guarda',
  'voz ligar', 'voz desligar', 'pausar', 'tocar', 'pular musica', 'musica anterior', 'curtir', 'salvar', 'mutar',
  'ativar cursores', 'desativar cursores', 'proativo listar', 'proativo ligar', 'proativo desligar', 'o que voce sabe de mim'
]);

/* Nunca por semelhança: apagam algo ou mexem em outro programa (só digitando o comando exato). */
const SO_EXATO = new Set(['steam com flags', 'limpar historico', 'esquecer a conversa', 'salvar', 'esquece tudo']);

const _fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** O texto é um comando completo, sem argumento livre? */
function semArgumento(cmd) {
  const f = _fold(cmd);
  if (!f || /[\d<>]/.test(f) || SO_EXATO.has(f)) return false;
  if (SEM_ARGUMENTO_OK.has(f)) return true;
  const w = f.split(' ');
  if (w.length > 4) return false;
  return !COM_ARGUMENTO.has(w[0]);
}

/**
 * Intents a partir do catálogo real (extras.CATALOGO = [[categoria, [[exemplo, descrição], ...]], ...]).
 * @returns {Array<{ cmd: string, frases: string[] }>}
 */
function gerarIntents(catalogo) {
  const out = [];
  for (const [, itens] of catalogo || []) {
    for (const [exemplo, descricao] of itens || []) {
      const variantes = String(exemplo || '').split('|').map((x) => x.trim()).filter(Boolean);
      const desc = String(descricao || '').replace(/\(.*?\)/g, '').trim();
      const primeiraLonga = variantes.length && variantes[0].split(/\s+/).length > 1;
      for (let i = 0; i < variantes.length; i++) {
        const v = variantes[i];
        // "companheiro esquerdo | direito": as variantes seguintes de uma palavra só são pedaços, não comandos
        if (i > 0 && primeiraLonga && v.split(/\s+/).length === 1) continue;
        if (!semArgumento(v)) continue;
        const frases = [v];
        // a descrição só vale quando o exemplo tem uma variante só (senão "liga ou desliga" serviria às duas)
        if (desc && variantes.length === 1 && desc.length >= 6) frases.push(desc);
        out.push({ cmd: v, frases });
      }
    }
  }
  return out;
}

/** Curadas + geradas (comando repetido: junta as frases). */
function todas(catalogo) {
  const mapa = new Map();
  for (const it of [...CURADAS, ...gerarIntents(catalogo)]) {
    const k = _fold(it.cmd);
    const cur = mapa.get(k) || { cmd: it.cmd, frases: [] };
    for (const f of it.frases) if (!cur.frases.some((x) => _fold(x) === _fold(f))) cur.frases.push(f);
    mapa.set(k, cur);
  }
  return Array.from(mapa.values());
}

module.exports = { CURADAS, gerarIntents, todas, semArgumento };
