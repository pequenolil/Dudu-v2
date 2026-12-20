'use strict';
/**
 * @module galeria/extensoes
 * @description As duas extensões do navegador (arrastar para a Galeria e baixar pasta do Pinterest) vão dentro do
 * instalador (resources/extensoes). Para instalar, a pessoa carrega a pasta "sem compactação" no Chrome/Vivaldi/Edge.
 *
 * A pasta carregada fica numa cópia em %AppData%\dudu-v2\extensoes\<nome>, e não dentro da pasta do programa:
 * - o caminho não muda quando o Du-Du atualiza ou é reinstalado (no Chrome, o id de uma extensão sem compactação
 *   vem do caminho; mudar o caminho apagaria o que ela guardou, como a lista do que já foi baixado do Pinterest);
 * - ao abrir uma versão nova do Du-Du, a cópia é atualizada sozinha (o navegador pega no próximo início ou no ↻).
 *
 *   lista()        -> [{ id, nome, desc, versao, caminho, copiada, versaoCopiada }]
 *   preparar(id)   -> { ok, caminho }   (copia/atualiza)
 *   atualizar()    -> quantas cópias foram atualizadas (roda no início)
 */
const fs = require('fs');
const path = require('path');

const EXTS = [
  { id: 'arrastar', pasta: 'extensao-arrastar', nome: 'Du-Du: arrastar para a Galeria', desc: 'Arraste uma imagem de qualquer site e solte numa pasta da Galeria ou do Eagle (ou Alt + botão direito). Do Twitter/X e Instagram, guarda também o @ do artista.' },
  { id: 'pinterest', pasta: 'extensao-pinterest', nome: 'Baixar pasta do Pinterest', desc: 'Baixa uma pasta (ou o perfil inteiro) do Pinterest com título, descrição e link de cada pin, que a Galeria usa para dar nome às imagens.' }
];

let _app = () => require('electron').app;
function _origem(e) {
  const app = _app();
  return app.isPackaged ? path.join(process.resourcesPath, 'extensoes', e.pasta) : path.join(app.getAppPath(), e.pasta);
}
const _destino = (e) => path.join(_app().getPath('userData'), 'extensoes', e.pasta);
function _versao(dir) {
  try { return String(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version || ''); } catch (_) { return ''; }
}

function lista() {
  return EXTS.map((e) => {
    const dest = _destino(e);
    const vc = _versao(dest);
    return { id: e.id, nome: e.nome, desc: e.desc, versao: _versao(_origem(e)), caminho: dest, copiada: !!vc, versaoCopiada: vc };
  });
}

function preparar(id) {
  const e = EXTS.find((x) => x.id === id);
  if (!e) return { ok: false, msg: 'Extensão desconhecida.' };
  const src = _origem(e);
  if (!_versao(src)) return { ok: false, msg: 'Não achei os arquivos da extensão nesta instalação do Du-Du.' };
  const dest = _destino(e);
  try {
    fs.mkdirSync(dest, { recursive: true });
    fs.cpSync(src, dest, { recursive: true, force: true });
  } catch (err) { return { ok: false, msg: 'Não consegui copiar a extensão: ' + String((err && err.message) || err).slice(0, 160) }; }
  return { ok: true, caminho: dest };
}

/** No início: cópias que já existem e estão numa versão diferente da que veio com o Du-Du são atualizadas. */
function atualizar() {
  let n = 0;
  for (const e of EXTS) {
    const vc = _versao(_destino(e));
    if (!vc) continue;                       // a pessoa nunca instalou essa: não cria nada
    const vo = _versao(_origem(e));
    if (vo && vo !== vc && preparar(e.id).ok) n++;
  }
  return n;
}

module.exports = { lista, preparar, atualizar, EXTS, _teste: { setApp: (f) => { _app = f; } } };
