// src/services/pst-task-export.service.ts
import * as fs from 'fs';
import * as path from 'path';
import { PSTFile, PSTFolder, PSTTask } from 'pst-extractor';
import { PstTaskDto } from '../dto/pst-task.dto';
import { PstUtils } from '../utils/pst.utils';

// New imports
import AttachmentService, { AttachmentMeta } from '../attachments/AttachmentService';
import RtfService from '../rtf/RtfService';

export interface PstTaskExportOptions {
  titlePrefix?: string;
  skipEmptyTitles?: boolean;
  dryRun?: boolean;
  maxTasks?: number;
  verbose?: boolean;
}

export interface PstTaskExportResult {
  success: boolean;
  totalTasksProcessed: number;
  totalTasksExported: number;
  totalTasksSkipped: number;
  totalErrors: number;
  foldersProcessed: number;
  errors: string[];
}

export class PstTaskExportService {
  private verbose: boolean = false;
  private currentPstFilePath: string = '';
  // New service instances
  private rtfService: RtfService;
  private attachmentService: AttachmentService;

  constructor() {
    // Initialize services with default dirs
    this.rtfService = new RtfService('./tmp');
    // Attachments will be saved under ./data by default; saveTask composes final subfolders
    this.attachmentService = new AttachmentService(path.join(process.cwd(), 'data'));
  }

  async exportTasksFromPst(
    pstFilePath: string,
    options: PstTaskExportOptions
  ): Promise<PstTaskExportResult> {
    this.verbose = options.verbose || false;

    const result: PstTaskExportResult = {
      success: false,
      totalTasksProcessed: 0,
      totalTasksExported: 0,
      totalTasksSkipped: 0,
      totalErrors: 0,
      foldersProcessed: 0,
      errors: []
    };

    try {
      this.log('📖 Exporting tasks from PST file…');

      // Log options
      this.logOptions(options);

      // Validate PST file exists
      if (!fs.existsSync(pstFilePath)) {
        throw new Error(`PST file not found: ${pstFilePath}`);
      }

      this.log(`📥 Starting PST processing with file: ${pstFilePath}`);
      this.currentPstFilePath = pstFilePath;

      // Clean up existing output folder for this PST file
      if (!options.dryRun) {
        await this.cleanupOutputFolder();
      }

      if (options.dryRun) {
        this.log('🔍 DRY RUN MODE - No tasks will be actually exported');
      }

      const startTime = Date.now();

      // Load PST file
      const pstFile = new PSTFile(pstFilePath);
      this.log(`📂 PST file loaded: ${pstFile.getMessageStore().displayName}`);

      // Process the root folder recursively
      const rootFolder = pstFile.getRootFolder();
      const folderPath: string[] = [];

      await this.processFolderRecursively(
        rootFolder,
        folderPath,
        result,
        options
      );

      pstFile.close();

      const duration = Date.now() - startTime;
      this.log(`✅ PST export completed in ${duration}ms`);

      // Log statistics
      PstUtils.logExportStats({
        foldersProcessed: result.foldersProcessed,
        tasksProcessed: result.totalTasksProcessed,
        tasksExported: result.totalTasksExported,
        tasksSkipped: result.totalTasksSkipped,
        errors: result.totalErrors
      });

      result.success = result.totalErrors === 0 || result.totalTasksExported > 0;
    } catch (error: any) {
      const errorMessage = `Failed to export PST file: ${error.message}`;
      console.error(`❌ ${errorMessage}`);
      if (this.verbose) {
        console.error(error.stack);
      }
      result.errors.push(errorMessage);
      result.totalErrors++;
    }

    return result;
  }

  private logOptions(options: PstTaskExportOptions): void {
    if (!options.verbose) {
      return;
    }
    this.log('📋 Configuration:');
    this.log(`  • Title prefix filter: "${options.titlePrefix || 'None'}"`);
    this.log(`  • Skipping empty titles: ${options.skipEmptyTitles ? 'YES' : 'NO'}`);
    this.log(`  • Dry run mode: ${options.dryRun ? 'YES' : 'NO'}`);
    this.log(`  • Max tasks limit: ${options.maxTasks || 'No limit'}`);
    this.log('');
  }

