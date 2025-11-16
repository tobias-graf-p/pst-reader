# PST Reader

A TypeScript command-line tool for exporting tasks from Microsoft Outlook PST files to JSON format. This tool extracts task data from PST files and saves them as individual JSON files organized by category.

## Installation

```bash
npm install
```

## Usage

### Basic Usage

Export all tasks from a PST file:
```bash
pst-reader tasks path/to/file.pst
```

### Running in Development

```bash
npx ts-node src/bin/pst-reader.cli.ts tasks path/to/file.pst --verbose
```

### Building for Production

```bash
npm run build
```

### Options

- `-p, --prefix <prefix>` - Only export tasks with titles starting with this prefix
- `--skip-empty` - Skip tasks with empty titles
- `--dry-run` - Dry run - don't actually export, just show what would be exported
- `--max-tasks <number>` - Maximum number of tasks to process (useful for testing)
- `-v, --verbose` - Enable verbose logging

### Examples

#### Export with filtering and preview
```bash
pst-reader tasks outlook.pst --prefix "Project:" --dry-run --verbose
```

#### Export limited tasks, skip empty titles
```bash
pst-reader tasks outlook.pst --max-tasks 50 --skip-empty --verbose
```

#### Export all tasks from a specific category
```bash
pst-reader tasks outlook.pst --prefix "Lead:" --verbose
```

## Output Structure

Tasks are exported to the following directory structure:
```
data/
└── [PST_FILENAME_WITHOUT_EXTENSION]/
    ├── [CATEGORY_1]/
    │   ├── Task_1_Title.json
    │   ├── Task_2_Title.json
    │   └── Task_2_Title_2.json      # Automatic suffix for duplicates
    ├── [CATEGORY_2]/
    │   └── Task_1_Title.json
    └── Uncategorized/               # Tasks without categories
        └── Task_1_Title.json
```

### JSON Format

Each task is saved as a JSON file containing:
```json
{
  "title": "Task Title",
  "category": "Project Tasks",
  "dueDate": "2023-12-31",
  "completed": true,
  "dateCompleted": "2023-12-30",
  "sourceFolderPath": "Top of Outlook data file > Tasks > Project Tasks",
  "originalTaskStatus": 2,
  "percentComplete": 100
}
```

## Project Structure

```
src/
├── pst-reader.cli.ts               # CLI entry point with Commander.js
├── services/
│   └── pst-task-export.service.ts  # Main PST processing and export service
├── models/
│   └── pst-task.dto.ts             # Task data transfer object
├── interfaces/
│   └── PstTaskExportOptions.ts     # TypeScript interfaces
└── utils/
    └── pst.utils.ts                # PST utility functions
```

## Dependencies

- **Commander.js**: CLI argument parsing and command structure (v11.1.0)
- **pst-extractor**: Microsoft Outlook PST file parsing (v1.11.0)
- **TypeScript**: Type safety and modern JavaScript features (v5.2.2)
- **ts-node**: Direct TypeScript execution without compilation

Here is a **clean, modern, professional README template** you can use for your PST → JSON + HTML + Attachments extractor.
This is a *format* you can fill in or copy-paste directly — structured, readable, and GitHub-optimized.

---

# 📦 PST Reader & Task Extractor

**Convert Outlook PST tasks into structured JSON with HTML rendering and embedded attachment extraction.**

A TypeScript-powered CLI tool that extracts Outlook Task items (IPM.Task) from PST files, decodes RTF bodies, splits them into posts, converts them to HTML, and extracts embedded attachments. Built for accuracy and compatibility with TipTap editors and large PST archives.

---

## ✨ Features

* Extract tasks from Microsoft Outlook PST files
* Parse and decode RTF task bodies (Outlook-specific RTF)
* Split content into posts (5+ blank paragraphs = new post)
* Convert each post to **clean HTML** using LibreOffice
* Extract embedded attachments (PDF, Office files, MSG emails, etc.)
* Save attachments both as files and base64 in JSON
* Generate one structured JSON file per task
* Organized folder output structure
* Full verbose debugging mode

