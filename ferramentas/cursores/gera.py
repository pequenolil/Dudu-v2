# Gera os cursores do Du-Du (os 17 do Windows por estilo, no formato dos cursores padrão) e o cursores.zip.
# Também gera os cursores de DENTRO das janelas do Du-Du (agarrar, lupa, copiar, redimensionar coluna...: os que o
# Windows não tem e o Chromium desenharia no visual padrão) como modelos SVG em src/renderer/shared/cursores-tema.js.
# Wait e AppStarting também saem animados (.ani): o anel gira e o arco estica e encolhe, como no Windows 11.
# Precisa de rsvg-convert e Pillow. Uso: python3 gera.py [pasta de saída]
import json, os, struct, subprocess, io, sys, math, zipfile
from PIL import Image
PAL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pal.json'), encoding='utf-8'))
SAIDA = sys.argv[1] if len(sys.argv) > 1 else '/tmp/cur/saida'

SETA = "M1.5,1.5 L1.5,21.2 L6.2,16.6 L9.4,24.2 L12.6,22.8 L9.5,15.6 L15.6,15.6 Z"
MAO = ("M10.5,3.2 Q10.5,1.3 12.25,1.3 Q14,1.3 14,3.2 L14,11 Q14.2,9.9 15.6,9.9 Q17.1,9.9 17.2,11.4 L17.2,12 "
       "Q17.4,10.9 18.8,10.9 Q20.3,10.9 20.4,12.5 L20.4,13 Q20.6,12.1 21.9,12.1 Q23.4,12.1 23.4,13.9 L23.4,20.2 "
       "Q23.4,24.2 20.6,26.6 L20.6,29.5 L10.6,29.5 L10.6,27.2 Q8.6,25.7 6.9,22.7 L3.7,17.8 Q2.7,16.1 4,15.1 "
       "Q5.3,14.1 6.7,15.5 L10.5,19.4 Z")
MAO_LINHAS = "M14,11 L14,15.2 M17.2,12 L17.2,15.6 M20.4,13 L20.4,16.2"
IBEAM = ("M10.5,3 L13.6,3 Q15.4,3 16,4.4 Q16.6,3 18.4,3 L21.5,3 L21.5,5.2 L18.6,5.2 Q17.1,5.2 17.1,6.8 L17.1,25.2 "
         "Q17.1,26.8 18.6,26.8 L21.5,26.8 L21.5,29 L18.4,29 Q16.6,29 16,27.6 Q15.4,29 13.6,29 L10.5,29 L10.5,26.8 "
         "L13.4,26.8 Q14.9,26.8 14.9,25.2 L14.9,6.8 Q14.9,5.2 13.4,5.2 L10.5,5.2 Z")
CRUZ = "M15,2 L17,2 L17,13 L15,13 Z M15,19 L17,19 L17,30 L15,30 Z M2,15 L13,15 L13,17 L2,17 Z M19,15 L30,15 L30,17 L19,17 Z"
DUPLA = "M16,1.8 L22.2,8.8 L18,8.8 L18,23.2 L22.2,23.2 L16,30.2 L9.8,23.2 L14,23.2 L14,8.8 L9.8,8.8 Z"
QUATRO = ("M16,1.5 L21,7 L17.6,7 L17.6,14.4 L25,14.4 L25,11 L30.5,16 L25,21 L25,17.6 L17.6,17.6 L17.6,25 L21,25 "
          "L16,30.5 L11,25 L14.4,25 L14.4,17.6 L7,17.6 L7,21 L1.5,16 L7,11 L7,14.4 L14.4,14.4 L14.4,7 L11,7 Z")
CIMA = "M16,1.8 L23.2,10.8 L18.3,10.8 L18.3,29.5 L13.7,29.5 L13.7,10.8 L8.8,10.8 Z"
CANETA = ("M2.2,29.8 L4.4,22.8 L21.6,5.6 L26.4,10.4 L9.2,27.6 Z M22.6,4.6 L24.4,2.8 Q25.9,1.4 27.4,2.8 L29.2,4.6 "
          "Q30.6,6.1 29.2,7.6 L27.4,9.4 Z")

