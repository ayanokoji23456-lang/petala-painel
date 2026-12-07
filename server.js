const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const sharp = require('sharp');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execGit = promisify(execFile);

const ROOT = __dirname;
const CATALOG_FILE = path.join(ROOT, 'produtos.json');
const UPLOAD_DIR = path.join(ROOT, 'floricultura files');
const PUBLIC_SITE_EXCLUDED = new Set([
    '.git',
    '.petala-data',
    'node_modules',
    'vendor',
    'db.sqlite',
    'painel-servidor.log',
    'painel.pin',
    'package.json',
    'package-lock.json',
    'server.js',
    'painel.html',
    'painel.css',
    'painel.js',
    'api.php',
    'exportar-site.php',
    '.htaccess',
    'abrir-painel.sh',
    'abrir-painel.bat',
    'limpar-duplicadas.js',
    'relatorio-imagens.md',
    'settings.json'
]);
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const panelPin = process.env.PANEL_PIN || '';
const sessions = new Map();
let publicationQueue = Promise.resolve();
let publicationStatus = {
    state: 'idle',
    message: 'Nenhuma publicação solicitada.',
    updatedAt: null
};
const app = express();
const upload = multer({
    dest: UPLOAD_DIR,
    limits: { files: 12, fileSize: 8 * 1024 * 1024 },
    fileFilter: (request, file, callback) => callback(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype))
});

app.use(express.json({ limit: '2mb' }));
app.use((request, response, next) => {
    if (['/server.js', '/painel.pin', '/package.json', '/package-lock.json'].includes(request.path)) return response.sendStatus(404);
    next();
});
app.get('/', (request, response) => response.redirect('/painel.html'));
app.use(express.static(ROOT));

function readCookies(request) {
    const cookieHeader = request.headers.cookie || '';
    return Object.fromEntries(cookieHeader.split(';').filter(Boolean).map((part) => {
        const separator = part.indexOf('=');
        const name = part.slice(0, separator).trim();
        const value = decodeURIComponent(part.slice(separator + 1).trim());
        return [name, value];
    }));
}

function requireSession(request, response, next) {
    const token = readCookies(request).petala_session;
    if (!token || !sessions.has(token)) return response.status(401).json({ error: 'Não autenticado.' });
    next();
}

async function readCatalog() { return JSON.parse(await fs.readFile(CATALOG_FILE, 'utf8')); }

function runGit(args) {
    return execGit('git', args, { cwd: ROOT });
}

function runGitAt(directory, args) {
    return execGit('git', args, { cwd: directory });
}

function commandOutput(result) {
    const output = result?.stdout;
    if (Buffer.isBuffer(output)) return output.toString('utf8');
    return typeof output === 'string' ? output : '';
}

function errorOutput(error) {
    const output = error?.stderr || error?.stdout || error?.message;
    if (Buffer.isBuffer(output)) return output.toString('utf8');
    return String(output || 'erro desconhecido');
}

function isPublicSitePath(relativePath) {
    const segments = relativePath.split(path.sep).filter(Boolean);
    return segments.every((segment) =>
        !PUBLIC_SITE_EXCLUDED.has(segment) && !segment.startsWith('.petala-site-export-')
    );
}

function getGitHubTargetConfig() {
    return {
        token: process.env.GITHUB_TOKEN || '',
        originRepo: process.env.GITHUB_REPO || 'ayanokoji23456-lang/petala-painel',
        siteRepo: process.env.GITHUB_SITE_REPO || 'ayanokoji23456-lang/ayanokoji23456-lang.github.io',
        branch: process.env.GITHUB_BRANCH || 'main'
    };
}

async function hasGitRepository() {
    try {
        await fs.access(path.join(ROOT, '.git'));
        return true;
    } catch {
        return false;
    }
}

async function githubRequest(endpoint, init = {}) {
    const { token } = getGitHubTargetConfig();
    if (!token) throw new Error('Token do GitHub não configurado.');

    const response = await fetch(`https://api.github.com${endpoint}`, {
        ...init,
        headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'petala-painel',
            Authorization: `Bearer ${token}`,
            ...(init.headers || {})
        }
    });

    const text = await response.text();
    if (!response.ok) {
        let message = 'Erro na API do GitHub.';
        try {
            const payload = JSON.parse(text);
            if (payload?.message) message = payload.message;
        } catch {
            if (text) message = text;
        }
        throw new Error(message || `GitHub API falhou (${response.status})`);
    }

    return text ? JSON.parse(text) : null;
}

