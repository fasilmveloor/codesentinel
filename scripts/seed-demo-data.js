/**
 * Seeds the CodeSentinel database with realistic sample data for UI evaluation.
 * Idempotent: skips if sample repositories already exist.
 * Usage: DATABASE_URL=... node scripts/seed-demo-data.js
 */
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const SAMPLE = [
  {
    repo: { platform: 'github', owner: 'acme', name: 'payment-gateway', fullName: 'acme/payment-gateway' },
    reviews: [
      {
        prNumber: 142, prTitle: 'Add idempotency keys to charge endpoint', prAuthor: 'mkoval',
        status: 'completed', overallScore: 'request_changes',
        summary: 'Solid implementation of idempotency for the charge endpoint, but the key lookup is not race-safe under concurrent requests. Two issues found around TTL handling and index usage.',
        tokensUsed: 8421, modelUsed: 'glm-4.6',
        comments: [
          { filePath: 'src/api/charges.ts', line: 47, severity: 'error', body: 'Idempotency key lookup and insert are not atomic. Two concurrent requests with the same key can both miss the lookup and double-charge. Use a unique constraint on idempotency_key plus INSERT ... ON CONFLICT.' },
          { filePath: 'src/api/charges.ts', line: 63, severity: 'warning', body: 'TTL of 24h is hardcoded. Config-heavy merchants may replay after expiry; make it configurable via CHARGE_TTL_HOURS.' },
          { filePath: 'src/db/migrations/014_add_idempotency.ts', line: 12, severity: 'info', body: 'Consider a partial index (WHERE status = \'pending\') to keep the lookup fast as the table grows.' },
        ],
      },
      {
        prNumber: 139, prTitle: 'Refactor webhook retry logic with exponential backoff', prAuthor: 'jdoe',
        status: 'completed', overallScore: 'approve',
        summary: 'Clean refactor. Retry schedule is now exponential with jitter, dead-letter handling added. One minor naming suggestion.',
        tokensUsed: 5210, modelUsed: 'glm-4.6',
        comments: [
          { filePath: 'src/webhooks/retry.ts', line: 22, severity: 'info', body: 'Nice use of full jitter. Suggest renaming computeDelay to computeBackoffDelay for clarity since it encodes schedule semantics.' },
        ],
      },
      {
        prNumber: 136, prTitle: 'Fix rounding drift on partial refunds', prAuthor: 'jdoe',
        status: 'completed', overallScore: 'approve',
        summary: 'Correct fix using integer minor units throughout. Verified edge cases: zero refund, refund exceeding remaining balance, currency with 0 decimals.',
        tokensUsed: 4388, modelUsed: 'glm-4.6',
        comments: [],
      },
    ],
  },
  {
    repo: { platform: 'github', owner: 'acme', name: 'admin-dashboard', fullName: 'acme/admin-dashboard' },
    reviews: [
      {
        prNumber: 88, prTitle: 'Migrate user table component to TanStack Table', prAuthor: 'asilva',
        status: 'completed', overallScore: 'comment',
        summary: 'Migration is functionally complete. Sorting state is not persisted per-user yet, which changes behavior from the old component.',
        tokensUsed: 6930, modelUsed: 'glm-4.6',
        comments: [
          { filePath: 'src/components/users-table.tsx', line: 118, severity: 'warning', body: 'Column sort state is now component-local; the previous table persisted it in localStorage. Decide whether that regression is intended.' },
          { filePath: 'src/components/users-table.tsx', line: 41, severity: 'info', body: 'getFacetedMinMaxValues is imported but unused.' },
        ],
      },
      {
        prNumber: 85, prTitle: 'Add audit log for role changes', prAuthor: 'asilva',
        status: 'failed', overallScore: null,
        summary: null,
        tokensUsed: 1204, modelUsed: 'glm-4.6',
        comments: [],
      },
    ],
  },
  {
    repo: { platform: 'gitlab', owner: 'acme', name: 'infra-automation', fullName: 'acme/infra-automation' },
    reviews: [
      {
        prNumber: 57, prTitle: 'Rotate deploy keys and tighten CI runner allowlist', prAuthor: 'lwang',
        status: 'reviewing', overallScore: null,
        summary: null, tokensUsed: null, modelUsed: null,
        comments: [],
      },
      {
        prNumber: 54, prTitle: 'Pin terraform provider versions in all modules', prAuthor: 'lwang',
        status: 'pending', overallScore: null,
        summary: null, tokensUsed: null, modelUsed: null,
        comments: [],
      },
    ],
  },
];

async function main() {
  const existing = await prisma.repository.count();
  if (existing > 0) {
    console.log(`Skipping seed: ${existing} repositories already exist.`);
    return;
  }
  let reviewCount = 0, commentCount = 0;
  const now = Date.now();
  for (const entry of SAMPLE) {
    const repo = await prisma.repository.create({ data: entry.repo });
    for (const r of entry.reviews) {
      const createdAt = new Date(now - (reviewCount + 1) * 7.5 * 3600 * 1000);
      const review = await prisma.review.create({
        data: {
          repositoryId: repo.id,
          platform: repo.platform,
          prNumber: r.prNumber,
          prTitle: r.prTitle,
          prAuthor: r.prAuthor,
          prUrl: `${repo.platform === 'github' ? 'https://github.com/' : 'https://gitlab.com/'}${repo.fullName}/-/pull/${r.prNumber}`,
          status: r.status,
          overallScore: r.overallScore,
          summary: r.summary,
          tokensUsed: r.tokensUsed,
          modelUsed: r.modelUsed,
          agentSteps: JSON.stringify([
            { step: 1, tool: 'get_diff', description: 'Fetched PR diff and metadata' },
            { step: 2, tool: 'get_file', description: 'Read changed files for context' },
            { step: 3, tool: 'search_pattern', description: 'Searched for related call sites' },
            { step: 4, tool: 'build_review', description: 'Assembled structured findings' },
          ]),
          createdAt,
          updatedAt: createdAt,
        },
      });
      reviewCount++;
      for (const c of r.comments) {
        await prisma.reviewComment.create({
          data: { reviewId: review.id, filePath: c.filePath, line: c.line, side: 'RIGHT', body: c.body, severity: c.severity, createdAt },
        });
        commentCount++;
      }
    }
  }
  console.log(`Seeded ${SAMPLE.length} repositories, ${reviewCount} reviews, ${commentCount} comments.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
