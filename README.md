# Integração CMS MySQL

Projeto relacionado ao painel `painel.conextech.net`, ao site público `conextech.net` e ao ambiente de teste `teste-mysql.conextech.net`.

## Objetivo

Adicionar ao sistema atual um fluxo seguro para:

- editar textos, imagens e dados pelo painel;
- salvar alterações como rascunho;
- manter o site público inalterado enquanto o conteúdo estiver em rascunho;
- publicar o rascunho quando aprovado;
- fazer o site público ler somente o conteúdo publicado;
- manter a versão atual recuperável.

## Branch de desenvolvimento

As alterações de desenvolvimento ficam na branch:

```text
mysql
```

A branch `main` e o site oficial não devem ser alterados durante os testes.

## Estado salvo em 26 de novembro de 2026

### Concluído

- Backup recente da conta e do banco foi confirmado.
- O banco MySQL existente será reutilizado.
- As tabelas CMS foram criadas no banco:
  - `site_drafts`
  - `site_published`
  - `audit_logs`
- O arquivo `cms-schema.sql` foi adicionado ao projeto.
- O módulo `cms-db.js` foi adicionado para conexão com MySQL.
- O módulo `cms-routes.js` foi adicionado com as rotas de rascunho, publicação e leitura pública.
- O fallback que permitia acesso sem autenticação foi removido.
- As rotas CMS exigem o middleware de sessão existente (`requireSession`).
- O módulo `cms-ui.js` foi criado para os botões de salvar e publicar.
- O subdomínio de teste foi criado:
  - `teste-mysql.conextech.net`
- O site oficial `conextech.net` não foi substituído nem publicado com a branch `mysql`.

### Pendente

- Confirmar que a integração de `cms-routes.js` e `cms-db.js` foi gravada no `server.js` da branch `mysql`.
- Incluir efetivamente `cms-ui.js` no `painel.html`.
- Confirmar que o workflow de integração do painel termina com sucesso.
- Configurar o subdomínio de teste como aplicação Node.js.
- Fazer uma implantação funcional da branch `mysql` no subdomínio de teste.
- Testar o botão `Salvar Rascunho`.
- Testar o botão `Publicar / Enviar para o Cliente`.
- Confirmar a leitura do conteúdo publicado pelo site público.
- Adicionar exportação, upload seguro de imagens e permissões detalhadas.

## Arquivos CMS

```text
cms-schema.sql       # tabelas do CMS
cms-db.js            # pool de conexão MySQL
cms-routes.js        # rotas de rascunho, publicação e leitura pública
cms-ui.js            # botões e chamadas das rotas no painel
server.js            # aplicação principal, ainda requer confirmação da integração final
painel.html           # interface principal do painel
painel.js             # lógica existente do painel
```

## Rotas planejadas

```text
GET  /api/cms/drafts
PUT  /api/cms/drafts/:contentKey
POST /api/cms/publish
GET  /api/cms/public
```

As três primeiras rotas são administrativas e devem usar `requireSession`. A rota pública deve ler apenas `site_published`.

## Variáveis de ambiente necessárias

```text
DB_HOST
DB_PORT
DB_NAME
DB_USER
DB_PASSWORD
CMS_SITE_ID
```

Nunca salvar senhas, tokens ou outras chaves neste repositório.

## Dependências

O `package.json` deve conter uma versão Node.js compatível com a Hostinger, por exemplo:

```json
{
  "engines": {
    "node": "24.x"
  }
}
```

Também deve conter a dependência:

```text
mysql2
```

O aplicativo deve usar:

```text
npm start
```

com entrada em `server.js`.

## Última tentativa de implantação

Foi preparada uma versão mínima para o subdomínio de teste, sem mídias pesadas. A implantação foi bloqueada pela construção do aplicativo e não foi concluída.

Resultado importante:

- `teste-mysql.conextech.net` existe, mas ainda não está com a versão funcional da branch `mysql`.
- `conextech.net` oficial permanece intacto.
- Nenhuma publicação real foi feita a partir dos botões.
- Não repetir a mesma implantação sem revisar os logs e a configuração Node.js.

## Próxima retomada recomendada

1. Ler o `server.js` atual da branch `mysql` e confirmar as duas importações:

```js
const { pool } = require('./cms-db');
const { registerCmsRoutes } = require('./cms-routes');
```

2. Confirmar o registro das rotas depois da criação do `app` e antes do início do servidor:

```js
registerCmsRoutes(app, pool, requireSession);
```

3. Corrigir a inclusão do `cms-ui.js` no `painel.html`, preferencialmente de forma direta e versionada, sem depender de um workflow que altere o arquivo automaticamente.

4. Validar:

```bash
node --check server.js
node --check cms-routes.js
node --check cms-ui.js
```

5. Configurar `teste-mysql.conextech.net` como aplicação Node.js com:

```text
Branch: mysql
Entrada: server.js
Comando: npm start
Node.js: 24.x
```

6. Configurar as variáveis de ambiente sem registrá-las no GitHub.

7. Fazer o deploy somente no subdomínio de teste.

8. Testar a sessão, o salvamento de um rascunho e a publicação de uma versão de teste.

## Segurança

- Não permitir fallback anônimo nas rotas administrativas.
- Validar os dados no backend.
- Usar queries parametrizadas.
- Usar transação na publicação.
- Registrar salvamentos e publicações em `audit_logs`.
- Não expor credenciais no frontend.
- Não exportar senhas, tokens ou segredos.
- Testar sem sessão e confirmar resposta de não autorizado.
- Não publicar na `main` até o fluxo completo funcionar no subdomínio de teste.

## Critérios de conclusão

O trabalho só estará concluído quando:

- o painel carregar o rascunho;
- o botão `Salvar Rascunho` persistir em `site_drafts`;
- o site oficial permanecer igual antes da publicação;
- o botão `Publicar / Enviar para o Cliente` atualizar `site_published` em transação;
- o site público ler o conteúdo publicado;
- a autenticação for verificada no backend;
- os testes forem concluídos no subdomínio de teste;
- houver procedimento de rollback;
- a implantação final for confirmada após o deploy.