# --- formas novas (Windows 10+: Selecionar local / Selecionar pessoa; e as de dentro do Du-Du) ---
PIN = ("M23.5,29.6 C21,25.6 18.8,23.5 18.8,20.4 A4.7,4.7 0 1 1 28.2,20.4 C28.2,23.5 26,25.6 23.5,29.6 Z "
       "M23.5,18.6 A1.8,1.8 0 1 0 23.5,22.2 A1.8,1.8 0 1 0 23.5,18.6 Z")
PESSOA = "M23.5,16 A3.1,3.1 0 1 1 23.49,16 Z M17.4,29.6 Q17.4,23.4 23.5,23.4 Q29.6,23.4 29.6,29.6 Z"
CELULA = "M12,3 L20,3 L20,12 L29,12 L29,20 L20,20 L20,29 L12,29 L12,20 L3,20 L3,12 L12,12 Z"
COLUNA = ("M12.6,5 L15,5 L15,27 L12.6,27 Z M17,5 L19.4,5 L19.4,27 L17,27 Z "
          "M1.6,16 L7.6,10 L7.6,13.6 L11,13.6 L11,18.4 L7.6,18.4 L7.6,22 Z M30.4,16 L24.4,10 L24.4,13.6 L21,13.6 L21,18.4 L24.4,18.4 L24.4,22 Z")
def capsula(x0, y0, x1, y1, r):
    # dedo/cabo: segmento com pontas redondas, como contorno fechado
    dx, dy = x1 - x0, y1 - y0; L = math.hypot(dx, dy) or 1; nx, ny = -dy / L * r, dx / L * r
    return ('M%.2f,%.2f L%.2f,%.2f A%.2f,%.2f 0 0 1 %.2f,%.2f L%.2f,%.2f A%.2f,%.2f 0 0 1 %.2f,%.2f Z'
            % (x0 + nx, y0 + ny, x1 + nx, y1 + ny, r, r, x1 - nx, y1 - ny, x0 - nx, y0 - ny, r, r, x0 + nx, y0 + ny))
def ret(x0, y0, x1, y1, r):
    return ('M%.2f,%.2f L%.2f,%.2f Q%.2f,%.2f %.2f,%.2f L%.2f,%.2f Q%.2f,%.2f %.2f,%.2f L%.2f,%.2f Q%.2f,%.2f %.2f,%.2f L%.2f,%.2f Q%.2f,%.2f %.2f,%.2f Z'
            % (x0 + r, y0, x1 - r, y0, x1, y0, x1, y0 + r, x1, y1 - r, x1, y1, x1 - r, y1, x0 + r, y1, x0, y1, x0, y1 - r, x0, y0 + r, x0, y0, x0 + r, y0))
MAO_ABERTA = [capsula(9.4, 15, 9.4, 7.6, 1.45), capsula(12.9, 14, 12.9, 4.6, 1.45), capsula(16.4, 14, 16.4, 5, 1.45),
              capsula(19.9, 15, 19.9, 7.8, 1.45), capsula(7.6, 21.5, 4, 15.2, 1.45), ret(7.6, 13.4, 21.6, 27.4, 4.4)]
MAO_FECHADA = [capsula(9.4, 14.6, 9.4, 11.6, 1.45), capsula(12.9, 14, 12.9, 10.4, 1.45), capsula(16.4, 14, 16.4, 10.6, 1.45),
               capsula(19.9, 14.6, 19.9, 11.8, 1.45), ret(5.4, 15.8, 9.4, 21.4, 1.8), ret(7.6, 12.6, 21.6, 26.4, 4.4)]
def uniao(partes, b):
    # várias peças com um contorno só: primeiro todos os contornos, depois todos os recheios por cima
    return (''.join('<path d="%s" fill="%s" stroke="%s" stroke-width="%.2f" stroke-linejoin="round"/>' % (d, b, b, SW[0] * 2) for d in partes) +
            ''.join('<path d="%s" fill="url(#g)"/>' % d for d in partes))
