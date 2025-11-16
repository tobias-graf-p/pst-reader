// cli.ts
import path from 'path';
import PstTaskExportService from './src/services/pst-task-export.service';

function printUsage() {
    console.log(`
Usage: npx ts-node cli.ts <pstPath> [--dry-run] [--max-tasks N] [--verbose]

Examples:
  npx ts-node cli.ts testdata.pst
  npx ts-node cli.ts C:\\path\\to\\file.pst --dry-run --max-tasks 10 --verbose
`);
}

function parseArgs(argv: string[]) {
    if (argv.length <= 2) return null; // no args except node/ts-node/cli

    // collect non-flag first arg as pstPath (if present)
    let pstPath = argv[2] && !argv[2].startsWith('--') ? argv[2] : undefined;
    const flags = argv.slice((pstPath ? 3 : 2));

    const opts: {
        dryRun: boolean;
        verbose: boolean;
        maxTasks?: number;
    } = { dryRun: false, verbose: false };

    for (let i = 0; i < flags.length; i++) {
        const f = flags[i];
        if (f === '--dry-run') opts.dryRun = true;
        else if (f === '--verbose') opts.verbose = true;
        else if (f === '--help' || f === '-h') {
            printUsage();
            process.exit(0);
        } else if ((f === '--max-tasks' || f === '-m') && flags[i + 1]) {
            const n = Number(flags[i + 1]);
            if (!Number.isNaN(n) && n > 0) opts.maxTasks = n;
            i++; // skip value
        } else if (f.startsWith('--max-tasks=')) {
            const n = Number(f.split('=')[1]);
            if (!Number.isNaN(n) && n > 0) opts.maxTasks = n;
        } else {
            console.warn(`Unknown flag: ${f}`);
        }
    }

    return { pstPath, opts };
}

async function main() {
    const parsed = parseArgs(process.argv);
    if (parsed === null) {
        printUsage();
        process.exit(1);
    }

    const pstArg = parsed.pstPath || path.join(process.cwd(), 'testdata.pst');
    const pstPath = path.isAbsolute(pstArg) ? pstArg : path.resolve(process.cwd(), pstArg);

    const svc = new PstTaskExportService();

    console.log(`Starting PST export for: ${pstPath}`);
    if (parsed.opts.verbose) console.log('Options:', parsed.opts);

    try {
        const result = await svc.exportTasksFromPst(pstPath, {
            verbose: !!parsed.opts.verbose,
            dryRun: !!parsed.opts.dryRun,
            maxTasks: parsed.opts.maxTasks,
            skipEmptyTitles: false,
            titlePrefix: undefined
        });

        console.log('Export finished. Summary:');
        console.log(JSON.stringify(result, null, 2));
        process.exit(result.success ? 0 : 2);
    } catch (err: any) {
        console.error('Export failed:', err && err.stack ? err.stack : err);
        process.exit(1);
    }
}

main();
