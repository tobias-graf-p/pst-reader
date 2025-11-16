import fs from 'fs-extra';
import path from 'path';

export type AttachmentMeta = {
    title?: string;
    fileName: string;
    fileExtension: string;
    filePath: string;
    base64Data: string;
};

export class AttachmentService {
    outBase: string;
    constructor(outBase = './output') {
        this.outBase = outBase;
    }

    async ensureTaskDir(taskId: string) {
        const dir = path.join(this.outBase, taskId);
        await fs.ensureDir(dir);
        return dir;
    }

    async saveAttachment(taskId: string, filename: string, buffer: Buffer): Promise<AttachmentMeta> {
        const taskDir = await this.ensureTaskDir(taskId);
        const filePath = path.join(taskDir, filename);
        await fs.writeFile(filePath, buffer);
        return {
            title: filename,
            fileName: filename,
            fileExtension: path.extname(filename).replace('.', ''),
            filePath,
            base64Data: buffer.toString('base64')
        };
    }
}
export default AttachmentService;