---

## 📁 Project Structure

```
src/
├── cli.ts
├── services/
│   ├── pst-task-export.service.ts
│   ├── AttachmentService.ts
│   └── rtf/
│       └── RtfService.ts
├── dto/
│   └── pst-task.dto.ts
└── utils/
    └── pst.utils.ts
```

---

## 📥 Installation

```bash
npm install
```

### Requirement: LibreOffice

RTF → HTML conversion relies on **LibreOffice**.

Windows example:

```powershell
"C:\Program Files\LibreOffice\program\soffice.exe" --version
```

If the command prints a version, you're good.

---

## 🚀 Usage

### Extract tasks from a PST file

```bash
pst-reader tasks path/to/file.pst
```

### Development mode (without full build)

```bash
npx ts-node cli.ts path/to/file.pst --verbose
```

### Rebuild HTML + inject into existing JSON (optional script)

```bash
npx ts-node scripts/inject-html-to-json.ts
```

---

## ⚙️ CLI Options

| Flag                  | Description                                           |
| --------------------- | ----------------------------------------------------- |
| `-p, --prefix <text>` | Only export tasks whose title starts with this prefix |
| `--skip-empty`        | Skip tasks with empty titles                          |
| `--dry-run`           | Run extraction without writing files                  |
| `--max-tasks <n>`     | Limit how many tasks to process                       |
| `-v, --verbose`       | Enable debug logging                                  |

---

## 📂 Output Structure

```
data/
└── PST_FILENAME/
    ├── Category_1/
    │   └── Task_Title.json
    ├── Category_2/
    │   └── Another_Task.json
    └── Uncategorized/
        └── Untitled_Task.json
```

### JSON Format Example

```json
{
  "title": "Task 1a",
  "category": "Folder 1",
  "dueDate": "2025-03-12",
  "completed": false,
  "sourceFolderPath": "Top of Outlook data file > Tasks > Folder 1",
  "posts": [
    {
      "description": "<p>HTML content here</p>",
      "attachments": [
        {
          "fileName": "document.pdf",
          "mimeType": "application/pdf",
          "base64": "..."
        }
      ]
    }
  ],
  "attachments": []
}
```

---

## 🧩 Attachment Extraction

Attachments are stored:

```
output/[taskId]/attachments/
```

And embedded inside each post’s metadata.

Supports:

* PDFs
* Word/Excel/PowerPoint
* Embedded images
* Embedded `.msg` emails (fully preserved)
* Generic OLE objects

---

## 🎨 RTF → HTML Conversion

* Each RTF chunk is decoded
* Cleaned from Outlook-specific control codes
* Converted via LibreOffice:

```bash
"C:\Program Files\LibreOffice\program\soffice.exe" --headless --convert-to html --outdir tmp tmp/*.rtf
```

The HTML is then injected into the JSON output.

---

## 🧹 Cleanup Commands

Delete temporary and output files:

```powershell
Remove-Item -Recurse -Force .\tmp, .\output, .\data
```

Add ignored files:

```
tmp/
output/
data/
```

---

## 🖥️ Optional UI (TipTap Preview)

A minimal React UI (in `ui/`) can preview the exported HTML posts for visual validation.

Start UI:

```bash
cd ui
npm install
npm run dev
```

This UI ensures HTML formatting matches the original Outlook view.

---

## 🧪 Example PST Processing

```bash
pst-reader tasks testdata.pst --verbose
```

Output:

```
📂 PST file loaded
📝 Task 1a exported
📝 Task 1b exported
```

---

## 🛠 Dependencies

* pst-extractor
* LibreOffice
* TypeScript
* fs-extra
* commander.js
* iconv-lite (RTF cleanup)

---

## 📄 License

MIT (or whichever the repo uses)

---

If you want this **converted into a polished PR**, I can generate the PR description and commit messages too.

