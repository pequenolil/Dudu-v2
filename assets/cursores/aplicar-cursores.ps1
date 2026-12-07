# Aplica os cursores do Du-Du (um conjunto por estilo de barra) ou volta ao padrao do Windows.
# Mexe nos 15 cursores do usuario atual (seta, ajuda, carregando, espera, mira, texto, caneta, proibido, redimensionar, mao...).
param([string]$Estilo = "", [switch]$Restaurar, [switch]$Auto)
$ErrorActionPreference = "Stop"
$pasta = Split-Path -Parent $MyInvocation.MyCommand.Path
$dados = Join-Path $env:LOCALAPPDATA "DuDuCursores"
$reg = "HKCU:\Control Panel\Cursors"
$nomes = @("Arrow", "Help", "AppStarting", "Wait", "Crosshair", "IBeam", "NWPen", "No", "SizeNS", "SizeWE", "SizeNWSE", "SizeNESW", "SizeAll", "UpArrow", "Hand")

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class DuDuCur {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);
}
"@
function Atualizar { [void][DuDuCur]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 3) }   # SPI_SETCURSORS

$bonito = @{
  w7 = "Aero 2000"; aero = "Frutiger Aero"; aqua = "Frutiger Aqua"; eco = "Frutiger Eco"; dark = "Dark Aero"; technozen = "Technozen";
  metro = "Frutiger Metro"; dorfic = "DORFic"; aurora = "Frutiger Aurora"; cyber = "Cyber"; cmin = "Cyber Minimo"; papel = "Papel";
  bocchi = "Bocchi"; bocchil = "Bocchi claro"; tatami = "Tatami"; mosaico = "Mosaico"; quadra = "Quadra"; dmc = "DMC"; xp = "Windows XP"; jojo = "JoJo";
  pop = "Pop Fever"; vidro = "Vidro fosco"; w7t = "Aero 7 transparente"; garden = "Vector Garden"; metal = "Metal Heart"; mononoke = "Mononoke"; miami = "Miami Vice"; p5 = "Persona 5"; p5skull = "Persona 5 Skull"; p5mona = "Persona 5 Mona"; p5panther = "Persona 5 Panther"; p5fox = "Persona 5 Fox"; p5queen = "Persona 5 Queen"; p5oracle = "Persona 5 Oracle"; p5noir = "Persona 5 Noir"; p5crow = "Persona 5 Crow"; p5violet = "Persona 5 Violet"; capri = "Capri HUD"; cmin2 = "Cyber Mínimo · olho Capri"
}

New-Item -ItemType Directory -Force -Path $dados | Out-Null
$backup = Join-Path $dados "backup.json"

if ($Restaurar) {
  if (Test-Path $backup) {
    $v = Get-Content $backup -Raw | ConvertFrom-Json
  } else {
    $v = [pscustomobject]@{}
  }
  foreach ($n in $nomes) { Set-ItemProperty -Path $reg -Name $n -Value ([string]$v.$n) -Type ExpandString }
  Atualizar
  Write-Host "Pronto: os cursores voltaram ao que eram antes." -ForegroundColor Green
  exit
}

# estilo que a barra do Du-Du esta usando agora (le o state.json do Lembretes; "lembretes-postit" = modo dev, "Lembretes" = instalado)
function EstiloDaBarra {
  $achados = @()
  foreach ($d in @("lembretes-postit", "Lembretes")) {
    $f = Join-Path $env:APPDATA "$d\state.json"
    if (Test-Path $f) { $achados += Get-Item $f }
  }
  if ($achados.Count -eq 0) { return "" }
  $f = $achados | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  try { return [string]((Get-Content $f.FullName -Raw | ConvertFrom-Json).barEstilo) } catch { return "" }
}

