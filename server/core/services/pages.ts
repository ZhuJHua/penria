import {
  type CreatePageInput,
  createPageSchema,
  type PageDto,
  type PublicPage,
  type UpdatePageInput,
  updatePageSchema,
} from "../../../shared/schema";
import type { PageRepository, PageRow } from "../db/repositories/types";
import { PostError } from "../errors";
import type { PublicReadCache } from "../providers/cache/read-cache";
import type { PostService } from "./posts";

function dto(row: PageRow): PageDto {
  return {
    ...row,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
export class PageService {
  constructor(
    private readonly pages: PageRepository,
    private readonly renderer: Pick<PostService, "renderPreview">,
    private readonly cache: PublicReadCache,
    private readonly baseOrigin: string,
  ) {}
  async listAdmin() {
    return (await this.pages.list()).map(dto);
  }
  async getAdminById(id: string) {
    const row = await this.pages.getById(id);
    return row ? dto(row) : null;
  }
  async getPublicBySlug(slug: string): Promise<PublicPage | null> {
    const row = await this.pages.getBySlug(slug);
    if (row?.status !== "published") return null;
    const { id, title, contentHtml, tocJson, allowComments, publishedAt, updatedAt } = dto(row);
    return { id, slug, title, contentHtml, tocJson, allowComments, publishedAt, updatedAt };
  }
  listNavPages() {
    return this.pages.listNavPages();
  }
  private async render(input: Pick<PageRow, "contentJson" | "title">) {
    const { html, toc, rendererVersion } = await this.renderer.renderPreview(
      input.contentJson,
      input.title,
    );
    return { contentHtml: html, tocJson: toc, rendererVersion };
  }
  async create(authorId: string, raw: CreatePageInput) {
    const input = createPageSchema.parse(raw);
    const row = await this.pages.create(
      {
        ...input,
        authorId,
        ...(await this.render(input)),
        publishedAt: input.status === "published" ? new Date() : null,
      },
      this.baseOrigin,
    );
    await this.cache.invalidate("pages", "navigation");
    return dto(row);
  }
  async update(id: string, raw: UpdatePageInput) {
    const { expectedVersion, ...patch } = updatePageSchema.parse(raw);
    const current = await this.pages.getById(id);
    if (!current) return null;
    const status = patch.status ?? current.status;
    const row = await this.pages.update(
      id,
      {
        ...patch,
        ...(await this.render({ ...current, ...patch })),
        publishedAt: status === "published" ? (current.publishedAt ?? new Date()) : null,
      },
      expectedVersion ?? current.version,
      this.baseOrigin,
    );
    if (!row) throw new PostError("version_conflict", 409, "Page was modified concurrently");
    await this.cache.invalidate("pages", "navigation");
    return dto(row);
  }
  async delete(id: string) {
    const deleted = await this.pages.delete(id, this.baseOrigin);
    if (deleted) await this.cache.invalidate("pages", "navigation");
    return deleted;
  }
}
