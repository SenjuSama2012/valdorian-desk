---
name: artcraft-photocraft
description: Use quando o pedido envolve editar imagens no PhotoCraft via MCP, incluindo PSD ou .pcraft, camadas, máscaras, remoção de fundo, Smart Objects, ajustes de cor e exportação de imagens.
---

# Editar imagens com PhotoCraft

1. Use o MCP `photocraft`. Abra o arquivo indicado com `doc_open` ou use `doc_new` para uma imagem nova. Em modo headless, confira o índice com `session_list` e a estrutura com `doc_inspect`. Confirme dimensões, camada, visibilidade e seleção antes de alterar. Se os nomes forem ambíguos, use o ID, a posição na hierarquia e a prévia para confirmar o alvo. Uma sessão vazia é esperada quando o MCP está trabalhando em segundo plano.
2. Para operações específicas, descubra o ID e os parâmetros com `command_list` e execute com `command_run`. Para trocar o conteúdo de um Smart Object, use `doc_replace_smart_object` com a camada identificada e o arquivo autorizado. Verifique se outras instâncias compartilham o objeto. Se o pedido afetar apenas uma, descubra como torná-la independente antes de substituir e confira as outras instâncias e o enquadramento. Para remover fundo, prefira uma máscara editável e confira o recorte sobre fundos claro e escuro. Use a seleção de assunto ou outra ferramenta de segmentação somente se estiver disponível no ambiente.
3. Para comandos longos, `command_run` aceita `wait: false`. Se a operação retornar um ID de job, acompanhe-o em `jobs_list` e espere o resultado antes de editar o mesmo documento ou exportar. Se a resposta se perder, verifique o estado antes de repetir. Use `doc_render_preview` para conferir a aparência e `doc_inspect` para confirmar as camadas.
4. Quando o usuário pedir uma cópia editável, use `doc_save` com um destino novo em PSD ou .pcraft. Use `doc_export` para a versão final. Para PNG transparente, confirme o canal alfa, as bordas e as dimensões do arquivo exportado. Confira os avisos do formato e reabra uma cópia quando a integridade das camadas for parte da entrega. Use caminhos dentro das pastas autorizadas.

Exemplo: “Troque a foto do mockup neste PSD e entregue uma cópia editável e um PNG com fundo transparente.”
