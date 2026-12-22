import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { logger } from '@/lib/logger';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * PATCH /api/repositories/:id — activate or deactivate a repository.
 * Inactive repositories are hidden from webhook-triggered reviews' stats but
 * keep their history.
 */
export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();
    const { isActive } = body;

    if (typeof isActive !== 'boolean') {
      return NextResponse.json({ error: 'Field "isActive" must be a boolean' }, { status: 400 });
    }

    const existing = await db.repository.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: 'Repository not found' }, { status: 404 });
    }

    const updated = await db.repository.update({
      where: { id },
      data: { isActive },
    });

    return NextResponse.json({
      message: `Repository ${isActive ? 'activated' : 'deactivated'}`,
      repository: { id: updated.id, isActive: updated.isActive },
    });
  } catch (error) {
    logger.error('Failed to update repository', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * DELETE /api/repositories/:id — remove a repository record.
 * Guarded: repositories with review history are rejected (deleting would
 * cascade-delete every review). Deactivate instead to keep history.
 */
export async function DELETE(
  request: NextRequest,
  { params }: RouteContext
) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const { id } = await params;
    const existing = await db.repository.findUnique({
      where: { id },
      include: { _count: { select: { reviews: true } } },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Repository not found' }, { status: 404 });
    }

    if (existing._count.reviews > 0) {
      return NextResponse.json(
        {
          error: `This repository has ${existing._count.reviews} review(s). Deleting it would also delete all review history. Deactivate it instead.`,
        },
        { status: 409 }
      );
    }

    await db.repository.delete({ where: { id } });

    return NextResponse.json({ message: 'Repository deleted' });
  } catch (error) {
    logger.error('Failed to delete repository', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
