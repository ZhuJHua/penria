import type { Moment, UpdateMomentInput } from "#shared/schema";

type Fields = Pick<Moment, "visibility" | "pinned" | "tags" | "contentMd">;

export function momentPatch(
  original: Fields & Pick<Moment, "updatedAt">,
  next: Fields,
): UpdateMomentInput {
  const patch: UpdateMomentInput = { expectedUpdatedAt: original.updatedAt };
  if (original.contentMd !== next.contentMd) patch.contentMd = next.contentMd;
  if (original.pinned !== next.pinned) patch.pinned = next.pinned;
  if (original.visibility !== next.visibility) patch.visibility = next.visibility;
  if (
    original.tags.length !== next.tags.length ||
    original.tags.some((tag, i) => tag !== next.tags[i])
  ) {
    patch.tags = next.tags;
  }
  return patch;
}
