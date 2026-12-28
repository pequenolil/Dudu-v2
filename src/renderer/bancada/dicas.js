/* Eizou › dicas de animação (28/12, pedido do Lucas: "colocar dicas de animação dentro do Eizou… leia o livro e retire
 * as dicas que considera fundamentais"). As dicas são escritas com as palavras do Du-Du a partir de dois livros que o
 * Lucas tem: "The Animator's Survival Kit" (Richard Williams) e "The Illusion of Life" (Frank Thomas e Ollie Johnston).
 * Nada é copiado dos livros: cada dica diz a ideia em poucas linhas e aponta a página do PDF, que abre no leitor do
 * Du-Du ("Abrir no livro") para ler o original.
 *
 *  - Janela › Dicas de animação: painel com busca, categorias e as dicas.
 *  - Dicas na hora certa (liga/desliga): ao usar a régua de espaçamento, marcar quebra/chave, ligar a cebola só nas
 *    chaves, folhear, mudar o timing… aparece um cartãozinho com a dica daquele assunto (no máximo um a cada 2 min).
 *  - Desenhos nas dicas (liga/desliga): esqueminhas simples ao lado de algumas dicas.
 * Apagar a linha <script src="dicas.js"> do index.html tira tudo. */
(function () {
  'use strict';
  var LIVROS = {
    ask: { nome: "The Animator's Survival Kit", autor: 'Richard Williams', serie: 'The Animator Survival Kit' },
    iol: { nome: 'The Illusion of Life', autor: 'Frank Thomas e Ollie Johnston', serie: 'The Illusion of Life Disney' }
  };
  /* [id, categoria, título, texto, livro, página do PDF, desenho] */
  var D = [
    ['timing', 'Timing e espaçamento', 'Timing não é espaçamento', 'Timing é QUANDO as coisas acontecem: as batidas, os impactos. Espaçamento é a distância entre um desenho e o próximo. Desenhos juntinhos = devagar; afastados = rápido. O espaçamento é a parte difícil, e é ele que dá a sensação de peso.', 'ask', 43, 'timing'],
    ['moeda', 'Timing e espaçamento', 'Teste o movimento antes de desenhar', 'Antes de caprichar nos desenhos, teste o movimento com algo simples (uma bolinha, um círculo) mudando só a posição quadro a quadro. Se o movimento não funciona com uma bolinha, não vai funcionar com o personagem.', 'ask', 44, 'moeda'],
    ['slowin', 'Timing e espaçamento', 'Sai devagar, chega devagar', 'Quase nada começa e para de repente. Junte os intermediários perto das chaves (saída e chegada lentas) e afaste no meio. Use a Régua de espaçamento: "devagar nos dois" para movimentos normais, "sai/chega devagar" para impacto num dos lados.', 'iol', 63, 'slowin'],
    ['uns-dois', 'Timing e espaçamento', 'De 1 em 1 ou de 2 em 2?', 'De 2 em 2 (12 desenhos por segundo) segura bem a maioria das ações e dá mais tempo para desenhar. Use de 1 em 1 em movimentos muito rápidos, deslizes suaves, quando a câmera ou o fundo se mexe junto, e para "colar" os olhos no que importa. Dá para misturar na mesma cena.', 'ask', 85, 'unsdois'],
    ['tempo-livre', 'Timing e espaçamento', 'Brinque com o tempo', 'Animação não precisa respeitar o tempo real: rápido demais vira comédia e agitação; devagar demais dá beleza e peso. Decida o efeito que você quer antes de contar os quadros.', 'ask', 302, 'tempolivre'],
    ['quebra', 'Chaves e quebras', 'A quebra decide o caráter', 'Entre duas chaves, o desenho do meio (quebra, ou "passagem") é o que define COMO o movimento acontece. Não deixe ele exatamente no meio: puxe para perto de uma das chaves, incline a cabeça, mude o arco. Marque com Shift+J.', 'ask', 55, 'quebra'],
    ['quebra-errada', 'Chaves e quebras', 'Quebra errada estraga tudo', 'Se a quebra estiver errada, todos os intermediários vão sair errados junto. Antes de encher de intermediários, folheie só as chaves e as quebras (cebola "só chaves") até o movimento convencer.', 'ask', 61, 'quebraerrada'],
    ['pose', 'Chaves e quebras', 'Pose a pose ou direto', 'Pose a pose: desenha as chaves, depois as quebras, depois os intermediários (controle e clareza). Direto: desenha um quadro depois do outro (espontâneo, bom para fogo, água, cabelo). O melhor costuma ser misturar: planejar as chaves e animar direto entre elas.', 'iol', 57, 'pose'],
    ['miniaturas', 'Chaves e quebras', 'Planeje em miniatura', 'Grandes animadores resolviam a cena em desenhos pequeninos antes de animar. Rabiscar as poses em miniatura economiza tempo depois: errar pequeno é barato.', 'ask', 325, 'miniaturas'],
    ['arcos', 'Arcos e caminho', 'Quase tudo anda em arco', 'Braços, cabeças, olhos, até objetos jogados seguem curvas. Se dois desenhos forem ligados em linha reta, o movimento fica mecânico. Folheie ou use a cebola para conferir o caminho de um ponto (a ponta do nariz, o pulso).', 'ask', 97, 'arco'],
    ['arco-ossos', 'Arcos e caminho', 'Os ossos não encolhem', 'Num braço que balança, o comprimento do braço é o mesmo do começo ao fim: o meio do caminho fica num arco, não numa reta que encurta o braço. Confira o comprimento nos intermediários.', 'ask', 55, 'arcoossos'],
    ['arco-pontas', 'Arcos e caminho', 'Desenhos se juntam nas pontas', 'Num balanço ou giro, os desenhos ficam mais juntos nas pontas do arco (onde o movimento para e volta) e mais separados no meio.', 'ask', 92, 'arcopontas'],
    ['squash', 'Corpo e peso', 'Estica e achata, sem perder volume', 'Ao achatar, o desenho fica mais largo; ao esticar, mais fino. O volume continua o mesmo (pense num saco de farinha pela metade). Exagere na bolinha quicando: esticada na queda, achatada no chão.', 'iol', 50, 'squash'],
    ['peso', 'Corpo e peso', 'Mostre o esforço', 'Peso aparece no que o personagem faz ANTES e DEPOIS: ele se prepara, dobra os joelhos, chega perto do objeto, e o corpo reage ao levantar. Coisas pesadas demoram a começar e a parar.', 'ask', 262, 'peso'],
    ['overlap', 'Corpo e peso', 'Nem tudo chega junto', 'Quando o corpo para, as partes soltas (orelhas, cabelo, roupa, bochechas) chegam depois e continuam um pouco antes de assentar. Isso tira a cara de "boneco duro".', 'ask', 231, 'overlap'],
    ['juntas', 'Corpo e peso', 'Quebre as juntas em sequência', 'O movimento passa de uma articulação para a próxima: o ombro puxa, depois o cotovelo, depois o pulso, depois os dedos. Uma junta de cada vez dá flexibilidade.', 'ask', 257, 'juntas'],
    ['follow', 'Corpo e peso', 'Continuação e sobreposição', 'Depois que a ação principal termina, o resto do corpo continua e assenta (continuação). E partes diferentes se mexem em tempos diferentes (sobreposição). Juntas, elas são o que faz o movimento parecer vivo.', 'iol', 60, 'follow'],
    ['secundaria', 'Corpo e peso', 'Ação secundária', 'Uma ação menor que apoia a principal (a mão mexendo no cabelo enquanto anda, o rabo balançando). Ela deve reforçar a ideia, nunca roubar a atenção da ação principal.', 'iol', 65, 'secundaria'],
    ['andar-contato', 'Andar e correr', 'Comece o andar pelos contatos', 'Desenhe primeiro as duas poses de contato (o calcanhar tocando o chão, braços opostos às pernas). Depois a passagem no meio, com o corpo um pouco mais alto. Só então os intermediários.', 'ask', 113, 'andar'],
    ['andar-ritmo', 'Andar e correr', 'Escolha o ritmo do passo', 'Um andar comum dá mais ou menos dois passos por segundo (um passo a cada 12 quadros a 24 fps). Mais rápido parece pressa; mais lento parece cansaço ou cuidado. Defina o ritmo antes de desenhar.', 'ask', 115, 'andarritmo'],
    ['antecipa', 'Antecipação e acentos', 'Antecipação, ação, reação', 'Antes de uma ação, o personagem vai um pouco para o lado contrário (agacha antes de pular, puxa o braço antes de jogar). Isso avisa a plateia do que vai acontecer. Depois da ação, a reação mostra a consequência.', 'ask', 278, 'antecipa'],
    ['antecipa2', 'Antecipação e acentos', 'Sem antecipação, ninguém vê', 'Uma ação sem preparo passa despercebida. Quanto mais rápida a ação, mais clara precisa ser a antecipação para o olho acompanhar.', 'iol', 53, 'antecipa'],
    ['take', 'Antecipação e acentos', 'O "take" de surpresa', 'O padrão é: antecipa (desce), acento (sobe forte, poucos quadros) e assenta. O acento dura pouco; quem dá força é o contraste com a antecipação.', 'ask', 290, 'take'],
    ['stagger', 'Antecipação e acentos', 'Tremida (stagger)', 'Para algo vibrar ou o personagem tremer, alterne entre duas ou três posições, diminuindo a distância aos poucos até parar.', 'ask', 303, 'stagger'],
    ['dialogo', 'Diálogo e atuação', 'Não existe boca padrão', 'Cada pessoa fala de um jeito: não decore uma boca para cada letra. Olhe a sua boca no espelho falando a fala, e anime as formas principais (abre, fecha, os sons fortes), não letra por letra.', 'ask', 309, null],
    ['dialogo-cabeca', 'Diálogo e atuação', 'O corpo vem antes do som', 'Os movimentos fortes da cabeça e do corpo funcionam melhor alguns quadros (3 a 4) ANTES da sílaba forte; a boca abre no som. Assim o olho percebe a ação no tempo certo.', 'ask', 316, 'boca'],
    ['mimica', 'Diálogo e atuação', 'A pose tem que ler sem som', 'Linguagem corporal é universal: tire o som e veja se a pose ainda conta o que o personagem sente. Se precisar da fala para entender, a pose está fraca.', 'ask', 329, 'silhueta'],
    ['gemeos', 'Diálogo e atuação', 'Fuja da simetria', 'Os dois braços ou as duas pernas fazendo a mesma coisa ao mesmo tempo ("gêmeos") deixam a pose dura. Varie ângulos, alturas e tempos de cada lado.', 'ask', 330, 'gemeos'],
    ['silhueta', 'Encenação e apelo', 'Leitura instantânea', 'Se a ação precisa ser entendida rápido, mostre de perfil: a silhueta fica clara. Uma pose boa se entende só pela mancha preta. Afaste os braços do corpo e não esconda as partes importantes na frente do tronco.', 'ask', 256, 'silhueta'],
    ['encena', 'Encenação e apelo', 'Uma ideia de cada vez', 'Encenação é mostrar a ideia com clareza: onde está o personagem, para onde ele olha, o que é importante agora. Uma ação de cada vez, sem nada disputando o olho.', 'iol', 54, 'encena'],
    ['exagero', 'Encenação e apelo', 'Exagere a ideia, não tudo', 'Exagerar não é deformar tudo: é deixar a ESSÊNCIA da ação mais forte (mais triste, mais rápido, mais pesado). Se ficou "certo mas sem graça", provavelmente falta exagero.', 'iol', 66, 'exagero'],
    ['solido', 'Encenação e apelo', 'Desenho com volume', 'Pense no personagem como formas com volume (esferas, caixas, cilindros) girando no espaço, não como contornos chapados. Isso ajuda a manter o tamanho e o peso de um desenho para o outro.', 'iol', 67, 'solido'],
    ['apelo', 'Encenação e apelo', 'Apelo', 'Apelo é o que faz a gente querer olhar: desenho claro, formas simples e agradáveis, personalidade. Vale para heróis e vilões: um vilão também precisa ser interessante de ver.', 'iol', 69, null]
  ];
  var TIPS = D.map(function (x) { return { id: x[0], cat: x[1], tit: x[2], txt: x[3], livro: x[4], pdf: x[5], des: x[6] }; });
  /* quando cada assunto aparece sozinho */
  var GATILHO = { regua: ['slowin', 'timing'], quebra: ['quebra', 'quebra-errada'], chave: ['pose', 'miniaturas'], entre: ['arco-pontas', 'slowin'], soChaves: ['quebra-errada', 'arcos'],
    folhear: ['arcos', 'arco-ossos'], timing: ['uns-dois', 'tempo-livre'], auto: ['pose'], cebola: ['arcos'] };
  /* esqueminhas (desenhos próprios) */
  var S = 'viewBox="0 0 160 70" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  /* texto dentro dos esquemas */
  function T(x, y, t, anc, tam, cor) { return '<text x="' + x + '" y="' + y + '" font-size="' + (tam || 8.5) + '" fill="' + (cor || 'currentColor') + '" stroke="none"' + (anc ? ' text-anchor="' + anc + '"' : '') + '>' + t + '</text>'; }
  var DES = {

    /* 28/12 (Lucas: "mais refs visuais"): esquemas próprios para quase todas as dicas */
    moeda: '<svg ' + S + '><path d="M8 50h146" opacity=".4"/>' + [14, 40, 62, 80, 94, 105, 113, 118, 121, 122].map(function (x, i) { return '<circle cx="' + x + '" cy="44" r="5"' + (i === 0 || i === 9 ? ' fill="currentColor"' : '') + '/>'; }).join('') + T(14, 64, 'sai', 'middle') + T(122, 64, 'para', 'middle') + T(80, 20, 'primeiro com uma bolinha', 'middle') + '</svg>',
    unsdois: '<svg ' + S + '>' + T(4, 20, '1 em 1') + T(4, 50, '2 em 2') + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { var x = 46 + i * 11; return '<rect x="' + x + '" y="11" width="10" height="13" rx="1"/>' + T(x + 5, 21, i + 1, 'middle', 8) + '<rect x="' + x + '" y="41" width="10" height="13" rx="1"' + (i % 2 ? ' opacity=".45"' : '') + '/>' + T(x + 5, 51, (i % 2 ? i : i + 1), 'middle', 8); }).join('') + T(100, 68, 'cada desenho fica 2 quadros', 'middle') + '</svg>',
    tempolivre: '<svg ' + S + '>' + [0, 30, 60].map(function (x) { return '<circle cx="' + (x + 10) + '" cy="18" r="4"/>'; }).join('') + T(150, 21, 'rápido: comédia', 'end') + [8, 18, 26, 33, 39, 44, 48, 51].map(function (x) { return '<circle cx="' + (x * 1.5) + '" cy="48" r="4"/>'; }).join('') + T(150, 51, 'devagar: peso', 'end') + '</svg>',
    quebraerrada: '<svg ' + S + '><circle cx="20" cy="56" r="7"/><circle cx="140" cy="56" r="7"/><path d="M20 56Q80 -6 140 56" stroke-dasharray="3 4" opacity=".6"/><circle cx="80" cy="25" r="7" stroke="#3b82f6" stroke-width="2.2"/><circle cx="80" cy="56" r="7" stroke="#e5484d" stroke-width="2"/><path d="M74 62l12-12M86 62 74 50" stroke="#e5484d"/>' + T(92, 22, 'certo: no arco', 'start', 9, '#3b82f6') + T(92, 66, 'no meio da reta', 'start', 9, '#e5484d') + '</svg>',
    pose: '<svg ' + S + '>' + T(4, 16, 'pose a pose') + [[72, '1'], [92, '4'], [112, '3'], [132, '5'], [150, '2']].map(function (a, i) { return '<rect x="' + (a[0] - 8) + '" y="6" width="16" height="14" rx="2"' + (a[1] === '1' || a[1] === '2' ? ' stroke-width="2.4"' : '') + '/>' + T(a[0], 17, a[1], 'middle', 9); }).join('') + T(4, 48, 'direto') + [66, 83, 100, 117, 134, 151].map(function (x, i) { return '<rect x="' + (x - 7) + '" y="38" width="14" height="14" rx="2"/>' + T(x, 49, i + 1, 'middle', 9); }).join('') + T(80, 67, 'chaves primeiro, depois o meio', 'middle') + '</svg>',
    miniaturas: '<svg ' + S + '>' + [0, 1, 2, 3, 4].map(function (i) { var x = 6 + i * 31, poses = ['M12 6v10M12 16l-5 9M12 16l5 9M12 9l-6 5M12 9l6-4', 'M12 10v8M12 18l-7 6M12 18l6 7M12 12l-7-3M12 12l7 3', 'M10 8l3 9M13 17l-8 7M13 17l7 6M11 11l-6 6M11 11l9-5', 'M14 6v10M14 16l-3 10M14 16l7 8M14 9l-8-2M14 9l7-5', 'M12 7v10M12 17l-5 9M12 17l5 9M12 10l-6 4M12 10l6 4']; return '<rect x="' + x + '" y="8" width="28" height="40" rx="2"/><g transform="translate(' + (x + 2) + ',12)"><circle cx="' + (i === 2 ? 9 : i === 3 ? 14 : 12) + '" cy="' + (i === 1 ? 6 : 3) + '" r="3"/><path d="' + poses[i] + '"/></g>'; }).join('') + T(80, 64, 'rabiscos pequenos resolvem a cena', 'middle') + '</svg>',
    arcoossos: '<svg ' + S + '><circle cx="40" cy="14" r="4" fill="currentColor"/><path d="M40 14l50 24" stroke-width="2.4"/><path d="M40 14l-6 54" stroke-width="2.4"/><path d="M90 38Q76 66 34 68" stroke-dasharray="3 4" opacity=".6"/><path d="M40 14l35 46" stroke="#3b82f6" stroke-width="2.2"/><path d="M40 14l22 38" stroke="#e5484d" stroke-width="1.6" stroke-dasharray="4 3"/>' + T(98, 30, 'chaves', 'start') + T(98, 48, 'certo: igual', 'start', 8.5, '#3b82f6') + T(98, 62, 'errado: encolheu', 'start', 8.5, '#e5484d') + '</svg>',
    arcopontas: '<svg ' + S + '><circle cx="80" cy="6" r="3" fill="currentColor"/><path d="M22 40Q80 92 138 40" stroke-dasharray="3 4" opacity=".55"/>' + [-50, -46, -38, -26, -12, 0, 12, 26, 38, 46, 50].map(function (a) { var r = a * Math.PI / 180, x = 80 + Math.sin(r) * 58, y = 6 + Math.cos(r) * 58; return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.2"/>'; }).join('') + T(16, 30, 'juntos', 'middle') + T(144, 30, 'juntos', 'middle') + T(80, 50, 'separados', 'middle') + '</svg>',
    peso: '<svg ' + S + '><g transform="translate(-34,0)"><rect x="96" y="44" width="28" height="20" rx="1" fill="currentColor" opacity=".25"/><circle cx="60" cy="16" r="5"/><path d="M60 21q6 8 10 18M70 39l-12 25M70 39l14 4 0 21M62 26l34 18M64 30l32 16"/></g>' + T(100, 22, 'pés abertos') + T(98, 36, 'joelhos dobrados', 'start', 8) + T(100, 50, 'perto do peso') + T(100, 64, 'sobe devagar', 'start', 8, '#3b82f6') + '</svg>',
    overlap: '<svg ' + S + '>' + [[30, 0], [80, 0], [130, 0]].map(function (a, i) { var ang = [-25, 35, 10][i]; return '<circle cx="' + a[0] + '" cy="42" r="14"/><path d="M' + (a[0] - 6) + ' 30q' + (ang / 2) + ' -16 ' + (ang / 1.5) + ' -24M' + (a[0] + 6) + ' 30q' + (ang / 2) + ' -16 ' + (ang / 1.5 + 4) + ' -24" stroke-width="2.2"/>'; }).join('') + T(30, 68, 'vem', 'middle') + T(80, 68, 'parou', 'middle') + T(80, 8, 'a orelha segue', 'middle', 8, '#3b82f6') + T(130, 68, 'assenta', 'middle') + '<path d="M44 42h20M60 38l4 4-4 4" opacity=".6"/></svg>',
    juntas: '<svg ' + S + '><circle cx="20" cy="20" r="4" fill="currentColor"/><path d="M20 20l40 14 38 -2 24 10" stroke-width="2.4"/><circle cx="60" cy="34" r="3"/><circle cx="98" cy="32" r="3"/><circle cx="122" cy="42" r="3"/>' + T(20, 10, '1 ombro', 'middle', 9) + T(60, 50, '2 cotovelo', 'middle', 9) + T(98, 22, '3 pulso', 'middle', 9) + T(130, 58, '4 dedos', 'middle', 9) + '<path d="M20 20l38 22 30 16 18 2" stroke-dasharray="3 4" opacity=".5"/></svg>',
    follow: '<svg ' + S + '><circle cx="40" cy="30" r="10"/><path d="M30 34q-14 4 -24 18M30 38q-10 8 -18 22" stroke-width="2"/><circle cx="120" cy="30" r="10"/><path d="M110 34q-6 10 -2 24M112 38q0 12 6 22" stroke-width="2"/><path d="M56 30h40M92 26l4 4-4 4" opacity=".6"/>' + T(40, 66, 'andando', 'middle') + T(120, 66, 'parou: capa segue', 'middle') + '</svg>',
    secundaria: '<svg ' + S + '><circle cx="60" cy="12" r="6"/><path d="M60 18v20M60 38l-10 22M60 38l10 22M60 24l-12 10"/><path d="M60 24l10 -10" stroke="#3b82f6" stroke-width="2.2"/><path d="M72 10q6 -4 8 2M74 16q6 0 6 6" stroke="#3b82f6"/>' + T(92, 30, 'principal: andar', 'start') + T(88, 46, 'secundária: aceno', 'start', 8, '#3b82f6') + T(92, 60, '(menor)', 'start', 8) + '</svg>',
    andarritmo: '<svg ' + S + '><path d="M10 40h140"/>' + Array.from({ length: 25 }, function (_, i) { var x = 10 + i * (140 / 24); return '<path d="M' + x.toFixed(1) + ' ' + (i % 12 === 0 ? 30 : i % 6 === 0 ? 34 : 37) + 'V40"/>'; }).join('') + [0, 12, 24].map(function (i) { var x = 10 + i * (140 / 24); return '<circle cx="' + x.toFixed(1) + '" cy="24" r="4" fill="currentColor"/>' + T(x, 54, 'contato', 'middle', 6.5); }).join('') + [6, 18].map(function (i) { var x = 10 + i * (140 / 24); return T(x, 54, 'passagem', 'middle', 6.5); }).join('') + T(80, 68, '12 quadros por passo (24 fps)', 'middle') + '</svg>',
    antecipa: '<svg ' + S + '><path d="M6 64h148" opacity=".4"/><circle cx="26" cy="26" r="5"/><path d="M26 31v14M26 45l-6 19M26 45l6 19M26 34l-7 8M26 34l7 8"/><circle cx="74" cy="40" r="5"/><path d="M74 45l2 8M76 53l-10 4 4 7M76 53l8 4-2 7M75 48l-9-2M75 48l9-6"/><circle cx="128" cy="10" r="5"/><path d="M128 15v14M128 29l-8 12M128 29l6 13M128 18l-8-8M128 18l8-8"/><path d="M84 40q20 -26 36 -26" stroke-dasharray="3 4" opacity=".6"/>' + T(26, 12, 'normal', 'middle', 9) + T(74, 30, 'antecipa', 'middle', 9, '#3b82f6') + T(128, 58, 'ação', 'middle', 9) + '</svg>',
    stagger: '<svg ' + S + '><path d="M8 36h146" opacity=".35"/><path d="M8 36' + Array.from({ length: 14 }, function (_, i) { return 'L' + (14 + i * 10) + ' ' + (36 + (i % 2 ? 1 : -1) * 26 * Math.pow(0.8, i)).toFixed(1); }).join('') + 'L154 36" stroke-width="1.8"/>' + T(80, 68, 'vai e volta, diminuindo até parar', 'middle') + '</svg>',
    boca: '<svg ' + S + '>' + T(4, 14, 'cabeça') + T(4, 46, 'som') + '<path d="M38 12h116M38 44h116" opacity=".35"/><path d="M38 12h40l6 -8 6 8h64" stroke-width="2" stroke="#3b82f6"/><path d="M38 44h56l4 -12 4 18 4 -10 4 4h44" stroke-width="2"/><path d="M84 18v20M98 18v20" stroke-dasharray="2 3" opacity=".7"/>' + T(91, 62, '3–4 quadros antes', 'middle', 9, '#3b82f6') + '</svg>',
    silhueta: '<svg ' + S + '><g fill="currentColor"><circle cx="38" cy="14" r="7"/><path d="M30 22h16l2 22h-6l-2 20h-6l-2-20h-6z"/><path d="M30 26l-4 16h4l2-14zM46 26l4 16h-4l-2-14z"/><circle cx="118" cy="14" r="7"/><path d="M110 22h16l2 22h-6l-2 20h-6l-2-20h-6z"/><path d="M111 26l-22-10-2 4 22 10zM125 26l20 12-2 4-20-12z"/></g>' + T(38, 66, 'na frente: não lê', 'middle', 8, '#e5484d') + T(118, 66, 'para fora: lê', 'middle', 8, '#3b82f6') + '</svg>',
    gemeos: '<svg ' + S + '><circle cx="40" cy="12" r="6"/><path d="M40 18v22M40 40l-10 22M40 40l10 22M40 24l-14 10M40 24l14 10"/><circle cx="118" cy="13" r="6"/><path d="M116 19l4 21M120 40l-14 20M120 40l6 22M117 25l-16-6M118 26l10 16"/>' + T(40, 66, 'gêmeos: duro', 'middle', 9, '#e5484d') + T(118, 66, 'variado: vivo', 'middle', 9, '#3b82f6') + '</svg>',
    solido: '<svg ' + S + '><ellipse cx="80" cy="12" rx="9" ry="9"/><path d="M71 12a9 3 0 0 0 18 0" opacity=".6"/><path d="M66 24l28 0 4 22-36 0z"/><path d="M66 24l6-4h28l-6 4M98 46l4-4V20" opacity=".7"/><ellipse cx="70" cy="56" rx="5" ry="2"/><path d="M65 46v10M75 46v10"/><ellipse cx="92" cy="56" rx="5" ry="2"/><path d="M87 46v10M97 46v10"/>' + T(112, 20, 'esferas,', 'start') + T(112, 34, 'caixas,', 'start') + T(112, 48, 'cilindros', 'start') + '</svg>',
    exagero: '<svg ' + S + '><path d="M6 62h148" opacity=".4"/><path d="M14 62Q44 34 74 62" stroke-dasharray="3 4"/><circle cx="44" cy="46" r="5"/><path d="M86 62Q116 -2 146 62"/><circle cx="116" cy="28" r="5" fill="currentColor"/>' + T(44, 30, 'certo', 'middle', 9) + T(116, 14, 'exagerado', 'middle', 9, '#3b82f6') + '</svg>',
    encena: '<svg ' + S + '><rect x="20" y="6" width="120" height="58" rx="2"/><circle cx="56" cy="30" r="6"/><path d="M56 36v14M56 50l-5 12M56 50l5 12"/><path d="M64 30h44" stroke-dasharray="3 3"/><path d="M104 26l6 4-6 4"/><rect x="112" y="22" width="16" height="16" rx="2" fill="currentColor" opacity=".35"/>' + T(80, 66, 'o olhar leva à ideia', 'middle', 8) + '</svg>',
    timing: '<svg ' + S + '><path d="M10 62h140" opacity=".4"/>' + [[14, 60], [24, 36], [36, 20], [48, 12], [60, 10], [72, 14], [82, 28], [90, 46], [96, 60], [104, 44], [114, 34], [124, 30], [134, 34], [142, 46], [148, 60]].map(function (p) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5"/>'; }).join('') + '</svg>',
    slowin: '<svg ' + S + '><path d="M12 35h136"/><path d="M12 22v26M148 22v26" stroke="#e5484d" stroke-width="3"/>' + [0.05, 0.15, 0.32, 0.5, 0.68, 0.85, 0.95].map(function (u) { var x = 12 + 136 * u; return '<path d="M' + x + ' 28v14" stroke="#3b82f6"/>'; }).join('') + '<text x="80" y="62" font-size="8.5" fill="currentColor" stroke="none" text-anchor="middle">juntos nas pontas, separados no meio</text></svg>',
    arco: '<svg ' + S + '><path d="M20 58Q80 -8 140 58" stroke-dasharray="3 4" opacity=".7"/>' + [[20, 58], [42, 34], [64, 22], [80, 20], [96, 22], [118, 34], [140, 58]].map(function (p) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5"/>'; }).join('') + '<path d="M20 64h120" stroke="#e5484d" opacity=".5"/><text x="80" y="68" font-size="8" fill="#e5484d" stroke="none" text-anchor="middle">reta = mecânico</text></svg>',
    quebra: '<svg ' + S + '><circle cx="22" cy="40" r="10"/><circle cx="138" cy="40" r="10"/><circle cx="62" cy="26" r="10" stroke="#3b82f6" stroke-width="2.4"/><text x="22" y="64" font-size="9" fill="currentColor" stroke="none" text-anchor="middle">chave</text><text x="138" y="64" font-size="9" fill="currentColor" stroke="none" text-anchor="middle">chave</text><text x="62" y="10" font-size="9" fill="#3b82f6" stroke="none" text-anchor="middle">quebra puxada</text></svg>',
    squash: '<svg ' + S + '><ellipse cx="30" cy="30" rx="13" ry="13"/><ellipse cx="72" cy="30" rx="9" ry="20"/><ellipse cx="118" cy="54" rx="22" ry="7"/><path d="M96 62h48" opacity=".4"/></svg>',
    take: '<svg ' + S + '><path d="M10 40h18q12 0 18 14t14 -2q8 -40 18 -40t14 18q6 10 18 10h40"/><text x="40" y="66" font-size="9" fill="currentColor" stroke="none">antecipa</text><text x="72" y="10" font-size="9" fill="currentColor" stroke="none">acento</text><text x="118" y="34" font-size="9" fill="currentColor" stroke="none">assenta</text></svg>',
    andar: '<svg ' + S + '><circle cx="30" cy="12" r="6"/><path d="M30 18v20M30 38l-12 22M30 38l12 22M30 24l-10 10M30 24l10 10"/><circle cx="80" cy="9" r="6"/><path d="M80 15v20M80 35l-3 25M80 35l6 12 -4 12M80 21l-4 12M80 21l4 12"/><circle cx="130" cy="12" r="6"/><path d="M130 18v20M130 38l12 22M130 38l-12 22M130 24l10 10M130 24l-10 10"/><text x="30" y="69" font-size="8" fill="currentColor" stroke="none" text-anchor="middle">contato</text><text x="80" y="69" font-size="8" fill="currentColor" stroke="none" text-anchor="middle">passagem</text><text x="130" y="69" font-size="8" fill="currentColor" stroke="none" text-anchor="middle">contato</text></svg>'
  };
  var opc = { naHora: true, desenhos: true, vistas: {} };
  try { var o0 = JSON.parse(localStorage.getItem('eizou.dicas') || '{}'); if (o0.naHora === false) opc.naHora = false; if (o0.desenhos === false) opc.desenhos = false; } catch (e) { /* esperado: sem armazenamento */ }
  function grava() { try { localStorage.setItem('eizou.dicas', JSON.stringify({ naHora: opc.naHora, desenhos: opc.desenhos })); } catch (e) { /* esperado: sem armazenamento */ } }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fonte(t) { var L = LIVROS[t.livro]; return L.nome + ', pág. ' + t.pdf + ' do PDF'; }
  function abreLivro(t) {
    var L = LIVROS[t.livro], api = window.api && window.api.bancada;
    if (api && api.abrirLivro) api.abrirLivro(L.serie, t.pdf).then(function (r) { if (!r || !r.ok) msg('Abra o leitor do Du-Du com a pasta C:\\Mangás para abrir o livro.'); }).catch(function () { msg('Não consegui abrir o livro agora.'); });
    else msg('Abrir o livro só funciona no Eizou de dentro do Du-Du (o leitor de mangá).');
  }
  function msg(t) { if (window.bancadaMsg) window.bancadaMsg(t); }
  /* ---------- 28/12 (Lucas: "dar play nessas dicas"): animações curtas que mostram a dica em movimento ----------
   * Tudo desenhado aqui (bolinha, boneco de palito), a 12 desenhos por segundo como animação de verdade. Comparações
   * em duas faixas: em cima o jeito certo (azul), embaixo o outro (cinza). */
  var AZ = '#3b82f6', CZ = '#9a9a9a', VM = '#e5484d';
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var io = function (t) { return t * t * (3 - 2 * t); };
  var ping = function (t) { return t < .5 ? t * 2 : 2 - t * 2; };
  function bola(c, x, y, r, cor, sx, sy) { c.save(); c.translate(x, y); c.scale(sx || 1, sy || 1); c.beginPath(); c.arc(0, 0, r, 0, 7); c.fillStyle = cor; c.fill(); c.restore(); }
  function txt(c, x, y, s, cor, al) { c.fillStyle = cor || '#888'; c.font = '10px sans-serif'; c.textAlign = al || 'left'; c.fillText(s, x, y); }
  function chao(c, y, w) { c.strokeStyle = 'rgba(128,128,128,.45)'; c.lineWidth = 1; c.beginPath(); c.moveTo(6, y); c.lineTo(w - 6, y); c.stroke(); }
  /* boneco de palito: pose {x, y(pés), agacha 0..1, braco (ang), perna (fase de andar) } */
  function boneco(c, x, y, o, cor) {
    o = o || {}; var ag = o.ag || 0, alt = 46 - ag * 16, q = y - 20 + ag * 8, cab = y - alt;
    c.strokeStyle = cor; c.lineWidth = 2.2; c.lineCap = 'round';
    c.beginPath(); c.arc(x + (o.inc || 0), cab - 6, 6, 0, 7); c.stroke();
    c.beginPath(); c.moveTo(x + (o.inc || 0), cab); c.lineTo(x, q); c.stroke();
    var f = o.fase, pe = function (s) { var a = f == null ? s * .35 : Math.sin(f + (s > 0 ? 0 : Math.PI)) * .5; var jx = x + Math.sin(a) * 11 - ag * 4 * s, jy = q + 10 - ag * 2; c.beginPath(); c.moveTo(x, q); c.lineTo(jx, jy); c.lineTo(x + Math.sin(a) * 20 + (ag ? s * 6 : 0), y); c.stroke(); };
    pe(1); pe(-1);
    var ob = cab + 6, br = o.br == null ? .5 : o.br, bf = f == null ? 0 : Math.sin(f) * .5;
    [1, -1].forEach(function (s) { var a = br * s + (f == null ? 0 : (s > 0 ? -bf : bf)); c.beginPath(); c.moveTo(x + (o.inc || 0), ob); c.lineTo(x + (o.inc || 0) + Math.sin(a) * 16, ob + Math.cos(a) * 16); c.stroke(); });
  }
  var ANIM = {
    quica: { n: 24, f: function (c, t, w, h) { chao(c, h - 10, w); var x = lerp(20, w - 20, t), k = (t * 2) % 1, alt = t < .5 ? 70 : 36, y = h - 18 - alt * (1 - Math.pow(2 * k - 1, 2)), perto = Math.abs(2 * k - 1); var sq = perto > .92 ? 1.25 : perto < .3 ? .95 : 1, st = perto > .92 ? .75 : perto > .7 ? 1.15 : 1; bola(c, x, y + (sq > 1 ? 2 : 0), 8, AZ, sq, st); txt(c, 8, 14, 'longe = rápido, perto = devagar'); } },
    moeda: { n: 18, f: function (c, t, w, h) { chao(c, h / 2 + 10, w); var e = 1 - Math.pow(1 - Math.min(1, t * 1.25), 3); bola(c, lerp(18, w - 30, e), h / 2, 8, AZ); txt(c, 8, 14, 'teste o movimento com uma bolinha'); } },
    ease: { n: 20, f: function (c, t, w, h) { var p = ping(t); bola(c, lerp(20, w - 20, io(p)), 34, 7, AZ); bola(c, lerp(20, w - 20, p), 78, 7, CZ); txt(c, 8, 16, 'sai e chega devagar', AZ); txt(c, 8, 60, 'velocidade igual: duro', CZ); } },
    unsdois: { n: 24, f: function (c, t, w, h, fr) { var a = fr / 24, b = (fr - fr % 2) / 24; bola(c, lerp(20, w - 20, a), 34, 7, AZ); bola(c, lerp(20, w - 20, b), 78, 7, CZ); txt(c, 8, 16, 'de 1 em 1: mais liso', AZ); txt(c, 8, 60, 'de 2 em 2: segura 2 quadros', CZ); }, fps: 24 },
    tempo: { n: 24, f: function (c, t, w, h, fr) { var r = (fr % 6) / 6; bola(c, lerp(20, w - 20, io(ping(r))), 34, 7, AZ); bola(c, lerp(20, w - 20, io(ping(t))), 78, 7, CZ); txt(c, 8, 16, 'rápido: agitado, cômico', AZ); txt(c, 8, 60, 'devagar: calmo, pesado', CZ); } },
    quebra: { n: 16, f: function (c, t, w, h) { var p = io(ping(t)), A = [24, h - 22], B = [w - 24, h - 22];
      var arco = function (u, alt) { return [lerp(A[0], B[0], u), lerp(A[1], B[1], u) - Math.sin(u * Math.PI) * alt]; };
      var a = arco(p, 60); bola(c, a[0], a[1], 7, AZ); var b = arco(p, 0); bola(c, b[0], b[1] + 6, 6, CZ);
      txt(c, 8, 14, 'quebra fora da reta: caminho vivo', AZ); txt(c, 8, h - 4, 'quebra no meio: mecânico', CZ); } },
    arco: { n: 20, f: function (c, t, w, h) { var p = io(ping(t)), cx = w / 2, cy = 14, r = 70, a = lerp(-1, 1, p); bola(c, cx + Math.sin(a) * r, cy + Math.cos(a) * r, 7, AZ); c.strokeStyle = 'rgba(128,128,128,.4)'; c.beginPath(); c.arc(cx, cy, r, .57, Math.PI - .57); c.stroke(); txt(c, 8, h - 4, 'segue um arco, não uma reta'); } },
    braco: { n: 20, f: function (c, t, w, h) { var p = io(ping(t)), o = [50, 20], L = 60, a = lerp(.3, 2.2, p); c.strokeStyle = AZ; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(o[0], o[1]); c.lineTo(o[0] + Math.cos(a) * L, o[1] + Math.sin(a) * L); c.stroke(); bola(c, o[0], o[1], 4, '#888');
      var A = [o[0] + Math.cos(.3) * L, o[1] + Math.sin(.3) * L], B = [o[0] + Math.cos(2.2) * L, o[1] + Math.sin(2.2) * L], m = [lerp(A[0], B[0], p), lerp(A[1], B[1], p)];
      c.strokeStyle = CZ; c.lineWidth = 2; c.setLineDash([4, 3]); c.beginPath(); c.moveTo(o[0] + 110, o[1]); c.lineTo(m[0] + 110, m[1]); c.stroke(); c.setLineDash([]); bola(c, o[0] + 110, o[1], 4, '#888');
      txt(c, 16, h - 4, 'mesmo tamanho', AZ); txt(c, 130, h - 4, 'encolhe no meio', CZ); } },
    pendulo: { n: 24, f: function (c, t, w, h) { var a = Math.cos(t * Math.PI * 2) * .9, cx = w / 2, r = 72; c.strokeStyle = '#888'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx, 8); c.lineTo(cx + Math.sin(a) * r, 8 + Math.cos(a) * r); c.stroke(); bola(c, cx + Math.sin(a) * r, 8 + Math.cos(a) * r, 8, AZ); txt(c, 8, h - 4, 'devagar nas pontas, rápido no meio'); } },
    squash: { n: 24, f: function (c, t, w, h) { chao(c, h - 10, w); var k = (t * 2) % 1, y = h - 18 - 66 * (1 - Math.pow(2 * k - 1, 2)), perto = Math.abs(2 * k - 1); var sx = perto > .92 ? 1.35 : perto > .65 ? .85 : 1, sy = perto > .92 ? .65 : perto > .65 ? 1.25 : 1;
      bola(c, w * .3, y + (sy < 1 ? 3 : 0), 9, AZ, sx, sy); bola(c, w * .7, y, 9, CZ); txt(c, w * .3, 12, 'estica e achata', AZ, 'center'); txt(c, w * .7, 12, 'rígida', CZ, 'center'); } },
    peso: { n: 30, f: function (c, t, w, h) { chao(c, h - 10, w); var leve = function (u) { var k = (u * 3) % 1, alt = 60 * Math.pow(.55, Math.floor(u * 3)); return h - 18 - alt * (1 - Math.pow(2 * k - 1, 2)); };
      var pes = function (u) { var q = Math.min(1, u * 1.4); return lerp(34, h - 22, q * q); };
      bola(c, w * .3, leve(t), 7, CZ); bola(c, w * .7, pes(t), 14, AZ); txt(c, w * .3, 12, 'leve: quica muito', CZ, 'center'); txt(c, w * .7, 12, 'pesado: cai e fica', AZ, 'center'); } },
    overlap: { n: 24, f: function (c, t, w, h) { var p = t < .5 ? io(t * 2) : 1, x = lerp(30, w - 40, p), parou = t >= .5, vel = t < .5 ? 1 : 0;
      var atraso = parou ? Math.sin((t - .5) * 2 * Math.PI * 2.2) * Math.exp(-(t - .5) * 7) * 1.1 : -.5 * Math.sin(t * Math.PI);
      bola(c, x, h - 30, 14, AZ); c.strokeStyle = AZ; c.lineWidth = 2.5; [-6, 6].forEach(function (dx) { c.beginPath(); c.moveTo(x + dx, h - 42); c.quadraticCurveTo(x + dx + atraso * 10, h - 58, x + dx + atraso * 22, h - 68); c.stroke(); });
      chao(c, h - 15, w); txt(c, 8, 14, parou ? 'parou: as antenas continuam' : 'andando: as antenas ficam pra trás'); } },
    juntas: { n: 24, f: function (c, t, w, h) { var p = io(ping(t)), seg = [36, 30, 22], o = [30, h / 2], ang = 0, x = o[0], y = o[1]; c.lineCap = 'round';
      seg.forEach(function (L, i) { var u = Math.max(0, Math.min(1, p * 1.6 - i * .3)); ang += lerp(-.5, .55, u); var nx = x + Math.cos(ang) * L, ny = y + Math.sin(ang) * L; c.strokeStyle = AZ; c.lineWidth = 5 - i; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke(); bola(c, x, y, 3, '#888'); x = nx; y = ny; });
      txt(c, 8, 14, 'ombro, depois cotovelo, depois pulso'); } },
    andar: { n: 24, f: function (c, t, w, h) { chao(c, h - 10, w); var f = t * Math.PI * 2, x = lerp(30, w - 30, t), sobe = -Math.abs(Math.cos(f)) * 3; boneco(c, x, h - 10 + sobe, { fase: f }, AZ); txt(c, 8, 14, '2 passos por segundo'); } },
    antecipa: { n: 30, f: function (c, t, w, h) { chao(c, h - 10, w);
      var ag = t < .35 ? io(t / .35) : t < .45 ? 1 - io((t - .35) / .1) : 0, pulo = t >= .4 && t < .8 ? Math.sin((t - .4) / .4 * Math.PI) * 32 : 0, ag2 = t >= .8 && t < .9 ? Math.sin((t - .8) / .1 * Math.PI) * .6 : 0;
      boneco(c, w * .3, h - 10 - pulo, { ag: Math.max(ag, ag2), br: ag > .2 ? -.9 : pulo ? 2.6 : .4, braLado: true }, AZ);
      var p2 = t >= .4 && t < .8 ? Math.sin((t - .4) / .4 * Math.PI) * 32 : 0; boneco(c, w * .7, h - 10 - p2, { br: p2 ? 2.6 : .4, braLado: true }, CZ);
      txt(c, w * .3, 12, 'agacha antes', AZ, 'center'); txt(c, w * .7, 12, 'sem antecipar', CZ, 'center'); } },
    take: { n: 24, f: function (c, t, w, h) { chao(c, h - 10, w); var ag = t < .3 ? io(t / .3) * .7 : 0, sobe = t >= .3 && t < .42 ? 14 : t >= .42 && t < .6 ? lerp(14, 0, io((t - .42) / .18)) : 0;
      boneco(c, w / 2, h - 10 - sobe, { ag: ag, br: sobe > 6 ? 2.8 : .4, braLado: true }, AZ); txt(c, 8, 14, t < .3 ? 'antecipa' : t < .42 ? 'acento!' : 'assenta'); } },
    stagger: { n: 24, fps: 24, f: function (c, t, w, h, fr) { var amp = 26 * Math.pow(.82, fr), lado = fr % 2 ? 1 : -1; c.strokeStyle = AZ; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(w / 2, h - 10); c.quadraticCurveTo(w / 2, h - 50, w / 2 + amp * lado, h - 86); c.stroke(); txt(c, 8, 14, 'alterna os lados, diminuindo'); } },
    boca: { n: 30, f: function (c, t, w, h) { var acento = t > .3 && t < .45, som = t > .42 && t < .55; bola(c, w / 2, h / 2 - (acento ? 10 : 0), 18, acento ? AZ : '#888'); txt(c, w / 2, h - 6, som ? '“BUM!” (o som)' : '', VM, 'center'); txt(c, 8, 14, 'a cabeça mexe uns quadros antes do som'); } },
    exagero: { n: 24, f: function (c, t, w, h) { chao(c, h - 10, w); var p = Math.sin(t * Math.PI); boneco(c, w * .3, h - 10 - p * 20, { br: p > .3 ? 2 : .4, braLado: true }, CZ); boneco(c, w * .7, h - 10 - p * 40, { br: p > .3 ? 2.9 : .4, braLado: true, ag: t < .1 || t > .9 ? .6 : 0 }, AZ);
      txt(c, w * .3, 12, 'certinho', CZ, 'center'); txt(c, w * .7, 12, 'exagerado', AZ, 'center'); } },
    secundaria: { n: 24, f: function (c, t, w, h) { chao(c, h - 10, w); var f = t * Math.PI * 2; boneco(c, w / 2, h - 10 - Math.abs(Math.cos(f)) * 3, { fase: f }, '#888'); c.strokeStyle = AZ; c.lineWidth = 2.2; var ox = w / 2, oy = h - 50, a = -2.4 + Math.sin(f * 2) * .4; c.beginPath(); c.moveTo(ox, oy); c.lineTo(ox + Math.cos(a) * -16, oy + Math.sin(a) * 16); c.stroke(); txt(c, 8, 14, 'andando (principal) e acenando (secundária)'); } }
  };
  var ANIM_DE = { timing: 'quica', moeda: 'moeda', slowin: 'ease', 'uns-dois': 'unsdois', 'tempo-livre': 'tempo', quebra: 'quebra', 'quebra-errada': 'quebra', arcos: 'arco', 'arco-ossos': 'braco', 'arco-pontas': 'pendulo', squash: 'squash', peso: 'peso', overlap: 'overlap', follow: 'overlap', juntas: 'juntas', 'andar-contato': 'andar', 'andar-ritmo': 'andar', antecipa: 'antecipa', antecipa2: 'antecipa', take: 'take', stagger: 'stagger', 'dialogo-cabeca': 'boca', exagero: 'exagero', secundaria: 'secundaria' };
  var tocando = null;
  function toca(cv, chave, bt) {
    if (tocando) { clearInterval(tocando.id); tocando.bt.textContent = '▶ Ver em movimento'; var era = tocando.cv; tocando = null; if (era === cv) { cv.hidden = true; return; } era.hidden = true; }
    var A = ANIM[chave]; if (!A) return; cv.hidden = false; bt.textContent = '■ Parar';
    var d = devicePixelRatio || 1, W = 240, H = 110; cv.width = W * d; cv.height = H * d; var c = cv.getContext('2d'), fr = 0;
    var passo = function () { c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H); try { A.f(c, (fr % A.n) / A.n, W, H, fr % A.n); } catch (e) { /* esperado: só desenho */ } fr++; };
    passo(); tocando = { id: setInterval(passo, 1000 / (A.fps || 12)), cv: cv, bt: bt };
  }
  function cartao(t, mini) {
    var d = document.createElement('div'); d.className = 'dcIt';
    d.innerHTML = '<b>' + esc(t.tit) + '</b>' + (opc.desenhos && t.des && DES[t.des] ? '<div class="dcDes">' + DES[t.des] + '</div>' : '') + '<p>' + esc(t.txt) + '</p>' +
      (ANIM_DE[t.id] ? '<canvas class="dcAnim" hidden></canvas><button type="button" class="dcPlay">▶ Ver em movimento</button>' : '') +
      '<div class="dcFonte"><span>' + esc(fonte(t)) + '</span><button type="button" class="dcLivro">Abrir no livro</button></div>';
    d.querySelector('.dcLivro').onclick = function () { abreLivro(t); };
    var pl = d.querySelector('.dcPlay'); if (pl) pl.onclick = function () { toca(d.querySelector('.dcAnim'), ANIM_DE[t.id], pl); };
    return d;
  }
  /* painel */
  var pn = null, cat = '', busca = '';
  function painel() {
    if (pn) { if (tocando) { clearInterval(tocando.id); tocando = null; } pn.remove(); pn = null; return; }
    pn = document.createElement('div'); pn.className = 'dcPainel';
    pn.innerHTML = '<div class="dcTopo"><b>Dicas de animação</b><span style="flex:1"></span><button type="button" class="dcX" title="Fechar">✕</button></div>' +
      '<input class="dcBusca" placeholder="Procurar (arco, peso, andar…)">' +
      '<div class="dcOpc"><label><input type="checkbox" data-o="naHora"' + (opc.naHora ? ' checked' : '') + '> Dicas na hora certa</label><label><input type="checkbox" data-o="desenhos"' + (opc.desenhos ? ' checked' : '') + '> Desenhos nas dicas</label></div>' +
      '<div class="dcCats"></div><div class="dcLista"></div><div class="dcRod">Dicas escritas pelo Du-Du a partir de ' + LIVROS.ask.nome + ' (' + LIVROS.ask.autor + ') e ' + LIVROS.iol.nome + ' (' + LIVROS.iol.autor + '). Para o texto original, use “Abrir no livro”.</div>';
    document.body.appendChild(pn);
    pn.querySelector('.dcX').onclick = painel;
    var bu = pn.querySelector('.dcBusca'); bu.value = busca; bu.oninput = function () { busca = bu.value; lista(); }; bu.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') painel(); });
    [].forEach.call(pn.querySelectorAll('[data-o]'), function (c) { c.onchange = function () { opc[c.dataset.o] = c.checked; grava(); lista(); }; });
    var cats = pn.querySelector('.dcCats'), nomes = [];
    TIPS.forEach(function (t) { if (nomes.indexOf(t.cat) < 0) nomes.push(t.cat); });
    [''].concat(nomes).forEach(function (n) { var b = document.createElement('button'); b.type = 'button'; b.textContent = n || 'Todas'; b.className = cat === n ? 'on' : ''; b.onclick = function () { cat = n; [].forEach.call(cats.children, function (x) { x.classList.toggle('on', x === b); }); lista(); }; cats.appendChild(b); });
    lista();
    pn.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    pn.addEventListener('keydown', function (e) { e.stopPropagation(); });
  }
  function lista() {
    if (!pn) return; var box = pn.querySelector('.dcLista'); box.textContent = '';
    var b = busca.trim().toLowerCase(), L = TIPS.filter(function (t) { return (!cat || t.cat === cat) && (!b || (t.tit + ' ' + t.txt + ' ' + t.cat).toLowerCase().indexOf(b) >= 0); });
    var ult = '';
    L.forEach(function (t) { if (!cat && t.cat !== ult) { ult = t.cat; var h = document.createElement('h4'); h.textContent = t.cat; box.appendChild(h); } box.appendChild(cartao(t)); });
    if (!L.length) { var v = document.createElement('div'); v.className = 'dcVazio'; v.textContent = 'Nenhuma dica com isso.'; box.appendChild(v); }
  }
  /* dica na hora certa */
  var ultimaVez = 0, toast = null;
  function naHora(assunto) {
    if (!opc.naHora || pn || Date.now() - ultimaVez < 120000) return;
    var ids = GATILHO[assunto] || [], t = null;
    for (var i = 0; i < ids.length && !t; i++) if (!opc.vistas[ids[i]]) t = TIPS.find(function (x) { return x.id === ids[i]; });
    if (!t) return;
    opc.vistas[t.id] = 1; ultimaVez = Date.now();
    if (toast) toast.remove();
    toast = document.createElement('div'); toast.className = 'dcToast';
    var c = cartao(t); c.insertAdjacentHTML('afterbegin', '<small class="dcRot">Dica</small>'); toast.appendChild(c);
    var bt = document.createElement('div'); bt.className = 'dcTb'; bt.innerHTML = '<button type="button" data-t="mais">Mais dicas</button><button type="button" data-t="nao">Não mostrar mais</button><button type="button" data-t="ok">Entendi</button>';
    toast.appendChild(bt);
    bt.onclick = function (e) { var k = e.target.dataset.t; if (!k) return; toast.remove(); toast = null; if (k === 'mais') painel(); if (k === 'nao') { opc.naHora = false; grava(); msg('Dicas na hora certa desligadas (volte em Janela › Dicas de animação).'); } };
    toast.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    document.body.appendChild(toast);
    setTimeout(function () { if (toast && !toast.matches(':hover')) { toast.remove(); toast = null; } }, 16000);
  }
  /* o que dispara cada assunto (sem mexer no resto do Eizou: escuta os cliques e mudanças) */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-an],[data-cmd]'); if (!b) return;
    var k = b.dataset.an || b.dataset.cmd;
    if (k === 'regua') setTimeout(function () { naHora('regua'); }, 600);
    else if (k === 'quebra' || k === 'chave' || k === 'entre' || k === 'auto') naHora(k);
    else if (/^t[123]$/.test(k)) naHora('timing');
    else if (k === 'dicas') painel();
  }, true);
  window.addEventListener('keydown', function (e) { if (e.shiftKey && !e.ctrlKey && !e.altKey) { var k = { K: 'chave', J: 'quebra', I: 'entre' }[e.key.toUpperCase()]; if (k && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '')) naHora(k); } }, true);
  document.addEventListener('change', function (e) { var id = e.target && e.target.id; if (id === 'cebChaves' && e.target.checked) naHora('soChaves'); });
  document.addEventListener('pointerdown', function (e) { if (e.target && e.target.id === 'folhear') naHora('folhear'); }, true);
  var st = document.createElement('style');
  st.textContent = '.dcPainel{position:fixed;right:252px;top:60px;bottom:150px;width:360px;z-index:65;display:flex;flex-direction:column;background:var(--pn2);color:var(--tx);border:1px solid var(--bd);border-radius:10px;box-shadow:var(--sombraM,0 8px 24px rgba(0,0,0,.25));font-size:12.5px}' +
    '.dcTopo{display:flex;align-items:center;padding:8px 10px;border-bottom:1px solid var(--bd2)}.dcTopo b{font-size:13px}.dcX{border:0;background:none;color:inherit;cursor:var(--cur-p,pointer)}' +
    '.dcBusca{margin:8px 10px 4px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;background:var(--pn3);color:var(--tx);font:inherit}' +
    '.dcOpc{display:flex;gap:12px;padding:2px 10px 6px;color:var(--mu);font-size:11.5px}.dcOpc label{display:flex;gap:4px;align-items:center}' +
    '.dcCats{display:flex;flex-wrap:wrap;gap:4px;padding:0 10px 6px}.dcCats button{border:1px solid var(--bd);background:transparent;color:var(--mu);border-radius:999px;padding:1px 8px;font:inherit;font-size:11px;cursor:var(--cur-p,pointer)}.dcCats button.on{background:var(--sel);color:var(--tx);border-color:var(--hovb)}' +
    '.dcLista{flex:1;overflow:auto;padding:0 10px 10px}.dcLista h4{margin:12px 0 6px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--mu)}' +
    '.dcIt{background:var(--pn3);border:1px solid var(--bd2);border-radius:8px;padding:8px 10px;margin-bottom:6px}.dcIt b{display:block;font-size:12.5px;margin-bottom:3px}.dcIt p{margin:0;line-height:1.45;color:var(--tx2,var(--tx))}' +
    '.dcDes{color:var(--mu);margin:4px 0 6px}.dcDes svg{display:block;width:100%;max-width:240px;height:auto}' +
    '.dcFonte{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:10.5px;color:var(--mu)}.dcFonte span{flex:1}.dcFonte button,.dcTb button{border:1px solid var(--bd);background:var(--pn2);color:var(--tx);border-radius:5px;padding:2px 8px;font:inherit;font-size:11px;cursor:var(--cur-p,pointer)}' +
    '.dcAnim{display:block;width:240px;max-width:100%;height:110px;margin:6px 0 2px;background:var(--pn2);border-radius:6px}.dcAnim[hidden]{display:none}.dcPlay{margin-top:6px;border:1px solid var(--bd);background:var(--pn2);color:var(--tx);border-radius:5px;padding:2px 8px;font:inherit;font-size:11px;cursor:var(--cur-p,pointer)}.dcRod{padding:6px 10px 8px;font-size:10.5px;color:var(--mu);border-top:1px solid var(--bd2)}.dcVazio{padding:20px;text-align:center;color:var(--mu)}' +
    '.dcToast{position:fixed;right:260px;bottom:150px;width:320px;z-index:66;background:var(--pn2);color:var(--tx);border:1px solid var(--bd);border-radius:10px;box-shadow:var(--sombraM,0 8px 24px rgba(0,0,0,.25));padding:8px;font-size:12.5px}.dcToast .dcIt{margin:0}.dcRot{display:block;color:var(--ac);font-weight:700;font-size:10.5px;text-transform:uppercase;margin-bottom:2px}.dcTb{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}';
  document.head.appendChild(st);
  window.EizouDicas = { ANIM: ANIM, ANIM_DE: ANIM_DE, painel: painel, naHora: naHora, TIPS: TIPS, LIVROS: LIVROS, _opc: opc };
})();
