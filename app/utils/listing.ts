export function checkListingError(
  error: { statusCode?: number; statusMessage?: string } | undefined | null,
) {
  if (error) {
    throw createError({
      statusCode: error.statusCode ?? 500,
      statusMessage: error.statusMessage ?? "Failed to load",
      fatal: true,
    });
  }
}
