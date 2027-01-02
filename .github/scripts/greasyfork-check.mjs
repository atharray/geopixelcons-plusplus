import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;
const LIBRARY = /^https:\/\/cdn\.jsdelivr\.net\/gh\/atharray\/geopixelcons-library@v\d+\.\d+\.\d+\/dist\/geopixelcons-library\.js#sha256-([A-Za-z0-9+/]{43}=)$/;

// UTF-8 read as Windows-1252 or Latin-1 turns an emoji, a dash or an accent into one of these.
const GARBLED = /\u00f0[\u0178\u009f]|\u00e2[\u20ac\u0080]|\u00c3[\u0080-\u00bf]|\ufffd/;

export const sha256 = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding);

export function checkInputs({ version, changelog }) {
    const problems = [];
    if (!STABLE.test(version ?? '')) problems.push('The version must be a stable one, such as 2.0.31.');
    const text = changelog ?? '';
    if (text !== text.trim() || text.length < 10 || text.length > 200 || /[\u0000-\u001f\u007f]/.test(text)) {
        problems.push('The changelog must be one line of 10 to 200 characters.');
    }
    return problems;
}

export function isNewer(version, than) {
    const [a, b] = [version, than].map(v => STABLE.exec(v)?.slice(1).map(Number));
    if (!a || !b) return false;
    const i = a.findIndex((part, n) => part !== b[n]);
    return i !== -1 && a[i] > b[i];
}

const metadata = (code, key) => [...code.matchAll(new RegExp(`^// @${key}[ \\t]+(.+)$`, 'gm'))].map(m => m[1].trim());

export function checkScript({ version, released, built, live, release }) {
    const problems = [];
    if (release.tagName !== `v${version}` || release.isDraft || release.isPrerelease) problems.push(`v${version} is not a stable release.`);
    if (!released.equals(built)) problems.push('The release file differs from a fresh build of its source.');

    let code = '';
    try {
        code = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(released);
    } catch {
        return { problems: [...problems, 'The script is not valid UTF-8.'] };
    }
    if (code.startsWith('\ufeff')) problems.push('The script starts with a byte order mark.');
    if (code.includes('\r')) problems.push('The script has Windows line endings.');
    if (GARBLED.test(code)) problems.push('The script has garbled characters.');
    if (!code.startsWith('// ==UserScript==\n') || !code.includes('\n// ==/UserScript==\n')) problems.push('The userscript header is missing.');

    const versions = metadata(code, 'version');
    if (versions.length !== 1 || versions[0] !== version || !code.includes(`const VERSION = '${version}';`)) {
        problems.push(`The script does not say it is version ${version}.`);
    }
    const old = live.toString('utf8');
    for (const key of ['name', 'namespace']) {
        if (metadata(code, key).join() !== metadata(old, key).join()) problems.push(`@${key} differs from the live script.`);
    }
    const liveVersion = metadata(old, 'version')[0];
    if (!isNewer(version, liveVersion)) problems.push(`Version ${version} is not newer than the live version ${liveVersion}.`);

    const requires = metadata(code, 'require');
    const library = requires.length === 1 ? LIBRARY.exec(requires[0]) : null;
    if (!library) problems.push('The script must load exactly one stable, SHA-256 pinned library release.');
    return { problems, library: library && { url: requires[0].split('#')[0], integrity: library[1] } };
}

export async function checkLibrary({ url, integrity }, fetcher = fetch) {
    const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) return [`The library file is not available (HTTP ${response.status}).`];
    const actual = sha256(Buffer.from(await response.arrayBuffer()), 'base64');
    return actual === integrity ? [] : ['The library file does not match its SHA-256 pin.'];
}

async function main(mode) {
    const { VERSION: version, CHANGELOG: changelog } = process.env;
    const problems = checkInputs({ version, changelog });
    if (mode === 'release' && !problems.length) {
        const released = readFileSync('released.user.js');
        const result = checkScript({
            version,
            released,
            built: readFileSync('source/dist/user.js'),
            live: readFileSync('live.user.js'),
            release: JSON.parse(readFileSync('release.json', 'utf8')),
        });
        problems.push(...result.problems);
        if (result.library) problems.push(...await checkLibrary(result.library));
        if (!problems.length) {
            if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sha256=${sha256(released)}\n`);
            console.log(`Version ${version} is ready to deploy.`);
        }
    }
    for (const problem of problems) console.error(`::error::${problem}`);
    if (problems.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
