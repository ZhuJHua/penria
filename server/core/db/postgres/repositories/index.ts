import type { Repositories } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { createPostgresAdminRepository } from "./admins";
import { createPostgresCommentRepository } from "./comments";
import { createPostgresMediaRepository } from "./media";
import { createPostgresMomentRepository } from "./moments";
import { createPostgresPageRepository } from "./pages";
import { createPostgresPostRepository } from "./posts";
import { createPostgresSettingsRepository } from "./settings";
import { getIdempotencyTx, setIdempotencyTx } from "./shared";
import { createPostgresTaxonomyRepository } from "./taxonomy";

export function createPostgresRepositories(db: PenriaPostgresDatabase): Repositories {
  return {
    moments: createPostgresMomentRepository(db),
    pages: createPostgresPageRepository(db),
    posts: createPostgresPostRepository(db),
    media: createPostgresMediaRepository(db),
    settings: createPostgresSettingsRepository(db),
    taxonomy: createPostgresTaxonomyRepository(db),
    comments: createPostgresCommentRepository(db),
    idempotency: {
      get: (scopeKey, now = new Date()) => getIdempotencyTx(db, scopeKey, now),
      set: (record) => setIdempotencyTx(db, record),
    },
    admins: createPostgresAdminRepository(db),
  };
}
