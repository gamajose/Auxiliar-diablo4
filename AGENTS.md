# Diablo IV Build Companion HUD (`Auxiliar-diablo4`) — Regras e Ponteiros para Agentes

Aplicativo desktop Electron (JavaScript puro, zero dependências de runtime) que importa builds do Maxroll/Mobalytics, lê tooltips de itens em hover no Windows e avalia aderência à build ativa.

## Ponteiros de Navegação

- Núcleo de domínio (testável sem Electron): `src/core/` (`build-model.js`, `build-store.js`, `game-db.js`, `item-evaluator.js`, `tooltip-parser.js`, `maxroll-importer.js`, `mobalytics-importer.js`, `text-norm.js`)
- Base de dados do jogo: `src/core/data/d4-db.json` (gerada por `scripts/build-game-data.js`)
- Processo principal Electron & helper Windows: `src/main/` (`index.js`, `preload.js`, `win-helper.js`, `win-helper.ps1`)
- Telas UI (Hub, Overlay, Popup): `src/renderer/`
- Vocabulário de domínio: `GLOSSARY.md`
- Testes automatizados: `tests/*.test.js` (`node --test`)

## Comandos de Verificação

- Suíte de testes: `npm test`
- Atualizar base do jogo: `npm run data`
- Iniciar app local: `npm start`

## Invariantes & Fluxo Obrigatório

1. **Git / PR / SemVer:** criar branch dedicada a partir da `main` (`feat/...`, `fix/...`, `chore/...`), atualizar `VERSION`, `package.json` e `CHANGELOG.md`, abrir PR, fazer merge na `main` após `npm test` passar e publicar tag `vX.Y.Z`.
2. **Separação Core vs Electron:** manter parsing, normalização de texto, importadores e avaliação em `src/core/` 100% independentes do Electron para que `npm test` rode em milissegundos via `node --test`.
3. **Cache & Dados Locais:** nunca commitar `.cache/`, dados privados do usuário ou segredos.
