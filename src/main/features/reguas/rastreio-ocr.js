'use strict';
/* Tracking das réguas › etapa 3 (30/12/2026): lê o texto do título do Clip pelo OCR do Windows.
 * O Clip Studio desenha o título com o tamanho e o zoom da folha por conta própria; o título nativo do
 * Windows é só "CLIP STUDIO PAINT". A janela das réguas manda uma foto da faixa do título (recortada do
 * mesmo fluxo da janela do Clip) e este módulo devolve o texto lido pelo OCR do Windows (Windows.Media.Ocr)
 * num processo PowerShell que fica aberto só enquanto o acompanhamento está ligado.
 * Módulo separado: apagar a chamada em rastreio.js desliga o OCR (o acompanhamento volta a depender do
 * título nativo, quando o programa mostrar o zoom nele). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { avisa: _avisaErro } = require('../../utils/aviso-erro');

const PS_OCR = [
  "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
  "$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]",
  "$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]",
  "$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]",
  "$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]",
  "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
  "function Await($op, $type) { $m = $asTaskGeneric.MakeGenericMethod($type); $t = $m.Invoke($null, @($op)); $t.Wait() | Out-Null; $t.Result }",
  "$engine = $null",
  "try { $lang = New-Object Windows.Globalization.Language 'en-US'; $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang) } catch { $null = $_ }",
  "if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }",
  "if (-not $engine) { [Console]::Out.WriteLine('SEMOCR'); [Console]::Out.Flush(); exit 0 }",
  "[Console]::Out.WriteLine('PRONTO')",
  "[Console]::Out.Flush()",
  "while ($true) {",
  "  $line = [Console]::In.ReadLine()",
  "  if ($null -eq $line -or $line -eq 'SAIR') { break }",
  "  try {",
  "    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($line)) ([Windows.Storage.StorageFile])",
  "    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])",
  "    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])",
  "    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])",
  "    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])",
  "    [Console]::Out.WriteLine('TEXT=' + ($result.Text -replace '[\\r\\n]+', ' '))",
  "    try { $bitmap.Dispose() } catch { $null = $_ }",
  "    try { $stream.Dispose() } catch { $null = $_ }",
  "  } catch {",
  "    [Console]::Out.WriteLine('ERRO=' + $_.Exception.Message)",
  "  }",
  "  [Console]::Out.Flush()",
  "}",
  ""
].join('\n');

let proc = null, prontoP = null, pendente = null, fila = Promise.resolve(), fechando = false, contador = 0;

function pegaPng(dataUrl) {
  const m = /^data:image\/png;base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  return Buffer.from(m[1], 'base64');
}

function apagaArquivo(caminho) {
  if (!caminho) return;
  try { fs.unlinkSync(caminho); } catch (e) { /* esperado: arquivo temporário já apagado */ }
}

function fechaServidor(motivo) {
  fechando = true;
  if (proc) {
    const p = proc;
    proc = null;
    p._saindo = true;
    if (p._timer) { clearTimeout(p._timer); p._timer = null; }
    try { p.stdin.write('SAIR\n'); } catch (e) { /* esperado: processo já fechou */ }
    try { p.kill(); } catch (e) { /* esperado: processo já fechou */ }
  }
  const espera = pendente;
  pendente = null;
  if (espera) {
    clearTimeout(espera.timer);
    apagaArquivo(espera.caminho);
    espera.resolve({ ok: false, msg: motivo || 'O OCR do título foi fechado.' });
  }
  prontoP = null;
  fechando = false;
}

