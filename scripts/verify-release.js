#!/usr/bin/env node
/**
 * verify-release.js — Community 提出前の機械チェック
 *
 * 役割:
 *   公開に必要なファイル、manifest の規則、開示文、
 *   バンドル済み main.js が揃っているかを確認する。
 *   1 件でも失敗したら終了コード 1 を返す。
 *
 * 前提:
 *   先に node scripts/build-plugin.js を実行し、dist/main.js を作っておく。
 *
 * 使い方:
 *   node scripts/verify-release.js
 *
 * 確認内容:
 *   - ルートの README / LICENSE / manifest / versions / CHANGELOG
 *   - ルートと拡張側の manifest が一致すること
 *   - id / version / description / isDesktopOnly
 *   - versions.json が現在版と minAppVersion を対応付けていること
 *   - README に vault 外アクセス・ネットワーク・テレメトリの開示があること
 *   - dist/main.js に相対 require が残っていないこと
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const errors = [];

/** リポジトリルートからの相対パスで UTF-8 全文を読む */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/** リポジトリルートからの相対パスが存在するかを返す */
function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

// --- 公開に必要なルートファイル ---
for (const rel of ['README.md', 'LICENSE', 'manifest.json', 'versions.json', 'CHANGELOG.md']) {
  if (!exists(rel)) {
    errors.push(`missing ${rel}`);
  }
}

const manifest = JSON.parse(read('manifest.json'));
const extensionManifest = JSON.parse(read('extensions/pdf-preview/manifest.json'));
const versions = JSON.parse(read('versions.json'));

// --- manifest / versions の規則 ---
if (JSON.stringify(manifest) !== JSON.stringify(extensionManifest)) {
  errors.push('root manifest.json and extensions/pdf-preview/manifest.json differ');
}

if (!/^[a-z-]+$/.test(manifest.id) || manifest.id.includes('obsidian') || manifest.id.endsWith('plugin')) {
  errors.push(`invalid plugin id: ${manifest.id}`);
}

if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) {
  errors.push(`version must be x.y.z: ${manifest.version}`);
}

if (typeof manifest.description !== 'string' || manifest.description.length > 250 || !manifest.description.endsWith('.')) {
  errors.push('description must be <= 250 chars and end with a period');
}

if (manifest.isDesktopOnly !== true) {
  errors.push('isDesktopOnly must be true');
}

if (versions[manifest.version] !== manifest.minAppVersion) {
  errors.push('versions.json must map the current version to minAppVersion');
}

// --- README の開示文 ---
const readme = read('README.md');
for (const needle of ['Files outside the vault', 'does not make network requests', 'does not collect telemetry']) {
  if (!readme.includes(needle)) {
    errors.push(`README.md is missing disclosure text: ${needle}`);
  }
}

// --- バンドル結果 ---
if (!exists('dist/main.js')) {
  errors.push('dist/main.js is missing. Run node scripts/build-plugin.js');
} else {
  const bundled = read('dist/main.js');
  if (/require\(\s*['"]\.\//.test(bundled)) {
    errors.push('dist/main.js still contains relative require()');
  }
}

if (errors.length) {
  for (const error of errors) {
    console.error(error);
  }
  process.exit(1);
}

console.log('release checks passed');
