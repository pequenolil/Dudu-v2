'use strict';
/**
 * @module asset-protocol
 * @description Protocolo próprio "dudu-asset://" para as janelas carregarem imagens locais
 * (sprites de personagens/) sem file:// e sem desligar o webSecurity.
 *
 *   dudu-asset://personagens/<arquivo>   → paths.personagensDir()/<arquivo>
 *
 * Só serve arquivos de dentro das pastas da lista (nada de ../), e só os tipos de imagem.
 * Uso (index.js):
 *   registrarEsquema()  — ANTES de app.whenReady() (exigência do Electron)
 *   ativar()            — depois do ready e antes de criar as janelas
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { protocol, net } = require('electron');
const paths = require('./paths');

const ESQUEMA = 'dudu-asset';

/* host da URL → pasta real */
const PASTAS = {
  personagens: () => paths.personagensDir()
};

const EXT_OK = /\.(png|jpe?g|gif|webp|svg)$/i;

function registrarEsquema() {
  protocol.registerSchemesAsPrivileged([{
    scheme: ESQUEMA,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }]);
}

function ativar() {
  protocol.handle(ESQUEMA, (req) => {
    try {
      const u = new URL(req.url);
      const base = PASTAS[u.hostname];
      if (!base) return new Response('Not found', { status: 404 });
      const raiz = path.resolve(base());
      const nome = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
      const alvo = path.resolve(raiz, nome);
      // fora da pasta (../) ou tipo não permitido: recusa
      if (!alvo.startsWith(raiz + path.sep) || !EXT_OK.test(alvo)) return new Response('Forbidden', { status: 403 });
      return net.fetch(pathToFileURL(alvo).toString());
    } catch (e) {
      return new Response('Bad request', { status: 400 });
    }
  });
}

/** URL dudu-asset:// para um arquivo de uma das pastas da lista. */
function url(pasta, arquivo) {
  return ESQUEMA + '://' + pasta + '/' + encodeURIComponent(String(arquivo || ''));
}

module.exports = { registrarEsquema, ativar, url, ESQUEMA };
