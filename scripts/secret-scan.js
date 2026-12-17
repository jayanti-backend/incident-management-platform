#!/usr/bin/env node
'use strict';
// Lightweight secret leak scanner. Exit 1 with file:line findings, else 0.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'conversations']);
const SKIP_FILES = new Set(['package-lock.json']);
const MAX_BYTES = 1024 * 1024;
const BINARY_EXT = /\.(png|jpe?g|gif|ico|webp|pdf|zip|gz|woff2?|ttf|eot|mp4|mov)$/i;

const RULES = [
  { name: 'AWS access key id', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'AWS secret access key', re: /aws_?secret_?access_?key\s*[:=]\s*["']?[A-Za-z0-9/+=]{40}/i },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'GitHub fine-grained token', re: /\bgithub_pat_[A-Za-z0-9_]{50,}\b/ },
  { name: 'Private key block', re: /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/ },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  {
    name: 'Hardcoded credential',
    re: /\b[\w-]*(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)[\w-]*["']?\s*[:=]\s*["'][^"'\s]{6,}["']/i,
  },
];

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

const findings = [];
for (const file of walk(ROOT, [])) {
  const rel = path.relative(ROOT, file);
  const base = path.basename(file);
  if (/^\.env(\..+)?$/.test(base) && base !== '.env.example') {
    findings.push(`${rel}:1: .env file present (keep secrets out of the repo; use .env.example)`);
    continue;
  }
  if (SKIP_FILES.has(base) || BINARY_EXT.test(base)) continue;
  const stat = fs.statSync(file);
  if (stat.size > MAX_BYTES) continue;
  const text = fs.readFileSync(file, 'utf8');
  if (text.includes('\u0000')) continue;
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (/secret-scan:\s*allow/.test(line)) return;
    for (const rule of RULES) {
      if (rule.re.test(line)) findings.push(`${rel}:${i + 1}: ${rule.name}`);
    }
  });
}

if (findings.length) {
  console.error(`Secret scan FAILED (${findings.length} finding${findings.length > 1 ? 's' : ''}):`);
  for (const f of findings) console.error('  ' + f);
  process.exit(1);
}
console.log('No secrets found');
