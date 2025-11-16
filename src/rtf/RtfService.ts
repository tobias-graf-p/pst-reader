// src/rtf/RtfService.ts
import { spawn } from 'child_process';
import fs from 'fs-extra';
import path from 'path';

/**
 * Try to require rtf-converter safely (it may not have types)
 * We accept many possible shapes: exported function, named export, or default export with rtfToHTML
 */
let maybeRtfConverter: any = null;
try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rc = require('rtf-converter');
    maybeRtfConverter = rc;
} catch {
    maybeRtfConverter = null;
}

/**
 * Decompress Outlook compressed RTF (C-RTF) -> plain RTF string
 * Implementation based on MS-OXRTFCP (LZFu style).
 */
function decompressRtfBufferIfNeeded(buf: Buffer): string {
    if (!buf || buf.length < 16) return buf.toString('utf8');

    // signatures
    const SIG_COMPRESSED = 0x4c5a4654; // 'LZFT' little-endian? historical variants; many implementations check bytes directly
    const SIG_MELA = 0x4d454c41; // 'MELA' indicates uncompressed with header (LE)
    // The actual compressed signature in Outlook is little-endian 'LZFu' (0x75465a4c)
    const SIG_LZFU_LE = 0x75465a4c;

    const sig = buf.readUInt32LE(0);

    // if it looks like uncompressed with header ('MELA' / 'ALME' depending), many libs use 0x414c454d etc.
    if (sig === SIG_LZFU_LE) {
        // compressed format
        // header structure (first 16 bytes):
        // [0..3] signature 'LZFu' (0x75465a4c)
        // [4..7] compressed size (LE)
        // [8..11] uncompressed size (LE)
        // [12..15] compression type (1 for LZFu)
        const compressedSize = buf.readUInt32LE(4);
        const uncompressedSize = buf.readUInt32LE(8);
        const compressionType = buf.readUInt32LE(12);
        if (compressionType !== 1) {
            // unknown compression type -- fallback to utf8
            return buf.toString('utf8');
        }
        const input = buf.slice(16);
        const output = Buffer.alloc(uncompressedSize);
        let inPos = 0;
        let outPos = 0;

        while (inPos < input.length && outPos < uncompressedSize) {
            const flag = input[inPos++];
            for (let bit = 0; bit < 8 && inPos < input.length && outPos < uncompressedSize; bit++) {
                if (flag & (1 << bit)) {
                    // literal
                    output[outPos++] = input[inPos++];
                } else {
                    // backreference: two bytes
                    if (inPos + 1 >= input.length) break;
                    const b1 = input[inPos++];
                    const b2 = input[inPos++];
                    const offset = ((b2 & 0xf0) << 4) | b1; // ((high nibble of b2) << 4) | b1
                    const length = (b2 & 0x0f) + 3;
                    for (let k = 0; k < length && outPos < uncompressedSize; k++) {
                        const srcIndex = outPos - offset;
                        // safety
                        output[outPos] = srcIndex >= 0 && srcIndex < output.length ? output[srcIndex] : 0x20;
                        outPos++;
                    }
                }
            }
        }

        return output.toString('utf8');
    }

    // Some PSTs use 'MEL' header or other variants; if file seems to contain '{\rtf' early, treat as plain
    const s = buf.toString('utf8', 0, Math.min(buf.length, 512));
    if (s.includes('{\\rtf')) {
        return buf.toString('utf8');
    }

    // final fallback: return utf8 decode anyway
    return buf.toString('utf8');
}

export class RtfService {
    tmpDir: string;

    constructor(tmpDir = './tmp') {
        this.tmpDir = tmpDir;
        fs.ensureDirSync(this.tmpDir);
    }

    /**
     * Split an RTF string into posts.
     * Posts are separated by five or more consecutive \par markers or 5+ blank paragraphs.
     */
    splitRtfIntoPosts(rtfText: string): string[] {
        if (!rtfText || typeof rtfText !== 'string') return [];

        // Detect sequences of five or more \par (RTF paragraph markers)
        const marker = /(?:\\par[\s\r\n]*){5,}/i;
        let parts = rtfText.split(marker).map(s => s.trim()).filter(Boolean);
        if (parts.length > 0) return parts;

        // Fallback: split on 5+ blank lines
        parts = rtfText.split(/(?:\r?\n\s*){5,}/).map(s => s.trim()).filter(Boolean);
        return parts;
    }

