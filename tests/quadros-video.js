'use strict';
/**
 * Quadros de vídeo (src/main/features/quadros-video.js): baixa pelo "Baixar Mídia do X" (servidor local falso aqui,
 * com a mesma API: video/config, video/info, video/baixar, video/estado e o cabeçalho X-Token) e separa os quadros com
 * o ffmpeg (de verdade, se existir no PC que roda o teste: todos, 1 a cada N, trecho, cena).
 *   node tests/quadros-video.js   (roda também no `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const Module = require('module');
const { spawnSync } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-quadros-'));
const CFG = {};
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => DIR, isPackaged: false, getVersion: () => '0', on() {} } };
  if (path.basename(String(req)).replace(/\.js$/, '') === 'config-store') return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } };
  return original.call(this, req, parent, ...r);
};
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const ffmpeg = (() => { for (const c of ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'C:\\BaixarMidiaX\\ferramentas\\ffmpeg.exe']) { try { if (fs.existsSync(c) && spawnSync(c, ['-version']).status === 0) return c; } catch (_) {} } return ''; })();

(async () => {
  const Q = require(path.join(RAIZ, 'src/main/features/quadros-video'));

  console.log('1) Argumentos do ffmpeg');
  let a = Q.argsFfmpeg('v.mp4', '/saida', { modo: 'cada', n: 3, inicio: '0:10', fim: '0:20' }).join(' ');
  checa('1 a cada 3, de 0:10 a 0:20 (o fim é a hora do vídeo, não duração)', /select='not\(mod\(n\\,3\)\)'/.test(a) && /-ss 0:10/.test(a) && /-to 0:20/.test(a) && /-copyts/.test(a) && /-fps_mode vfr/.test(a) && !/-vsync/.test(a), a);
  a = Q.argsFfmpeg('v.mp4', '/saida', { modo: 'cena' }).join(' ');
  checa('só quando a cena muda; no máximo 3000 quadros e 1280 px', /gt\(scene\\,0\.25\)/.test(a) && /-frames:v 3000/.test(a) && /min\(1280/.test(a), a);
  a = Q.argsFfmpeg('v.mp4', '/saida', { modo: 'todos', inicio: 'rm -rf', fim: '1;2' }).join(' ');
  checa('tempo esquisito é ignorado (só número ou h:mm:ss)', !/-ss/.test(a) && !/-to/.test(a), a);

  checa('link do YouTube sem o rastreio da busca (&pp=…, si, feature); fica v, t e list', Q.limpaLink('https://www.youtube.com/watch?v=LhotmQ8Skj0&pp=ygUNZ2VudGUgYW5kYW5kbw%3D%3D') === 'https://www.youtube.com/watch?v=LhotmQ8Skj0' && Q.limpaLink('https://youtu.be/abc?si=xyz&t=30') === 'https://youtu.be/abc?t=30' && Q.limpaLink('https://x.com/a/status/1?s=20') === 'https://x.com/a/status/1?s=20');
  console.log('2) Baixador (servidor local falso, mesma API)');
  const EXE = path.join(DIR, 'baixador', 'BaixarMidiaX.exe');
  fs.mkdirSync(path.dirname(EXE), { recursive: true }); fs.writeFileSync(EXE, '');
  CFG['quadros.baixador'] = EXE;
  const VIDEO = path.join(DIR, 'teste.mp4');
  const pedidos = []; let n = 5, estado = [], infoN = 0;
  Q.ESPERA_OCUPADO.passo = 30;
  const srv = http.createServer((req, res) => {
    let corpo = ''; req.on('data', (c) => { corpo += c; });
    req.on('end', () => {
      const rota = req.url.replace('/api/', ''); pedidos.push([rota, req.headers['x-token'], corpo ? JSON.parse(corpo) : null]);
      const manda = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.headers['x-token'] !== 'segredo') return manda(403, { erro: 'token' });
      if (rota === 'video/config') return manda(200, { pasta: DIR });
      if (rota === 'video/info' && ++infoN <= 2) return manda(409, { erro: 'O navegador do X está ocupado (busca/download da aba Twitter Media). Tente quando terminar.', codigo: 'ocupado' });
      if (rota === 'video/info') return manda(200, { tipo: 'video', titulo: 'Corrida', itens: [{ url: 'https://exemplo/v', titulo: 'Corrida', thumb: '' }] });
      if (rota === 'video/baixar') { n++; estado.push({ n, titulo: 'Corrida', estado: 'baixando', pct: 40 }); setTimeout(() => { estado[estado.length - 1] = { n, titulo: 'Corrida', estado: 'ok', arquivo: VIDEO }; }, 900); return manda(200, { adicionados: 1, na_fila: false, pasta: DIR }); }
      if (rota === 'video/estado') return manda(200, { itens: estado.slice(), rodando: false });
      manda(404, { erro: 'rota' });
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(path.dirname(EXE), '.instancia.json'), JSON.stringify({ porta: srv.address().port, token: 'segredo' }));
  const avisos = [];
  let r = await Q.baixar('https://exemplo/v', { qualidade: '480' }, (p) => avisos.push(p)).catch((e) => ({ erro: e.message }));
  checa('acha o baixador aberto, lê o link, pede o vídeo e espera ficar pronto (devolve o arquivo)', r.arquivo === VIDEO && r.titulo === 'Corrida', JSON.stringify(r));
  const pb = pedidos.find((p) => p[0] === 'video/baixar');
  checa('usa o token dele e só pede o primeiro vídeo, em vídeo, na qualidade escolhida', pedidos.every((p) => p[1] === 'segredo') && pb && pb[2].modo === 'video' && pb[2].qualidade === '480' && pb[2].itens.length === 1);
  checa('"navegador do X ocupado" (login aberto / aba do X): espera e tenta de novo sozinho', infoN === 3 && avisos.some((p) => /ocupado/.test(p.msg || '')));
  checa('avisa o andamento (lendo o link, baixando %)', avisos.some((p) => p.fase === 'info') && avisos.some((p) => p.fase === 'baixando' && p.pct === 40));
  srv.close();
  fs.writeFileSync(path.join(path.dirname(EXE), '.instancia.json'), JSON.stringify({ porta: 1, token: 'x' }));
  fs.unlinkSync(EXE);
  r = await Q.conectar().catch((e) => ({ erro: e.message }));
  checa('baixador fechado e sem o .exe: explica onde procurou', /Não achei o baixador/.test(r.erro || ''), JSON.stringify(r));

  console.log('2b) Baixador próprio (yt-dlp; aqui um falso que faz o mesmo papel)');
  {
    const a = Q.argsYtdlp('https://youtu.be/x', { qualidade: '480', ffmpeg: 'C:\\ff.exe', deno: 'C:\\deno.exe', pasta: '/v' }).join(' ');
    checa('pede com reserva (até 480p → o melhor que tiver), junta em mp4 com o ffmpeg e resolve o desafio do YouTube com o deno', /-f bv\*\[height<=480\]\+ba\/b\[height<=480\]\/bv\*\+ba\/b/.test(a) && /--merge-output-format mp4/.test(a) && /--ffmpeg-location C:\\ff\.exe/.test(a) && /--js-runtimes deno:C:\\deno\.exe/.test(a) && /--no-playlist/.test(a) && /--progress /.test(a), a);
    if (process.platform !== 'win32') {
      const falso = path.join(DIR, 'yt-dlp-falso');
      fs.writeFileSync(falso, '#!/usr/bin/env node\n' + `
const a = process.argv.slice(2), fs = require('fs'), path = require('path');
const ck = a.indexOf('--cookies-from-browser') >= 0 ? a[a.indexOf('--cookies-from-browser') + 1] : '';
const cf = a.indexOf('--cookies') >= 0 ? a[a.indexOf('--cookies') + 1] : '';
fs.appendFileSync(${JSON.stringify(path.join(DIR, 'chamadas.txt'))}, (ck || (cf ? 'arquivo' : '-')) + '\\n');
const temLogin = ck || (cf && fs.existsSync(cf) && /youtube/.test(fs.readFileSync(cf, 'utf8')));
if (ck && cf) fs.writeFileSync(cf, '# Netscape HTTP Cookie File\\n.youtube.com\\tTRUE\\t/\\tTRUE\\t0\\tSID\\tx\\n.banco.com\\tTRUE\\t/\\tTRUE\\t0\\tS\\ty\\n');
if (!temLogin) { process.stderr.write('ERROR: [youtube] x: Sign in to confirm you\u2019re not a bot. Use --cookies-from-browser\\n'); process.exit(1); }
if (ck === 'vivaldi') { process.stderr.write('ERROR: Could not copy Chrome cookie database\\n'); process.exit(1); }
const o = a[a.indexOf('-o') + 1].replace('%(title).80B [%(id)s].%(ext)s', 'Corrida \u00e9 [x].mp4');
process.stdout.write('TIT Corrida \ufffd\\n'); process.stdout.write('ID x\\n'); process.stderr.write('PROG  50.0%\\n'); process.stdout.write('PROG 100.0%\\n');
fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, 'v'); process.stdout.write('ARQ ' + o.replace('\u00e9', '\ufffd') + '\\n');   // como no Windows: acento estragado
`);
      fs.chmodSync(falso, 0o755);
      CFG['quadros.ytdlp'] = falso; CFG['quadros.baixador'] = path.join(DIR, 'baixador', 'BaixarMidiaX.exe');
      fs.mkdirSync(path.join(DIR, 'baixador', 'sessao_x'), { recursive: true });
      const av = [];
      const r2 = await Q.baixarProprio('https://www.youtube.com/watch?v=x&pp=abc', { qualidade: '720' }, (p) => av.push(p)).catch((e) => ({ erro: e.message }));
      const ch = fs.readFileSync(path.join(DIR, 'chamadas.txt'), 'utf8').trim().split('\n');
      checa('YouTube pediu "não sou robô": tenta o login do Vivaldi e, travado, o do baixador; baixa e devolve o arquivo (mesmo com o acento do caminho estragado)', r2.arquivo && fs.existsSync(r2.arquivo) && /\[x\]\.mp4$/.test(r2.arquivo) && r2.titulo === 'Corrida \u00e9' && ch.length === 3 && ch[1] === 'vivaldi' && /^chromium:.*sessao_x$/.test(ch[2]), JSON.stringify({ r2, ch }));
      checa('mostra o progresso (do stdout e do stderr) e o que está tentando', av.some((p) => p.fase === 'baixando' && p.pct === 50) && av.some((p) => p.fase === 'baixando' && p.pct === 100) && av.some((p) => /login do vivaldi/.test(p.msg || '')));
      const login = fs.readFileSync(path.join(DIR, 'ferramentas', 'yt-login.txt'), 'utf8');
      checa('guarda o login lido, só com os cookies do YouTube (o do banco sai)', /youtube\.com/.test(login) && !/banco/.test(login));
      fs.writeFileSync(path.join(DIR, 'chamadas.txt'), '');
      const r4 = await Q.baixarProprio('https://youtu.be/x', {}, () => {}).catch((e) => ({ erro: e.message }));
      checa('na próxima vez usa direto o login guardado (uma chamada só; o Vivaldi pode estar aberto)', r4.arquivo && fs.readFileSync(path.join(DIR, 'chamadas.txt'), 'utf8').trim() === 'arquivo', fs.readFileSync(path.join(DIR, 'chamadas.txt'), 'utf8'));
      fs.unlinkSync(path.join(DIR, 'ferramentas', 'yt-login.txt'));
      fs.rmSync(path.join(DIR, 'baixador', 'sessao_x'), { recursive: true, force: true }); fs.writeFileSync(path.join(DIR, 'chamadas.txt'), '');
      const r3 = await Q.baixarProprio('https://youtu.be/x', {}, () => {}).catch((e) => ({ erro: e.message, codigo: e.codigo }));
      checa('nenhum login deu: explica (feche o Vivaldi ou entre pelo baixador) e marca login_youtube (aparece o botão)', r3.codigo === 'login_youtube' && /Feche o Vivaldi/.test(r3.erro || ''), JSON.stringify(r3));
      delete CFG['quadros.ytdlp'];
    }
    checa('motor padrão é o próprio (o do amigo só com quadros.motor = baixador)', /config\.get\('quadros\.motor', 'proprio'\) === 'baixador' \? await baixar\(/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/quadros-video.js'), 'utf8')));
  }
  console.log('3) Separar os quadros (ffmpeg' + (ffmpeg ? '' : ': não tem neste PC, pulado') + ')');
  if (ffmpeg) {
    CFG['quadros.ffmpeg'] = ffmpeg;
    spawnSync(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=2', '-pix_fmt', 'yuv420p', VIDEO]);
    let x = await Q.extrair(VIDEO, { modo: 'todos', titulo: 'Corrida' }).catch((e) => ({ erro: e.message }));
    checa('todos os quadros: 2 s a 10 fps = 20 quadros, numa pasta com o nome do vídeo em quadros\\', x.quadros && x.quadros.length === 20 && x.pasta.startsWith(Q.pastaQuadros()) && /Corrida/.test(x.pasta), JSON.stringify(x).slice(0, 200));
    checa('o fps vem junto (para tocar na velocidade certa)', Math.round(x.fps) === 10, String(x.fps));
    checa('salvar/copiar só aceitam quadros feitos aqui', Q.eQuadro(x.quadros[0]) && !Q.eQuadro(VIDEO) && !Q.eQuadro(path.join(Q.pastaQuadros(), '..', 'config.json')));
    x = await Q.extrair(VIDEO, { modo: 'cada', n: 5, titulo: 'Corrida' }).catch((e) => ({ erro: e.message }));
    checa('1 a cada 5 = 4 quadros', x.quadros && x.quadros.length === 4, JSON.stringify(x).slice(0, 200));
    x = await Q.extrair(VIDEO, { modo: 'todos', inicio: '0.5', fim: '1.5', titulo: 'Corrida' }).catch((e) => ({ erro: e.message }));
    checa('só um trecho (0,5 s a 1,5 s) = ~10 quadros', x.quadros && x.quadros.length >= 9 && x.quadros.length <= 11, JSON.stringify(x).slice(0, 200));
    x = await Q.extrair(path.join(DIR, 'nao-existe.mp4'), {}).catch((e) => ({ erro: e.message }));
    checa('vídeo que não existe: erro explicado', /Não achei o vídeo/.test(x.erro || ''));
  }
  const src = fs.readFileSync(path.join(RAIZ, 'src/main/features/quadros-video.js'), 'utf8');
  checa('nunca fecha o baixador nem apaga nada dele (o login do baixador só é lido pelo yt-dlp, que copia o banco)', !/taskkill|rmSync/.test(src) && (src.match(/unlinkSync\(/g) || []).length <= 2 && /unlinkSync\(tmp\)/.test(src) && !/writeFileSync\([^)]*sessao/.test(src));
  const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
  const barra = ler('src/main/ipc/barra.js'), win = ler('src/main/windows.js'), pre = ler('src/preload/preload.js'), html = ler('src/renderer/quadros.html');
  const re = new RegExp(/const mq = (\/.*\/i)\.exec/.exec(barra)[1].slice(1, -2), 'i');
  checa('barra: "quadros <link>", "desmontar vídeo", "frames" abrem a janela com o link', re.test('quadros https://youtu.be/abc') && re.exec('desmontar vídeo https://x.com/a/status/1')[1] === 'https://x.com/a/status/1' && re.test('frames') && !re.test('quadros de lembretes') && /windows\.openQuadros\(mq\[1\] \|\| ''\)/.test(barra));
  checa('janela: só ela usa os canais; no estilo da barra; fecha = cancela', /function openQuadros\(link\)/.test(win) && /BrowserWindow\.fromWebContents\(e\.sender\) === w/.test(src) && /_JANELAS_MENU = \(\) => \[_settings, _aprender, _quadros/.test(win) && /quadros-video'\)\.cancelar\(\)/.test(win) && /quadros: \{/.test(pre));
  checa('visualizador: quadro a quadro, tocar devagar, papel vegetal, copiar, salvar na Galeria, abertos antes', ['id="ant"', 'id="play"', 'id="vel"', 'id="veg"', 'id="copiar"', 'id="salvar"', 'id="recentes"'].every((x) => html.includes(x)) && /ArrowRight/.test(html));
  checa('abriu o baixador: minimiza a janela dele sem roubar o foco (start /min não funciona com o Chromium dele)', /ShowWindowAsync\(\$_\.MainWindowHandle,7\)/.test(Q.PS_MIN) && /'Baixar M\*dia do X\*'/.test(Q.PS_MIN) && /_minimizaPorUmTempo\(\)\.catch/.test(src));
  checa('YouTube pediu login/anti-robô: botão "Entrar no YouTube" (login no próprio baixador)', /quadros:entrar/.test(src) && /video\/entrar_youtube/.test(src) && /id="entrarYt"/.test(html) && /loginBox/.test(html));
  /* Animatrix: abre o visor de referência dele com os quadros (mesmos argumentos do "Abrir GIF ref.bat" dele) */
  { const a = Q.argsAnimatrix(['C:\\q\\pasta']);
    checa('Animatrix: abre o GIF ref com a pasta dos quadros ("-- --gif-ref <pasta>")', a.join(' ') === '-- --gif-ref C:\\q\\pasta', a.join(' '));
    checa('Animatrix: sem o programa no PC, avisa em vez de quebrar; botão só aparece se ele existir', (Q.animatrixExe() || Q.abrirAnimatrix(['x']).ok === false) && /id="anim" type="button" hidden/.test(html) && /quadros:abrirAnimatrix/.test(src) && /abrirAnimatrix: \(o\)/.test(pre)); }
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (_) {}
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.log('  FALHA ERRO NO TESTE: ' + (e && e.stack)); process.exit(1); });
