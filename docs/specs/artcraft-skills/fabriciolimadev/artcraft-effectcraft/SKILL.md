---
name: artcraft-effectcraft
description: Use quando o pedido envolve animação ou composição no EffectCraft via MCP, incluindo títulos animados, keyframes, efeitos, prévias, projetos editáveis e renders com transparência.
---

# Animar e compor no EffectCraft

1. Use o MCP `effectcraft` e confira o projeto com `get_project`. Abra um arquivo indicado com `open_project`. Use `get_comp` e `get_layer` para localizar a composição, as camadas e os caminhos exatos das propriedades. Para nomes repetidos, use os IDs e explicite a composição proprietária. Uma pré-composição e a camada que a instancia têm propriedades e relógios próprios.
2. Use `get_property` antes de alterar uma propriedade, `set_property` para valores estáticos e `add_keyframe` para chaves. Quando os tempos vierem da timeline da composição editada, use `timeBase: "comp"` com essa composição. Quando vierem do tempo local da camada, use `timeBase: "layer"`. Quando o tempo de referência vier da composição final e a propriedade estiver dentro de uma pré-composição, converta primeiro para o tempo da composição proprietária, considerando deslocamento, escala ou remapeamento. Confira o instante renderizado na composição final. Preserve keyframes existentes fora do trecho solicitado.
3. Use `list_effects` e `add_effect` para aplicar efeitos e `list_commands`, `describe_command` e `execute_command` para operações adicionais. Use `render_frame` com `times` para comparar começo, transição e fim. Para uma prévia com alfa, use `transparent: true`. Salve uma cópia .ecproj com `save_project` se o usuário quiser um projeto editável.
4. Para render final, consulte os comandos `renderQueue.add`, `renderQueue.setOutputModule`, `renderQueue.setOutput` e `renderQueue.render`. Para transparência, selecione `channels: "rgba"` e um formato que preserve alfa, como sequência PNG ou ProRes 4444 quando disponível. Verifique o fim da fila e confirme o alfa no arquivo final em um trecho que deva ficar transparente.

Exemplo: “Anime posição e opacidade deste lower third, mantendo o projeto editável, e exporte com transparência.”
