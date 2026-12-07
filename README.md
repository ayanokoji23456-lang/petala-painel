# Painel administrativo Pétala

O painel Node fica em `painel.conextech.net`; a vitrine continua lendo `produtos.json` de `conextech.net`. O painel publica o catálogo e as imagens nos repositórios correspondentes, sem exigir uma API pública ou CORS entre os domínios. O deploy do site na Hostinger precisa estar conectado ao repositório do site para refletir cada publicação.

## Configuração da Hostinger

Configure estas variáveis no app Node.js do painel (`painel.conextech.net`):

- `PANEL_PIN`: PIN novo, com pelo menos 12 caracteres. Não armazene esse valor no Git.
- `GITHUB_TOKEN`: token fine-grained com acesso de leitura e escrita a Contents somente nos dois repositórios.
- `GITHUB_REPO`: `ayanokoji23456-lang/petala-painel`.
- `GITHUB_SITE_REPO`: `ayanokoji23456-lang/ayanokoji23456-lang.github.io`.
- `GITHUB_BRANCH`: `main` (opcional no modo de publicação via API).

O app usa `npm start` (`node configure-remotes.js`). Se a hospedagem disponibilizar um checkout Git com credenciais de escrita para ambos os repositórios, a publicação também pode usar esses remotos. Para desativar publicação automática, defina `AUTO_PUBLISH=0`.
Sem `PANEL_PIN` válido, o servidor continua no ar, mas o login do painel retorna HTTP 503 e permanece bloqueado.

Depois de definir ou trocar `PANEL_PIN`, reinicie o app Node. Não envie PINs ou tokens por chat, nem os coloque em arquivos versionados. Como versões anteriores do repositório incluíram arquivos de PIN, troque qualquer PIN que já tenha sido usado e considere o histórico Git como público.

## Publicação

Ao salvar produtos, listas ou textos da assinatura, o backend publica o catálogo e os arquivos públicos nos destinos configurados. No modo de API do GitHub, os arquivos do site são enviados como blobs e aplicados em uma única árvore e um único commit, evitando disparar uma execução de deploy por arquivo. O botão **Publicar site atualizado** repete a publicação. O painel informa se a publicação falhou; confira os logs do app Hostinger e as permissões dos destinos antes de tentar novamente.
