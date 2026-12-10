import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSite } from '../../viewer/src/shared/site.ts'

test('site links are optional and limited to relative or web addresses', () => {
  assert.deepEqual(parseSite(null), [], 'a viewer served on its own has no site links')
  assert.deepEqual(parseSite({ links: [{ label: 'ProteoBridge', href: '../../' }] }), [{ label: 'ProteoBridge', href: '../../' }])
  assert.throws(() => parseSite({ links: [{ label: 'x', href: 'javascript:alert(1)' }] }), /relative or http\(s\) URL/)
  assert.throws(() => parseSite({ links: [{ label: 'x' }] }), /label and href are required/)
  assert.throws(() => parseSite({}), /links: expected an array/)
})
