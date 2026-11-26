(() => {
  const statusId = 'cms-status-message';
  const draftKey = 'catalog';

  function showCmsStatus(message, error = false) {
    let element = document.getElementById(statusId);
    if (!element) {
      element = document.createElement('div');
      element.id = statusId;
      element.setAttribute('role', 'status');
      element.style.cssText = 'margin-top:12px;padding:10px;border-radius:8px;font-size:14px;';
      const target = document.querySelector('.intro-row') || document.body;
      target.appendChild(element);
    }
    element.textContent = message;
    element.style.background = error ? '#fee2e2' : '#dcfce7';
    element.style.color = error ? '#991b1b' : '#166534';
  }

  async function readJson(response) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a operação.');
    return data;
  }

  function currentCatalog() {
    if (typeof window.saveCatalog === 'function') window.saveCatalog();
    const raw = localStorage.getItem('petala_catalogo');
    if (!raw) throw new Error('Não foi possível obter o catálogo atual.');
    return JSON.parse(raw);
  }

  async function saveDraft() {
    const value = currentCatalog();
    const response = await fetch('/api/cms/drafts/' + encodeURIComponent(draftKey), {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'json', value })
    });
    return readJson(response);
  }

  async function publishDraft() {
    const response = await fetch('/api/cms/publish', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }
    });
    return readJson(response);
  }

  function makeButton(label, className, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button ' + className;
    button.textContent = label;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const result = await handler();
        showCmsStatus(result.message || (result.version ? `Publicado na versão ${result.version}.` : 'Operação concluída.'));
      } catch (error) {
        showCmsStatus(error.message, true);
      } finally {
        button.disabled = false;
      }
    });
    return button;
  }

  function installCmsButtons() {
    if (document.getElementById('cms-save-draft-button')) return;
    const target = document.querySelector('.intro-row');
    if (!target) return;

    const actions = document.createElement('div');
    actions.id = 'cms-actions';
    actions.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px;';

    const save = makeButton('Salvar Rascunho', 'button-quiet', saveDraft);
    save.id = 'cms-save-draft-button';
    const publish = makeButton('Publicar / Enviar para o Cliente', 'button-primary', async () => {
      if (!window.confirm('Publicar o rascunho atual para o site público?')) return { message: 'Publicação cancelada.' };
      return publishDraft();
    });
    publish.id = 'cms-publish-button';

    actions.append(save, publish);
    target.appendChild(actions);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installCmsButtons);
  else installCmsButtons();
})();
