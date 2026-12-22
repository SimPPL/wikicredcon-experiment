import { NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import type { Article, ClaimGroup, ParticipantData } from '@/types';
import { computeCitationReliability, computeGranularMetrics } from '@/lib/metrics-computation';
import { curateClaimGroups } from '@/lib/claim-curation';
import { isAdmin } from '@/lib/admin-auth';
import { isDbConfigured, listParticipants, upsertParticipant } from '@/lib/db';

async function loadArticle(articleId: string, version: 'past' | 'current'): Promise<Article | null> {
  try {
    const filePath = path.join(process.cwd(), 'public', 'data', 'articles', `${articleId}-${version}.json`);
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content) as Article;
  } catch {
    return null;
  }
}

async function readData<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(path.join(process.cwd(), 'public', 'data', file), 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

// Rewrites every participant's stored metrics, so it needs the admin key.
export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Admin key required' }, { status: 401 });
  try {
    if (!isDbConfigured()) {
      return NextResponse.json(
        { error: 'Database not configured — set DATABASE_URL (Vercel Neon integration)' },
        { status: 503 }
      );
    }

    const rows = await listParticipants();
    const reliability = await readData<Record<string, number>>('domain-reliability.json', {});
    const results: Array<{ pid: string; sessions: Array<{ articleId: string; hadMetrics: boolean; nowHasMetrics: boolean; improvement: number | null }> }> = [];

    for (const row of rows) {
      const data: ParticipantData = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data as ParticipantData);
      if (!Array.isArray(data.sessions)) continue; // self-serve runs have no sessions
      let changed = false;

      const sessionResults: typeof results[0]['sessions'] = [];

      for (const session of data.sessions) {
        const pastArticle = await loadArticle(session.articleId, 'past');
        const currentArticle = await loadArticle(session.articleId, 'current');

        const hadMetrics = !!session.computedMetrics;

        if (pastArticle && currentArticle) {
          try {
            const claims = curateClaimGroups(
              await readData<ClaimGroup[]>(`claims/${session.articleId}.json`, []), pastArticle.title);
            const metrics = computeGranularMetrics(session, pastArticle, currentArticle, claims);
            metrics.averageCitationReliability = computeCitationReliability(metrics, reliability);
            session.computedMetrics = metrics;
            changed = true;
            sessionResults.push({
              articleId: session.articleId,
              hadMetrics,
              nowHasMetrics: true,
              improvement: session.computedMetrics.improvementOverBaseline,
            });
          } catch {
            sessionResults.push({
              articleId: session.articleId,
              hadMetrics,
              nowHasMetrics: false,
              improvement: null,
            });
          }
        } else {
          sessionResults.push({
            articleId: session.articleId,
            hadMetrics,
            nowHasMetrics: hadMetrics,
            improvement: session.computedMetrics?.improvementOverBaseline ?? null,
          });
        }
      }

      if (changed) {
        try {
          await upsertParticipant(data.participant.id, data);
        } catch (err) {
          console.error('Save failed for', data.participant.id, err);
        }
      }

      results.push({ pid: data.participant.id, sessions: sessionResults });
    }

    return NextResponse.json({ recomputed: results.length, results });
  } catch (error) {
    console.error('Recompute error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
