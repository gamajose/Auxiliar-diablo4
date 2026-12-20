# D4 Build HUD

Companheiro de build para **Diablo IV**, na mesma linha do Build Companion HUD do Path of Exile 2.

Importe uma build do Maxroll ou do Mobalytics e farme normalmente. Quando você parar o mouse em cima de um item, o HUD lê o tooltip da tela (OCR do próprio Windows, em pt-BR), compara com a build e mostra um card com o veredito. Se o item prestar, ele também toca um som.

## Como abrir

Dê dois cliques em `Iniciar-D4-HUD.bat`, ou rode `npm start`.

## Janelas

| Janela | O que tem |
|---|---|
| **Barra** (topo da tela) | build e variante, leitor ligado/desligado, som, último veredito, Hub, cadeado |
| **Card** (ao lado do tooltip) | veredito, nota, afixos batidos ou faltando, afixos maiores ★, aspecto/único/set, comparação com o equipado |
| **Hub** | Build (skills + slots), Drops (histórico, filtros, comparar), Sets, Importar, Leitor (diagnóstico do OCR), Ajustes |

## Vereditos

| | | |
|---|---|---|
| ★ | **PERFEITO** | bate a build quase inteira (ou peça mítica/única da build com bons afixos) |
| ⬆ | **UPGRADE** | melhor que o que você está usando no slot |
| ✓ | **SERVE** | bom para a build |
| ◆ | **GUARDAR** | tem o aspecto, único ou peça de set da build |
| ✕ | **LIXO** | não serve |

## Atalhos

| Tecla | Ação |
|---|---|
| `Alt+D` | ler agora |
| `Alt+S` | ligar ou desligar o leitor |
| `Alt+M` | ligar ou desligar o som |
| `Alt+H` | mostrar ou esconder a barra |

## Comparação com o equipado

- Quando o jogo mostra o tooltip do item equipado ao lado (**EQUIPADO**), o HUD guarda esse item.
- O mesmo vale ao passar o mouse nos itens da tela de personagem.
- A partir daí, todo drop do mesmo slot é comparado com o item guardado: ▲/▼ na nota, no poder do item e em cada afixo.

## Dados

- **Afixos, aspectos, únicos e sets**: dados de jogo do Maxroll e do Diablo4Companion (MIT).
- **Atualizar os dados**: `npm run data` (gera `src/core/data/d4-db.json`).
- **Builds e preferências**: ficam em `%APPDATA%\d4-build-hud\store.json`.
- O OCR roda localmente. Nenhuma imagem sai da máquina.

## Desenvolvimento

```bash
npm test                    # testes do núcleo (parser, avaliador, importadores)
D4HUD_DEV=1 npm start -- --remote-debugging-port=9333
node scripts/dev-drive.js "D4 Build HUD" "window.d4.devScanFixture('scan-boots-compare.json')"
```
