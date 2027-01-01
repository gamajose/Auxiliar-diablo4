# Diablo IV Build Companion HUD — Glossário de Domínio

Linguagem ubíqua do **D4 Build HUD** (`src/core/`, `src/main/`, `src/renderer/`).

## Termos

**Build Profile**:
Configuração estruturada de classe, habilidades, aspectos, temperamentos e prioridades de afixos importada do Maxroll ou Mobalytics (`build-model.js`, `build-store.js`).
_Avoid_: Guia solto, Config genérica

**Build Variant**:
Sub-etapa ou variação de um **Build Profile** (ex.: Leveling, Starter, Endgame, Pit Push) selecionável pelo jogador.
_Avoid_: Versão, Aba

**Item Tooltip**:
Texto bruto extraído da janela do jogo durante o hover sobre um item e normalizado por `tooltip-parser.js` + `text-norm.js`.
_Avoid_: Descrição genérica

**Item Evaluation**:
Veredito estruturado gerado por `item-evaluator.js` comparando slot, tipo, aspectos e afixos de um **Item Tooltip** contra a **Build Variant** ativa.
_Avoid_: Nota solta, Score sem critério

**Game DB**:
Catálogo estático local (`src/core/data/d4-db.json`) compilado por `scripts/build-game-data.js` com nomes canônicos de itens, aspectos e afixos.
_Avoid_: Cache temporário

**Overlay HUD**:
Janela transparente sempre-no-topo (`src/renderer/overlay.*` e `popup.*`) que exibe o resultado da **Item Evaluation** sem tirar foco do jogo.
_Avoid_: Hub (use **Hub** para a janela principal de gerenciamento de builds)
