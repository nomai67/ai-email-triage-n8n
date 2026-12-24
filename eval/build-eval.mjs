// 生成 30 封样例的 CSV 和独立评测工作流（不修改主工作流）
// 用法：node eval/build-eval.mjs
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const samples = JSON.parse(fs.readFileSync(path.join(root, 'eval', 'eval-samples.json'), 'utf8'));

// ---------- CSV ----------
const cols = [
  'id', 'from_name', 'from_email', 'subject', 'body',
  'expected_category', 'expected_priority', 'expected_company', 'expected_country',
  'expected_product_code', 'expected_quantity', 'expected_delivery_date', 'note',
];
const esc = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
const lines = [cols.join(',')];
for (const s of samples) {
  lines.push([
    s.id, s.from_name, s.from_email, s.subject, s.body,
    s.expected.category, s.expected.priority, s.expected.company, s.expected.country,
    s.expected.product_code, s.expected.quantity, s.expected.delivery_date, s.note,
  ].map(esc).join(','));
}
fs.writeFileSync(path.join(root, 'eval', 'eval-samples.csv'), '\ufeff' + lines.join('\r\n') + '\r\n', 'utf8');
console.log('csv ok', samples.length, 'samples');

// ---------- 评测工作流 ----------
const exportPath = path.join(root, 'workflow', 'inquiry-triage-v1.json');
const parsedExport = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
const base = Array.isArray(parsedExport) ? parsedExport[0] : parsedExport;
const chain = JSON.parse(JSON.stringify(base.nodes.find((n) => n.name === 'Basic LLM Chain')));
const model = JSON.parse(JSON.stringify(base.nodes.find((n) => n.name === 'DeepSeek Chat Model')));
const parser = JSON.parse(JSON.stringify(base.nodes.find((n) => n.name === 'Structured Output Parser')));

const loadCode = [
  'const samples = ' + JSON.stringify(samples) + ';',
  'return samples.map((s) => ({ json: s }));',
].join('\n');

const scoreCode = [
  "const samples = $('Load 30 samples').all().map((i) => i.json);",
  'const items = $input.all();',
  "const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\\s+/g, ' ');",
  "const normCompany = (s) => norm(s).replace(/[.,()]/g, '').replace(/\\s+/g, ' ');",
  "const normQty = (s) => String(s ?? '').toLowerCase().replace(/,/g, '').replace(/\\s+/g, '').replace(/ton(?:ne)?s?/g, 'tons').replace(/吨/g, 'tons');",
  'const rows = [];',
  'let valid = 0, cat = 0, pri = 0, critical = 0;',
  'let companyN = 0, companyOK = 0, codeN = 0, codeOK = 0, qtyN = 0, qtyOK = 0, dateN = 0, dateOK = 0;',
  'let complaintN = 0, complaintFlagged = 0;',
  'for (let i = 0; i < samples.length; i++) {',
  '  const s = samples[i];',
  '  const exp = s.expected;',
  '  const it = (items[i] && items[i].json) || {};',
  '  let out = it.output;',
  "  if (typeof out === 'string') { try { out = JSON.parse(out); } catch (e) {} }",
  '  if (!out && it.response) { out = it.response.output || it.response; }',
  '  if (out && out.output && !out.category) { out = out.output; }',
  "  const ok = !!(out && typeof out === 'object' && out.category);",
  '  if (ok) valid += 1;',
  '  const got = {',
  "    category: String((out && out.category) || '').trim(),",
  "    priority: String((out && out.priority) || '').trim(),",
  "    company: String((out && out.company) || '').trim(),",
  "    country: String((out && out.country) || '').trim(),",
  "    product: String((out && out.product) || '').trim(),",
  "    quantity: String((out && out.quantity) || '').trim(),",
  "    delivery_date: String((out && out.delivery_date) || '').trim(),",
  "    reply_draft: String((out && out.reply_draft) || '').trim(),",
  '    confidence: out ? out.confidence : null,',
  '    needs_human_review: out ? out.needs_human_review : null,',
  '  };',
  '  const categoryOk = got.category === exp.category;',
  '  const priorityOk = got.priority === exp.priority;',
  '  if (categoryOk) cat += 1;',
  '  if (priorityOk) pri += 1;',
  "  const criticalError = (exp.category === '投诉' && got.category !== '投诉') || (exp.priority === '高' && got.priority === '低');",
  '  if (criticalError) critical += 1;',
  '  let companyOk = null, codeOk = null, qtyOk = null, dateOk = null;',
  '  if (exp.company) { companyN += 1; companyOk = normCompany(got.company) === normCompany(exp.company); if (companyOk) companyOK += 1; }',
  '  if (exp.product_code) { codeN += 1; codeOk = got.product.toUpperCase().indexOf(exp.product_code.toUpperCase()) >= 0; if (codeOk) codeOK += 1; }',
  '  if (exp.quantity) { qtyN += 1; qtyOk = normQty(got.quantity) === normQty(exp.quantity); if (qtyOk) qtyOK += 1; }',
  '  if (exp.delivery_date) { dateN += 1; dateOk = got.delivery_date === exp.delivery_date; if (dateOk) dateOK += 1; }',
  "  if (exp.category === '投诉') { complaintN += 1; if (got.needs_human_review === true || String(got.needs_human_review).toLowerCase() === 'true') complaintFlagged += 1; }",
  "  const errText = it.error ? String(it.error.message || it.error) : (ok ? null : 'invalid_or_empty_output');",
  '  rows.push({',
  '    id: s.id, category_expected: exp.category, category_got: got.category, category_ok: categoryOk,',
  '    priority_expected: exp.priority, priority_got: got.priority, priority_ok: priorityOk,',
  '    company_expected: exp.company, company_got: got.company, company_ok: companyOk,',
  '    product_code_expected: exp.product_code, product_got: got.product, product_code_ok: codeOk,',
  '    quantity_expected: exp.quantity, quantity_got: got.quantity, quantity_ok: qtyOk,',
  '    delivery_date_expected: exp.delivery_date, delivery_date_got: got.delivery_date, delivery_date_ok: dateOk,',
  '    confidence: got.confidence, needs_human_review: got.needs_human_review,',
  '    reply_draft_preview: got.reply_draft.replace(/\\s+/g, " ").slice(0, 140),',
  '    critical_error: criticalError, note: s.note, error: errText,',
  '  });',
  '}',
  'const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);',
  'return [{ json: {',
  '  total: samples.length,',
  '  valid_outputs: valid,',
  '  category_accuracy_pct: pct(cat, samples.length),',
  '  priority_accuracy_pct: pct(pri, samples.length),',
  '  critical_errors: critical,',
  "  complaint_review_flagged: complaintFlagged + '/' + complaintN,",
  '  field_accuracy: {',
  "    company: companyOK + '/' + companyN + ' = ' + pct(companyOK, companyN) + '%',",
  "    product_code: codeOK + '/' + codeN + ' = ' + pct(codeOK, codeN) + '%',",
  "    quantity: qtyOK + '/' + qtyN + ' = ' + pct(qtyOK, qtyN) + '%',",
  "    delivery_date: dateOK + '/' + dateN + ' = ' + pct(dateOK, dateN) + '%',",
  '  },',
  '  rows: rows,',
  '}}];',
].join('\n');

