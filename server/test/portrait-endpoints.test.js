import test from 'node:test';
import assert from 'node:assert/strict';
import { isListRequestPath, isDetailRequestPath } from '../src/dms/portrait-endpoints.js';
test('portrait endpoint classification', () => {
  for (const path of ['/roadAreaPortrait/home/frontPage/queryList/pagination', '/roadAreaPortraitV2/home/queryList/pagination']) assert.equal(isListRequestPath(path), true);
  for (const path of ['/roadAreaPortraitV2/home/overview/test', '/roadAreaPortraitV2/home/manualTag/options', '/roadAreaPortraitV2/threshold/station/list']) { assert.equal(isListRequestPath(path), false); assert.equal(isDetailRequestPath(path), false); }
  for (const path of ['/roadAreaPortraitDetails/details/test', '/roadAreaPortraitV2/details/test']) assert.equal(isDetailRequestPath(path), true);
});