async function githubGetFileSha(repoName, relativePath, branch) {
    try {
        const file = await githubRequest(`/repos/${repoName}/contents/${relativePath}?ref=${encodeURIComponent(branch)}`);
        return file?.sha || null;
    } catch (error) {
        const message = String(error.message || '');
        if (message.includes('Not Found') || message.includes('404')) return null;
        throw error;
    }
}

async function upsertGithubFile(repoName, relativePath, sourceFilePath, branch, message) {
    const content = await fs.readFile(sourceFilePath);
    const base64 = Buffer.from(content).toString('base64');
    const sha = await githubGetFileSha(repoName, relativePath, branch);

    const payload = {
        message,
        content: base64,
        branch
    };
    if (sha) payload.sha = sha;

    await githubRequest(`/repos/${repoName}/contents/${relativePath}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
        headers: { 'Content-Type': 'application/json' }
    });
}

async function publishGithubFilesInCommit(repoName, files, branch, message) {
    const ref = `heads/${branch.split('/').map(encodeURIComponent).join('/')}`;
    const reference = await githubRequest(`/repos/${repoName}/git/ref/${ref}`);
    const parentSha = reference?.object?.sha;
    if (!parentSha) throw new Error(`Não foi possível localizar a branch ${branch} em ${repoName}.`);

    const parentCommit = await githubRequest(`/repos/${repoName}/git/commits/${parentSha}`);
    const treeEntries = [];
    for (const { fullPath, relativePath } of files) {
        const content = await fs.readFile(fullPath);
        const blob = await githubRequest(`/repos/${repoName}/git/blobs`, {
            method: 'POST',
            body: JSON.stringify({ content: content.toString('base64'), encoding: 'base64' }),
            headers: { 'Content-Type': 'application/json' }
        });
        treeEntries.push({
            path: relativePath,
            mode: '100644',
            type: 'blob',
            sha: blob.sha
        });
    }

    const tree = await githubRequest(`/repos/${repoName}/git/trees`, {
        method: 'POST',
        body: JSON.stringify({ base_tree: parentCommit.tree.sha, tree: treeEntries }),
        headers: { 'Content-Type': 'application/json' }
    });
    if (tree.sha === parentCommit.tree.sha) return false;

    const commit = await githubRequest(`/repos/${repoName}/git/commits`, {
        method: 'POST',
        body: JSON.stringify({ message, tree: tree.sha, parents: [parentSha] }),
        headers: { 'Content-Type': 'application/json' }
    });
    await githubRequest(`/repos/${repoName}/git/refs/${ref}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: commit.sha, force: false }),
        headers: { 'Content-Type': 'application/json' }
    });
    return true;
}

async function collectPublicFiles(directory, rootDirectory = directory) {
    const files = [];
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.name === '.git' || entry.name === '.petala-data') continue;
        const fullPath = path.join(directory, entry.name);
        const relativePath = path.relative(rootDirectory, fullPath).split(path.sep).join('/');
        if (entry.isDirectory()) {
            if (!isPublicSitePath(relativePath)) continue;
            files.push(...await collectPublicFiles(fullPath, rootDirectory));
            continue;
        }
        if (!isPublicSitePath(relativePath)) continue;
        if (PUBLIC_SITE_EXCLUDED.has(entry.name)) continue;
        files.push({ fullPath, relativePath });
    }
    return files;
}

async function publishCatalogWithGitHubApi() {
    const { originRepo, branch } = getGitHubTargetConfig();
    await upsertGithubFile(originRepo, 'produtos.json', CATALOG_FILE, branch, 'Atualiza catálogo pelo painel');
    return { ok: true, message: 'Catálogo salvo e publicado no GitHub.' };
}

async function publishStaticSiteWithGitHubApi() {
    const { siteRepo, branch } = getGitHubTargetConfig();
    const publicFiles = await collectPublicFiles(ROOT);
    const changed = await publishGithubFilesInCommit(siteRepo, publicFiles, branch, 'Atualiza site pelo painel');
    return {
        ok: true,
        message: changed ? 'Site estático publicado em um único commit.' : 'O site já estava atualizado.'
    };
}

