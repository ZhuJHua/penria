import type { PostVisibility } from "@penria/schema";
import { Plus, RefreshCw } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import {
  type AdminMediaItem,
  adminApi,
  type CategoryTreeNode,
  type MediaSummary,
  type TagRecord,
} from "@/components/admin/api";
import {
  ALLOWED_IMAGE_MIME,
  flattenCategoryTree,
  generateShortIdSlug,
} from "@/components/admin/format";
import {
  Button,
  Checkline,
  Dialog,
  Field,
  FieldError,
  FieldLine,
  FormGroup,
  getFieldDescribedBy,
  Icon,
} from "@/components/ui";
import { type Locale, t } from "@/i18n";

export interface PostSettingsValues {
  visibility: PostVisibility;
  passwordProtected: boolean;
  slug: string;
  excerpt: string;
  cover: MediaSummary | null;
  categoryId: string | null;
  tags: TagRecord[];
  publishAt: string;
  allowComments: boolean;
  pinned: boolean;
}

interface PostSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  disabled?: boolean;
  reloadGen?: number;
  confirmProtection?: () => void;
  values: PostSettingsValues;
  categoryTree: CategoryTreeNode[];
  availableTags: TagRecord[];
  slugError: string | null;
  slugInputRef: RefObject<HTMLInputElement | null>;
  onChange: (patch: Partial<PostSettingsValues> & { accessPassword?: string | null }) => void;
  onTagCreated: (tag: TagRecord) => void;
}

