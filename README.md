# Integração CMS MySQL

Branch de desenvolvimento: `mysql`.

## Estado

- O sistema atual foi preservado.
- A base MySQL existente será reutilizada.
- O schema CMS está em `cms-schema.sql`.
- A conexão MySQL está em `cms-db.js`.
- As rotas isoladas estão em `cms-routes.js`.
- O `server.js` atual ainda não foi substituído nem conectado automaticamente a essas rotas.

## Próxima integração

No `server.js`, depois de criar o `app` e antes de iniciar o servidor:

```js
const { pool } = require('./cms-db');
const { registerCmsRoutes } = require('./cms-routes');

registerCmsRoutes(app, pool, requireSession);
```

Use o middleware de sessão já existente no projeto no lugar de `requireSession`. Não use um middleware que permita acesso anônimo às rotas administrativas.

## Variáveis de ambiente

```text
DB_HOST
DB_PORT
DB_NAME
DB_USER
DB_PASSWORD
CMS_SITE_ID
```

Não salvar valores secretos neste repositório.

## Instalação

```bash
npm install mysql2
```

## Rotas adicionadas

- `GET /api/cms/drafts`
- `PUT /api/cms/drafts/:contentKey`
- `POST /api/cms/publish`
- `GET /api/cms/public`

As rotas de rascunho e publicação precisam de autenticação. O site público lê apenas `site_published`.

## Segurança

- A publicação usa transação MySQL.
- Os valores são enviados por queries parametrizadas.
- Chaves e tipos de conteúdo são validados.
- Salvamentos e publicações são registrados em `audit_logs`.
- O frontend nunca deve ser a única camada de autorização.
- Testar na branch `mysql` antes de fazer merge ou deploy.
