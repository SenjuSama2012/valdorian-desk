# ArtCraft Skills para Codex

Oito skills para usar PhotoCraft, VectorCraft, FilmCraft, EffectCraft e FigCraft via MCP no Codex. A versão 1.1.0 acrescenta fluxos para edição de imagens, arte vetorial, edição de vídeo e animação.

| Skill | Quando usar |
| --- | --- |
| `$artcraft-conexao` | Diagnosticar o MCP e identificar a janela e o documento ativos. |
| `$artcraft-figcraft` | Inspecionar ou editar frames, camadas, componentes e estilos e exportar ativos pelo MCP. |
| `$artcraft-design-to-code` | Implementar um frame no código com meta pixel-perfect e validação no navegador. |
| `$artcraft-revisao-visual` | Comparar uma implementação existente com o frame nas mesmas dimensões e no mesmo estado. |
| `$artcraft-photocraft` | Editar imagens, camadas e máscaras e exportar PSD ou PNG. |
| `$artcraft-vectorcraft` | Criar arte vetorial e exportar SVGs por prancheta. |
| `$artcraft-filmcraft` | Montar vídeos, editar cortes e áudio e exportar projetos ou MP4. |
| `$artcraft-effectcraft` | Animar composições e exportar renders com transparência. |

## Requisitos

- Codex com suporte a Agent Skills.
- O aplicativo ArtCraft correspondente instalado e o respectivo MCP configurado no Codex. Para inspeção da janela aberta, use uma sessão MCP conectada ao aplicativo.
- O auxiliar de diagnóstico incluído usa Python 3.11 ou posterior no Windows. O fluxo normal usa o MCP diretamente.

## Configurar o MCP no Windows

Se sua janela já aparece em `figcraft.inspect_ui`, siga para a instalação das skills. Caso precise configurar, ajuste os caminhos dos executáveis para a sua instalação e escolha uma pasta dedicada aos projetos. Use a mesma porta nas duas linhas.

```powershell
$figCraftExe = 'C:\caminho\para\figcraft.exe'
$figCraftCli = 'C:\caminho\para\figcraft-cli.exe'
$figCraftProject = 'C:\caminho\para\projetos-figcraft'
New-Item -ItemType Directory -Force -Path $figCraftProject | Out-Null
& $figCraftExe --control 7991 --automation-read-root $figCraftProject --automation-write-root $figCraftProject
```

Em outro terminal, com o aplicativo aberto:

```powershell
$figCraftCli = 'C:\caminho\para\figcraft-cli.exe'
codex mcp add figcraft -- $figCraftCli mcp --attach 7991
```

Inicie uma nova sessão do Codex para carregar a configuração. No FigCraft, abra um projeto na pasta escolhida. A skill de conexão confirma se o MCP reconhece a janela.

### PhotoCraft, VectorCraft, FilmCraft e EffectCraft

Confira a conexão de cada aplicativo em `codex mcp list`. Se precisar registrar PhotoCraft, VectorCraft ou EffectCraft, use o executável do aplicativo com o subcomando `mcp` e informe as pastas de leitura e escrita conforme as opções da versão instalada. Este exemplo usa uma pasta dedicada para PhotoCraft.

```powershell
$photoCraftCli = 'C:\caminho\para\photocraft-cli.exe'
$mediaDir = 'C:\caminho\para\projetos-artcraft'
New-Item -ItemType Directory -Force -Path $mediaDir | Out-Null
codex mcp add photocraft -- $photoCraftCli mcp --automation-read-root $mediaDir --automation-write-root $mediaDir
```

Em versões de FilmCraft que aceitam apenas `filmcraft-cli.exe mcp` sem limites de pasta, o processo usa as permissões de arquivos da conta que o executa. Consulte a ajuda do executável instalado ao configurar.

## Instalar as skills

Baixe ou clone o repositório. Abra um terminal na raiz desta cópia e instale as skills pelo exemplo abaixo. Ele copia as que ainda faltam. Para instalar só algumas, ajuste a lista.

```powershell
$skillsDir = Join-Path $env:USERPROFILE '.agents\skills'
$skillNames = @(
    'artcraft-conexao'
    'artcraft-figcraft'
    'artcraft-design-to-code'
    'artcraft-revisao-visual'
    'artcraft-photocraft'
    'artcraft-vectorcraft'
    'artcraft-filmcraft'
    'artcraft-effectcraft'
)
New-Item -ItemType Directory -Force -Path $skillsDir | Out-Null
foreach ($skillName in $skillNames) {
    $destination = Join-Path $skillsDir $skillName
    if (Test-Path -LiteralPath $destination) {
        Write-Output "Já instalada: $skillName"
        continue
    }
    Copy-Item -LiteralPath $skillName -Destination $destination -Recurse
}
```

## Usar

Abra seu projeto no FigCraft e, no Codex, abra o repositório onde o layout será implementado. Anexe uma captura se ela ajudar a identificar o frame.

> Use `$artcraft-design-to-code` para implementar na rota `/cadastro` o layout da captura, consultando o frame aberto no FigCraft. Reaproveite os componentes do projeto e confira a fidelidade pixel a pixel no navegador.

Para validar uma rota já implementada, use `$artcraft-revisao-visual` e indique a rota, o frame e os estados que deseja comparar. A verificação pixel-perfect vale para as dimensões e os estados comparados.

Projeto independente para uso com os aplicativos ArtCraft e o Codex.
