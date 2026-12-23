'use strict';
/**
 * Erros que antes sumiam vão para o log de verdade (utils/logger + utils/aviso-erro), um em cada parte do bloco 1:
 *   voz           → tts-cache: apagar um áudio que não existe
 *   cérebro       → intencao: intencoes.json estragado (com texto de conversa e uma chave falsa dentro); desde a
 *                   Fase 0 quem lê é a camada de dados (dados.js), que avisa com o nome do arquivo
 *   atualização   → auto-updater: a fala da narração quebra
 * Confere também: repetição grava uma vez e conta; o log não leva chave, conversa nem conteúdo de arquivo.
 *   node tests/erros-no-log.js        (usa uma pasta temporária; não toca no log do Du-Du)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-erros-'));
const electronFalso = { app: { getPath: () => TMP, isPackaged: false, getVersion: () => '0.0.0', on() {}, once() {} } };
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return electronFalso;
  if (req === 'electron-store') return class { constructor() { this.store = {}; } get(k, d) { return k in this.store ? this.store[k] : d; } set(k, v) { this.store[k] = v; } delete(k) { delete this.store[k]; } };
  return original.call(this, req, parent, ...r);
};
const quieto = { log: console.log, warn: console.warn, error: console.error, info: console.info };
const logger = require(path.join(RAIZ, 'src/main/utils/logger'));
logger.instalar();
const LOG = path.join(TMP, 'logs', 'dudu.log');
const A = require(path.join(RAIZ, 'src/main/utils/aviso-erro'));
A._teste.limpa();
/* o console continua mostrando na tela; para o teste ficar limpo, a tela some (o arquivo de log continua recebendo) */
const _tela = process.stdout.write.bind(process.stdout), _telaErr = process.stderr.write.bind(process.stderr);
const cala = () => { process.stdout.write = () => true; process.stderr.write = () => true; };
const fala = () => { process.stdout.write = _tela; process.stderr.write = _telaErr; };

(async () => {
  cala();
  let erroTeste = null;
  try {
    /* voz */
    const cache = require(path.join(RAIZ, 'src/main/tts/tts-cache'));
    for (let i = 0; i < 25; i++) cache.remove(path.join(TMP, 'nao-existe.mp3'));
    /* cérebro: arquivo estragado com conversa e chave falsa */
    fs.writeFileSync(path.join(TMP, 'intencoes.json'), '{"abre o diário da minha namorada": {"d": "sk-or-v1-FALSA1234567890abcdef"');
    require(path.join(RAIZ, 'src/main/ai/intencao')).esquecer('qualquer coisa');
    /* atualização */
    await require(path.join(RAIZ, 'src/main/utils/auto-updater')).atualizarComNarracao(() => { throw new Error('falha provocada na fala'); });
    A.gravaResumo();
  } catch (e) { erroTeste = e; }
  fala();
  Module._load = original;
  const log = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '';
  const linhas = log.split('\n').filter((l) => /\[erro (?:ignorado|repetido)\]/.test(l));
  checa('o teste rodou sem quebrar', !erroTeste, erroTeste && erroTeste.message);
  checa('voz: tts-cache aparece no log com arquivo, linha e mensagem', linhas.some((l) => /WARN\s+\[erro ignorado\] tts-cache:\d+: ENOENT/.test(l)), linhas.join(' | '));
  checa('cérebro: intencao aparece no log', linhas.some((l) => /\[erro ignorado\] (?:intencao|dados):\d+: (?:intencoes\.json ilegível: )?.*JSON/.test(l)), linhas.join(' | '));
  checa('atualização: auto-updater aparece no log', linhas.some((l) => /\[erro ignorado\] atualizacao:\d+: falha provocada na fala/.test(l)), linhas.join(' | '));
  const voz = linhas.filter((l) => /tts-cache/.test(l));
  checa('repetido: grava uma vez e conta (1ª, 10 vezes, resumo com 25)', voz.length === 3 && /\(10 vezes\)/.test(voz[1]) && /\(25 vezes\)/.test(voz[2]), voz.join(' | '));
  checa('o log não leva chave, conversa nem conteúdo do arquivo', !/sk-or|FALSA|namorada|diário/.test(log) && !/nao-existe\.mp3/.test(linhas.join('\n')), linhas.join(' | '));
  checa('nem o nome do usuário do Windows', !/[\\/]Users[\\/](?!<)/i.test(linhas.join('\n')));
  /* limpa(): casos soltos */
  const L = A.limpa;
  checa('limpa(): chaves de cada serviço somem', ['gsk_abcdefghijklmnop1234', 'nvapi-abcdefghijk12345', 'AIzaSyA1234567890abcdefghijklmn', 'AQ.Ab8RN6abcdefghijklmnopqrs', 'Bearer abc.def.ghi123'].every((k) => !L('falhou com ' + k).includes(k.slice(0, 12)) ));
  checa('limpa(): "key=" em endereço some', !/AIza|segredo/.test(L('GET https://x.com/v1?key=segredo123&x=1 403')));
  checa('limpa(): corta mensagem enorme', L('x '.repeat(500)).length <= 160);
  console.log('\n  (como ficou no log)');
  for (const l of linhas) console.log('  ' + l.replace(/^\[[^\]]+\]\s+/, ''));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
