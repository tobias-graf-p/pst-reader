import { spawn } from 'child_process';
import fs from 'fs-extra';
import path from 'path';

async function convertWithSoffice(input: string, outdir: string) {
    return new Promise<void>((resolve, reject) => {
        const proc = spawn('soffice', ['--headless', '--convert-to', 'html:HTML', '--outdir', outdir, input], {
            stdio: 'ignore'
        });
        proc.on('close', code => (code === 0 ? resolve() : reject(new Error('soffice failed: ' + code))));
        proc.on('error', err => reject(err));
    });
}

async function main() {
    const tmp = path.join(process.cwd(), 'tmp');
    await fs.ensureDir(tmp);
    const files = (await fs.readdir(tmp)).filter(f => f.toLowerCase().endsWith('.rtf'));
    for (const f of files) {
        const inPath = path.join(tmp, f);
        console.log('Converting', inPath);
        try {
            await convertWithSoffice(inPath, tmp);
            console.log('Converted ->', f.replace(/\.rtf$/i, '.html'));
        } catch (err) {
            console.error('Failed to convert', f, err);
        }
    }
}

main().catch(err => { console.error(err); process.exit(1); });
