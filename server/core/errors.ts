import type { CustomFontSlotConfig } from "../../shared/schema";

export class MomentConflictError extends Error {
  readonly code = "moment_conflict";
  readonly status = 409;
  constructor() {
    super("Moment was modified concurrently");
  }
}

export class PostError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "title_required"
      | "invalid_password"
      | "invalid_slug"
      | "slug_conflict"
      | "conflict"
      | "version_conflict"
      | "draft_conflict"
      | "invalid_idempotency_key"
      | "idempotency_mismatch"
      | "idempotency_deleted"
      | "stale_tags"
      | "stale_media"
      | "invalid_media"
      | "invalid_category"
      | "schedule_time_past"
      | "rate_limited"
      | "service_busy",
    readonly status: 400 | 404 | 409 | 429 | 503,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export class CommentError extends Error {
  constructor(
    readonly code:
      | "post_not_found"
      | "comments_closed"
      | "parent_not_found"
      | "comment_not_found"
      | "email_required"
      | "spam_detected"
      | "invalid_form_token"
      | "submitted_too_fast"
      | "ip_blocked"
      | "rate_limited"
      | "turnstile_failed"
      | "comment_idempotency_mismatch"
      | "comment_already_processed",
    readonly status: 400 | 403 | 404 | 409 | 429,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export class MediaUploadError extends Error {
  constructor(
    readonly code: "file_too_large" | "invalid_image" | "media_deleting",
    readonly status: 400 | 409 | 413,
    message: string,
  ) {
    super(message);
  }
}

export class MediaConflictError extends Error {
  constructor(
    readonly code: "media_in_use",
    readonly status: 409,
    message: string,
  ) {
    super(message);
  }
}

export class SearchUnavailableError extends Error {
  readonly code = "search_unavailable" as const;
  readonly status = 503 as const;

  constructor(message = "Search service is temporarily unavailable") {
    super(message);
  }
}

export class SetupError extends Error {
  constructor(
    readonly code:
      | "setup_closed"
      | "invalid_token"
      | "rate_limited"
      | "setup_in_progress"
      | "env_locked"
      | "blocked_host"
      | "invalid_config"
      | "probe_failed"
      | "database_incompatible"
      | "site_required"
      | "admin_required"
      | "two_factor_secret_required",
    readonly status: 400 | 401 | 403 | 409 | 422 | 429 | 502 | 503,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export class TaxonomyError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "invalid_parent"
      | "category_cycle"
      | "category_max_depth"
      | "category_exists"
      | "tag_exists",
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

export class FontError extends Error {
  constructor(
    readonly code:
      | "invalid_slot"
      | "file_too_large"
      | "invalid_font"
      | "split_failed"
      | "font_bundle_conflict"
      | "font_not_configured"
      | "static_font_weights"
      | "invalid_weight_range",
    readonly status: 400 | 404 | 409 | 413 | 422 | 500,
    message: string,
    readonly currentFont?: CustomFontSlotConfig | null,
  ) {
    super(message);
  }
}