def selo(b, s, d=''):
    # quadradinho no canto de baixo (copiar, atalho, menu), fora da escala do corpo
    return ('<path d="%s" fill="url(#g)" stroke="%s" stroke-width="1.6" stroke-linejoin="round"/>' % (ret(18.6, 18.6, 29.4, 29.4, 2.4), b) +
            ('<path d="%s" fill="none" stroke="%s" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' % (d, b) if d else ''))
def lupa(b, sinal):
    corpo = anel(13, 13, 8, b, w=3.2)
    corpo += '<path d="M19.4,19.4 L27,27" stroke="%s" stroke-width="7" stroke-linecap="round"/><path d="M19.4,19.4 L27,27" stroke="url(#g)" stroke-width="4.4" stroke-linecap="round"/>' % (b, )
    corpo += '<path d="%s" stroke="%s" stroke-width="2.2" stroke-linecap="round"/>' % ('M9.4,13 L16.6,13' + (' M13,9.4 L13,16.6' if sinal == '+' else ''), b)
    return corpo

def cores(e):
    p = PAL[e]
    return p['borda'], p['topo'], p['base']

def grad(e):
    b, t, s = cores(e)
    if e == 'pop':   # degradê arco-íris do estilo pop
        return ('<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2="30">'
                '<stop offset="0" stop-color="#ff5fa2"/><stop offset=".35" stop-color="#ffd84d"/>'
                '<stop offset=".65" stop-color="#5fe08a"/><stop offset="1" stop-color="#4fa8ff"/></linearGradient>')
    return ('<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2="30">'
            '<stop offset="0" stop-color="%s"/><stop offset="1" stop-color="%s"/></linearGradient>' % (t, s))

ESCALA = {'Arrow': .78, 'Help': .78, 'AppStarting': .78, 'Hand': .68, 'IBeam': .74, 'Crosshair': .72, 'Wait': .74, 'No': .74,
          'SizeNS': .72, 'SizeWE': .72, 'SizeNWSE': .72, 'SizeNESW': .72, 'SizeAll': .74, 'UpArrow': .74, 'NWPen': .72,
          'Pin': .62, 'Person': .62,
          # só dentro do Du-Du (CSS):
          'grab': .72, 'grabbing': .72, 'zoomin': .8, 'zoomout': .8, 'copy': .78, 'alias': .78, 'nodrop': .78, 'menu': .78,
          'cell': .74, 'colresize': .74, 'rowresize': .74, 'vtext': .74}
SW = [2.3]
HALO = {}   # estilos com borda dupla por fora: {'estilo': (cor de fora, cor de dentro)} (o Chaveiro ficou sem: carregado demais)
EST = ['']
def _halo(d, t, extra=0.0):
    h = HALO.get(EST[0])
    if not h: return ''
    return ('<path d="%s"%s fill="none" stroke="%s" stroke-width="%.2f" stroke-linejoin="round" stroke-linecap="round"/>'
            '<path d="%s"%s fill="none" stroke="%s" stroke-width="%.2f" stroke-linejoin="round" stroke-linecap="round"/>'
            % (d, t, h[0], SW[0] + 3.6 + extra, d, t, h[1], SW[0] + 1.8 + extra))
def forma(d, b, transform=''):
    t = ' transform="%s"' % transform if transform else ''
    return _halo(d, t) + '<path d="%s"%s fill="url(#g)" stroke="%s" stroke-width="%.2f" stroke-linejoin="round" paint-order="stroke" fill-rule="evenodd"/>' % (d, t, b, SW[0])

