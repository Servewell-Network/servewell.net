// Tracked corrections to upstream English root glosses (bible/corrections/root-glosses.tsv).
// A correction applies only while upstream still has the recorded upstream value, so an upstream
// fix (or a different upstream change) is never silently overwritten; stale rows are reported.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface RootGlossCorrection {
  strongs: string;
  upstreamValue: string;
  correctedValue: string;
  reason: string;
  approved: string;
}

const COLUMNS = ['strongs', 'upstream_value', 'corrected_value', 'reason', 'approved'];

export const ROOT_GLOSS_CORRECTIONS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../bible/corrections/root-glosses.tsv');

export function parseRootGlossCorrections(text: string): RootGlossCorrection[] {
  const rows: RootGlossCorrection[] = [];
  let sawHeader = false;
  text.split('\n').forEach((line, index) => {
    if (!line.trim() || line.startsWith('#')) return;
    const cells = line.split('\t');
    if (!sawHeader) {
      if (cells.join('\t') !== COLUMNS.join('\t')) throw new Error(`root-glosses.tsv line ${index + 1}: expected header ${COLUMNS.join(', ')}`);
      sawHeader = true;
      return;
    }
    if (cells.length !== COLUMNS.length || cells.slice(0, 3).some(cell => !cell.trim())) {
      throw new Error(`root-glosses.tsv line ${index + 1}: expected ${COLUMNS.length} tab-separated columns with strongs, upstream_value, corrected_value`);
    }
    const [strongs, upstreamValue, correctedValue, reason, approved] = cells.map(cell => cell.trim());
    rows.push({ strongs, upstreamValue, correctedValue, reason, approved });
  });
  return rows;
}

export function createRootGlossCorrector(corrections: RootGlossCorrection[]) {
  const byStrongs = new Map(corrections.map(row => [row.strongs, row]));
  const applied = new Set<string>();
  return {
    correct(strongs: string, upstreamGloss: string): string {
      const row = byStrongs.get(strongs);
      if (!row || row.upstreamValue !== upstreamGloss) return upstreamGloss;
      applied.add(strongs);
      return row.correctedValue;
    },
    staleCorrections(): RootGlossCorrection[] {
      return corrections.filter(row => !applied.has(row.strongs));
    },
  };
}

export function loadRootGlossCorrector(filePath = ROOT_GLOSS_CORRECTIONS_PATH) {
  return createRootGlossCorrector(parseRootGlossCorrections(fs.readFileSync(filePath, 'utf8')));
}