$estilos = Get-ChildItem -Path $pasta -Directory | Where-Object { Test-Path (Join-Path $_.FullName "Arrow.cur") } | Sort-Object Name
$daBarra = EstiloDaBarra
$barraOk = $daBarra -and ($estilos | Where-Object { $_.Name -eq $daBarra })
if (-not $Estilo -and $Auto) {
  if (-not $barraOk) { Write-Host "Nao consegui descobrir o estilo da barra. Use aplicar-cursores.bat e escolha um." -ForegroundColor Yellow; exit 1 }
  $Estilo = $daBarra
}
if (-not $Estilo) {
  $nomeBarra = if ($barraOk -and $bonito.ContainsKey($daBarra)) { $bonito[$daBarra] } else { $daBarra }
  Write-Host ""
  Write-Host "Cursores do Du-Du - escolha um estilo:" -ForegroundColor Cyan
  $i = 1
  foreach ($e in $estilos) {
    $nome = if ($bonito.ContainsKey($e.Name)) { $bonito[$e.Name] } else { $e.Name }
    $marca = if ($barraOk -and $e.Name -eq $daBarra) { "   <- o da sua barra agora" } else { "" }
    Write-Host ("  {0,2}) {1}{2}" -f $i, $nome, $marca)
    $i++
  }
  Write-Host "   0) Voltar ao padrao do Windows"
  Write-Host ""
  if ($barraOk) { $r = Read-Host "Numero (so Enter = igual a sua barra: $nomeBarra)" } else { $r = Read-Host "Numero" }
  if ($r -eq "" -and $barraOk) { $Estilo = $daBarra }
  elseif ($r -eq "0") { & $MyInvocation.MyCommand.Path -Restaurar; exit }
  else {
    $n = 0
    if (-not [int]::TryParse($r, [ref]$n) -or $n -lt 1 -or $n -gt $estilos.Count) { Write-Host "Opcao invalida."; exit 1 }
    $Estilo = $estilos[$n - 1].Name
  }
}

$origem = Join-Path $pasta $Estilo
if (-not (Test-Path (Join-Path $origem "Arrow.cur"))) { Write-Host "Estilo nao encontrado: $Estilo" -ForegroundColor Red; exit 1 }

# guarda os cursores atuais uma unica vez, para poder voltar
if (-not (Test-Path $backup)) {
  $atual = [ordered]@{}
  foreach ($n in $nomes) { $atual[$n] = [string](Get-ItemProperty -Path $reg -Name $n -ErrorAction SilentlyContinue).$n }
  $atual | ConvertTo-Json | Set-Content -Path $backup -Encoding UTF8
} else {
  # backup antigo (so 3 cursores): completa os que faltam, a menos que ja sejam nossos
  $b = Get-Content $backup -Raw | ConvertFrom-Json; $mudou = $false
  foreach ($n in $nomes) {
    if (-not ($b.PSObject.Properties.Name -contains $n)) {
      $cur = [string](Get-ItemProperty -Path $reg -Name $n -ErrorAction SilentlyContinue).$n
      if ($cur -like "*DuDuCursores*") { $cur = "" }
      $b | Add-Member -NotePropertyName $n -NotePropertyValue $cur; $mudou = $true
    }
  }
  if ($mudou) { $b | ConvertTo-Json | Set-Content -Path $backup -Encoding UTF8 }
}

$destino = Join-Path $dados $Estilo
New-Item -ItemType Directory -Force -Path $destino | Out-Null
foreach ($n in $nomes) {
  Copy-Item -Path (Join-Path $origem "$n.cur") -Destination (Join-Path $destino "$n.cur") -Force
  Set-ItemProperty -Path $reg -Name $n -Value (Join-Path $destino "$n.cur") -Type ExpandString
}
Atualizar
$nome = if ($bonito.ContainsKey($Estilo)) { $bonito[$Estilo] } else { $Estilo }
Write-Host ("Pronto: cursores do estilo {0} aplicados. Para voltar ao normal, use restaurar-cursores.bat." -f $nome) -ForegroundColor Green
