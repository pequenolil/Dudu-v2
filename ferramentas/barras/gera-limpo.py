# Gera o bloco "Barra limpa" do fim do estilos.css (as duas cópias): sem enfeites empilhados + a água do Frutiger Aqua
# (na barra, no balão do mascote, nas prévias e nas janelas que usam o estilo). Efeitos sutis de propósito.
# Uso: python3 ferramentas/barras/gera-limpo.py [raiz do projeto]
import os, sys, random, urllib.parse
RAIZ = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
random.seed(7)
def su(svg): return 'url("data:image/svg+xml,' + urllib.parse.quote(svg, safe="=:/ ,.'-") + '")'
def onda(vw, a, fill, op, crista=None):
    q = vw / 4
    d = 'M0 %g Q%g %g %g %g T%g %g' % (12, q, 12 - a, 2 * q, 12, vw, 12)
    s = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 %g 60' preserveAspectRatio='none'><path d='%s V60 H0Z' fill='%s' fill-opacity='%s'/>" % (vw, d, fill, op)
    if crista: s += "<path d='%s' fill='none' stroke='white' stroke-opacity='%s' stroke-width='1.1'/>" % (d, crista)
    return s + '</svg>'
def bolha(x, y, r, a):
    s = 'radial-gradient(circle %gpx at %gpx %gpx,rgba(255,255,255,.04) 0 %.1fpx,rgba(255,255,255,%s) %.1fpx %.1fpx,transparent %.1fpx)' % (r, x, y, r - 1.2, a, r - .9, r - .15, r)
    if r >= 3: s = 'radial-gradient(circle 1px at %.1fpx %.1fpx,rgba(255,255,255,%s) 0 .7px,transparent 1px),' % (x - r * .35, y - r * .35, round(min(.8, float(a) * 2), 2)) + s
    return s
def camada(w, h, n, rmin, rmax, a):
    return [bolha(round((i + random.uniform(.15, .85)) * w / n, 1), round(random.uniform(6, h - 6), 1), round(random.uniform(rmin, rmax), 1), a) for i in range(n)]
def junta(grupos):
    bg, sz = [], []
    for lista, tam in grupos:
        for s in lista: bg.append(s); sz += [tam] * s.count('radial-gradient(')
    return ','.join(bg), ','.join(sz)

ATRAS = onda(160, 8, 'rgb(8,96,170)', '.16')
FRENTE = onda(120, 7, 'rgb(150,226,255)', '.13', '.28')
B1, S1 = junta([(camada(330, 84, 5, 2.4, 3.8, '.38'), '330px 84px')])
B2, S2 = junta([(camada(230, 70, 4, 1.3, 2.1, '.3'), '230px 70px')])
JAN = ("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 64' preserveAspectRatio='none'>"
       "<path d='M0 20 Q40 12 80 20 T160 20 V64 H0Z' fill='rgb(8,96,170)' fill-opacity='.16'/>"
       "<path d='M0 32 Q20 27 40 32 T80 32 T120 32 T160 32 V64 H0Z' fill='rgb(150,226,255)' fill-opacity='.1'/>"
       "<path d='M0 32 Q20 27 40 32 T80 32 T120 32 T160 32' fill='none' stroke='white' stroke-opacity='.22' stroke-width='1'/></svg>")
