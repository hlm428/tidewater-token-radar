import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildDossier } from './vendor/makefun-board.ts';

interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  is_watchlist: boolean;
  implied_value_usd: number;
  implied_to_tvl: number;
  breakdown: Record<string, unknown>;
  farm_steps: string[];
  farm_meta: Record<string, string>;
}

interface ModelOutput {
  meta: Record<string, unknown>;
  fit: Record<string, unknown>;
  validation: Record<string, unknown>;
  board: BoardRow[];
}

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { inputPath: string; outputDir: string } {
  let inputArg: string | null = null;
  let outputArg: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' && i + 1 < argv.length) {
      inputArg = argv[++i]!;
    } else if (a === '--output' && i + 1 < argv.length) {
      outputArg = argv[++i]!;
    }
  }

  let inputPath: string;
  if (inputArg) {
    inputPath = resolve(inputArg);
  } else if (process.env.MAKEFUN_INPUT) {
    inputPath = resolve(process.env.MAKEFUN_INPUT);
  } else if (existsSync('/input/snapshot.json')) {
    inputPath = '/input/snapshot.json';
  } else {
    inputPath = join(ROOT_DIR, 'input', 'snapshot.json');
  }

  const outputDir = outputArg
    ? resolve(outputArg)
    : process.env.MAKEFUN_OUTPUT_DIR
      ? resolve(process.env.MAKEFUN_OUTPUT_DIR)
      : '/output';

  return { inputPath, outputDir };
}

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function copyTreeClean(srcDir: string, dstDir: string, filterFn?: (name: string) => boolean): void {
  if (existsSync(dstDir)) {
    rmSync(dstDir, { recursive: true, force: true });
  }
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => byCodeUnit(a.name, b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (filterFn && !filterFn(entry.name)) continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeClean(srcPath, dstPath, filterFn);
    } else if (entry.isFile()) {
      copyFileSync(srcPath, dstPath);
    }
  }
}

function evaluateWithDashboardModel(snapshot: Snapshot): ModelOutput {
  const modelPath = join(ROOT_DIR, 'dashboard', 'model.js');
  const modelSource = readFileSync(modelPath, 'utf8');
  const sandbox: Record<string, unknown> = {};
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  runInNewContext(modelSource, sandbox, { filename: 'dashboard/model.js' });
  const api = sandbox.TidewaterModel as { evaluateSnapshot: (snap: Snapshot) => ModelOutput } | undefined;
  if (!api || typeof api.evaluateSnapshot !== 'function') {
    throw new Error('dashboard/model.js did not expose TidewaterModel.evaluateSnapshot');
  }
  return api.evaluateSnapshot(snapshot);
}

function main(): void {
  const { inputPath, outputDir } = parseArgs(process.argv.slice(2));
  const snapshotRaw = readFileSync(inputPath, 'utf8');
  const snapshot = JSON.parse(snapshotRaw) as Snapshot;

  const evaluated = evaluateWithDashboardModel(snapshot);

  // Sanity assertions before writing outputs
  const wlSet = new Set(snapshot.watchlist);
  const covered = evaluated.board.filter((r) => wlSet.has(r.slug)).length;
  if (covered !== wlSet.size) {
    throw new Error(`Watchlist coverage mismatch: ${covered}/${wlSet.size}`);
  }
  for (let i = 0; i < evaluated.board.length; i++) {
    const r = evaluated.board[i]!;
    if (r.rank !== i + 1) throw new Error(`Rank sequence broken at index ${i}: ${r.rank}`);
    if (i > 0 && r.implied_value_usd > evaluated.board[i - 1]!.implied_value_usd) {
      throw new Error(`Implied value increased at rank ${r.rank}`);
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      throw new Error(`Invalid farm_steps length for ${r.slug}: ${r.farm_steps.length}`);
    }
    for (const step of r.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) {
        throw new Error(`Farm step length ${len} out of [20, 600] for ${r.slug}`);
      }
    }
  }

  mkdirSync(outputDir, { recursive: true });

  // 1. Write /output/board.json
  const boardDoc = {
    schema: 'tidewater/board/v1',
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    universe: evaluated.meta,
    model_fit: evaluated.fit,
    validation: evaluated.validation,
    rows: evaluated.board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      implied_value_usd: r.implied_value_usd,
      farm_steps: r.farm_steps,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      is_watchlist: r.is_watchlist,
      implied_to_tvl: Number(r.implied_to_tvl.toFixed(4)),
      breakdown: r.breakdown,
      farm_meta: r.farm_meta,
    })),
  };
  writeFileSync(join(outputDir, 'board.json'), JSON.stringify(boardDoc, null, 2) + '\n', 'utf8');

  // 2. Write /output/data.js beside /output/dashboard/ so dashboard/ stays under 64 KB
  const dataPayload = 'window.TIDEWATER_SNAPSHOT = ' + JSON.stringify(snapshot) + ';\n';
  writeFileSync(join(outputDir, 'data.js'), dataPayload, 'utf8');

  // 3. Copy dashboard/ to /output/dashboard/
  copyTreeClean(join(ROOT_DIR, 'dashboard'), join(outputDir, 'dashboard'));

  // 4. Copy screenshots/ to /output/screenshots/
  const srcShots = join(ROOT_DIR, 'screenshots');
  const dstShots = join(outputDir, 'screenshots');
  const hasShots = existsSync(srcShots) && readdirSync(srcShots).some((f) => /\.(png|jpe?g)$/i.test(f) && !f.startsWith('.'));
  if (hasShots) {
    copyTreeClean(srcShots, dstShots, (name) => /\.(png|jpe?g)$/i.test(name));
    // 5. Write /output/dossier.json using vendor/makefun-board.ts
    const dossierBytes = buildDossier(outputDir, { text_max_bytes: 65536 });
    writeFileSync(join(outputDir, 'dossier.json'), dossierBytes);
  }
}

main();
