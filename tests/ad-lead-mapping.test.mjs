import test from 'node:test';
import assert from 'node:assert/strict';
import { adLeadDetails } from '../lib/adLeadCrm.mjs';

test('Meta CRM mapping preserves multiple answers and attribution without inventing values', () => {
  const result = adLeadDetails({ id: '123', form_id: '456', ad_id: '789', field_data: [
    null, { name: 'first_name', values: ['Asha'] },
    { name: 'interests', values: ['Books', 'Travel'] },
    { name: 'company_name', values: ['Example'] },
    { name: '__proto__', values: ['bad'] }
  ] }, { pageId: '987' });
  assert.equal(result.name, 'Asha');
  assert.equal(result.company, 'Example');
  assert.deepEqual(result.customFields.interests, ['Books', 'Travel']);
  assert.equal(result.attribution.pageId, '987');
  assert.equal(result.attribution.adId, '789');
  assert.equal(result.attribution.campaignId, null);
  assert.equal(Object.hasOwn(result.customFields, '__proto__'), false);
});