BJ, SJ = junta([(camada(420, 260, 5, 2.6, 4.2, '.3'), '420px 260px'), (camada(290, 130, 3, 1.4, 2.2, '.22'), '290px 130px')])
A = '.limpo[data-sty=aqua]'
B = 'html.limpo.bz[data-sty=aqua]'
W = 'html.limpo.wsty[data-sty=aqua]'
N = 'html.limpo.nsty[data-sty=aqua]'
css = f'''/* ===== Barra limpa (classe .limpo, posta pelo estiloApply no mesmo elemento do data-sty; ligada por padrão, Aparência →
   "Barra limpa"; gerado por ferramentas/barras/gera-limpo.py): tira os enfeites que ficavam empilhados. Ficam a cor, a borda,
   o formato, o orbe, as letras em japonês, os glitches e as animações de cada estilo. Desligando, voltam todos os enfeites. ===== */
html.limpo #fora,html.limpo #foraT{{display:none}}                   /* enfeites soltos: bolhas, quadradinhos, folhas, cristais */
/* desenhos de fundo empilhados (grade, anéis, azulejos...): fora, menos as fitas do Aurora e o "pensando" que usa essa camada */
.limpo:not([data-sty=aurora]):not([data-sty=metro]):not([data-sty=technozen]):not([data-sty=vidro]):not([data-sty=lamina]):not([data-sty=asfalto]) .pill::after,
.limpo:not(.bz):is([data-sty=metro],[data-sty=technozen],[data-sty=vidro],[data-sty=asfalto]) .pill::after{{display:none}}
/* Frutiger Aqua: água sutil dentro da barra (duas ondas devagar, em sentidos opostos, e poucas bolhas subindo), cortada na borda */
{A}{{--gloss:linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.05) 42%,transparent 42.4%)}}
{A} .pill>.sw::before{{inset:auto;left:0;bottom:0;width:calc(100% + 160px);height:40%;opacity:1;mix-blend-mode:normal;transform:none;
  background:{su(ATRAS)} repeat-x 0 0/160px 100%;animation:aqAgua 20s linear infinite}}
{A} .pill>.sw::after{{left:-120px;bottom:0;width:calc(100% + 240px);height:32%;opacity:1;
  background:{su(FRENTE)} repeat-x 0 0/120px 100%;animation:aqAgua2 13s linear infinite}}
@keyframes aqAgua{{to{{transform:translateX(-160px)}}}}
@keyframes aqAgua2{{from{{transform:translateX(0)}}to{{transform:translateX(120px)}}}}
{A} .pill>.tn{{overflow:hidden}}
{A} .pill>.tn::after,{A} .pill>.tn::before{{content:"";display:block;position:absolute;left:0;right:0;top:0;pointer-events:none}}
{A} .pill>.tn::after{{height:calc(100% + 84px);background:{B1};background-size:{S1};animation:aqBolhas 16s linear infinite}}
{A} .pill>.tn::before{{height:calc(100% + 70px);background:{B2};background-size:{S2};animation:aqBolhas2 24s linear infinite}}
@keyframes aqBolhas{{to{{transform:translateY(-84px)}}}}
@keyframes aqBolhas2{{to{{transform:translateY(-70px)}}}}
/* pensando: a água anda um pouco mais rápido */
{B} .pill>.sw::before{{animation:aqAgua 7s linear infinite}}
{B} .pill>.sw::after{{opacity:1;animation:aqAgua2 4.5s linear infinite}}
{B} .pill>.tn::after{{animation:aqBolhas 6s linear infinite}}
{B} .pill>.tn::before{{animation:aqBolhas2 9s linear infinite}}
/* também nas janelas que usam o estilo da barra (menus, Galeria, Lembretes...): a água no pé da janela e as bolhas por trás do conteúdo */
{W} body::before,{N} #note::before{{inset:0 auto 0 0;width:calc(100% + 160px);opacity:1;box-shadow:none;
  background:{su(JAN)} repeat-x 0 100%/160px 54px,linear-gradient(180deg,rgba(255,255,255,.07),transparent 45%);animation:aqAgua 26s linear infinite}}
{W} body::after,{N} #note::after{{inset:0 0 auto 0;height:calc(100% + 260px);background:{BJ};background-size:{SJ};animation:aqBolhasJ 40s linear infinite}}
@keyframes aqBolhasJ{{to{{transform:translateY(-260px)}}}}
@media (prefers-reduced-motion:reduce){{{A} .pill>.sw::before,{A} .pill>.sw::after,{A} .pill>.tn::after,{A} .pill>.tn::before,{W} body::before,{W} body::after,{N} #note::before,{N} #note::after{{animation:none}}}}
'''
for rel in ('src/renderer/shared/estilos.css', 'src/renderer/estilos.css'):
    f = os.path.join(RAIZ, rel)
    s = open(f, 'rb').read().decode('utf-8')
    i = s.find('/* ===== Barra limpa')
    base = (s[:i].rstrip('\n') + '\n') if i >= 0 else s.rstrip('\n') + '\n'
    open(f, 'wb').write((base + css).encode('utf-8'))
    print('gravado em', rel)
