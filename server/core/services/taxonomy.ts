import type {
  CreateCategoryInput,
  CreateTagInput,
  UpdateCategoryInput,
  UpdateTagInput,
} from "../../../shared/schema";
import { buildCategoryTree } from "../db/repositories/helpers";
import type { TaxonomyRepository } from "../db/repositories/types";
import { TaxonomyError } from "../errors";
import type { ReadCache } from "../providers/cache/read-cache";
import type { PostService } from "./posts";

export class TaxonomyService {
  constructor(
    private readonly taxonomy: TaxonomyRepository,
    private readonly cache: ReadCache,
    private readonly posts: PostService,
  ) {}

  private async list(publishedOnly: boolean) {
    const [categories, tags] = await Promise.all([
      this.taxonomy.listCategoriesWithCounts({ publishedOnly }),
      this.taxonomy.listTagsWithCounts({ publishedOnly }),
    ]);
    return {
      categories,
      categoryTree: buildCategoryTree(categories),
      tags: publishedOnly ? tags.filter((tag) => tag.postCount > 0) : tags,
    };
  }

  async getPublic() {
    await this.posts.reconcileScheduledIfDue();
    return this.cache.getOrLoad("taxonomy", () => this.list(true));
  }

  listAdmin() {
    return this.list(false);
  }

  async createCategory(input: CreateCategoryInput) {
    const category = await this.taxonomy.createCategory(input);
    this.cache.clear();
    return category;
  }

  async updateCategory(id: string, input: UpdateCategoryInput) {
    const category = await this.taxonomy.updateCategory(id, input);
    if (!category) throw new TaxonomyError("not_found", 404, "Category not found");
    this.cache.clear();
    return category;
  }

  async deleteCategory(id: string) {
    if (!(await this.taxonomy.deleteCategory(id)))
      throw new TaxonomyError("not_found", 404, "Category not found");
    this.cache.clear();
  }

  async createTag(input: CreateTagInput) {
    const tag = await this.taxonomy.createTag(input);
    this.cache.clear();
    return tag;
  }

  async updateTag(id: string, input: UpdateTagInput) {
    const tag = await this.taxonomy.updateTag(id, input);
    if (!tag) throw new TaxonomyError("not_found", 404, "Tag not found");
    this.cache.clear();
    return tag;
  }

  async deleteTag(id: string) {
    if (!(await this.taxonomy.deleteTag(id)))
      throw new TaxonomyError("not_found", 404, "Tag not found");
    this.cache.clear();
  }
}