def anel(cx, cy, r, b, arco=None, w=3.4):
    # anel com contorno: traço largo na cor do contorno e, por cima, o traço do preenchimento
    if arco:
        import math
        a0, a1 = arco
        x0, y0 = cx + r * math.cos(math.radians(a0)), cy + r * math.sin(math.radians(a0))
        x1, y1 = cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1))
        grande = 1 if (a1 - a0) % 360 > 180 else 0
        d = 'M%.2f,%.2f A%.2f,%.2f 0 %d 1 %.2f,%.2f' % (x0, y0, r, r, grande, x1, y1)
    else:
        d = 'M%.2f,%.2f a%.2f,%.2f 0 1 0 %.2f,0 a%.2f,%.2f 0 1 0 %.2f,0' % (cx - r, cy, r, r, 2 * r, r, r, -2 * r)
    return (_halo(d, '', w - SW[0] + 2.3) + '<path d="%s" fill="none" stroke="%s" stroke-width="%.2f" stroke-linecap="round"/>' % (d, b, w + 2.3) +
            '<path d="%s" fill="none" stroke="url(#g)" stroke-width="%.2f" stroke-linecap="round"/>' % (d, w))

def brilho(e, x, y):
    # estrelinha dos estilos Bocchi
    b, t, s = cores(e)
    d = 'M%.1f,%.1f Q%.1f,%.1f %.1f,%.1f Q%.1f,%.1f %.1f,%.1f Q%.1f,%.1f %.1f,%.1f Q%.1f,%.1f %.1f,%.1f Z' % (
        x, y - 4, x + .6, y - .6, x + 4, y, x + .6, y + .6, x, y + 4, x - .6, y + .6, x - 4, y, x - .6, y - .6, x, y - 4)
    return '<path d="%s" fill="%s" stroke="%s" stroke-width="1.4" paint-order="stroke"/>' % (d, t, b)

def arco_fase(f):
    # f de 0 a 1 (uma volta da animação): o arco gira e muda de tamanho (60° a 240°), como o anel do Windows 11
    tam = 150 + 90 * math.sin(2 * math.pi * f)
    ini = -90 + 360 * f + 45 * (1 - math.cos(2 * math.pi * f))
    return (ini, ini + tam)

