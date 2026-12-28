![Soul's Burden — Deepworld Games](./logo.png)

# SOUL'S BURDEN

**Um RPG de ação e fantasia sombria desenvolvido pela Deepworld Games**

[![TESTAR AGORA](https://img.shields.io/badge/TESTAR%20AGORA-JOGAR-2ea44f?style=for-the-badge)](https://deepworldgames.github.io/souls-burden/)

[Acessar Soul's Burden](https://deepworldgames.github.io/souls-burden/)

[![Engine](https://img.shields.io/badge/Engine-Babylon.js-8A2BE2)](https://www.babylonjs.com/)
[![Linguagem](https://img.shields.io/badge/Linguagem-TypeScript-3178C6)](https://www.typescriptlang.org/)
[![Renderização](https://img.shields.io/badge/Renderização-WebGPU%20%7C%20WebGL%202-5B8CFF)](#tecnologia)
[![Plataformas](https://img.shields.io/badge/Plataformas-PC%20%7C%20Mobile-444444)](#plataformas-e-controles)

**Soul's Burden** é um RPG de ação 3D em terceira pessoa, ambientado em um universo de fantasia sombria. O jogo combina combates corpo a corpo desafiadores, progressão de personagem, ruínas misteriosas, masmorras, chefes e PvP competitivo. Sua direção de combate busca inspiração no estilo deliberado e baseado em precisão e tempo de *Dark Souls III*, enquanto o projeto desenvolve seu próprio mundo, sistemas e identidade.

> Entre no coliseu esquecido. Enfrente o duelo. Sobreviva sob o olhar de mil almas.

---

## Sumário

- [O mundo e sua história](#o-mundo-e-sua-historia)
- [Visão de gameplay](#visao-de-gameplay)
- [Combate e progressão](#combate-e-progressao)
- [Criação e animação de personagens](#criacao-e-animacao-de-personagens)
- [Arena PvP](#arena-pvp)
- [Plataformas e controles](#plataformas-e-controles)
- [Tecnologia](#tecnologia)
- [Estado atual do desenvolvimento](#estado-atual-do-desenvolvimento)
- [Executar localmente](#executar-localmente)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Créditos](#creditos)

---

## O mundo e sua história

Soul's Burden se passa em um mundo medieval de fantasia sombria, marcado por lugares esquecidos, encontros perigosos e pelo peso carregado pelas almas que enfrentam suas provações.

Uma das cenas centrais do projeto é um **coliseu antigo e esquecido**, iluminado por tochas e cercado pela presença de aproximadamente mil almas. A arena não é apenas um campo de batalha: seus espectadores reagem à violência que acontece diante deles, especialmente a aparos bem executados, golpes decisivos e momentos críticos.

O guerreiro entra nessa arena para sobreviver.

A identidade visual atual do combatente da arena é composta por:
- Armadura escura com detalhes dourados envelhecidos.
- Elmo adornado com uma pluma amarela característica.
- Espada e escudo com o símbolo de um leão.
- Um guerreiro solitário enfrentando adversários perigosos em uma arena iluminada por tochas.

O título **Soul's Burden** representa o peso da sobrevivência, dos conflitos e das almas ligadas a esse mundo. O universo narrativo está sendo desenvolvido gradualmente. Nomes de reinos, facções, eras históricas e personagens centrais não são apresentados como elementos oficiais da história até que sejam definidos no projeto.

## Visão de gameplay

Soul's Burden está sendo desenvolvido como um RPG 3D de ação em terceira pessoa, com ambientação de fantasia sombria e foco em combates técnicos.

A direção geral do jogo inclui:
- Combate corpo a corpo desafiador, inspirado em jogos modernos do estilo Soulslike.
- Atributos de personagem, status de combate e progressão por equipamentos.
- Classes de personagem que podem ser trocadas.
- Sistema de magia compartilhado, permitindo o uso de magia independentemente da classe escolhida.
- Masmorras, encontros perigosos e batalhas contra chefes.
- Arenas PvP e duelos entre jogadores.
- Criação de personagem com foco em personalização detalhada da aparência.
- Mundo e atmosfera construídos em torno de arquiteturas antigas, ruínas e ambientes de fantasia sombria.

O foco inicial do desenvolvimento é construir uma base jogável sólida e a arena PvP. O projeto está sendo desenvolvido por etapas; os objetivos descritos aqui não devem ser interpretados como funcionalidades já lançadas ou totalmente implementadas.

## Combate e progressão

### Direção do combate

O combate deve recompensar precisão, posicionamento e decisões conscientes, em vez de depender de apertar botões repetidamente. As referências de jogabilidade e identidade já estabelecidas incluem:
- Duelos com espada e escudo.
- Aparos (*parry*) e contra-ataques críticos (*riposte*).
- Ataques críticos e oportunidades para golpes decisivos.
- Movimentação responsiva e animações corporais naturais.
- Integração consistente entre movimento do personagem, colisões físicas e arena.

### Progressão do personagem

As decisões atuais de design incluem:

| Sistema | Definição |
| --- | --- |
| Atributos e status | Atributos de RPG e status de combate |
| Classes | As classes podem ser trocadas |
| Magia | Sistema compartilhado; a magia não fica restrita a uma única classe |
| Redistribuição de atributos | Serviço pago |
| Equipamentos | Progressão de personagem baseada em equipamentos |
| PvE | Masmorras e chefes |
| PvP | Arena dedicada e duelos entre jogadores |

Esses itens representam as especificações de design do projeto. Sua implementação está sendo desenvolvida e validada por módulos.

## Criação e animação de personagens

O sistema de personagens está sendo construído sobre uma base humanoide modular, planejada para permitir personalização e equipamentos futuros sem vincular todos os elementos visuais a um único modelo indivisível.

A direção técnica inclui:
- Contrato compartilhado de esqueleto humanoide: `sb_humanoid_shared_v1`.
- Rig humanoide com 23 ossos.
- Modelos e recursos de personagens nos formatos GLB/GLTF.
- Separação entre malhas corporais, aparência, materiais, alvos de deformação (*morph targets*), carregamento de modelos e animações.
- Personalização por *morph targets* das proporções do rosto e do corpo.
- Sistemas procedurais de locomoção e posicionamento dos pés.
- Estrutura modular preparada para receber cabelos, armaduras, armas e outros recursos de personagem.

O personagem masculino humanoide em GLB é a base de produção atual. Os corpos femininos e os novos modelos-base candidatos estão reservados para integração após a conclusão dos módulos de animação. A arquitetura humanoide compartilhada está sendo preservada para que essa integração futura não exija reconstruir todo o sistema de personagens.

O trabalho de animação prioriza articulações humanas naturais:
- Quadril e joelhos devem controlar corretamente os movimentos das pernas.
- Ombros e cotovelos devem articular os braços corretamente.
- Durante a locomoção, os braços devem se movimentar naturalmente para frente e para trás.
- Os movimentos devem ser fluidos e bem apoiados no chão, com posicionamento adequado dos pés e coordenação corporal.

## Arena PvP

O primeiro grande marco de ambiente é um coliseu antigo em ruínas, com atmosfera de fantasia sombria.

O desenvolvimento do ambiente da arena inclui:
- Terreno procedural com diferentes níveis de detalhe (LOD).
- Materiais com renderização baseada em física (PBR) para pedra antiga, terra compactada, areia fina, cascalho e rochas desgastadas.
- Céu atmosférico, nuvens e detalhes ambientais.
- Iluminação e sombras da arena.
- Arquitetura de templos em ruínas, plataformas, estátuas e detalhes do campo de batalha.
- Limites de navegação e validação da arena.
- Geometria estática de colisão e alinhamento das colisões com o terreno.
- Otimizações de desempenho para renderização e memória da GPU.

A base de movimentação do jogador utiliza um controlador integrado à física e uma câmera em terceira pessoa. O trabalho atual de movimentação inclui deslocamento direcional relativo à câmera, aceleração e desaceleração, caminhada, corrida, gravidade, salto e detecção de contato com o chão.

A base de movimentação foi separada intencionalmente do modelo final do personagem. Isso permite que os modelos e o sistema de animação evoluam sem exigir mudanças na estrutura responsável pela física.

## Plataformas e controles

A experiência está sendo projetada para orientação **paisagem (16:9)** tanto em PC quanto em dispositivos móveis.

| Plataforma | Entrada |
| --- | --- |
| PC | Teclado e mouse |
| Controle | Analógicos e botões do controle |
| Mobile | Joystick virtual, controle de câmera por toque e botões de ação na tela |

Durante o desenvolvimento da base da arena, o projeto foi testado em um iPhone 15 e em um Lenovo Legion Go Z1 Extreme com SteamOS.

A qualidade gráfica deverá se adaptar a diferentes dispositivos, com configurações que vão de Baixo a Ultra, de acordo com a capacidade do hardware disponível.

O modo multiplayer faz parte dos planos de longo prazo. A etapa inicial prioriza uma base jogável estável antes da expansão da experiência online.

## Tecnologia

| Área | Tecnologia |
| --- | --- |
| Engine 3D | Babylon.js |
| Linguagem | TypeScript |
| Ferramenta de build | Vite |
| Física | Rapier3D |
| Renderização preferencial | WebGPU |
| Renderização de compatibilidade | WebGL 2 como alternativa |
| Formato dos modelos | GLB / GLTF |
| Orientação | Paisagem, 16:9 |

## Estado atual do desenvolvimento

Soul's Burden está em desenvolvimento ativo. O repositório contém a base da engine, o ambiente da arena, sistemas de física e colisão, movimentação do jogador, pipeline de recursos de personagens, módulos de animação e locomoção, sistemas de interface e entrada, além de scripts de validação.

O desenvolvimento é organizado em módulos incrementais para que cada sistema possa ser aprimorado sem desestabilizar desnecessariamente os demais.

As principais frentes de trabalho incluem:
- Ambiente da arena, terreno, iluminação e atmosfera.
- Validação de colisões e navegação.
- Movimentação em terceira pessoa e integração com a física.
- Validação do rig humanoide, malhas de personagens e *morph targets*.
- Locomoção mais natural e articulação correta das juntas.
- Base para aparência e personalização de personagens.
- Desempenho, compatibilidade entre dispositivos e validação do build de produção.

**Nota sobre o desenvolvimento:** este README descreve tanto a base técnica atual quanto a direção de design aprovada. Uma funcionalidade não deve ser considerada concluída apenas por aparecer na visão geral do projeto; seu estado de implementação é determinado pelo código-fonte e pelos respectivos resultados de validação.

## Executar localmente

### Requisitos

- Node.js 22 ou uma versão LTS atual compatível.
- npm.

### Instalar dependências

```bash
npm install
```

### Iniciar o servidor de desenvolvimento

```bash
npm run dev
```

### Executar os testes de regressão dos personagens

```bash
npm run test:character
```

### Verificar tipos e gerar o build

```bash
npm run typecheck
npm run build
```

### Visualizar o build de produção

```bash
npm run preview -- --host 0.0.0.0
```

## Estrutura do projeto

```text
.
├── public/
│   └── assets/
│       ├── characters/   # Modelos GLB humanoides, candidatos e dados de morph
│       └── textures/     # Texturas PBR da arena
├── scripts/              # Testes de regressão e validação de recursos
├── src/
│   ├── audio/            # Sistemas de áudio
│   ├── camera/           # Controladores de câmera
│   ├── characters/       # Personagens, rig, morph e locomoção
│   ├── core/              # Engine, ciclo do jogo, eventos e cenas
│   ├── environment/      # Arena, terreno, arquitetura, iluminação e colisões
│   ├── input/            # Entradas de teclado, controle e toque
│   ├── networking/       # Base da interface de rede
│   ├── physics/          # Física Rapier e camadas de colisão
│   ├── rendering/        # Renderizador, configurações gráficas e qualidade
│   ├── scenes/           # Inicialização, arena e cenas de teste
│   ├── ui/               # HUD e controles mobile
│   └── main.ts
├── index.html
├── package.json
└── vite.config.ts
```

## Créditos

**Desenvolvimento, design e direção do jogo**

**Deepworld Games**

![Deepworld Games — Desenvolvedor](./desenvolvedor.png)

---

*Soul's Burden é um projeto independente desenvolvido pela Deepworld Games.*
