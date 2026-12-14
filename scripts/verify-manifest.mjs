// Pins the packaging surface the bundle contract relies on: host generation
// declaration, icon export, bundle meta/detail wiring, and shipped files.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const readJson = (relative) => JSON.parse(readFileSync(new URL(relative, import.meta.url), 'utf8'))
const pkg = readJson('../package.json')

assert.match(pkg.engines?.dsh ?? '', /^\^0\.3\.0/, 'engines.dsh must pin the current harness generation')
assert.equal(pkg.exports['./icon'], './icon.svg')
assert.ok(pkg.files.includes('icon.svg'), 'icon.svg must ship')
const svg = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8')
assert.ok(svg.trim().endsWith('</svg>'), 'icon.svg must be a complete SVG document')
assert.doesNotMatch(svg, /currentColor/i, 'package icons must not rely on inherited colour')

const locale = readJson('../locale/en.json')
assert.ok(locale.meta?.title, 'bundle meta title is required')
assert.equal(locale.meta?.detail, 'docs/DETAIL.md')
assert.ok(existsSync(new URL('../docs/DETAIL.md', import.meta.url)), 'detail document must exist')
assert.ok(pkg.files.includes('docs/DETAIL.md'), 'detail document must ship')
assert.ok(pkg.files.includes('LICENSE'), 'LICENSE must ship')
assert.ok(existsSync(new URL('../LICENSE', import.meta.url)), 'LICENSE must exist')

console.log('verify-manifest: all assertions passed')