def svg(e, nome, fase=None):
    b, t, s = cores(e)
    EST[0] = e
    arco = arco_fase(fase) if fase is not None else (-90, 150)
    SW[0] = 2.3 / ESCALA[nome] * 0.92   # contorno com a mesma espessura visível de antes
    corpo = ''
    if nome == 'Arrow':
        corpo = forma(SETA, b) + (brilho(e, 21, 6) if e.startswith('bocchi') else '')
    elif nome == 'Hand':
        corpo = forma(MAO, b) + '<path d="%s" fill="none" stroke="%s" stroke-width="1" stroke-linecap="round"/>' % (MAO_LINHAS, b)
    elif nome == 'IBeam': corpo = forma(IBEAM, b)
    elif nome == 'Crosshair': corpo = forma(CRUZ, b)
    elif nome == 'SizeNS': corpo = forma(DUPLA, b)
    elif nome == 'SizeWE': corpo = forma(DUPLA, b, 'rotate(90 16 16)')
    elif nome == 'SizeNWSE': corpo = forma(DUPLA, b, 'rotate(-45 16 16) scale(.94) translate(1 1)')
    elif nome == 'SizeNESW': corpo = forma(DUPLA, b, 'rotate(45 16 16) scale(.94) translate(1 1)')
    elif nome == 'SizeAll': corpo = forma(QUATRO, b)
    elif nome == 'UpArrow': corpo = forma(CIMA, b)
    elif nome == 'NWPen': corpo = forma(CANETA, b)
    elif nome == 'No':
        corpo = anel(16, 16, 11, b, w=3.6) + ('<path d="M8.3,8.3 L23.7,23.7" stroke="%s" stroke-width="5.9" stroke-linecap="round"/>'
                                            '<path d="M8.3,8.3 L23.7,23.7" stroke="url(#g)" stroke-width="3.6" stroke-linecap="round"/>' % b)
    elif nome == 'Wait':
        corpo = ('<path d="M5.5,16 a10.5,10.5 0 1 0 21,0 a10.5,10.5 0 1 0 -21,0" fill="none" stroke="%s" stroke-width="5.6"/>'
                 '<path d="M5.5,16 a10.5,10.5 0 1 0 21,0 a10.5,10.5 0 1 0 -21,0" fill="none" stroke="%s" stroke-opacity=".35" stroke-width="3.3"/>' % (b, s)
                 + anel(16, 16, 10.5, b, arco=arco, w=3.3))
    elif nome == 'AppStarting':
        corpo = forma(SETA, b) + ('<circle cx="23" cy="22.5" r="5.6" fill="none" stroke="%s" stroke-width="4.8"/>'
                                 '<circle cx="23" cy="22.5" r="5.6" fill="none" stroke="%s" stroke-opacity=".35" stroke-width="2.6"/>' % (b, s)) + anel(23, 22.5, 5.6, b, arco=arco, w=2.6)
    elif nome in ('Pin', 'Person'):
        corpo = forma(MAO, b) + '<path d="%s" fill="none" stroke="%s" stroke-width="1" stroke-linecap="round"/>' % (MAO_LINHAS, b)
    elif nome == 'grab': corpo = uniao(MAO_ABERTA, b)
    elif nome == 'grabbing': corpo = uniao(MAO_FECHADA, b) + '<path d="M11.15,15.4 L11.15,17.4 M14.65,15.4 L14.65,17.4 M18.15,15.4 L18.15,17.4" stroke="%s" stroke-width="1" stroke-linecap="round"/>' % b
    elif nome == 'zoomin': corpo = lupa(b, '+')
    elif nome == 'zoomout': corpo = lupa(b, '-')
    elif nome in ('copy', 'alias', 'nodrop', 'menu'): corpo = forma(SETA, b)
    elif nome == 'cell': corpo = forma(CELULA, b)
    elif nome == 'colresize': corpo = forma(COLUNA, b)
    elif nome == 'rowresize': corpo = forma(COLUNA, b, 'rotate(90 16 16)')
    elif nome == 'vtext': corpo = forma(IBEAM, b, 'rotate(90 16 16)')
    elif nome == 'Help':
        corpo = forma(SETA, b) + ('<text x="23" y="26" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="14" '
                                 'fill="url(#g)" stroke="%s" stroke-width="2.3" stroke-linejoin="round" paint-order="stroke">?</text>' % b)
    k = ESCALA[nome]; hx, hy = PONTO[nome]
    corpo = '<g transform="translate(%.3f %.3f) scale(%.3f) translate(%.3f %.3f)">%s</g>' % (hx, hy, k, -hx, -hy, corpo)
    # selos no canto, em tamanho cheio (fora da escala do corpo)
    if nome == 'Pin': corpo += forma(PIN, b)
    elif nome == 'Person': corpo += forma(PESSOA, b)
    elif nome == 'copy': corpo += selo(b, s, 'M24,20.9 L24,27.1 M20.9,24 L27.1,24')
    elif nome == 'alias': corpo += selo(b, s, 'M21.4,26.8 Q21.4,21.6 26.4,21.6 M23.8,20 L26.6,21.6 L24.8,24.2')
    elif nome == 'menu': corpo += selo(b, s, 'M21.4,21.8 L26.6,21.8 M21.4,24 L26.6,24 M21.4,26.2 L26.6,26.2')
    elif nome == 'nodrop': corpo += anel(24, 24, 5, b, w=2.4) + '<path d="M20.6,20.6 L27.4,27.4" stroke="%s" stroke-width="4.2" stroke-linecap="round"/><path d="M20.6,20.6 L27.4,27.4" stroke="url(#g)" stroke-width="2.4" stroke-linecap="round"/>' % b
    return '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs>%s</defs>%s</svg>' % (grad(e), corpo)

PONTO = {'Arrow': (1.5, 1.5), 'Help': (1.5, 1.5), 'AppStarting': (1.5, 1.5), 'Hand': (12.25, 1.3), 'IBeam': (16, 16),
         'Crosshair': (16, 16), 'Wait': (16, 16), 'No': (16, 16), 'SizeNS': (16, 16), 'SizeWE': (16, 16), 'SizeNWSE': (16, 16),
         'SizeNESW': (16, 16), 'SizeAll': (16, 16), 'UpArrow': (16, 1.8), 'NWPen': (2.2, 29.8),
         'Pin': (12.25, 1.3), 'Person': (12.25, 1.3)}
