---
name: artcraft-vectorcraft
description: Use quando o pedido envolve criar, editar, inspecionar ou exportar arte vetorial no VectorCraft via MCP, incluindo logotipos, ícones, curvas, pranchetas e SVGs para web.
---

# Trabalhar com vetores no VectorCraft

1. Use o MCP `vectorcraft` e abra o arquivo indicado com `open_file`. Veja avisos da importação e use `inspect_document` para localizar pranchetas, camadas, grupos e objetos. Para nomes duplicados, use IDs e confirme a prancheta e os limites antes de modificar.
2. Escolha ferramentas vetoriais como `draw_shape`, `draw_path`, `set_paint`, `transform` e `pathfinder` conforme a tarefa. Use `list_commands` e `run_command` para operações que não tenham ferramenta direta. Trabalhe com as unidades do documento e considere que as coordenadas do editor têm o eixo Y para baixo. Confira paths, preenchimentos, strokes, máscaras e hierarquia com `inspect_document`.
3. Para entregar um SVG por prancheta, use `export` com o índice `artboard` começando em 0. O parâmetro `range` usa numeração a partir de 1. Use `selection: true` somente ao exportar um recorte da seleção. Se o SVG precisar ser independente de fontes, use `outlineText: true` na exportação e mantenha o texto editável no projeto. Se faltar a fonte original, solicite a fonte ou a versão já convertida em curvas antes de afirmar fidelidade. Uma prévia feita com a mesma fonte substituta também terá o erro de tipografia.
4. Salve uma cópia editável com `save_file` quando solicitada. Compare o SVG final com o render da prancheta feito por `screenshot`. Confira `viewBox`, margens, transparência e dependências externas. Para entrega no navegador, teste as variantes nas dimensões de uso.

Exemplo: “Exporte um SVG por prancheta para as versões clara e escura do logotipo.”
