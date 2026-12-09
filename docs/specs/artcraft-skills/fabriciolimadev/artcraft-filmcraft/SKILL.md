---
name: artcraft-filmcraft
description: Use quando o pedido envolve edição de vídeo no FilmCraft via MCP, incluindo importação de mídias, montagem de sequência, cortes, áudio, relink e exportação de um projeto ou MP4.
---

# Editar vídeo no FilmCraft

1. Comece com `project_inspect`. Abra ou crie o projeto com o comando correspondente descoberto por `command_list` e execute-o por `command_run`. Use `media_import` para as mídias autorizadas. Confira sequência ativa, clipes, trilhas, mídia offline e taxa de quadros em `sequence_inspect`. Se não houver sequência ativa, identifique ou crie a sequência coerente com o pedido antes de editar.
2. Use `command_list` filtrado pelo tipo de edição para confirmar parâmetros e unidades. Muitas ações de timeline recebem ticks. Informe o tempo na unidade que o comando espera, mantenha os cortes na grade de quadros da sequência e use a taxa exata da sequência para converter tempos fracionários. Se o pedido vier em timecode, respeite o modo de exibição, inclusive drop-frame. Diferencie aparar, dividir, apagar com lacuna e remover com ripple. Identifique por ID os clipes de áudio e vídeo vinculados. Depois da edição, compare as bordas, a sincronia e o vínculo.
3. Verifique clipes faltantes dentro do trecho exportado. Religue à mídia original quando houver correspondência verificável. Se faltar uma mídia essencial, informe o que bloqueia a exportação fiel e entregue a parte autorizada que puder ser concluída. Use `render_frame` para conferir pontos de corte e escute ou valide o áudio no arquivo exportado quando possível.
4. Para entregar um projeto editável, use `file.saveAs` com um novo caminho .fcproj. Para MP4, descubra `file.exportMedia` e defina sequência, intervalo, formato H.264 e áudio conforme o pedido. Use `wait: true` dentro de `params` quando precisar aguardar a conclusão. Verifique o resultado da exportação, duração, resolução, taxa e presença do áudio. Um frame de prévia confirma somente o aspecto visual daquele instante.

Exemplo: “Encurte o trecho indicado sem descolar o áudio e entregue o projeto editável e um MP4.”
