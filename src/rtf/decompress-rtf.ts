// Based on MS-OXRTFCP spec: LZFu Decompression for Compressed RTF
// This implementation works for Outlook PST C-RTF bodies.

export function decompressRtf(buffer: Buffer): string {
    const COMPRESSED = 0x75465a4c; // "LZFu"
    const UNCOMPRESSED = 0x414c454d; // "MELA" (plain RTF)

    const sig = buffer.readUInt32LE(0);

    if (sig === UNCOMPRESSED) {
        // Direct RTF, just return after header (16 bytes)
        return buffer.slice(16).toString('utf8');
    }

    if (sig !== COMPRESSED) {
        throw new Error("Invalid RTF signature. Not compressed RTF.");
    }

    const compressedSize = buffer.readUInt32LE(4);
    const uncompressedSize = buffer.readUInt32LE(8);
    const compressionType = buffer.readUInt32LE(12); // usually 1 (LZFu)

    if (compressionType !== 1) {
        throw new Error("Unsupported compression type in RTF.");
    }

    const input = buffer.slice(16);
    const output = Buffer.alloc(uncompressedSize);

    let inPos = 0;
    let outPos = 0;

    while (inPos < input.length) {
        const flag = input[inPos++];
        for (let i = 0; i < 8 && inPos < input.length; i++) {

            if (flag & (1 << i)) {
                // Literal byte
                output[outPos++] = input[inPos++];
            } else {
                // Backreference
                const b1 = input[inPos++];
                const b2 = input[inPos++];
                const offset = ((b2 & 0xF0) << 4) | b1;
                let length = (b2 & 0x0F) + 3;

                for (let j = 0; j < length; j++) {
                    output[outPos] = output[outPos - offset];
                    outPos++;
                }
            }
        }
    }

    return output.toString('utf8');
}
