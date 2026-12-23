'use strict';
/**
 * Du-Du 3D: os .glb abrem no player próprio (renderer/companion/dudu3d.js), com as 40 animações, o rosto por
 * blendshapes e os loops fechando; figurinhas da barra para cada roupa; mascote e bandeja ligados.
 *   node tests/dudu3d.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const D3 = path.join(RAIZ, 'assets/personagens/3d');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const le = (p) => fs.readFileSync(path.join(RAIZ, p), 'utf8');

require(path.join(RAIZ, 'src/renderer/companion/dudu3d.js'));
const P = globalThis.Dudu3D;
const ANIMS = ['idle', 'pisca', 'falando', 'andando', 'arrastado', 'cai', 'pousa', 'aperta', 'oi', 'pensando', 'ok', 'erro', 'feliz', 'rindo', 'animado', 'triste', 'bravo', 'assustado', 'surpresa', 'confuso', 'timido', 'concentrado', 'tonto', 'carinho', 'mudo', 'sonolento', 'dormindo', 'acorda', 'espiando', 'entra', 'sai', 'ouvindo', 'chamando_atencao', 'olhando', 'entediado', 'andando_esquerda', 'espiando_esquerda', 'entra_esquerda', 'sai_esquerda', 'olhando_esquerda'];
const LOOPS = ['idle', 'falando', 'andando', 'arrastado', 'pensando', 'feliz', 'rindo', 'triste', 'dormindo', 'espiando', 'olhando', 'entediado', 'andando_esquerda'];
const ROUPAS = ['marinheiro', 'beisebol', 'praia', 'praia_camisa', 'tenista'];
for (const r of ROUPAS) {
  const f = path.join(D3, 'dudu_' + r + '.glb');
  if (!fs.existsSync(f)) { checa('roupa ' + r + ' existe', false); continue; }
  const b = fs.readFileSync(f);
  let m = null;
  try { m = P._carregaModelo(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); } catch (e) { checa(r + ': abre no player', false, e.message); continue; }
  const falta = ANIMS.filter((a) => !m.anims[a]);
  checa(r + ': abre, com as 40 animações', !falta.length, 'faltam ' + falta.join(', '));
  const rosto = ['olhos', 'sobrancelhas', 'boca'].map((n) => m.malhas.find((x) => x.nome === n));
  checa(r + ': rosto com blendshapes (olhos, sobrancelhas, boca)', rosto.every((x) => x && x.alvos.length >= 4) && m.skins.length === 1);
  /* loop fecha: o último quadro de cada canal igual ao primeiro */
  const abertos = [];
  for (const a of LOOPS) for (const c of m.anims[a].canais) { const L = c.larg, n = c.t.length; for (let k = 0; k < L; k++) if (Math.abs(c.v[k] - c.v[(n - 1) * L + k]) > 1e-3 && !(c.cam === 'rotation' && Math.abs(Math.abs(c.v[k]) - Math.abs(c.v[(n - 1) * L + k])) < 1e-3)) { abertos.push(a + ':' + c.no.nome); break; } }
  checa(r + ': loops fecham (último quadro = primeiro)', !abertos.length, [...new Set(abertos)].slice(0, 4).join(', '));
  const sp = path.join(D3, 'sprites', r);
  const faltaSp = ['idle', 'pensando', 'ok', 'erro', 'sono', 'feliz', 'surpresa'].filter((e) => !fs.existsSync(path.join(sp, e + '.webp')));
  checa(r + ': figurinhas da barra', !faltaSp.length, 'faltam ' + faltaSp.join(', '));
  checa(r + ': cabeças para a barra', ['idle', 'pensando', 'ok', 'erro', 'sono'].every((e) => fs.existsSync(path.join(sp, 'cabeca', e + '.webp'))));
}
checa('asset-protocol serve .glb', /EXT_OK = \/\\\.\(png\|jpe\?g\|gif\|webp\|svg\|glb\)\$\/i/.test(le('src/main/utils/asset-protocol.js')));
const comp = le('src/main/features/companion.js');
checa('payload do 3D leva o modelo da roupa (e a barra só a cabeça)', /modelo: c3\.modelo, roupa: c3\.roupa/.test(comp) && /imgs: c3\.imgsCabeca/.test(comp) && /appearance\.roupa3d/.test(comp));
checa('3D anda no ritmo do passo (velAndar)', /function velAndar\(\)/.test(comp) && /velAndar\(\)/.test(le('src/main/features/companion-vivo.js')));
checa('bandeja: Du-Du 3D e Roupa do Du-Du 3D', /'Du-Du 3D'/.test(le('src/main/index.js')) && /Roupa do Du-Du 3D/.test(le('src/main/index.js')));
const html = le('src/renderer/companion/index.html'), rj = le('src/renderer/companion/renderer.js');
checa('mascote carrega o player e o canvas', /<canvas id="c3"/.test(html) && html.indexOf('dudu3d.js') < html.indexOf('renderer.js'));
checa('mascote: estados viram animações (pose, fala, arraste, queda, andar, sono, espiar)',
  /if\(d3\)\{poseU=s;d3\.estado\(s,fb\)/.test(rj) && /d3\.falando\(ms\)/.test(rj) && /d3\.toca\("arrastado"\)/.test(rj) && /d3\.toca\("cai"\)/.test(rj) && /d3\.toca\("pousa"\)/.test(rj)
  && /andando_esquerda/.test(rj) && /d3\.toca\("sonolento"\)/.test(rj) && /d3\.toca\("acorda"/.test(rj) && /espiando_esquerda/.test(rj));
checa('WebGL falhou: volta para as figurinhas', /\.catch\(function\(e\)\{if\(d3url===url\)d3url="";root\.removeAttribute\("data-3d"\)/.test(rj));
checa('segue o mouse com o olho (main manda o cursor, player mexe olhos e cabeça)', /comp:mouse/.test(comp) && /onCompMouse/.test(le('src/preload/preload.js')) && /d3\.olhar\(/.test(rj) && /olhar_esquerda/.test(le('src/renderer/companion/dudu3d.js')));
require(path.join(RAIZ, 'src/renderer/companion/sons3d.js'));
checa('efeitos sonoros das animações (pega, solta, quique, pousa, tonto, passos…)', ['pega', 'solta', 'quique', 'pousa', 'tonto', 'passo', 'aperta', 'carinho', 'bocejo', 'acorda'].every((n) => globalThis.Sons.lista().includes(n))
  && html.indexOf('sons3d.js') < html.indexOf('renderer.js') && /function som\(n,k\)\{if\(S&&sfxOn&&!mudoOn/.test(rj) && /som\("pega"\)/.test(rj) && /passos\(true\)/.test(rj));
{ const b = fs.readFileSync(path.join(D3, 'dudu_tenista.glb')); const m = P._carregaModelo(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const T = ['tenis_parado', 'tenis_joga', 'tenis_quicando', 'tenis_embaixadinha', 'tenis_saque', 'tenis_espera', 'tenis_comemora'];
  checa('tenista: animações de tênis e o nó da bola (para virar a bolinha solta no saque)', T.every((a) => m.anims[a]) && m.porNome.bola && m.anims.tenis_saque.dur > 1.02); }
checa('tenista: brinca à toa e saca a bola para a tela', /function brincaTenis\(\)/.test(rj) && /compLancaBola\(\{/.test(rj) && /d3\.tempo\(\)>=1\.02/.test(rj) && /chars\.roupa==="tenista"/.test(rj));
checa('Du-Du 3D vem desligado: fora do sorteio (aleatório), padrão continua o dudu de sempre', /names = names\.filter\(\(n\) => n !== 'dudu3d'\)/.test(comp) && /character: 'dudu'/.test(le('src/main/config-store.js')));
checa('barra: cabeça do 3D um pouco afastada', /classList\.toggle\('cab3d'/.test(le('src/renderer/command/renderer.js')) && /#stage\.cab3d\{margin-bottom:6px\}/.test(le('src/renderer/command/styles.css')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
