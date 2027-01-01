# Changelog

## 0.1.1 - 2027-01-01

- Adicionado `AGENTS.md` com ponteiros de navegação (`src/core/`, `src/main/`, `src/renderer/`), comandos de verificação (`npm test`) e invariantes do projeto.
- Adicionado `GLOSSARY.md` com a linguagem ubíqua do domínio (`Build Profile`, `Build Variant`, `Item Tooltip`, `Item Evaluation`, `Game DB`, `Overlay HUD`).

## 0.1.0

- Importação de builds do Maxroll (links de planner e de guia) e do Mobalytics, com todas as variantes.
- Hub com abas só de ícones:
  - **Build**: skills e slots, com afixos, afixos maiores, têmpera, aspectos, únicos e sets.
  - **Drops**: histórico com filtro por veredito, slot e texto, e comparação entre dois drops.
  - **Sets**: peças e bônus de 2, 3 e 5 peças.
  - **Importar**
  - **Leitor**: diagnóstico do OCR.
  - **Ajustes**
- Leitor automático: com o mouse parado sobre um item no jogo, faz OCR do tooltip (Windows OCR, pt-BR).
- Avalia o item contra a variante ativa e mostra o card com o veredito e um som próprio para cada veredito.
- Captura do item equipado e comparação ▲/▼ com o drop.
- Barra flutuante e card ficam fora da captura de tela e não roubam o foco do jogo.
