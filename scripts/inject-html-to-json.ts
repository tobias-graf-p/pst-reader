// scripts/inject-html-to-json.ts
import fs from 'fs-extra';
import path from 'path';

const PST_BASE = 'testdata'; // adjust if your output folder name differs
const DATA_DIR = path.join(process.cwd(), 'data', PST_BASE);
const TMP = path.join(process.cwd(), 'tmp');

function sanitizeKey(s: string) {
    return s.replace(/[\s]+/g, '_').replace(/[^a-zA-Z0-9_\-]/g, '').toLowerCase();
}

function htmlFilesForTask(key: string) {
    const all = fs.readdirSync(TMP).filter(f => f.toLowerCase().endsWith('.html'));
    // match files that contain the sanitized key or start with Task_<name>
    return all.filter(f => f.toLowerCase().includes(key)).sort();
}

async function main() {
    if (!fs.existsSync(DATA_DIR)) {
        console.error('Data dir not found:', DATA_DIR);
        process.exit(1);
    }

    const files = (await fs.readdir(DATA_DIR)).filter(f => f.toLowerCase().endsWith('.json'));
    for (const fname of files) {
        const full = path.join(DATA_DIR, fname);
        const json = await fs.readJson(full);
        const title = (json.title || json.subject || path.basename(fname, '.json')).toString();
        const key = sanitizeKey(title);

        const matches = htmlFilesForTask(key);
        if (matches.length === 0) {
            console.log('No HTML posts found for', fname);
            continue;
        }

        json.posts = matches.map(hf => ({
            description: fs.readFileSync(path.join(TMP, hf), 'utf8'),
            attachments: (json.posts && json.posts.length) ? json.posts.shift().attachments || [] : []
        }));

        await fs.writeJson(full, json, { spaces: 2 });
        console.log('Updated', full, 'with', matches.length, 'posts');
    }
}

main().catch(e => { console.error(e); process.exit(1); });