async function syncPublicSite(destination) {
    for (const entry of await fs.readdir(destination, { withFileTypes: true })) {
        if (['.git', 'CNAME', '.nojekyll'].includes(entry.name)) continue;
        await fs.rm(path.join(destination, entry.name), { recursive: true, force: true });
    }

    for (const entry of await fs.readdir(ROOT, { withFileTypes: true })) {
        if (!isPublicSitePath(entry.name)) continue;
        await fs.cp(path.join(ROOT, entry.name), path.join(destination, entry.name), {
            recursive: true,
            filter: (sourcePath) => isPublicSitePath(path.relative(ROOT, sourcePath))
        });
    }
}

async function publishStaticSite(remoteUrl) {
    const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'petala-pages-'));
    const siteDirectory = path.join(temporaryDirectory, 'site');

    try {
        await runGit(['clone', '--branch', 'main', '--single-branch', remoteUrl, siteDirectory]);
        await syncPublicSite(siteDirectory);

        const changes = await runGitAt(siteDirectory, ['status', '--porcelain']);
        if (!commandOutput(changes).trim()) {
            return { ok: true, message: 'O site já estava atualizado.' };
        }

        await runGitAt(siteDirectory, ['config', 'user.name', 'Pétala Painel']);
        await runGitAt(siteDirectory, ['config', 'user.email', 'painel@petala.local']);
        await runGitAt(siteDirectory, ['add', '--all']);
        await runGitAt(siteDirectory, ['commit', '-m', 'Atualiza site pelo painel']);
        await runGitAt(siteDirectory, ['push', 'origin', 'main']);
        return { ok: true, message: 'Site estático publicado no repositório do site.' };
    } catch (error) {
        return { ok: false, message: `Não foi possível publicar o site estático: ${errorOutput(error)}` };
    } finally {
        await fs.rm(temporaryDirectory, { recursive: true, force: true });
    }
}

async function publishChanges() {
    if (process.env.AUTO_PUBLISH === '0') return { ok: false, skipped: true, message: 'Publicação automática desativada.' };

    const gitRepositoryAvailable = await hasGitRepository();
    const githubConfigured = Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_REPO && process.env.GITHUB_SITE_REPO);

    if (!gitRepositoryAvailable && !githubConfigured) {
        return {
            ok: false,
            message: 'Publicação não iniciada. Configure o(s) remoto(s): origin, githubio.'
        };
    }

    try {
        if (!gitRepositoryAvailable && githubConfigured) {
            const catalogPublication = await publishCatalogWithGitHubApi();
            if (!catalogPublication.ok) return catalogPublication;
            const sitePublication = await publishStaticSiteWithGitHubApi();
            if (!sitePublication.ok) return sitePublication;
            return { ok: true, message: sitePublication.message };
        }

        const configuredRemotes = new Set(commandOutput(await runGit(['remote'])).split(/\r?\n/).filter(Boolean));
        const requiredRemotes = ['origin', 'githubio'];
        const missingRemotes = requiredRemotes.filter((remote) => !configuredRemotes.has(remote));
        if (missingRemotes.length) {
            if (!githubConfigured) {
                return {
                    ok: false,
                    message: `Publicação não iniciada. Configure o(s) remoto(s): ${missingRemotes.join(', ')}.`
                };
            }
            const catalogPublication = await publishCatalogWithGitHubApi();
            if (!catalogPublication.ok) return catalogPublication;
            const sitePublication = await publishStaticSiteWithGitHubApi();
            if (!sitePublication.ok) return sitePublication;
            return { ok: true, message: sitePublication.message };
        }

        await runGit(['add', '--', 'produtos.json', 'floricultura files']);
        const staged = await runGit(['diff', '--cached', '--name-only', '--', 'produtos.json', 'floricultura files']);
        const stagedFiles = commandOutput(staged).trim();

        if (stagedFiles) {
            await runGit([
                '-c', 'user.name=Pétala Painel',
                '-c', 'user.email=painel@petala.local',
                'commit', '--only', '-m', 'Atualiza catálogo pelo painel',
                '--', 'produtos.json', 'floricultura files'
            ]);
            await runGit(['push', 'origin', 'main']);
        }

        const siteRemote = commandOutput(await runGit(['remote', 'get-url', 'githubio'])).trim();
        const sitePublication = await publishStaticSite(siteRemote);
        if (!sitePublication.ok) return sitePublication;
        return { ok: true, message: sitePublication.message };
    } catch (error) {
        return { ok: false, message: `Catálogo salvo, mas não pôde ser publicado: ${errorOutput(error)}` };
    }
}

