import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  visibleVariantName,
  variantDisplayLabel,
  productDisplayLabel,
} from '../src/utils/variantPresentation.ts'

describe('Variant display labels', () => {
  it('hides only the exact generic Standard label, ignoring case and whitespace', () => {
    for (const name of ['Standard', 'standard', ' STANDARD ']) {
      assert.equal(visibleVariantName(name), '')
      assert.equal(variantDisplayLabel(name, '330 mL'), '330 mL')
    }
  })

  it('retains meaningful variant names, including names that contain Standard', () => {
    assert.equal(variantDisplayLabel('Original Taste', '330 mL'), 'Original Taste · 330 mL')
    assert.equal(visibleVariantName('Standard Roast'), 'Standard Roast')
  })

  it('omits a duplicated product name when requested by the storefront', () => {
    assert.equal(visibleVariantName(' cola ', 'Cola'), '')
    assert.equal(variantDisplayLabel('Cola', '1 L', 'Cola'), '1 L')
  })

  it('does not leave a separator if a label or size is absent', () => {
    assert.equal(variantDisplayLabel('Standard', null), '')
    assert.equal(variantDisplayLabel(undefined, '60 g'), '60 g')
    assert.equal(productDisplayLabel('Cola', 'Standard', null), 'Cola')
    assert.equal(productDisplayLabel('Cola', 'Cherry', undefined), 'Cola — Cherry')
  })

  it('preserves product identity and variant size in a combined label', () => {
    assert.equal(productDisplayLabel('Potato Chips', 'Standard', '60 g'), 'Potato Chips — 60 g')
    assert.equal(productDisplayLabel('Coffee', 'Dark Roast', '20 g'), 'Coffee — Dark Roast · 20 g')
  })
})
