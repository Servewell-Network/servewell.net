// @vitest-environment node

import * as fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

type VerseSpotCheck = {
  reference: string;
  file: string;
  snippetId: string;
  expectedEnglishHeadingsAndWords: unknown;
};

type BibleSpotCheckFixture = {
  generatedAt: string;
  source: string;
  spotChecks: VerseSpotCheck[];
};

function loadJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getSnippetEnglishHeadingsAndWords(chapterJson: unknown, snippetId: string): unknown {
  const source = chapterJson as {
    SnippetsAndExplanations?: Array<{ SnippetId?: string; EnglishHeadingsAndWords?: unknown }>;
  };

  if (!Array.isArray(source.SnippetsAndExplanations)) {
    throw new Error('Unexpected chapter JSON shape: SnippetsAndExplanations is missing');
  }

  const snippet = source.SnippetsAndExplanations.find((item) => item.SnippetId === snippetId);
  if (!snippet) {
    throw new Error(`Missing snippet ${snippetId}`);
  }

  return snippet.EnglishHeadingsAndWords;
}

describe('phasing bible spot checks', () => {
  const root = process.cwd();
  const fixturePath = path.join(root, 'test/fixtures/bible-spot-checks.json');
  const fixture = loadJson(fixturePath) as BibleSpotCheckFixture;
  const missingSources = fixture.spotChecks
    .map((check) => check.file)
    .filter((file, index, all) => all.indexOf(file) === index)
    .filter((file) => !fs.existsSync(path.join(root, file)));
  const hasCanonicalSource = missingSources.length === 0;

  it('contains configured verse checks', () => {
    expect(fixture.spotChecks.length).toBeGreaterThan(0);
  });

  if (!hasCanonicalSource) {
    it('skips exact-match checks when canonical source files are unavailable', () => {
      expect(missingSources.length).toBeGreaterThan(0);
    });
    return;
  }

  for (const check of fixture.spotChecks) {
    it(`matches EnglishHeadingsAndWords exactly for ${check.reference}`, () => {
      const chapterPath = path.join(root, check.file);
      const chapterJson = loadJson(chapterPath);
      // This checks our text. Alternate words are added to it, and change whenever bible/alternate-words.tsv is updated. Word ids have their own test.
      const items = getSnippetEnglishHeadingsAndWords(chapterJson, check.snippetId) as Record<string, unknown>[];
      const actual = items.map(({ Alternates: _alternates, WordId: _wordId, ...item }) => item);
      expect(actual).toEqual(check.expectedEnglishHeadingsAndWords);
    });
  }
});