function queuePublication() {
    publicationStatus = {
        state: 'queued',
        message: 'Publicação aguardando na fila.',
        updatedAt: new Date().toISOString()
    };
    const publication = publicationQueue.then(async () => {
        publicationStatus = {
            state: 'running',
            message: 'Publicando alterações nos repositórios.',
            updatedAt: new Date().toISOString()
        };
        const result = await publishChanges();
        publicationStatus = {
            state: result.skipped ? 'disabled' : result.ok ? 'published' : 'failed',
            message: result.message,
            updatedAt: new Date().toISOString()
        };
        return result;
    }, async (error) => {
        publicationStatus = {
            state: 'failed',
            message: `Falha ao iniciar a publicação: ${errorOutput(error)}`,
            updatedAt: new Date().toISOString()
        };
        return { ok: false, message: publicationStatus.message };
    });
    publicationQueue = publication.then(() => undefined, () => undefined);
    return {
        ok: true,
        queued: true,
        message: 'Catálogo salvo. Publicação iniciada em segundo plano.'
    };
}

function setPublicationStatus(response, publication) {
    const status = publication.queued ? 'queued' : publication.skipped ? 'disabled' : publication.ok ? 'published' : 'failed';
    response.setHeader('X-Catalog-Publication', status);
    if (status === 'failed') console.error(publication.message);
}

async function writeCatalog(catalog) {
    await fs.writeFile(CATALOG_FILE, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
    return queuePublication();
}
function getCategory(catalog, category) { return category.split('.').reduce((value, key) => value && value[key], catalog); }
function safeFileName(originalName) {
    const extension = path.extname(originalName).toLowerCase();
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    return `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${allowed.includes(extension) ? extension : '.bin'}`;
}
function storedImagePath(image) {
    if (typeof image !== 'string') return null;
    const normalized = image.replace(/\\/g, '/');
    const filename = normalized.startsWith('floricultura files/') ? normalized.slice('floricultura files/'.length) : normalized.includes('/') ? null : normalized;
    if (!filename || filename.includes('/') || filename === '.' || filename === '..') return null;
    return path.join(UPLOAD_DIR, filename);
}
async function removeStoredImages(images) {
    await Promise.all(images.map((image) => {
        const filePath = storedImagePath(image);
        return filePath ? fs.rm(filePath, { force: true }) : Promise.resolve();
    }));
}

app.post('/api/login', async (request, response) => {
    if (panelPin.length < 12) {
        return response.status(503).json({ error: 'O painel está desativado. Configure PANEL_PIN com pelo menos 12 caracteres no servidor.' });
    }
    if (request.body.pin !== panelPin) return response.status(401).json({ error: 'PIN incorreto.' });
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now());
    response.setHeader('Set-Cookie', `petala_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`);
    response.json({ ok: true });
});
app.get('/api/status', (request, response) => {
    response.set('Cache-Control', 'no-store');
    response.json({ backend: 'node' });
});
app.get('/api/publication-status', requireSession, (request, response) => {
    response.set('Cache-Control', 'no-store');
    response.json(publicationStatus);
});