  private log(message: string): void {
    console.log(message);
  }

  private debug(message: string): void {
    if (this.verbose) {
      this.log(`[DEBUG] ${message}`);
    }
  }

  private error(message: string): void {
    console.error(`❌ ${message}`);
  }

  private async processFolderRecursively(
    folder: PSTFolder,
    currentPath: string[],
    result: PstTaskExportResult,
    options: PstTaskExportOptions
  ): Promise<void> {
    try {
      result.foldersProcessed++;

      // Add current folder to path (skip root folder which has no display name)
      const folderName = folder.displayName;
      if (folderName) {
        currentPath = [...currentPath, folderName];
        this.debug(`Processing folder: ${PstUtils.buildFolderPath(currentPath)}`);
      }

      // Process tasks in current folder
      await this.processTasksInFolder(folder, currentPath, result, options);

      // Process subfolders
      if (folder.hasSubfolders) {
        const childFolders = folder.getSubFolders();
        for (const childFolder of childFolders) {
          // Check limit before processing subfolder (silent check)
          if (options.maxTasks && result.totalTasksProcessed >= options.maxTasks) {
            return;
          }

          await this.processFolderRecursively(childFolder, currentPath, result, options);
        }
      }

    } catch (error: any) {
      const errorMessage = `Error processing folder ${PstUtils.buildFolderPath(currentPath)}: ${error.message}`;
      this.error(errorMessage);
      result.errors.push(errorMessage);
      result.totalErrors++;
    }
  }

  private async processTasksInFolder(
    folder: PSTFolder,
    folderPath: string[],
    result: PstTaskExportResult,
    options: PstTaskExportOptions
  ): Promise<void> {
    if (folder.contentCount === 0) {
      return;
    }

    try {
      let task: PSTTask | null = folder.getNextChild();

      while (task != null) {
        try {
          // Only process if it's actually a task
          if (task.messageClass === 'IPM.Task') {
            result.totalTasksProcessed++;

            if (PstUtils.shouldExportTask(task, options)) {
              await this.processSingleTask(task, folderPath, result, options);
            } else {
              result.totalTasksSkipped++;
              const skipReason = PstUtils.getSkipReason(task, options);
              this.log(`⏭️ SKIPPED task: "${task.subject || 'Untitled'}" - Reason: ${skipReason}`);
              this.debug(`  Folder: ${PstUtils.buildFolderPath(folderPath)}`);
              this.debug(`  Message class: ${task.messageClass}`);
              this.debug(`  Subject: "${task.subject}"`);
              this.debug(`  Task status: ${task.taskStatus}`);
            }
          }

          // Respect max tasks limit
          if (options.maxTasks && result.totalTasksProcessed >= options.maxTasks) {
            this.log(`🛑 Reached maximum task limit (${options.maxTasks}), stopping export`);
            break;
          }

          task = folder.getNextChild();

        } catch (error: any) {
          const errorMessage = `Error processing individual task: ${error.message}`;
          this.error(errorMessage);
          result.errors.push(errorMessage);
          result.totalErrors++;

          // Continue with next task
          try {
            task = folder.getNextChild();
          } catch (nextError: any) {
            this.error(`Error getting next task: ${nextError.message}`);
            break;
          }
        }
      }

    } catch (error: any) {
      const errorMessage = `Error processing tasks in folder ${PstUtils.buildFolderPath(folderPath)}: ${error.message}`;
      this.error(errorMessage);
      result.errors.push(errorMessage);
      result.totalErrors++;
    }
  }

