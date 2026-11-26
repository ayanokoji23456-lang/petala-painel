const crypto = require('crypto');

const SITE_ID = process.env.CMS_SITE_ID || process.env.SITE_ID || 'conextech';

function validateKey(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(value);
}

function validateType(value) {
  return ['text', 'image', 'json'].includes(value);
}

function validateContent(type, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (type === 'text') return typeof value.value === 'string' && value.value.length <= 10000;
  if (type === 'image') return typeof value.url === 'string' && value.url.length <= 2000;
  return true;
}

function registerCmsRoutes(app, pool, requireSession) {
  if (typeof requireSession !== 'function') {
    throw new Error('Middleware de autenticação obrigatório para as rotas CMS.');
  }

  const auth = requireSession;

  app.get('/api/cms/drafts', auth, async (request, response) => {
    try {
      const [rows] = await pool.execute(
        'SELECT content_key, content_type, content_value, updated_at FROM site_drafts WHERE site_id = ? ORDER BY content_key',
        [SITE_ID]
      );
      response.json(rows);
    } catch (error) {
      console.error('CMS draft read failed:', error);
      response.status(500).json({ error: 'Não foi possível carregar os rascunhos.' });
    }
  });

  app.put('/api/cms/drafts/:contentKey', auth, async (request, response) => {
    const { contentKey } = request.params;
    const { type, value } = request.body || {};

    if (!validateKey(contentKey) || !validateType(type) || !validateContent(type, value)) {
      return response.status(400).json({ error: 'Conteúdo inválido.' });
    }

    const actorId = request.user?.id || null;
    try {
      await pool.execute(
        `INSERT INTO site_drafts (site_id, content_key, content_type, content_value, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           content_type = VALUES(content_type),
           content_value = VALUES(content_value),
           updated_by = VALUES(updated_by),
           updated_at = CURRENT_TIMESTAMP`,
        [SITE_ID, contentKey, type, JSON.stringify(value), actorId]
      );

      await pool.execute(
        'INSERT INTO audit_logs (user_id, action, site_id, description) VALUES (?, ?, ?, ?)',
        [actorId, 'SAVE_DRAFT', SITE_ID, `Rascunho alterado: ${contentKey}`]
      );

      response.json({ ok: true, message: 'Rascunho salvo.' });
    } catch (error) {
      console.error('CMS draft save failed:', error);
      response.status(500).json({ error: 'Não foi possível salvar o rascunho.' });
    }
  });

  app.post('/api/cms/publish', auth, async (request, response) => {
    const connection = await pool.getConnection();
    const actorId = request.user?.id || null;
    try {
      await connection.beginTransaction();
      const [drafts] = await connection.execute(
        'SELECT content_key, content_type, content_value FROM site_drafts WHERE site_id = ? ORDER BY content_key',
        [SITE_ID]
      );
      if (!drafts.length) {
        await connection.rollback();
        return response.status(400).json({ error: 'Não existem rascunhos para publicar.' });
      }

      const [versions] = await connection.execute(
        'SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM site_published WHERE site_id = ?',
        [SITE_ID]
      );
      const version = versions[0].next_version;

      for (const draft of drafts) {
        await connection.execute(
          `INSERT INTO site_published
             (site_id, content_key, content_type, content_value, published_by, version)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             content_type = VALUES(content_type),
             content_value = VALUES(content_value),
             published_by = VALUES(published_by),
             version = VALUES(version),
             published_at = CURRENT_TIMESTAMP`,
          [SITE_ID, draft.content_key, draft.content_type, draft.content_value, actorId, version]
        );
      }

      await connection.execute(
        'INSERT INTO audit_logs (user_id, action, site_id, description) VALUES (?, ?, ?, ?)',
        [actorId, 'PUBLISH', SITE_ID, `Publicação da versão ${version}`]
      );
      await connection.commit();
      response.json({ ok: true, version });
    } catch (error) {
      await connection.rollback();
      console.error('CMS publish failed:', error);
      response.status(500).json({ error: 'Não foi possível publicar o rascunho.' });
    } finally {
      connection.release();
    }
  });

  app.get('/api/cms/public', async (request, response) => {
    try {
      const [rows] = await pool.execute(
        'SELECT content_key, content_type, content_value, version, published_at FROM site_published WHERE site_id = ? ORDER BY content_key',
        [SITE_ID]
      );
      response.setHeader('Cache-Control', 'no-store');
      response.json(rows);
    } catch (error) {
      console.error('CMS public read failed:', error);
      response.status(500).json({ error: 'Não foi possível carregar o conteúdo publicado.' });
    }
  });

  return { siteId: SITE_ID, requestId: () => crypto.randomUUID() };
}

module.exports = { registerCmsRoutes };
