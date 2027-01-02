import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkInputs, checkLibrary, checkScript, isNewer, sha256 } from '../.github/scripts/greasyfork-check.mjs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const current = readFileSync(new URL('../dist/user.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const live = Buffer.from(current.replaceAll(version, '0.0.1'));
const release = { tagName: `v${version}`, isDraft: false, isPrerelease: false };

// Checks the current build after one change. `built` follows the change unless given.
function problemsFor(code, overrides = {}) {
    const released = Buffer.isBuffer(code) ? code : Buffer.from(code);
    return checkScript({ version, released, built: released, live, release, ...overrides }).problems;
}

test('accepts the current build and returns its pinned library', () => {
    const released = Buffer.from(current);
    const result = checkScript({ version, released, built: released, live, release });
    assert.deepEqual(result.problems, []);
    assert.match(result.library.url, /^https:\/\/cdn\.jsdelivr\.net\/.+\.js$/);
    assert.equal(result.library.integrity.length, 44);
});

test('refuses previews, drafts and other releases', () => {
    for (const change of [{ isPrerelease: true }, { isDraft: true }, { tagName: 'v0.0.2' }]) {
        assert.match(problemsFor(current, { release: { ...release, ...change } }).join(), /not a stable release/);
    }
});

test('refuses a release file that differs from its source', () => {
    assert.match(problemsFor(current, { built: Buffer.from(`${current}\n`) }).join(), /fresh build/);
});

test('refuses damaged text', () => {
    assert.match(problemsFor(Buffer.concat([Buffer.from(current), Buffer.from([0xff])])).join(), /valid UTF-8/);
    assert.match(problemsFor(`\ufeff${current}`).join(), /byte order mark/);
    assert.match(problemsFor(current.replaceAll('\n', '\r\n')).join(), /Windows line endings/);
    for (const text of ['🎨', '—', 'é']) {
        assert.match(problemsFor(`${current}// ${Buffer.from(text).toString('latin1')}\n`).join(), /garbled/, text);
        assert.deepEqual(problemsFor(`${current}// ${text}\n`), []);
    }
    // The same emoji, dash and accent read as Windows-1252.
    for (const garbled of ['\u00f0\u0178\u017d\u00a8', '\u00e2\u20ac\u201d', '\u00c3\u00a9']) {
        assert.match(problemsFor(`${current}// ${garbled}\n`).join(), /garbled/);
    }
});

test('refuses a wrong, repeated or already deployed version', () => {
    assert.match(problemsFor(current.replace(`@version      ${version}`, '@version      9.9.9')).join(), /does not say/);
    assert.match(problemsFor(current.replace(`VERSION = '${version}'`, "VERSION = '9.9.9'")).join(), /does not say/);
    assert.match(problemsFor(current, { live: Buffer.from(current) }).join(), /not newer/);
    assert.match(problemsFor(current, { live: Buffer.from(current.replaceAll(version, '99.0.0')) }).join(), /not newer/);
});

test('refuses another script or an unsafe library line', () => {
    assert.match(problemsFor(current.replace('GeoPixelcons++\n', 'Something Else\n')).join(), /@name differs/);
    const line = current.match(/^\/\/ @require.+$/m)[0];
    for (const bad of [
        '// @license2 none',
        `${line}\n${line}`,
        line.replace(/#sha256-.+$/, ''),
        line.replace(/@v[\d.]+\//, '@main/'),
        line.replace(/(@v[\d.]+)\//, '$1-feature-test-1/'),
        line.replace('atharray/', 'someone/'),
    ]) {
        assert.match(problemsFor(current.replace(line, () => bad)).join(), /exactly one stable/, bad);
    }
});

test('checks the library file against its pin', async () => {
    const body = Buffer.from('library');
    const library = { url: 'https://example.test/library.js', integrity: sha256(body, 'base64') };
    const reply = (status, bytes) => async () => new Response(bytes, { status });
    assert.deepEqual(await checkLibrary(library, reply(200, body)), []);
    assert.match((await checkLibrary(library, reply(200, 'changed'))).join(), /does not match/);
    assert.match((await checkLibrary(library, reply(404, ''))).join(), /not available/);
});

test('requires a stable version and a one-line changelog', () => {
    assert.deepEqual(checkInputs({ version: '2.0.31', changelog: 'Removed the Christmas badge.' }), []);
    for (const bad of ['v2.0.31', '2.0', '2.0.31-preview-1', '2.0.31; echo hi', '']) {
        assert.equal(checkInputs({ version: bad, changelog: 'Removed the Christmas badge.' }).length, 1, bad);
    }
    for (const bad of ['', 'short', 'Two lines\nof changelog', ' Leading space here', 'x'.repeat(201), undefined]) {
        assert.equal(checkInputs({ version: '2.0.31', changelog: bad }).length, 1);
    }
});

test('compares versions by number', () => {
    assert.equal(isNewer('2.0.31', '2.0.30'), true);
    assert.equal(isNewer('2.0.10', '2.0.9'), true);
    assert.equal(isNewer('2.1.0', '2.0.99'), true);
    assert.equal(isNewer('2.0.30', '2.0.30'), false);
    assert.equal(isNewer('2.0.9', '2.0.10'), false);
    assert.equal(isNewer('2.0.31', undefined), false);
});

test('only the owner can start a deploy, and only from main', () => {
    const workflow = readFileSync(new URL('../.github/workflows/greasyfork-deploy.yml', import.meta.url), 'utf8');
    assert.match(workflow, /github\.actor == 'atharray' && github\.triggering_actor == 'atharray' && github\.ref == 'refs\/heads\/main'/);
    assert.match(workflow, /needs: check\n/);
    assert.match(workflow, /environment: greasyfork\n/);
    assert.match(workflow, /^permissions:\n  contents: read\n/m);
    // Inputs reach the shell only through env, so they can't inject commands.
    for (const script of workflow.match(/run: (?:\|\n(?: {10}.*\n)+|.*\n)/g)) assert.doesNotMatch(script, /\$\{\{/);
});