  private async processSingleTask(
    pstTask: PSTTask,
    folderPath: string[],
    result: PstTaskExportResult,
    options: PstTaskExportOptions
  ): Promise<void> {
    try {
      // Extract task data
      const pstTaskDto = await this.extractTaskData(pstTask, folderPath);

      this.debug(`Exporting task: ${pstTaskDto.title}`);

      if (!options.dryRun) {
        // Save the task
        await this.saveTask(pstTaskDto);
      }

      result.totalTasksExported++;
      this.log(`${options.dryRun ? '🔍 [DRY RUN] ' : '📝 '}Exported task: ${pstTaskDto.title}`);

    } catch (error: any) {
      const errorMessage = `Error exporting task "${pstTask.subject}": ${error.message}`;
      this.error(errorMessage);
      result.errors.push(errorMessage);
      result.totalErrors++;
    }
  }

  /**
   * Extracts task data from PST task object
   * This function now extracts RTF body posts (converted to HTML) and collects attachments (raw)
   */
  private async extractTaskData(pstTask: PSTTask, folderPath: string[]): Promise<PstTaskDto> {
    const title = PstUtils.sanitizeTaskTitle(pstTask.subject);
    const category = PstUtils.extractCategoryFromFolderPath(folderPath);
    const dueDate = PstUtils.formatDateToISOString(pstTask.taskDueDate);
    const completed = PstUtils.mapTaskStatusToCompleted(pstTask.taskStatus);
    const dateCompleted = completed ? PstUtils.formatDateToISOString(pstTask.taskDateCompleted) : undefined;

    // DEBUG logging
    if (this.verbose) {
      this.debug(`Task "${title}" - Folder path: [${folderPath.join(' > ')}] → Category: "${category || '(empty)'}"`);
    }

    // Build initial DTO
    const dto = new PstTaskDto({
      title,
      category,
      dueDate,
      completed,
      dateCompleted,
      sourceFolderPath: PstUtils.buildFolderPath(folderPath),
      originalTaskStatus: pstTask.taskStatus,
      percentComplete: pstTask.percentComplete
    });

    // ---------------- RTF BODY PROCESSING ----------------
    try {
      // Try multiple possible properties for RTF body provided by PST library
      let rtfBuffer: Buffer | undefined = undefined;

      if ((pstTask as any).bodyRtfBuffer && Buffer.isBuffer((pstTask as any).bodyRtfBuffer)) {
        rtfBuffer = (pstTask as any).bodyRtfBuffer;
      } else if ((pstTask as any).bodyRTF && typeof (pstTask as any).bodyRTF === 'string') {
        rtfBuffer = Buffer.from((pstTask as any).bodyRTF, 'utf8');
      } else if ((pstTask as any).bodyRtf && typeof (pstTask as any).bodyRtf === 'string') {
        rtfBuffer = Buffer.from((pstTask as any).bodyRtf, 'utf8');
      } else if ((pstTask as any).rtf && typeof (pstTask as any).rtf === 'string') {
        rtfBuffer = Buffer.from((pstTask as any).rtf, 'utf8');
      } else if (typeof (pstTask as any).getRtf === 'function') {
        try {
          const maybe = (pstTask as any).getRtf();
          if (maybe) {
            rtfBuffer = Buffer.isBuffer(maybe) ? maybe : Buffer.from(String(maybe), 'utf8');
          }
        } catch (e) {
          // ignore
        }
      }

      if (rtfBuffer && rtfBuffer.length > 0) {
        const rtfText = rtfBuffer.toString('utf8');
        const segments = this.rtfService.splitRtfIntoPosts(rtfText);

        const tempTaskId = `${this.sanitizeForFilename(title || 'task')}_${Date.now()}`;

        const posts: Array<{ description: string; attachments: AttachmentMeta[] }> = [];

        for (let i = 0; i < segments.length; i++) {
          const html = await this.rtfService.convertRtfStringToHtml(tempTaskId, i, segments[i]);
          posts.push({ description: html, attachments: [] });
        }

        // Attach posts to DTO
        // We add posts directly to the dto. If PstTaskDto doesn't include posts, this will add it dynamically.
        (dto as any).posts = posts;
      } else {
        // No RTF found: attach empty post to keep consistent shape
        (dto as any).posts = [{ description: '', attachments: [] }];
      }
    } catch (err: any) {
      this.debug(`RTF processing failed for task "${title}": ${err.message}`);
      (dto as any).posts = [{ description: '', attachments: [] }];
    }

    // ---------------- ATTACHMENTS EXTRACTION (raw) ----------------
    try {
      const rawAttachments: Array<{ fileName: string; data: Buffer }> = [];

      // Best-effort: detect attachments array or method on pstTask
      const possibleAttachments = (pstTask as any).attachments || (pstTask as any).attachmentsList || null;
      if (Array.isArray(possibleAttachments) && possibleAttachments.length > 0) {
        for (let i = 0; i < possibleAttachments.length; i++) {
          const a = possibleAttachments[i];
          const fileName =
            a.fileName ||
            a.longFileName ||
            a.displayName ||
            a.name ||
            `attachment_${i}`;

          let data: Buffer | undefined;
          if (Buffer.isBuffer(a.data)) {
            data = a.data;
          } else if (a.data && typeof a.data === 'string') {
            // base64 or text
            // try base64 decode, else utf8
            try {
              data = Buffer.from(a.data, 'base64');
            } catch {
              data = Buffer.from(a.data, 'utf8');
            }
          } else if (typeof a.getData === 'function') {
            try {
              const out = a.getData();
              data = Buffer.isBuffer(out) ? out : Buffer.from(String(out), 'utf8');
            } catch {
              // ignore
            }
          } else if (a.raw && Buffer.isBuffer(a.raw)) {
            data = a.raw;
          }

          if (data) {
            rawAttachments.push({ fileName, data });
          }
        }
      } else if (typeof (pstTask as any).getAttachments === 'function') {
        // some libraries expose a getter
        try {
          const arr = (pstTask as any).getAttachments();
          if (Array.isArray(arr)) {
            for (let i = 0; i < arr.length; i++) {
              const a = arr[i];
              const fileName = a.fileName || a.name || `attachment_${i}`;
              let data: Buffer | undefined;
              if (Buffer.isBuffer(a.data)) data = a.data;
              else if (a.content && typeof a.content === 'string') {
                try {
                  data = Buffer.from(a.content, 'base64');
                } catch {
                  data = Buffer.from(a.content, 'utf8');
                }
              } else if (typeof a.getData === 'function') {
                const out = a.getData();
                data = Buffer.isBuffer(out) ? out : Buffer.from(String(out), 'utf8');
              }
              if (data) rawAttachments.push({ fileName, data });
            }
          }
        } catch {
          // ignore
        }
      }

      // Attach raw attachments array to DTO for saveTask to persist to disk
      if (rawAttachments.length > 0) {
        (dto as any)._attachmentsRaw = rawAttachments;
      }
    } catch (err: any) {
      this.debug(`Attachment extraction failed for task "${title}": ${err.message}`);
      // don't throw; attachments can be optional
    }

    return dto;
  }