function iniciaProc() {
  if (proc && prontoP) return prontoP;
  const b64 = Buffer.from(PS_OCR, 'utf16le').toString('base64');
  let resolver = null, rejeitar = null;
  prontoP = new Promise((ok, erro) => { resolver = ok; rejeitar = erro; });
  let p;
  try {
    p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    _avisaErro('rastreio-ocr:93', e);
    prontoP = null;
    return Promise.reject(e);
  }
  proc = p; fechando = false; p._saindo = false;
  let iniciado = false, resto = '', erros = '';
  p._timer = setTimeout(function () {
    if (!iniciado && proc === p) { fechaServidor('O OCR do Windows demorou para iniciar.'); }
  }, 15000);
  p.stdout.on('data', function (b) {
    resto += b.toString('utf8');
    let i;
    while ((i = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, i).replace(/\r$/, '');
      resto = resto.slice(i + 1);
      if (linha === 'PRONTO') {
        if (!iniciado) { iniciado = true; if (p._timer) { clearTimeout(p._timer); p._timer = null; } resolver(); }
      } else if (linha === 'SEMOCR') {
        if (!iniciado) { iniciado = true; if (p._timer) { clearTimeout(p._timer); p._timer = null; } rejeitar(new Error('O OCR do Windows não está disponível neste PC.')); }
        if (proc === p) fechaServidor('sem OCR');
      } else if (linha.indexOf('TEXT=') === 0) {
        const e = pendente; pendente = null;
        if (e) { clearTimeout(e.timer); apagaArquivo(e.caminho); e.resolve({ ok: true, texto: linha.slice(5) }); }
      } else if (linha.indexOf('ERRO=') === 0) {
        const e = pendente; pendente = null;
        if (e) { clearTimeout(e.timer); apagaArquivo(e.caminho); e.resolve({ ok: false, msg: 'O OCR não conseguiu ler o título: ' + linha.slice(5) }); }
      }
    }
  });
  p.stderr.on('data', function (b) { if (erros.length < 4000) erros += b.toString('utf8'); });
  p.on('error', function (e) {
    _avisaErro('rastreio-ocr:124', e);
    if (!iniciado) { iniciado = true; if (p._timer) { clearTimeout(p._timer); p._timer = null; } rejeitar(e); }
    if (proc === p) proc = null;
  });
  p.on('exit', function () {
    if (proc === p) proc = null;
    if (p._timer) { clearTimeout(p._timer); p._timer = null; }
    if (!iniciado) {
      iniciado = true;
      rejeitar(new Error('O OCR do Windows fechou antes de começar' + (erros ? ': ' + erros.trim().slice(0, 200) : '.')));
      return;
    }
    if (!p._saindo && !fechando && erros.trim()) _avisaErro('rastreio-ocr:136', new Error(erros.trim().slice(0, 300)));
    const e = pendente; pendente = null;
    if (e) { clearTimeout(e.timer); apagaArquivo(e.caminho); e.resolve({ ok: false, msg: 'O OCR do Windows fechou.' }); }
  });
  return prontoP;
}

async function lerAgora(dataUrl) {
  const buf = pegaPng(dataUrl);
  if (!buf) return { ok: false, msg: 'A imagem do título não veio em PNG.' };
  try {
    await iniciaProc();
  } catch (e) {
    return { ok: false, msg: (e && e.message) || 'O OCR do Windows não iniciou.' };
  }
  if (!proc) return { ok: false, msg: 'O OCR do Windows não está rodando.' };
  const p = proc;
  const caminho = path.join(os.tmpdir(), 'dudu-rastreio-ocr-' + process.pid + '-' + (++contador) + '.png');
  try { fs.writeFileSync(caminho, buf); } catch (e) {
    _avisaErro('rastreio-ocr:155', e);
    return { ok: false, msg: 'Não consegui preparar a imagem para o OCR.' };
  }
  return new Promise(function (resolve) {
    const timer = setTimeout(function () {
      if (pendente && pendente.resolve === resolve) {
        pendente = null;
        apagaArquivo(caminho);
        fechaServidor('O OCR demorou demais.');
        resolve({ ok: false, msg: 'O OCR do título demorou demais.' });
      }
    }, 3000);
    pendente = { resolve: resolve, timer: timer, caminho: caminho };
    try { p.stdin.write(caminho + '\n'); } catch (e) {
      if (pendente && pendente.resolve === resolve) {
        pendente = null; clearTimeout(timer); apagaArquivo(caminho);
        _avisaErro('rastreio-ocr:171', e);
        resolve({ ok: false, msg: 'Não consegui mandar a imagem para o OCR.' });
      }
    }
  });
}

/* Uma leitura por vez (o processo PowerShell responde na ordem). */
function ler(dataUrl) {
  const job = fila.then(() => lerAgora(dataUrl), () => lerAgora(dataUrl));
  fila = job.then(() => {}, () => {});
  return job;
}

function fecha() {
  fila = Promise.resolve();
  fechaServidor('O OCR do título foi fechado.');
}

function iniciar(h) {
  h('reguas:rastreio-ocr', (_e, url) => ler(url));
  h('reguas:rastreio-ocr-fim', () => { fecha(); return { ok: true }; });
}

module.exports = { iniciar, ler, fecha, _teste: { PS_OCR } };
