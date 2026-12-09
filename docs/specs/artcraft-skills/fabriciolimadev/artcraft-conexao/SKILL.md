---
name: artcraft-conexao
description: Use ao verificar ou diagnosticar a conexão MCP já configurada do FigCraft no Codex, especialmente janela aberta que não aparece, sessão headless, documento Untitled, conexão recusada ou arquivo fora da pasta autorizada.
---

# Conexão do FigCraft com o Codex

1. Comece por `figcraft.inspect_ui`. Para um pedido sobre a janela aberta, confirme a presença de `windows` e confira o título, o documento ativo e a indicação de foco. Um `inspect_ui` bem-sucedido sem janelas comprova somente que o servidor respondeu. `Untitled` também pode ser uma janela conectada sem projeto aberto.
2. Se o Codex estiver servindo a sessão headless, use a entrada `mcp_servers.figcraft` do `config.toml` local. Leia o executável e a porta da entrada existente (por exemplo, `figcraft-cli.exe mcp --attach 7991`). O teste de leitura abaixo abre essa mesma conexão MCP e verifica a janela sem trocar a configuração da sessão.

   ```powershell
   python "$env:USERPROFILE\.agents\skills\artcraft-conexao\scripts\figcraft_live.py" inspect_ui
   ```

3. Se a conexão local estiver indisponível, verifique se o FigCraft está aberto com a porta de controle definida na configuração. Se já houver uma janela normal com trabalho do usuário, deixe-a intacta. Se estiver fechado e o pedido autorizar abrir o aplicativo, inicie-o com as opções da sessão de controle ou use um atalho equivalente já configurado. Depois repita a consulta. A porta deve ficar no loopback. A autenticação fica a cargo do CLI instalado.
4. Confirme separadamente o estado da conexão e a presença do projeto. Em caso de bloqueio de pasta, identifique o caminho permitido pela configuração da janela. Quando o chat tiver carregado uma configuração antiga, informe que uma nova sessão do Codex pode ser necessária para usar a ferramenta diretamente.

O script fica em `scripts/figcraft_live.py`, relativo a esta skill, e requer Python 3.11 ou posterior. Para ler documento, nó ou render pelo mesmo MCP quando a ferramenta nativa estiver headless, use o script com `inspect_document`, `get_node` ou `screenshot`. `--help` descreve os argumentos. As respostas de imagem podem ser gravadas como PNG em um caminho de trabalho explícito.