  /**
   * Saves a single task to the file system
   * Format: /data/[PST_FILENAME_WITHOUT_EXTENSION]/[SANITIZED_TASK_CATEGORY]/[SANITIZED_TASK_TITLE].json
   * This function now also persists attachments present on dto._attachmentsRaw and updates posts accordingly
   */
  private async saveTask(pstTaskDto: PstTaskDto): Promise<void> {
    try {
      // Get PST filename without extension
      const pstBaseName = path.basename(this.currentPstFilePath, '.pst');

      // Sanitize category and title for filesystem
      const sanitizedCategory = this.sanitizeForFilename(pstTaskDto.category || 'Uncategorized');
      const sanitizedTitle = this.sanitizeForFilename(pstTaskDto.title);

      // Build directory path: /data/[PST_FILENAME]/[CATEGORY]/
      const baseDir = path.join(process.cwd(), 'data', pstBaseName, sanitizedCategory);

      // Create directory if it doesn't exist
      if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
        this.debug(`Created directory: ${baseDir}`);
      }

      // If DTO has raw attachments, persist them into a attachments subfolder
      const attachmentsMeta: AttachmentMeta[] = [];
      const rawAttachments = (pstTaskDto as any)._attachmentsRaw as Array<{ fileName: string; data: Buffer }> | undefined;

      if (Array.isArray(rawAttachments) && rawAttachments.length > 0) {
        const attachmentsDirName = `${sanitizedTitle}_attachments`;
        const attachmentsDir = path.join(baseDir, attachmentsDirName);
        if (!fs.existsSync(attachmentsDir)) fs.mkdirSync(attachmentsDir, { recursive: true });

        for (let i = 0; i < rawAttachments.length; i++) {
          const att = rawAttachments[i];
          const safeFileName = this.sanitizeForFilename(att.fileName || `attachment_${i}`);
          // Keep extension if present in original name
          const ext = path.extname(att.fileName || '') || '';
          const finalName = `${safeFileName}${ext}`;
          const filePath = path.join(attachmentsDir, finalName);

          // Ensure unique file name
          let uniquePath = filePath;
          let counter = 1;
          while (fs.existsSync(uniquePath)) {
            uniquePath = path.join(attachmentsDir, `${safeFileName}_${counter}${ext}`);
            counter++;
            if (counter > 1000) break;
          }

          fs.writeFileSync(uniquePath, att.data);

          attachmentsMeta.push({
            title: finalName,
            fileName: finalName,
            fileExtension: ext.replace('.', ''),
            filePath: uniquePath,
            base64Data: att.data.toString('base64')
          });
        }
      }

      // Map attachments into posts: preserve order. If mapping info is not available,
      // attach all attachments to first post. If no posts exist, create one.
      const posts = (pstTaskDto as any).posts as Array<{ description: string; attachments: AttachmentMeta[] }> | undefined;
      if (posts && posts.length > 0) {
        if (attachmentsMeta.length > 0) {
          // Simple default mapping: push all attachments into first post's attachments
          posts[0].attachments = posts[0].attachments ? posts[0].attachments.concat(attachmentsMeta) : attachmentsMeta;
        }
      } else {
        // No posts present: create a default post with attachments
        (pstTaskDto as any).posts = [{ description: '', attachments: attachmentsMeta }];
      }

      // Build full file path with duplicate handling
      const filename = this.getUniqueFilename(baseDir, sanitizedTitle, '.json');
      const fullPath = path.join(baseDir, filename);

      // Serialize DTO to JSON
      const jsonContent = JSON.stringify(pstTaskDto, null, 2);

      // Write to file
      fs.writeFileSync(fullPath, jsonContent, 'utf8');

      this.debug(`Task saved to: ${fullPath}`);

    } catch (error: any) {
      throw new Error(`Failed to save task to file system: ${error.message}`);
    }
  }

  private async cleanupOutputFolder(): Promise<void> {
    try {
      const pstBaseName = path.basename(this.currentPstFilePath, '.pst');
      const outputDir = path.join(process.cwd(), 'data', pstBaseName);

      if (fs.existsSync(outputDir)) {
        this.debug(`Cleaning up existing output folder: ${outputDir}`);
        fs.rmSync(outputDir, { recursive: true, force: true });
        this.debug(`Deleted folder: ${outputDir}`);
      }
    } catch (error: any) {
      this.error(`Failed to cleanup output folder: ${error.message}`);
      // Don't throw - continue processing even if cleanup fails
    }
  }

  private getUniqueFilename(directory: string, baseName: string, extension: string): string {
    let filename = `${baseName}${extension}`;
    let fullPath = path.join(directory, filename);
    let counter = 1;

    while (fs.existsSync(fullPath)) {
      filename = `${baseName}_${counter}${extension}`;
      fullPath = path.join(directory, filename);
      counter++;

      if (counter > 1000) {
        this.error(`Too many duplicate files for base name: ${baseName}`);
        filename = `${baseName}_${Date.now()}${extension}`;
        break;
      }
    }

    if (counter > 1) {
      this.debug(`File already exists, using unique filename: ${filename}`);
    }

    return filename;
  }

  private sanitizeForFilename(input: string): string {
    if (!input || input.trim().length === 0) {
      return 'Untitled';
    }

    return input
      .trim()
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .substring(0, 200)
      .replace(/\.+$/, '')
      || 'Sanitized_Name';
  }
}
export default PstTaskExportService;
