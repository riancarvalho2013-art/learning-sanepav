# Learning Academy — V42: retomada isolada da consolidação

Estado: correção de preparação, não aplicada ao GitHub nem homologada.
Base exata: `4da9dec7433bdac45cf930bb291b86c6577844a5` (27/11/2026).

## Aplicação
1. Confira se a branch `homologacao-dna` ainda aponta para a base acima. Se mudou, interrompa para revisar as diferenças.
2. Crie `v42-reengenharia` a partir desse commit, sem conectar a branch ao Railway.
3. Substitua nesta branch os três arquivos deste pacote, incluindo `.github/workflows/learning-v42.yml` (pasta oculta). Não substitua `verify-browser-v13.py` nem os arquivos SCORM: os ajustes atuais estão incluídos na base.
4. Faça commit. O workflow da branch isolada deverá iniciar via push. Em caso de falha, consulte o artefato `Learning-Academy-V42-Evidencias`. Não desative gates nem altere a base sem revisão.
5. Somente se todos os gates passarem, baixe `Learning-Academy-V42-Candidato`, confira os hashes e a lista de alterações do manifesto. Crie outra branch a partir da base atual revisada e aplique os arquivos materializados e o lockfile nela. Preserve os módulos históricos ainda importados. Não conecte essa branch ao Railway.
6. Antes de abrir PR para `homologacao-dna`, configure a CI definitiva para executar os testes diretamente sobre as fontes materializadas, sem reinstaladores; repita build, auditoria, E2E e restauração isolada. Não reutilize o workflow de materialização nessa branch. Não faça merge sem revisão.

## Mudanças e justificativa
O consolidador anterior fixava a base `58c79a461699fb07fd119ceb7c8594a4d6b3afd7`, rejeitando alterações posteriores de `scorm-v3.mjs`, `web-scorm-v3.js`, `web-scorm-v3.css` e `verify-browser-v13.py`. A comparação de commits e seus patches foi consultada. Esta retomada fixa explicitamente o commit mais recente revisado, exige ancestralidade e mantém a lista estrita de arquivos de preparação permitidos. O teste E2E atual já seleciona `progress.okr-progress[value="50"]` no objetivo específico e verifica a persistência via API.

O workflow permanece com acesso de leitura, não publica no Railway, não modifica a branch principal, não usa dados reais e mantém todos os gates anteriores. O candidato materializa o código em duas cópias independentes, compara SHA-256, elimina a etapa de reescrita por instaladores do Dockerfile e substitui a instalação sem lockfile por `npm ci` com lockfile gerado. O lockfile deve ser versionado na entrega final. Não há garantia de equivalência das dependências transitivas da antiga imagem.

## Limitações
O ambiente local tem Node 22, não dispõe de Docker e não resolve github.com. O GitHub recusou criação de branch (403: Resource not accessible by integration). Nenhum commit, build integral ou deploy foi realizado. A correção é de preparação; a V42 só será concluída após materialização, versionamento e gates aprovados. O sucesso da V42 não equivale à homologação empresarial V45.
