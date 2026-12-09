---
name: artcraft-design-to-code
description: Use quando um frame ou layout do FigCraft, possivelmente identificado por foto ou captura, deve virar código frontend com fidelidade pixel-perfect e validação no navegador.
---

# Implementar um design FigCraft pixel-perfect

O objetivo é atingir **fidelidade pixel-perfect** nas dimensões e nos estados fornecidos pelo design. Trate a captura como referência visual e o frame confirmado no FigCraft como fonte de medidas e propriedades. Se o usuário indicar uma divergência intencional entre os dois, siga a orientação dada.

1. Confirme o projeto de código, a rota ou componente e o frame de destino. Siga `artcraft-figcraft` para verificar o documento, localizar o frame e obter um render de referência. Confira os outros tamanhos e estados disponíveis no design. Se uma referência estiver inacessível, use a evidência disponível e registre a limitação.
2. Examine a rota, os componentes, os tokens e os padrões do repositório. Reaproveite o que reproduzir o design e ajuste com escopo local o que divergir. Mantenha semântica, acessibilidade e os comportamentos relevantes da aplicação. Use layout responsivo e ativos originais quando disponíveis. Reserve posicionamento absoluto para o que exige sobreposição ou coordenadas fixas.
3. Implemente a geometria e a aparência com as medidas do FigCraft, incluindo tipografia, alturas de linha e quebras, alinhamento, padding, gaps, cores, bordas, raios, sombras e ícones. Em larguras sem frame correspondente, use o comportamento do produto e as regras de layout observadas. Valide em larguras estreitas e intermediárias e descreva o comportamento observado.
4. Rode a página e aplique `artcraft-revisao-visual`. Capture na largura, altura e no estado de cada frame fornecido, com fontes e imagens carregadas. Compare com o render de referência, meça diferenças relevantes via DOM quando possível, corrija e capture novamente. Rode as verificações pertinentes do repositório.

Na entrega, informe rota, tamanhos e estados realmente verificados e qualquer diferença residual. Só afirme correspondência pixel a pixel quando a comparação sustentar essa afirmação. Um pedido típico é “Implemente na rota `/cadastro` a tela da captura, usando o projeto aberto no FigCraft.”
