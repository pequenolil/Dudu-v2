# Vôlei do Du-Du

| Arquivo | O que é | Tamanho |
|---|---|---|
| `dudu_volei_vermelho.glb` | camisa 10, faixa na cabeça, joelheira preta | 1,3 MB, 13.700 triângulos |
| `dudu_volei_azul.glb` | camisa 7, munhequeira, joelheira branca | 1,3 MB, 13.300 triângulos |
| `dudu_volei_praia.glb` | regata 2, viseira, descalço | 1,3 MB, 13.000 triângulos |
| `bola_volei.glb` | bola avulsa, raio 0,13 | 73 KB, 2.100 triângulos |
| `rede_volei.glb` | rede com postes e antenas | 350 KB, 5.900 triângulos |

Tudo está na mesma escala, com o contorno já incluído na conta. Os três Du-Dus têm o mesmo esqueleto e rosto das outras roupas, as mesmas 40 animações e mais 25 de vôlei. Para fazer um time, repita o modelo quantas vezes quiser.

## Animações de vôlei

O Du-Du olha para a direita da tela. As marcadas com ⇄ têm também a versão virada, com `_esquerda` no fim do nome.

| Nome | Duração | Tipo | O que faz | Começa | Termina |
|---|---|---|---|---|---|
| `volei_parado` | 2,40 s | loop | segura a bola na barriga | com bola | com bola |
| `volei_joga` | 1,40 s | loop | joga a bola para cima e pega | com bola | com bola |
| `volei_gira` | 0,80 s | loop | gira a bola no dedo | com bola | com bola |
| `volei_quicando` | 0,72 s | loop | quica a bola no chão | com bola | com bola |
| `volei_saque` ⇄ | 1,75 s | uma vez | saque por cima, com pulinho | com bola | sem bola |
| `volei_espera` ⇄ | 1,10 s | loop | pronto, de joelho dobrado | sem bola | sem bola |
| `volei_manchete` ⇄ | 1,15 s | uma vez | defende com os braços juntos | sem bola | sem bola |
| `volei_toque` ⇄ | 1,20 s | uma vez | levanta com as duas mãos | sem bola | sem bola |
| `volei_cortada` ⇄ | 1,50 s | uma vez | corre, salta e bate | sem bola | sem bola |
| `volei_bloqueio` ⇄ | 1,20 s | uma vez | salta com as mãos para cima | sem bola | sem bola |
| `volei_mergulho` ⇄ | 2,20 s | uma vez | peixinho, salva com a cabeça | sem bola | sem bola |
| `volei_pega` ⇄ | 1,20 s | uma vez | segura a bola que chega | sem bola | com bola |
| `volei_erra` ⇄ | 2,20 s | uma vez | leva uma bolada e fica tonto | sem bola | sem bola |
| `volei_rali` ⇄ | 2,40 s | loop | manchete e toque, sem parar | sem bola | sem bola |
| `volei_comemora` | 1,00 s | loop | pula com os punhos para cima | sem bola | sem bola |

"Com bola" combina com `volei_parado` e "sem bola" combina com `volei_espera`. Entre uma animação e outra, use uma transição de uns 0,12 s.

## Um Du-Du sozinho (mascote)

É só tocar as animações. A bola já vem dentro do modelo, no nó `bola`, e entra e sai pela direita da tela (pela esquerda nas viradas). Ela aparece só nas animações `volei_`.

## Uma partida (bola avulsa)

Esconda o nó `bola` dos Du-Dus e mova a `bola_volei.glb` você mesmo. Comece o golpe antes, para a bola chegar neste momento e lugar (em unidades, a partir dos pés dele):

| Animação | Momento | x | y | z |
|---|---|---|---|---|
| `volei_saque` | 1,02 s | 0,05 | 1,04 | 0,41 |
| `volei_manchete` | 0,50 s | 0,28 | 0,60 | 0,23 |
| `volei_toque` | 0,55 s | 0,28 | 0,90 | 0,24 |
| `volei_cortada` | 0,80 s | 0,05 | 1,40 | 0,41 |
| `volei_bloqueio` | 0,52 s | 0,31 | 1,31 | 0,26 |
| `volei_mergulho` | 0,52 s | 0,87 | 0,79 | 0,75 |
| `volei_pega` | 0,52 s | 0,23 | 0,48 | 0,19 |
| `volei_erra` | 0,50 s | 0,24 | 0,99 | 0,20 |

Nas versões `_esquerda`, troque o sinal do x. No arquivo, cada animação guarda esses números em `extras.contato`.

Em um jogo 3D, em que ele precisa olhar para qualquer lado: nos golpes e na espera, o corpo está virado 50° para a direita. Gire o modelo -50° no eixo Y e ele olha para +Z.

## Rede

Topo a 1,15 de altura, 2,60 de largura, origem no chão, no meio. Ela fica de frente para a câmera. Para dividir uma quadra vista de lado, gire 90° no eixo Y.

| Nome | Duração | Tipo | Uso |
|---|---|---|---|
| `parada` | 3,20 s | loop | balança de leve |
| `vento` | 1,40 s | loop | balança bastante |
| `bate_tras`, `bate_frente` | 1,20 s | uma vez | a bola bateu no meio, vindo de trás ou da frente |
| as mesmas com `_esquerda` ou `_direita` | 1,20 s | uma vez | a bola bateu num dos lados |
| `fita` | 0,80 s | uma vez | a bola raspou no topo |

O balanço usa blendshapes na malha, igual ao rosto do Du-Du.

## Bola

Mesmas 15 animações e mesmos nós da bola de tênis: `parada`, `quica_leve`, `quica`, `quica_forte`, `voando`, `aperta`, `segurando`, `solta`, `arrastada`, `pulando`, `rolando`, `girando`, `entra`, `sai` e `tremendo`.

## Scripts prontos (só se o app usar three.js)

`bola.js` é o brinquedo de arrastar e jogar, igual ao da bola de tênis.

`partida.js` joga uma partida de dupla contra dupla sozinha, com placar:

```js
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { Partida } from './partida.js';
// vermelho, azul, bola e rede: resultado do GLTFLoader para cada .glb
const jogo = new Partida(THREE, { times: [vermelho, azul], bola, rede, clona: clone });
cena.add(jogo.cena);
jogo.aoMarcar = placar => console.log(placar);
// a cada quadro: jogo.passo(segundos)
```
