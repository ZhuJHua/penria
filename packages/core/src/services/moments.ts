import { renderMomentMarkdown } from "@penria/editor/renderer";
import {
  type CreateMomentInput,
  createMomentSchema,
  type Moment,
  momentQuerySchema,
  type PublicMoment,
  type UpdateMomentInput,
  updateMomentSchema,
} from "@penria/schema";
import type { MomentRepository, MomentRow } from "../db/repositories/types";
import type { PublicReadCache } from "../providers/cache/read-cache";

function dto(row: MomentRow): Moment {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export class MomentService {
  constructor(
    private readonly moments: MomentRepository,
    private readonly cache: PublicReadCache,
    private readonly baseOrigin: string,
  ) {}
  async listPublic(
    query: unknown = {},
    viewer: { isAdmin?: boolean } = {},
  ): Promise<PublicMoment[]> {
    const rows = await this.moments.list({
      ...momentQuerySchema.parse(query),
      includePrivate: viewer.isAdmin,
    });
    return rows.map((row) => {
      const { contentMd, authorId, ...item } = dto(row);
      return item;
    });
  }
  async listAdmin(query: unknown = {}) {
    return (
      await this.moments.list({ ...momentQuerySchema.parse(query), includePrivate: true })
    ).map(dto);
  }
  async getAdminById(id: string) {
    const row = await this.moments.getById(id);
    return row ? dto(row) : null;
  }
  hasPublicMoments() {
    return this.moments.hasPublicMoments();
  }
  getLatestPublicAt(): Promise<string | null> {
    return this.cache.getOrLoad("moments", "latest-public-at", async () => {
      const latest = await this.moments.getLatestPublicAt();
      return latest ? latest.toISOString() : null;
    });
  }
  listDistinctPublicTags() {
    return this.moments.listDistinctPublicTags();
  }
  async create(authorId: string, raw: CreateMomentInput) {
    const input = createMomentSchema.parse(raw);
    const row = await this.moments.create(
      { ...input, authorId, contentHtml: renderMomentMarkdown(input.contentMd) },
      this.baseOrigin,
    );
    await this.cache.invalidate("moments", "navigation");
    return dto(row);
  }
  async update(id: string, raw: UpdateMomentInput) {
    const { expectedUpdatedAt, ...input } = updateMomentSchema.parse(raw);
    const row = await this.moments.update(
      id,
      {
        ...input,
        expectedUpdatedAt: expectedUpdatedAt ? new Date(expectedUpdatedAt) : undefined,
        contentHtml: input.contentMd ? renderMomentMarkdown(input.contentMd) : undefined,
      },
      this.baseOrigin,
    );
    if (!row) return null;
    await this.cache.invalidate("moments", "navigation");
    return dto(row);
  }
  async delete(id: string) {
    const deleted = await this.moments.delete(id, this.baseOrigin);
    if (deleted) await this.cache.invalidate("moments", "navigation");
    return deleted;
  }
}
