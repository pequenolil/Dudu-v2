'use strict';
/**
 * @module asset-protocol
 * @description Protocolo próprio "dudu-asset://" para as janelas carregarem imagens locais
 * (sprites de personagens/) sem file:// e sem desligar o webSecurity.
 *
 *   dudu-asset://personagens/<arquivo>   → paths.personagensDir()/<arquivo>   (também 3d/<roupa>.glb e 3d/sprites/<roupa>/<estado>.webp)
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

const EXT_OK = /\.(png|jpe?g|gif|webp|svg|glb)$/i;   // glb: o Du-Du 3D (personagens/3d)

/* Hosts resolvidos por função (a Galeria): dudu-asset://gal/t/<id> (miniatura) e dudu-asset://gal/o/<id> (original).
 * A função só devolve caminhos de imagens que estão no índice da galeria — nunca um caminho vindo da URL. */
const RESOLVEDORES = {
  gal: (nome) => {
    const m = /^([to])\/([\w-]{2,40})$/.exec(nome);
    if (!m) return null;
    const g = require('../features/galeria');
    return m[1] === 't' ? g.miniaturaArquivo(m[2]) : g.arquivo(m[2]);
  }
};
const EXT_GAL = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;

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
      const resolve = RESOLVEDORES[u.hostname];
      if (resolve) {
        const alvo = resolve(decodeURIComponent(u.pathname.replace(/^\/+/, '')));
        if (!alvo) return new Response('Not found', { status: 404 });
        if (!EXT_GAL.test(alvo)) return new Response('Forbidden', { status: 403 });
        return net.fetch(pathToFileURL(alvo).toString());
      }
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
