import { readLarkQuotationConfig } from '../quotations/lark-config.js';

export function readZipVolumeConfig(env = process.env) {
  const wikiToken = env.LARK_ZIP_VOLUME_WIKI_TOKEN?.trim();
  const sheetId = env.LARK_ZIP_VOLUME_SHEET_ID?.trim();
  if (!wikiToken || !sheetId) return { enabled: false };
  if (!/^[A-Za-z0-9]{10,64}$/.test(wikiToken)) throw new Error('Invalid LARK_ZIP_VOLUME_WIKI_TOKEN');
  if (!/^[A-Za-z0-9]{1,32}$/.test(sheetId)) throw new Error('Invalid LARK_ZIP_VOLUME_SHEET_ID');
  const quotation = readLarkQuotationConfig(env);
  const config = { enabled: true, wikiToken, sheetId, apiBase: quotation.apiBase, appId: quotation.appId };
  Object.defineProperty(config, 'appSecret', { value: quotation.appSecret });
  return config;
}