export function PostSettingsDialog({
  open,
  onClose,
  locale,
  disabled = false,
  reloadGen = 0,
  values,
  confirmProtection,
  categoryTree,
  availableTags,
  slugError,
  slugInputRef,
  onChange,
  onTagCreated,
}: PostSettingsDialogProps) {
  const [password, setPassword] = useState("");
  useEffect(() => {
    if (!open) setPassword("");
  }, [open]);
  const [mediaItems, setMediaItems] = useState<AdminMediaItem[]>([]);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [newTagName, setNewTagName] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const reloadGenRef = useRef(reloadGen);
  reloadGenRef.current = reloadGen;
  const valuesRef = useRef(values);
  valuesRef.current = values;

  useEffect(() => {
    if (reloadGen === 0) return;
    setCoverBusy(false);
    setCoverError(null);
    setTagBusy(false);
    setTagError(null);
  }, [reloadGen]);

  useEffect(() => {
    if (!open) return;
    const capturedGen = reloadGenRef.current;
    adminApi
      .listMedia()
      .then((res) => {
        if (reloadGenRef.current !== capturedGen) return;
        setMediaItems(res.media.filter((item) => item.mimeType.startsWith("image/")));
      })
      .catch(() => null);
  }, [open]);

  const categoryOptions = useMemo(() => flattenCategoryTree(categoryTree), [categoryTree]);
  const selectedTagIds = useMemo(() => new Set(values.tags.map((item) => item.id)), [values.tags]);

  async function uploadCoverFile(file: File | undefined) {
    if (disabled || !file) return;
    if (!ALLOWED_IMAGE_MIME.has(file.type)) {
      setCoverError(t(locale, "errorGeneric"));
      return;
    }
    const capturedGen = reloadGenRef.current;
    setCoverBusy(true);
    setCoverError(null);
    try {
      const uploaded = await adminApi.uploadMedia(file);
      if (reloadGenRef.current !== capturedGen) return;
      setMediaItems((prev) => [uploaded, ...prev.filter((m) => m.id !== uploaded.id)]);
      onChange({
        cover: {
          id: uploaded.id,
          url: uploaded.url,
          originalName: uploaded.originalName,
          mimeType: uploaded.mimeType,
          width: uploaded.width,
          height: uploaded.height,
        },
      });
    } catch {
      if (reloadGenRef.current !== capturedGen) return;
      setCoverError(t(locale, "errorGeneric"));
    } finally {
      if (reloadGenRef.current === capturedGen) setCoverBusy(false);
    }
  }

  function toggleTag(tag: TagRecord) {
    if (disabled) return;
    if (selectedTagIds.has(tag.id)) {
      onChange({ tags: values.tags.filter((item) => item.id !== tag.id) });
    } else {
      onChange({ tags: [...values.tags, tag] });
    }
  }

  async function handleCreateInlineTag() {
    const clean = newTagName.trim().normalize("NFC");
    if (disabled || !clean || tagBusy) return;
    const existing = availableTags.find(
      (item) => item.name.toLocaleLowerCase() === clean.toLocaleLowerCase(),
    );
    if (existing) {
      if (!selectedTagIds.has(existing.id)) {
        onChange({ tags: [...values.tags, existing] });
      }
      setNewTagName("");
      setTagError(null);
      return;
    }

    const capturedGen = reloadGenRef.current;
    setTagBusy(true);
    setTagError(null);
    try {
      const { tag } = await adminApi.createTag({ name: clean });
      onTagCreated(tag);
      if (reloadGenRef.current !== capturedGen) return;
      onChange({ tags: [...valuesRef.current.tags, tag] });
      setNewTagName("");
    } catch {
      if (reloadGenRef.current !== capturedGen) return;
      setTagError(t(locale, "adminTagExistsError"));
    } finally {
      if (reloadGenRef.current === capturedGen) setTagBusy(false);
    }
  }

  const protectionFields = (
    <FormGroup legend={t(locale, "visibility")}>
      {confirmProtection && (
        <p role="alert" data-tone="error">
          {t(locale, "protectionConflict")}
        </p>
      )}
      <select
        id="edit-visibility"
        className="input"
        aria-label={t(locale, "visibility")}
        value={values.visibility}
        onChange={(event) => {
          const visibility = event.currentTarget.value as PostVisibility;
          if (visibility === "private") setPassword("");
          onChange(
            visibility === "private"
              ? { visibility, passwordProtected: false, accessPassword: null }
              : { visibility },
          );
        }}
      >
        <option value="public">{t(locale, "visibilityPublic")}</option>
        <option value="unlisted">{t(locale, "visibilityUnlisted")}</option>
        <option value="private">{t(locale, "visibilityPrivate")}</option>
      </select>
      <fieldset className="od-field" disabled={values.visibility === "private"}>
        <label htmlFor="new-access">{t(locale, "protectedPost")}</label>
        <input
          className="input"
          id="new-access"
          autoComplete="new-password"
          type="password"
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <div className="od-cluster">
          <Button
            disabled={!password.trim()}
            onClick={() => {
              onChange({ accessPassword: password.trim(), passwordProtected: true });
              setPassword("");
            }}
          >
            {t(locale, values.passwordProtected ? "replaceAccess" : "setAccess")}
          </Button>
          {values.passwordProtected && (
            <Button
              variant="quiet"
              onClick={() => {
                onChange({ accessPassword: null, passwordProtected: false });
                setPassword("");
              }}
            >
              {t(locale, "removeAccess")}
            </Button>
          )}
        </div>
      </fieldset>
      <p className="meta">{t(locale, "accessHint")}</p>
      {confirmProtection && (
        <Button disabled={!!password} onClick={confirmProtection}>
          {t(locale, "confirmProtection")}
        </Button>
      )}
    </FormGroup>
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(locale, "editorMetaTitle")}
      variant="drawer"
      initialFocusSelector={confirmProtection ? "#edit-visibility" : "#edit-category"}
    >
      <fieldset className="od-fieldset form-groups" disabled={disabled}>
        {confirmProtection && protectionFields}
        <FormGroup legend={t(locale, "editorMetaGroupTaxonomy")}>
          <Field label={t(locale, "editorMetaCategory")} htmlFor="edit-category">
            <select
              id="edit-category"
              value={values.categoryId ?? ""}
              onChange={(e) => onChange({ categoryId: e.currentTarget.value || null })}
            >
              <option value="">{t(locale, "uncategorized")}</option>
              {categoryOptions.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.pathLabel}
                </option>
              ))}
            </select>
          </Field>

          <fieldset className="tag-options">
            <legend className="field-label">{t(locale, "editorMetaTags")}</legend>
            <div className="od-cluster">
              {availableTags.map((tag) => (
                <Checkline
                  key={tag.id}
                  label={tag.name}
                  checked={selectedTagIds.has(tag.id)}
                  onChange={() => toggleTag(tag)}
                />
              ))}
            </div>
            <FieldLine style={{ marginBlockStart: 10 }}>
              <input
                type="text"
                className="input"
                maxLength={64}
                placeholder={t(locale, "adminNewTag")}
                value={newTagName}
                onChange={(e) => {
                  setNewTagName(e.currentTarget.value);
                  if (tagError) setTagError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleCreateInlineTag();
                  }
                }}
              />
              <Button
                disabled={tagBusy || !newTagName.trim()}
                onClick={() => void handleCreateInlineTag()}
              >
                <Icon icon={Plus} size={14} />
                {t(locale, "add")}
              </Button>
            </FieldLine>
            <FieldError>{tagError}</FieldError>
          </fieldset>
        </FormGroup>

        <FormGroup legend={t(locale, "editorMetaGroupAppearance")}>
          <Field
            label={t(locale, "editorMetaSlug")}
            htmlFor="edit-slug"
            hint={`/posts/${values.slug.trim() || "auto"} · ${t(locale, "editorMetaSlugHint")}`}
            error={slugError}
          >
            <FieldLine>
              <input
                ref={slugInputRef}
                id="edit-slug"
                className="slug"
                maxLength={120}
                spellCheck={false}
                autoComplete="off"
                value={values.slug}
                aria-invalid={slugError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("edit-slug", {
                  hint: true,
                  error: Boolean(slugError),
                })}
                onChange={(e) => onChange({ slug: e.currentTarget.value.toLowerCase() })}
              />
              <Button onClick={() => onChange({ slug: generateShortIdSlug() })}>
                <Icon icon={RefreshCw} size={14} />
                {t(locale, "editorMetaRandomSlug")}
              </Button>
            </FieldLine>
          </Field>

          <Field label={t(locale, "editorMetaExcerpt")} htmlFor="edit-excerpt">
            <textarea
              id="edit-excerpt"
              rows={3}
              maxLength={500}
              value={values.excerpt}
              onChange={(e) => onChange({ excerpt: e.currentTarget.value })}
            />
          </Field>

          <section
            aria-label={t(locale, "editorMetaCover")}
            className="form-stack cover-drop"
            data-over={dragOver ? "" : undefined}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void uploadCoverFile(e.dataTransfer.files?.[0]);
            }}
          >
            <Field label={t(locale, "editorMetaCover")} htmlFor="edit-cover-select">
              <select
                id="edit-cover-select"
                value={values.cover?.id ?? ""}
                onChange={(e) => {
                  const selectedId = e.currentTarget.value;
                  if (!selectedId) {
                    onChange({ cover: null });
                    return;
                  }
                  const found = mediaItems.find((item) => item.id === selectedId);
                  if (found) {
                    onChange({
                      cover: {
                        id: found.id,
                        url: found.url,
                        originalName: found.originalName,
                        mimeType: found.mimeType,
                        width: found.width,
                        height: found.height,
                      },
                    });
                  }
                }}
              >
                <option value="">{t(locale, "editorMetaCoverChoose")}</option>
                {mediaItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.originalName}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t(locale, "editorMetaCoverUpload")} htmlFor="edit-cover-file">
              <input
                id="edit-cover-file"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                disabled={coverBusy}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  void uploadCoverFile(file);
                }}
              />
            </Field>

            {values.cover ? (
              <div className="cover-preview">
                <img src={values.cover.url} alt={values.cover.originalName} />
                <div className="od-cluster">
                  <span className="meta">{values.cover.originalName}</span>
                  <Button variant="quiet" onClick={() => onChange({ cover: null })}>
                    {t(locale, "remove")}
                  </Button>
                </div>
              </div>
            ) : null}

            <FieldError>{coverError}</FieldError>
          </section>
        </FormGroup>

        {!confirmProtection && protectionFields}
        <FormGroup legend={t(locale, "editorMetaGroupDiscussion")}>
          <Checkline
            id="edit-comments"
            label={t(locale, "editorMetaAllowComments")}
            checked={values.allowComments}
            onChange={(e) => onChange({ allowComments: e.currentTarget.checked })}
          />
          <Checkline
            id="edit-pin"
            label={t(locale, "editorMetaPin")}
            checked={values.pinned}
            onChange={(e) => onChange({ pinned: e.currentTarget.checked })}
          />
        </FormGroup>

        <div className="settings-section-footer">
          <span className="meta">{t(locale, "editorMetaAutoSavedHint")}</span>
          <Button variant="primary" onClick={onClose}>
            {t(locale, "editorMetaDone")}
          </Button>
        </div>
      </fieldset>
    </Dialog>
  );
}
