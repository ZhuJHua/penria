import type { CustomFontSlotConfig } from "../../shared/schema";

export class DomainError<
  Code extends string = string,
  Status extends number = number,
> extends Error {
  constructor(
    readonly code: Code,
    readonly status: Status,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export class MomentConflictError extends DomainError<"moment_conflict", 409> {
  constructor() {
    super("moment_conflict", 409, "Moment was modified concurrently");
  }
}

export class PostError extends DomainError<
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
  400 | 404 | 409 | 429 | 503
> {}

type CommentErrorCode =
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
  | "comment_already_processed";

export class CommentError extends DomainError<CommentErrorCode, 400 | 403 | 404 | 409 | 429> {
  constructor(
    code: CommentErrorCode,
    status: CommentError["status"],
    message: string,
    retryAfter?: number,
  ) {
    super(code, status, message, undefined, retryAfter);
  }
}

export class MediaUploadError extends DomainError<
  "file_too_large" | "invalid_image" | "media_deleting",
  400 | 409 | 413
> {}

export class MediaConflictError extends DomainError<"media_in_use", 409> {}

export class SearchUnavailableError extends DomainError<"search_unavailable", 503> {
  constructor(message = "Search service is temporarily unavailable") {
    super("search_unavailable", 503, message);
  }
}

export class SetupError extends DomainError<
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
  400 | 401 | 403 | 409 | 422 | 429 | 502 | 503
> {}

export class TaxonomyError extends DomainError<
  | "not_found"
  | "invalid_parent"
  | "category_cycle"
  | "category_max_depth"
  | "category_exists"
  | "tag_exists",
  400 | 404 | 409
> {}

type FontErrorCode =
  | "invalid_slot"
  | "file_too_large"
  | "invalid_font"
  | "split_failed"
  | "font_bundle_conflict"
  | "font_not_configured"
  | "static_font_weights"
  | "invalid_weight_range";

export class FontError extends DomainError<FontErrorCode, 400 | 404 | 409 | 413 | 422 | 500> {
  constructor(
    code: FontErrorCode,
    status: FontError["status"],
    message: string,
    readonly currentFont?: CustomFontSlotConfig | null,
  ) {
    super(code, status, message, { currentFont });
  }
}