NOMES = list(PONTO)   # os 17 do Windows (HKCU\Control Panel\Cursors)
# só dentro das janelas do Du-Du (o Windows não tem; sem tema o Chromium desenharia o padrão dele)
EXTRA = {'grab': (15, 15), 'grabbing': (15, 16), 'zoomin': (13, 13), 'zoomout': (13, 13), 'copy': (1.5, 1.5), 'alias': (1.5, 1.5),
         'nodrop': (1.5, 1.5), 'menu': (1.5, 1.5), 'cell': (16, 16), 'colresize': (16, 16), 'rowresize': (16, 16), 'vtext': (16, 16)}
PONTO.update(EXTRA)

def png(svgtxt, tam):
    r = subprocess.run(['rsvg-convert', '-w', str(tam), '-h', str(tam), '-f', 'png'], input=svgtxt.encode(), capture_output=True, check=True)
    return Image.open(io.BytesIO(r.stdout)).convert('RGBA')

def cur(imgs, ponto):
    # .cur com imagens BMP 32 bits (como os atuais): cabeçalho, diretório, BITMAPINFOHEADER + BGRA de baixo pra cima + máscara AND
    blobs = []
    for im in imgs:
        w, h = im.size
        px = im.tobytes('raw', 'BGRA', 0, -1)
        linha = ((w + 31) // 32) * 4
        mask = bytearray()
        a = im.split()[3].load()
        for y in range(h - 1, -1, -1):
            bits = bytearray(linha)
            for x in range(w):
                if a[x, y] == 0: bits[x // 8] |= 0x80 >> (x % 8)
            mask += bits
        hdr = struct.pack('<IiiHHIIiiII', 40, w, h * 2, 1, 32, 0, len(px) + len(mask), 0, 0, 0, 0)
        blobs.append(hdr + px + bytes(mask))
    out = struct.pack('<HHH', 0, 2, len(imgs))
    off = 6 + 16 * len(imgs)
    dirs = b''
    for im, bl in zip(imgs, blobs):
        w, h = im.size
        hx, hy = round(ponto[0] * w / 32), round(ponto[1] * h / 32)
        hx, hy = min(max(hx, 0), w - 1), min(max(hy, 0), h - 1)
        dirs += struct.pack('<BBBBHHII', w % 256, h % 256, 0, 0, hx, hy, len(bl), off)
        off += len(bl)
    return out + dirs + b''.join(blobs)

QUADROS, JIFFIES = 18, 3   # 18 quadros a 50 ms: uma volta em 0,9 s
ANIMADOS = ('Wait', 'AppStarting')

def ani(curs, jif):
    # .ani (RIFF ACON): cabeçalho anih + lista "fram" com um .cur completo (32/48/64) por quadro
    def chunk(tag, data):
        return tag + struct.pack('<I', len(data)) + data + (b'\0' if len(data) % 2 else b'')
    anih = struct.pack('<9I', 36, len(curs), len(curs), 0, 0, 0, 0, jif, 1)   # flags 1 = quadros são ícones/cursores
    fram = b'fram' + b''.join(chunk(b'icon', c) for c in curs)
    corpo = b'ACON' + chunk(b'anih', anih) + chunk(b'LIST', fram)
    return b'RIFF' + struct.pack('<I', len(corpo)) + corpo

def gera_estilo(e, pasta):
    os.makedirs(pasta, exist_ok=True)
    for n in NOMES:
        imgs = [png(svg(e, n), t) for t in (32, 48, 64)]
        open(os.path.join(pasta, n + '.cur'), 'wb').write(cur(imgs, PONTO[n]))   # parado (reserva)
        if n in ANIMADOS:
            quadros = [cur([png(svg(e, n, q / QUADROS), t) for t in (32, 48, 64)], PONTO[n]) for q in range(QUADROS)]
            open(os.path.join(pasta, n + '.ani'), 'wb').write(ani(quadros, JIFFIES))

def previa(e, pasta):
    # prévias da tela de escolha (Configurações → Estilo do cursor): seta, mão e texto lado a lado + o anel de espera à parte (gira no CSS)
    os.makedirs(pasta, exist_ok=True)
    t = 48
    fila = Image.new('RGBA', (t * 3, t), (0, 0, 0, 0))
    for i, n in enumerate(('Arrow', 'Hand', 'IBeam')):
        fila.alpha_composite(png(svg(e, n), t), (i * t, 0))
    fila.save(os.path.join(pasta, e + '.png'), optimize=True)
    png(svg(e, 'Wait', 0.25), t).save(os.path.join(pasta, e + '-espera.png'), optimize=True)

# --- modelos dos cursores de DENTRO das janelas (CSS): mesmo desenho dos do Windows, cores trocadas em JS ---
INI, FIM = '/* CURSORES-TEMA:INICIO (gerado por ferramentas/cursores/gera.py --modelos; não editar à mão) */', '/* CURSORES-TEMA:FIM */'
def modelos_js():
    import re
    PAL['__m'] = {'borda': '%B%', 'topo': '%T%', 'base': '%S%'}
    PAL['bocchi__m'] = PAL['__m']
    try:
        mod = {}
        for n in PONTO:
            corpo = re.sub(r'^<svg[^>]*><defs>.*?</defs>', '', svg('__m', n)).replace('</svg>', '')
            mod[n] = [PONTO[n][0], PONTO[n][1], corpo]
        corpo = re.sub(r'^<svg[^>]*><defs>.*?</defs>', '', svg('bocchi__m', 'Arrow')).replace('</svg>', '')
        mod['Arrow*'] = [PONTO['Arrow'][0], PONTO['Arrow'][1], corpo]
        gb = grad('__m')
    finally:
        del PAL['__m'], PAL['bocchi__m']
    pal = {e: [v['borda'], v['topo'], v['base']] for e, v in sorted(PAL.items())}
    return (INI + '\n  var CUR_PAL = ' + json.dumps(pal, separators=(',', ':')) + ';\n'
            '  var CUR_GRAD = ' + json.dumps(gb) + ', CUR_GPOP = ' + json.dumps(grad('pop')) + ';\n'
            '  var CUR_MOD = ' + json.dumps(mod, separators=(',', ':'), ensure_ascii=False) + ';\n  ' + FIM)
def grava_modelos(raiz):
    for rel in ('src/renderer/shared/estilos.js', 'src/renderer/estilos.js'):
        f = os.path.join(raiz, rel)
        b = open(f, 'rb').read().decode('utf-8')
        i, j = b.index('/* CURSORES-TEMA:INICIO'), b.index(FIM) + len(FIM)
        nl = '\r\n' if '\r\n' in b else '\n'
        open(f, 'wb').write((b[:i] + modelos_js().replace('\n', nl) + b[j:]).encode('utf-8'))
        print('modelos gravados em', rel)

if __name__ == '__main__' and sys.argv[1:2] == ['--modelos']:   # python3 gera.py --modelos <raiz do projeto>
    grava_modelos(sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
    sys.exit(0)
if __name__ == '__main__':
    so = sys.argv[2].split(',') if len(sys.argv) > 2 else list(PAL)
    PREVIAS = os.environ.get('PREVIAS')   # pasta das prévias (src/renderer/cursores); sem ela, não gera
    for e in so:
        gera_estilo(e, os.path.join(SAIDA, e))
        if PREVIAS: previa(e, PREVIAS)
    with zipfile.ZipFile(os.path.join(SAIDA, 'cursores.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        for e in sorted(PAL):
            for arq in sorted(os.listdir(os.path.join(SAIDA, e))):
                z.write(os.path.join(SAIDA, e, arq), e + '/' + arq)
    print('ok', len(so), 'estilos gerados;', len(PAL), 'no zip')