app.post('/api/logout', requireSession, (request, response) => {
    sessions.delete(readCookies(request).petala_session);
    response.setHeader('Set-Cookie', 'petala_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    response.json({ ok: true });
});

app.get('/api/catalog', requireSession, async (request, response) => response.json(await readCatalog()));
app.put('/api/catalog', requireSession, async (request, response) => {
    const publication = await writeCatalog(request.body);
    setPublicationStatus(response, publication);
    response.json(request.body);
});
app.post('/api/category', requireSession, async (request, response) => {
    const category = String(request.body.category || '').trim();
    if (!category || /[.\\/]/.test(category) || ['__proto__', 'constructor', 'prototype'].includes(category)) return response.status(400).json({ error: 'Nome de lista inválido.' });
    const catalog = await readCatalog();
    if (Object.prototype.hasOwnProperty.call(catalog, category)) return response.status(409).json({ error: 'Essa lista já existe.' });
    catalog[category] = [];
    const publication = await writeCatalog(catalog);
    setPublicationStatus(response, publication);
    response.json(catalog);
});

app.post('/api/product', requireSession, upload.array('images'), async (request, response) => {
    const catalog = await readCatalog();
    const action = request.body.action;
    const category = request.body.category;
    const oldCategory = request.body.oldCategory;
    const oldIndex = Number(request.body.oldIndex);
    const target = getCategory(catalog, category);
    if (!Array.isArray(target)) return response.status(400).json({ error: 'Categoria inválida.' });

    if (action === 'delete' || action === 'update') {
        const source = getCategory(catalog, oldCategory);
        if (!Array.isArray(source) || !Number.isInteger(oldIndex) || !source[oldIndex]) return response.status(400).json({ error: 'Produto inválido.' });
        const oldProduct = source[oldIndex];
        source.splice(oldIndex, 1);
        if (action === 'delete') await removeStoredImages(oldProduct.imagens || []);
        request.oldProduct = oldProduct;
    }
    if (action !== 'delete') {
        const product = JSON.parse(request.body.product);
        const existingImages = JSON.parse(request.body.existingImages || '[]');
        const oldProduct = request.oldProduct;
        if (oldProduct) await removeStoredImages((oldProduct.imagens || []).filter((image) => !existingImages.includes(image)));
        const newImages = [];
        for (const file of request.files || []) {
            const filename = safeFileName(file.originalname);
            await fs.rename(file.path, path.join(UPLOAD_DIR, filename));
            newImages.push(`floricultura files/${filename}`);
        }
        product.imagens = existingImages.concat(newImages);
        target.push(product);
    }
    const publication = await writeCatalog(catalog);
    setPublicationStatus(response, publication);
    response.json(catalog);
});

app.post('/api/publish', requireSession, (request, response) => response.json(queuePublication()));
app.post('/api/convert-images', requireSession, async (request, response) => {
    try {
        const catalog = await readCatalog();
        let converted = 0;
        const files = await fs.readdir(UPLOAD_DIR);
        for (const filename of files) {
            if (!/^.*\.(jpg|jpeg|png|gif)$/i.test(filename)) continue;
            const source = path.join(UPLOAD_DIR, filename);
            const target = path.join(UPLOAD_DIR, filename.replace(/\.(jpg|jpeg|png|gif)$/i, '.webp'));
            await sharp(source).rotate().webp({ quality: 82 }).toFile(target);
            await fs.rm(source, { force: true });
            converted++;
        }
        const replaceReferences = (value) => {
            if (Array.isArray(value)) return value.map(replaceReferences);
            if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, replaceReferences(child)]));
            return typeof value === 'string' ? value.replace(/\.(jpg|jpeg|png|gif)$/i, '.webp') : value;
        };
        const publication = await writeCatalog(replaceReferences(catalog));
        setPublicationStatus(response, publication);
        response.json({ ok: true, converted, message: `${converted} imagem(ns) convertida(s) para WebP.` });
    } catch (error) {
        response.status(500).json({ ok: false, error: error.message });
    }
});
app.post('/api/change-pin', requireSession, (request, response) => {
    response.status(400).json({ error: 'Altere PANEL_PIN nas variáveis do app Hostinger e reinicie o servidor.' });
});

app.use((error, request, response, next) => {
    if (error instanceof multer.MulterError || error) return response.status(400).json({ error: 'Não foi possível receber a imagem. Use JPG, PNG, WebP ou GIF de até 8 MB.' });
    next();
});

fs.mkdir(UPLOAD_DIR, { recursive: true }).then(async () => {
    app.listen(PORT, HOST, () => {
        const addresses = Object.values(os.networkInterfaces()).flat().filter((address) => address && address.family === 'IPv4' && !address.internal).map((address) => `http://${address.address}:${PORT}`);
        console.log(`Pétala disponível em http://localhost:${PORT}`);
        addresses.forEach((address) => console.log(`Acesso pelo celular: ${address}/painel.html`));
    });
});
