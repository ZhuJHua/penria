import type { Repositories } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { createSqliteAdminRepository } from "./admins";
import { createSqliteCommentRepository } from "./comments";
import { createSqliteMediaRepository } from "./media";
import { createSqliteMomentRepository } from "./moments";
import { createSqlitePageRepository } from "./pages";
import { createSqlitePostRepository } from "./posts";
import { createSqliteSettingsRepository } from "./settings";
import { createRunSqliteTx, getIdempotencyTx, setIdempotencyTx } from "./shared";
import { createSqliteTaxonomyRepository } from "./taxonomy";

export function createSqliteRepositories(db: PenriaDatabase): Repositories {
  const runTx = createRunSqliteTx(db);
  return {
    moments: createSqliteMomentRepository(db, runTx),
    pages: createSqlitePageRepository(db, runTx),
    posts: createSqlitePostRepository(db, runTx),
    media: createSqliteMediaRepository(db, runTx),
    settings: createSqliteSettingsRepository(db, runTx),
    taxonomy: createSqliteTaxonomyRepository(db, runTx),
    comments: createSqliteCommentRepository(db, runTx),
    idempotency: {
      get: async (scopeKey, now = new Date()) => getIdempotencyTx(db, scopeKey, now),
      set: async (record) => {
        setIdempotencyTx(db, record);
      },
    },
    admins: createSqliteAdminRepository(db, runTx),
  };
}
