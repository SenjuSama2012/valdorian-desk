---
name: artcraft-revisao-visual
description: Use quando uma página implementada com referência no FigCraft precisa de revisão visual, comparação pixel a pixel, verificação de responsividade ou diagnóstico de divergências no navegador.
---

# Revisão visual de uma implementação FigCraft

1. Confirme rota, estado, frame e região da comparação. Siga `artcraft-figcraft` para obter medidas e um PNG do frame à escala 1. Use a foto anexada para localizar o frame ou documentar a referência disponível. Se houver apenas uma foto com perspectiva, recorte ou escala desconhecida, registre os limites da comparação exata por pixels.
2. Capture a página no navegador com viewport nas dimensões CSS do frame, zoom 100% e DPR 1 para comparação direta em 1×. Alinhe dados, tema, scroll e estados como hover, foco ou modal. Aguarde fontes e imagens. Use a mesma origem e o mesmo recorte e compare os PNGs em suas dimensões nativas.
3. Compare lado a lado, por sobreposição ou por diff quando houver imagens compatíveis. Use medidas do DOM e CSS computado para confirmar desvios de geometria, tipografia, cores, espaçamentos e ativos. Quantifique diferenças reproduzíveis em pixels quando possível. Registre diferenças de renderização de texto ou imagens que afetem o diff.
4. Confira cada viewport de referência fornecida. Para larguras adicionais, verifique overflow, cortes e adaptação usando o comportamento esperado. Reporte divergências por região, com evidência, impacto e sugestão de correção. Aponte estados e larguras sem verificação. Aplique correções somente quando o pedido incluir implementação ou ajustes.

Vincule qualquer aprovação pixel-perfect às dimensões, ao estado e ao método que sustentam a comparação.
