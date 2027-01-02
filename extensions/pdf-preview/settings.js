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
 * 同期 ON のときは用紙などの個別項目を無効化し、プレビューには app.json の値を使う。
 * N-up は本体設定に無いため、同期 ON でもプラグイン側で操作できる。
 * 設定の保存先はプラグインの data.json。
 *
 * 設定ディレクトリは `.obsidian` 固定にせず `Vault.configDir` を使う。
 * 見出しは HTML ではなく `Setting.setHeading()` で出す。
 */

const { PluginSettingTab, Setting, normalizePath } = require('obsidian');
const { PAGE_SIZE_OPTIONS, PAGES_PER_SHEET_CHOICES, MARGIN_LABEL_KEYS } = require('./constants.js');
const { normalizeLanguage, getLanguageOptions, t } = require('./i18n.js');
const { normalizePagesPerSheet } = require('./nup.js');

/** 数値設定を範囲内へ収める。不正値は既定値にする */
function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, n));
}

/** N-up 設定を既定値と範囲で正規化する */
function normalizeNupSettings(settings) {
  return {
    pagesPerSheet: normalizePagesPerSheet(settings.pagesPerSheet),
    nupMarginMm: clampNumber(settings.nupMarginMm, 0, 30, 5),
    nupGapMm: clampNumber(settings.nupGapMm, 0, 20, 3),
    nupBorder: settings.nupBorder !== false,
  };
}

/**
 * スライダーの値表示。
 * 1.13.1 以降は値が常に横に出るので `setDisplayFormat` を使い、
 * それより前は `setDynamicTooltip` に落とす。
 */
function applySliderFormat(slider, formatter) {
  if (typeof slider.setDisplayFormat === 'function') {
    slider.setDisplayFormat(formatter);
    return;
  }
  if (typeof slider.setDynamicTooltip === 'function') {
    slider.setDynamicTooltip();
  }
}

/** vault の設定フォルダにある `app.json` から `pdfExportSettings` を読む */
async function readObsidianPdfSettings(app) {
  try {
    const configPath = normalizePath(`${app.vault.configDir}/app.json`);
    const raw = await app.vault.adapter.read(configPath);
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
  const nup = normalizeNupSettings(settings);
  if (!settings.syncFromObsidian) {
    return { ...settings, ...nup };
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
    ...nup,
  };
}

/**
 * PdfPreviewSettingTab — 設定画面（Obsidian `PluginSettingTab` のサブクラス）
 *
 * 責務:
 *   - 「Sync with Obsidian」トグルと、用紙/余白/縮小率などの個別項目
 *   - ページ分割（N-up）。同期 ON でも操作できる
 *   - 同期 ON のとき用紙などの個別項目を無効化し、本体の pdfExportSettings を優先
 *
 * 一般項目は先頭に置き、見出しは付けない。
 * N-up は 2 つ目のセクションなので `setHeading()` で区切る。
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

    new Setting(containerEl)
      .setName(t('language'))
      .setDesc(t('languageDesc'))
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(getLanguageOptions())
          .setValue(normalizeLanguage(this.plugin.settings.language))
          .onChange(async (value) => {
            this.plugin.settings.language = normalizeLanguage(value);
            this.plugin.applyLanguage();
            this.display();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('sync'))
      .setDesc(
        this.plugin.settings.syncFromObsidian
          ? t('syncOnDesc')
          : t('syncOffDesc')
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.syncFromObsidian).onChange(async (value) => {
          this.plugin.settings.syncFromObsidian = value;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    new Setting(containerEl)
      .setName(t('paperSize'))
      .setDesc(t('sameChoices'))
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
      .setName(t('landscape'))
      .setDesc(t('landscapeDesc'))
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
      .setName(t('margin'))
      .setDesc(t('sameChoices'))
      .addDropdown((dropdown) => {
        for (const [value, key] of MARGIN_LABEL_KEYS) {
          dropdown.addOption(value, t(key));
        }
        return dropdown
          .setValue(this.plugin.settings.margin)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.margin = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName(t('showFileName'))
      .setDesc(t('showFileNameDesc'))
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
      .setName(t('scale'))
      .setDesc(t('scaleDesc'))
      .addSlider((slider) => {
        slider
          .setLimits(10, 100, 1)
          .setValue(this.plugin.settings.downscalePercent)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.downscalePercent = value;
            await this.plugin.saveSettings();
          });
        applySliderFormat(slider, (value) => `${value}%`);
      });

    new Setting(containerEl).setName(t('imposition')).setHeading();

    new Setting(containerEl)
      .setName(t('pagesPerSheet'))
      .setDesc(t('pagesPerSheetDesc'))
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(
            Object.fromEntries(PAGES_PER_SHEET_CHOICES.map((n) => [n, t('pageOption', n)]))
          )
          .setValue(String(normalizePagesPerSheet(this.plugin.settings.pagesPerSheet)))
          .onChange(async (value) => {
            this.plugin.settings.pagesPerSheet = normalizePagesPerSheet(value);
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('showBorders'))
      .setDesc(t('showBordersDesc'))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.nupBorder !== false)
          .onChange(async (value) => {
            this.plugin.settings.nupBorder = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('outerMargin'))
      .setDesc(t('outerMarginDesc'))
      .addSlider((slider) => {
        slider
          .setLimits(0, 20, 1)
          .setValue(clampNumber(this.plugin.settings.nupMarginMm, 0, 20, 5))
          .onChange(async (value) => {
            this.plugin.settings.nupMarginMm = value;
            await this.plugin.saveSettings();
          });
        applySliderFormat(slider, (value) => `${value} mm`);
      });

    new Setting(containerEl)
      .setName(t('pageGap'))
      .setDesc(t('pageGapDesc'))
      .addSlider((slider) => {
        slider
          .setLimits(0, 10, 1)
          .setValue(clampNumber(this.plugin.settings.nupGapMm, 0, 10, 3))
          .onChange(async (value) => {
            this.plugin.settings.nupGapMm = value;
            await this.plugin.saveSettings();
          });
        applySliderFormat(slider, (value) => `${value} mm`);
      });
  }
}

module.exports = {
  readObsidianPdfSettings,
  getEffectiveSettings,
  normalizeNupSettings,
  PdfPreviewSettingTab,
};
