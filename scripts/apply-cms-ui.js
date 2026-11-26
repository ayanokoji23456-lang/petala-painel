const fs = require('fs');
const path = require('path');

const htmlFile = path.join(process.cwd(), 'painel.html');
const html = fs.readFileSync(htmlFile, 'utf8');
const tag = '<script src="cms-ui.js"></script>';

if (html.includes(tag)) process.exit(0);
if (!html.includes('<script src="painel.js"></script>')) {
  throw new Error('Não foi encontrada a inclusão existente de painel.js.');
}

const updated = html.replace(
  '<script src="painel.js"></script>',
  '<script src="painel.js"></script>\n    ' + tag
);
fs.writeFileSync(htmlFile, updated, 'utf8');