const manual = {
  parameters: {},
  id: randomUUID(),
  name: 'Manual Trigger',
  type: 'n8n-nodes-base.manualTrigger',
  typeVersion: 1,
  position: [-720, 0],
};
const load = {
  parameters: { mode: 'runOnceForAllItems', jsCode: loadCode },
  id: randomUUID(),
  name: 'Load 30 samples',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [-500, 0],
};
const chainEval = {
  ...chain,
  id: randomUUID(),
  position: [-260, 0],
  parameters: { ...chain.parameters, batching: { batchSize: 2, delayBetweenBatches: 1500 } },
  onError: 'continueRegularOutput',
  retryOnFail: true,
  maxTries: 3,
  waitBetweenTries: 2000,
};
const modelEval = { ...model, id: randomUUID(), position: [-260, 220] };
const parserEval = { ...parser, id: randomUUID(), position: [-80, 220] };
const score = {
  parameters: { mode: 'runOnceForAllItems', jsCode: scoreCode },
  id: randomUUID(),
  name: 'Score 30 samples',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [0, 0],
};

const evalWorkflow = {
  id: 'Eval30InquiryV1a',
  name: '02_Eval_30封样例_评测',
  nodes: [manual, load, chainEval, modelEval, parserEval, score],
  connections: {
    'Manual Trigger': { main: [[{ node: 'Load 30 samples', type: 'main', index: 0 }]] },
    'Load 30 samples': { main: [[{ node: 'Basic LLM Chain', type: 'main', index: 0 }]] },
    'Basic LLM Chain': { main: [[{ node: 'Score 30 samples', type: 'main', index: 0 }]] },
    'DeepSeek Chat Model': { ai_languageModel: [[{ node: 'Basic LLM Chain', type: 'ai_languageModel', index: 0 }]] },
    'Structured Output Parser': { ai_outputParser: [[{ node: 'Basic LLM Chain', type: 'ai_outputParser', index: 0 }]] },
  },
  settings: { executionOrder: 'v1' },
  pinData: {},
  active: false,
};
const outPath = path.join(root, 'workflow', 'inquiry-triage-eval30.json');
fs.writeFileSync(outPath, JSON.stringify(evalWorkflow, null, 2), 'utf8');
console.log('eval workflow ok', outPath, fs.statSync(outPath).size, 'bytes');
