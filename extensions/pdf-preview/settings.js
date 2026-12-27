'use strict';

/**
 * settings.js — プラグイン設定
 *
 * クラス:
 *   PdfPreviewSettingTab … Obsidian 設定画面のタブ（PluginSettingTab サブクラス）
 *
 * 関数:
 *   readObsidianPdfSettings / getEffectiveSettings … vault / 同期設定の読み取り
 *
 * 同期 ON のときは個別項目を無効化し、プレビューには app.json の値を使う。
 * 設定の保存先はプラグインの data.json。
 */

const { PluginSettingTab, Setting } = require('obsidian');
const { PAGE_SIZE_OPTIONS, MARGIN_LABELS } = require('./constants.js');

/** vault の `.obsidian/app.json` から `pdfExportSettings` を読む */
async function readObsidianPdfSettings(app) {
  try {
    const raw = await app.vault.adapter.read('.obsidian/app.json');
    const config = JSON.parse(raw);
    return config.pdfExportSettings || {};
  } catch (_error) {
    return {};
  }
}

/**
 * プレビューに使う実効設定。
 * `syncFromObsidian` が true のとき、app.json の pdfExportSettings で上書きする。
 */
async function getEffectiveSettings(app, settings) {
  if (!settings.syncFromObsidian) {
    return { ...settings };
  }

  const obsidianSettings = await readObsidianPdfSettings(app);
  return {
    ...settings,
    pageSize: obsidianSettings.pageSize || settings.pageSize,
    landscape: obsidianSettings.landscape ?? settings.landscape,
    margin: obsidianSettings.margin ?? settings.margin,
    includeName: obsidianSettings.includeName ?? settings.includeName,
    downscalePercent:
      obsidianSettings.downscalePercent ?? settings.downscalePercent,
  };
}

/**
 * PdfPreviewSettingTab — 設定画面（Obsidian `PluginSettingTab` のサブクラス）
 *
 * 責務:
 *   - 「Obsidian 設定を同期」トグルと、用紙/余白/縮小率などの個別項目
 *   - 同期 ON のとき個別項目を無効化し、本体の pdfExportSettings を優先
 *
 * 表示値の保存は `plugin.saveSettings()`、プレビュー時の実効値は
 * `getEffectiveSettings()` が組み立てる（本クラスは UI のみ）。
 */
class PdfPreviewSettingTab extends PluginSettingTab {
  /**
   * @param {import('obsidian').App} app
   * @param {object} plugin PdfPreviewPlugin インスタンス
   */
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /** 同期トグルと用紙・余白などの設定項目を描画する */
  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: 'プレビューは Obsidian 標準の printToPDF と同じ経路で生成します。',
    });

    new Setting(containerEl)
      .setName('Obsidian 設定を同期')
      .setDesc('vault の pdfExportSettings をプレビューに反映する（推奨）')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.syncFromObsidian).onChange(async (value) => {
          this.plugin.settings.syncFromObsidian = value;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    if (this.plugin.settings.syncFromObsidian) {
      containerEl.createEl('p', {
        cls: 'setting-item-description',
        text: '同期 ON のときは Obsidian の「PDF にエクスポート」設定が優先されます。',
      });
    }

    new Setting(containerEl)
      .setName('用紙サイズ')
      .setDesc('Obsidian 標準と同じ候補')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(PAGE_SIZE_OPTIONS)
          .setValue(this.plugin.settings.pageSize)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.pageSize = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('横向き')
      .setDesc('横向きレイアウト')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.landscape)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.landscape = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('余白')
      .setDesc('Obsidian 標準: 0=標準 / 2=最小 / 1=なし（printToPDF marginsType）')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(MARGIN_LABELS)
          .setValue(this.plugin.settings.margin)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.margin = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('ファイル名を表示')
      .setDesc('1ページ目の先頭にノート名を h1 で表示する')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.includeName)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.includeName = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('縮小率')
      .setDesc('Obsidian 標準の縮小率（10〜100%、printToPDF の scale）')
      .addSlider((slider) =>
        slider
          .setLimits(10, 100, 1)
          .setValue(this.plugin.settings.downscalePercent)
          .setDynamicTooltip()
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.downscalePercent = value;
            await this.plugin.saveSettings();
          })
      );
  }
}

module.exports = {
  readObsidianPdfSettings,
  getEffectiveSettings,
  PdfPreviewSettingTab,
};
