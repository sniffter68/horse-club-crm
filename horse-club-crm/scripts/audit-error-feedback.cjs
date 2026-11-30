// Reproducible inventory, not a proof of runtime notification coverage.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../frontend/node_modules/typescript');
const root = path.resolve(__dirname, '..');
function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? files(path.join(directory, entry.name)) : /\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name)
      ? [path.join(directory, entry.name)] : []);
}
const frontend = [], backend = [];
let triggers = 0;
const scanned = files(path.join(root, 'frontend/src'));
for (const file of scanned) {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const relative = path.relative(root, file).replaceAll('\\', '/');
  const visit = node => {
    if (ts.isJsxAttribute(node) && ['onClick', 'onFinish', 'onConfirm', 'onOk'].includes(node.name.getText(source))) triggers++;
    if (ts.isCallExpression(node)) {
      const call = node.expression.getText(source);
      if (/^(httpClient\.(post|patch|put|delete|request)|axios\.(post|patch|put|delete)|fetch|tmaRequest|quickRequest|useForm|useUpdate|useCreate|useDelete|useLogin|useMutation|useCustomMutation)$/.test(call)) {
        let current = node.parent, owner;
        while (current && !owner) {
          if (ts.isFunctionDeclaration(current) && current.name) owner = current.name.text;
          else if (ts.isVariableDeclaration(current)) owner = current.name.getText(source);
          current = current.parent;
        }
        frontend.push({ file: relative, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          call, owner: owner ?? 'module/inline', target: node.arguments[0]?.getText(source).slice(0, 220),
          feedbackEvidence: ['message.success', 'successNotification', 'successMessage', 'setStatus', 'location.reload', 'StableEntryModal', 'CatalogDrawerForm'].filter(value => text.includes(value)),
          pendingEvidence: ['useRef', 'loading=', 'disabled=', 'saveButtonProps'].filter(value => text.includes(value)) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
for (const file of files(path.join(root, 'backend/src'))) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const visit = node => {
    if (ts.isNewExpression(node) && /Exception$/.test(node.expression.getText(source))) {
      backend.push({ file: path.relative(root, file).replaceAll('\\', '/'), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        exception: node.expression.getText(source), message: node.arguments?.[0]?.getText(source) ?? '(framework default)' });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
const result = { date: '2026-12-01', scope: 'frontend/src + backend/src',
  limitations: 'Evidence is file-level static inventory. Shared owners and runtime behavior are reviewed in docs/error-feedback-audit.md; previews, authentication and external weather are not necessarily mutations.',
  summary: { frontendFiles: scanned.length, actionTriggers: triggers, apiAndMutationSites: frontend.length, backendExceptionSites: backend.length }, frontend, backend };
fs.writeFileSync(path.join(root, 'docs/test-reports/error-feedback-inventory.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result.summary));
