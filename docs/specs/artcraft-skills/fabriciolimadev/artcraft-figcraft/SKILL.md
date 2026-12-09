---
name: artcraft-figcraft
description: Use para analisar, inspecionar, editar ou exportar um layout no FigCraft via MCP, incluindo projetos abertos, páginas, frames, componentes, SVGs e medidas para implementação pixel-perfect.
---

# Operar o FigCraft via MCP

- Para um projeto aberto, chame `figcraft.inspect_ui` e confira a janela e o documento ativos. Em caso de sessão headless ou indisponibilidade, siga `artcraft-conexao`. Para um arquivo indicado pelo usuário, use `open_file` na sessão e pasta adequadas e verifique o documento retornado.
- Comece com `inspect_document` em profundidade baixa. Localize a página e o frame por nome, ID, seleção e dimensões. Quando houver foto de referência, compare conteúdo e proporções com os frames candidatos. Se ainda houver empate, identifique os candidatos. Se o pedido de leitura comportar várias opções, apresente os achados por frame. Quando o resultado depender de selecionar um só, confirme o alvo antes de avançar.
- Use `get_node` para aprofundar apenas nas camadas relevantes. Leia dimensões, posições relativas, bounds absolutos, auto layout, padding, espaçamentos, tipografia, fills, strokes, efeitos, componentes e tokens quando expostos. Para implementação **pixel-perfect**, trate as medidas do frame confirmado como referência exata da viewport e do estado correspondente. Registre o que foi medido, o que veio da foto e o que precisou ser inferido.
- Use `screenshot` com o ID do frame para renderizar o layout. Para inspeção pixel a pixel, use escala 1 e `maxSize` amplo o suficiente para a escala permanecer 1. Se necessário, use `export` em PNG a `scale: 1`. Exporte ativos solicitados a partir das camadas corretas e confira formato, dimensões e conteúdo.
- Pedidos de análise usam consultas de leitura. Para alterações solicitadas, consulte `list_commands` se precisar descobrir um comando e aplique operações a IDs explícitos. Depois inspecione as camadas e confira um render. Salve ou exporte conforme o pedido, dentro das pastas configuradas.

Para implementar no repositório, siga `artcraft-design-to-code`. Para comparar um resultado já implementado, siga `artcraft-revisao-visual`.