    /**
     * Convert an RTF string (possibly compressed) into HTML.
     * Steps:
     *  - if input is Buffer-like string containing binary header, decompress
     *  - try npm rtf-converter if available
     *  - try LibreOffice (soffice)
     *  - try unrtf
     *  - fallback to escaped <pre> preview
     */
    async convertRtfStringToHtml(taskId: string, index: number, rtfStringOrBuffer: string | Buffer): Promise<string> {
        // Normalize to Buffer
        let inputBuf: Buffer;
        if (Buffer.isBuffer(rtfStringOrBuffer)) {
            inputBuf = rtfStringOrBuffer;
        } else {
            // string input: might be already plain RTF text; convert to Buffer
            inputBuf = Buffer.from(rtfStringOrBuffer, 'utf8');
        }

        // Decompress if needed
        let rtfText: string;
        try {
            rtfText = decompressRtfBufferIfNeeded(inputBuf);
        } catch {
            rtfText = inputBuf.toString('utf8');
        }

        // First try npm converter (if available)
        if (maybeRtfConverter) {
            try {
                // rtf-converter may export a function or an object with rtfToHTML
                let result: any;
                if (typeof maybeRtfConverter === 'function') {
                    result = maybeRtfConverter(rtfText);
                } else if (typeof maybeRtfConverter.rtfToHTML === 'function') {
                    result = maybeRtfConverter.rtfToHTML(rtfText);
                } else if (maybeRtfConverter.default && typeof maybeRtfConverter.default.rtfToHTML === 'function') {
                    result = maybeRtfConverter.default.rtfToHTML(rtfText);
                } else {
                    result = null;
                }

                const html = await Promise.resolve(result);
                if (typeof html === 'string' && html.trim().length > 10) {
                    return html;
                }
            } catch (err) {
                // continue to next fallback
            }
        }

        // Second: force LibreOffice conversion
        try {
            const tmpRtfPath = path.join(this.tmpDir, `${taskId}_${index}.rtf`);
            await fs.writeFile(tmpRtfPath, rtfText, 'utf8');

            await this.convertWithLibreOffice(tmpRtfPath, this.tmpDir);

            const outHtmlPath = tmpRtfPath.replace(/\.rtf$/i, '.html');
            if (await fs.pathExists(outHtmlPath)) {
                const html = await fs.readFile(outHtmlPath, 'utf8');
                // LibreOffice sometimes wraps RTF in <pre> when it cannot parse - detect that
                if (!html.trim().startsWith('<pre')) return html;
            }
        } catch {
            // continue
        }

        // Third: try unrtf (if present on PATH)
        try {
            const htmlFromUnrtf = await this.convertWithUnrtf(rtfText);
            if (htmlFromUnrtf && htmlFromUnrtf.trim().length > 10 && !htmlFromUnrtf.trim().startsWith('{\\rtf')) {
                return htmlFromUnrtf;
            }
        } catch {
            // continue
        }

        // Final fallback: escape preview
        return `<pre>${this.escapeHtml(rtfText.slice(0, 20000))}</pre>`;
    }

    /**
     * Run LibreOffice (soffice) headless to convert inputPath (.rtf) -> HTML in outputDir
     * Use SOFFICE_PATH env var if soffice isn't on PATH
     */
    convertWithLibreOffice(inputPath: string, outputDir: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const soffice = process.env.SOFFICE_PATH || 'soffice';
            const args = ['--headless', '--convert-to', 'html:HTML', '--outdir', outputDir, inputPath];

            const proc = spawn(soffice, args, { stdio: 'ignore' });

            proc.on('error', (err) => {
                reject(new Error(`soffice spawn error: ${String(err)}`));
            });

            proc.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`soffice returned code ${code}`));
            });
        });
    }

    /**
     * Try unrtf (external tool) to convert RTF string -> HTML string
     */
    convertWithUnrtf(rtfText: string): Promise<string> {
        return new Promise((resolve, reject) => {
            // spawn unrtf --html (reads from stdin)
            const proc = spawn('unrtf', ['--html', '--nopict'], { stdio: ['pipe', 'pipe', 'pipe'] });

            let stdout = '';
            let stderr = '';
            proc.stdout.on('data', (d) => (stdout += d.toString()));
            proc.stderr.on('data', (d) => (stderr += d.toString()));

            proc.on('error', (err) => {
                reject(err);
            });

            proc.on('close', (code) => {
                if (code === 0 && stdout && stdout.trim().length > 0) {
                    resolve(stdout);
                } else {
                    reject(new Error(`unrtf failed code ${code}: ${stderr || stdout}`));
                }
            });

            // write rtf content to stdin
            proc.stdin.write(rtfText);
            proc.stdin.end();
        });
    }

    escapeHtml(s: string) {
        return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
    }
}

export default RtfService;
