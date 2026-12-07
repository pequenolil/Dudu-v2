'use strict';
/**
 * Teste do módulo release-publisher
 * Verifica o reconhecimento de comandos e validações básicas
 * 
 * Execute com: node tests/test-release-publisher.js
 */

const path = require('path');

// Mock do electron.app
const mockApp = {
  isPackaged: false,
  getPath: () => path.join(__dirname, '..')
};

// Substitui o require do electron por mock
const Module = require('module');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return { app: mockApp };
  }
  if (request === './companion') {
    return { say: () => {} };
  }
  if (request === '../tts/fila-fala') {
    return { falar: () => Promise.resolve() };
  }
  return originalLoad.call(this, request, parent, isMain);
};

// Carrega o módulo
const publisher = require('../src/main/features/release-publisher');

let totalTestes = 0;
let testesOk = 0;

function teste(nome, fn) {
  totalTestes++;
  try {
    fn();
    testesOk++;
    console.log('✓', nome);
  } catch (e) {
    console.log('✗', nome, '—', e.message);
  }
}

function assert(condicao, mensagem) {
  if (!condicao) {
    throw new Error(mensagem || 'Asserção falhou');
  }
}

console.log('Testando release-publisher.js\n');

// Testes de parseComando
console.log('1. Reconhecimento de comandos:');

teste('Reconhece "upar atualização"', () => {
  const cmd = publisher.parseComando('upar atualização');
  assert(cmd !== null, 'Deveria reconhecer o comando');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
  assert(cmd.descricao === '', 'Descrição deveria estar vazia');
});

teste('Reconhece "publicar atualização"', () => {
  const cmd = publisher.parseComando('publicar atualização');
  assert(cmd !== null, 'Deveria reconhecer o comando');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
});

teste('Reconhece "subir atualização"', () => {
  const cmd = publisher.parseComando('subir atualização');
  assert(cmd !== null, 'Deveria reconhecer o comando');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
});

teste('Reconhece com "du du" no início', () => {
  const cmd = publisher.parseComando('du du upar atualização');
  assert(cmd !== null, 'Deveria reconhecer com prefixo');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
});

teste('Reconhece com descrição após dois pontos', () => {
  const cmd = publisher.parseComando('upar atualização: melhorei a voz');
  assert(cmd !== null, 'Deveria reconhecer com descrição');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
  assert(cmd.descricao === 'melhorei a voz', 'Descrição deveria ser capturada');
});

teste('Reconhece "publicar a atualização"', () => {
  const cmd = publisher.parseComando('publicar a atualização');
  assert(cmd !== null, 'Deveria reconhecer com artigo');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
});

teste('Ignora pontuação final', () => {
  const cmd = publisher.parseComando('upar atualização.');
  assert(cmd !== null, 'Deveria reconhecer ignorando pontuação');
  assert(cmd.tipo === 'publicar', 'Tipo deveria ser "publicar"');
});

console.log('\n2. Rejeição de comandos inválidos:');

teste('Rejeita comando vazio', () => {
  const cmd = publisher.parseComando('');
  assert(cmd === null, 'Não deveria reconhecer comando vazio');
});

teste('Rejeita comando sem "atualização"', () => {
  const cmd = publisher.parseComando('upar versão');
  assert(cmd === null, 'Não deveria reconhecer sem a palavra "atualização"');
});

teste('Rejeita "abrir atualização"', () => {
  const cmd = publisher.parseComando('abrir atualização');
  assert(cmd === null, 'Não deveria reconhecer verbos diferentes');
});

teste('Rejeita "verificar atualização"', () => {
  const cmd = publisher.parseComando('verificar atualização');
  assert(cmd === null, 'Não deveria confundir com comando de verificação');
});

console.log('\n3. Validações de ambiente:');

teste('isDevEnvironment() retorna boolean', () => {
  const isDev = publisher.isDevEnvironment();
  assert(typeof isDev === 'boolean', 'Deveria retornar boolean');
});

teste('hasGithubToken() retorna boolean', () => {
  const hasToken = publisher.hasGithubToken();
  assert(typeof hasToken === 'boolean', 'Deveria retornar boolean');
});

console.log('\n4. Formato de normalização:');

teste('Normaliza acentos em "atualização"', () => {
  const cmd1 = publisher.parseComando('upar atualizacao');
  const cmd2 = publisher.parseComando('upar atualização');
  assert(cmd1 !== null && cmd2 !== null, 'Deveria reconhecer ambas as grafias');
});

teste('Case insensitive', () => {
  const cmd1 = publisher.parseComando('UPAR ATUALIZAÇÃO');
  const cmd2 = publisher.parseComando('Upar Atualização');
  const cmd3 = publisher.parseComando('upar atualização');
  assert(cmd1 !== null && cmd2 !== null && cmd3 !== null, 'Deveria ser case insensitive');
});

console.log('\n' + '='.repeat(50));
console.log(`Resultado: ${testesOk}/${totalTestes} testes passaram`);
console.log('='.repeat(50));

// Restaura o Module._load original
Module._load = originalLoad;

process.exit(testesOk === totalTestes ? 0 : 1);
