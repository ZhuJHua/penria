import type { CalloutVariant, Editor } from "@penria/editor/react";
import {
  Bold,
  CheckSquare,
  ChevronsUpDown,
  Code,
  Code2,
  Columns2,
  Film,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  Minus,
  Music,
  PanelTop,
  Quote,
  Strikethrough,
  Table,
} from "lucide-react";
import {
  type FormEvent,
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, Dialog, Field, FieldError, Icon } from "@/components/ui";
import { type Locale, t } from "@/i18n";

export interface EditorMenusHandle {
  scheduleUpdate: () => void;
  handleEditorKeyDown: (event: KeyboardEvent) => boolean;
  openLinkDialog: () => void;
}

interface EditorFloatingMenusProps {
  editor: Editor | null;
  locale: Locale;
  disabled?: boolean;
  menusRef: MutableRefObject<EditorMenusHandle | null>;
  onPickInlineImage: (position: number) => void;
  onPickInlineAudio?: (position: number) => void;
  onPickInlineVideo?: (position: number) => void;
}

interface SlashItem {
  id: string;
  label: string;
  keywords: string;
  icon: LucideIcon;
  run: (editor: Editor, pos: number) => void;
}

function clampPosition(left: number, top: number, width: number, height: number) {
  const pad = 12;
  const maxLeft = Math.max(pad, window.innerWidth - width - pad);
  const maxTop = Math.max(pad, window.innerHeight - height - pad);
  return {
    left: Math.min(Math.max(pad, left), maxLeft),
    top: Math.min(Math.max(pad, top), maxTop),
  };
}

function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return ["http:", "https:", "mailto:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function EditorFloatingMenus({
  editor,
  locale,
  disabled = false,
  menusRef,
  onPickInlineImage,
  onPickInlineAudio,
  onPickInlineVideo,
}: EditorFloatingMenusProps) {
  const [bubble, setBubble] = useState<{ left: number; top: number } | null>(null);
  const [slash, setSlash] = useState<{
    left: number;
    top: number;
    from: number;
    to: number;
    query: string;
  } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  const rafRef = useRef<number | null>(null);
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const slashIndexRef = useRef(slashIndex);
  slashIndexRef.current = slashIndex;

  const insertCallout = useCallback((instance: Editor, variant: CalloutVariant) => {
    instance.chain().focus().setCallout(variant).run();
  }, []);

  const slashItems = useMemo<SlashItem[]>(
    () => [
      {
        id: "h2",
        label: t(locale, "editorToolH2"),
        keywords: "h2 heading2 标题 二级",
        icon: Heading2,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: "h3",
        label: t(locale, "editorToolH3"),
        keywords: "h3 heading3 标题 三级",
        icon: Heading3,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: "bullet",
        label: t(locale, "editorToolBulletList"),
        keywords: "ul bullet list 列表 无序",
        icon: List,
        run: (ed) => ed.chain().focus().toggleBulletList().run(),
      },
      {
        id: "ordered",
        label: t(locale, "editorToolOrderedList"),
        keywords: "ol ordered number list 有序 列表",
        icon: ListOrdered,
        run: (ed) => ed.chain().focus().toggleOrderedList().run(),
      },
      {
        id: "task",
        label: t(locale, "editorToolTaskList"),
        keywords: "todo task checklist 任务 待办",
        icon: CheckSquare,
        run: (ed) => ed.chain().focus().toggleTaskList().run(),
      },
      {
        id: "quote",
        label: t(locale, "editorToolQuote"),
        keywords: "quote blockquote 引用",
        icon: Quote,
        run: (ed) => ed.chain().focus().toggleBlockquote().run(),
      },
      {
        id: "code",
        label: t(locale, "editorToolCodeBlock"),
        keywords: "code pre 代码",
        icon: Code2,
        run: (ed) => ed.chain().focus().setCodeBlock().run(),
      },
      {
        id: "callout-info",
        label: `${t(locale, "editorToolCallout")} · NOTE`,
        keywords: "callout note info 提示",
        icon: Info,
        run: (ed) => insertCallout(ed, "info"),
      },
      {
        id: "callout-tip",
        label: `${t(locale, "editorToolCallout")} · TIP`,
        keywords: "callout tip 技巧 建议",
        icon: Info,
        run: (ed) => insertCallout(ed, "tip"),
      },
      {
        id: "callout-warning",
        label: `${t(locale, "editorToolCallout")} · WARNING`,
        keywords: "callout warning 注意 警告",
        icon: Info,
        run: (ed) => insertCallout(ed, "warning"),
      },
      {
        id: "callout-danger",
        label: `${t(locale, "editorToolCallout")} · DANGER`,
        keywords: "callout danger 危险",
        icon: Info,
        run: (ed) => insertCallout(ed, "danger"),
      },
      {
        id: "image",
        label: t(locale, "editorToolImage"),
        keywords: "image img photo 图片",
        icon: ImagePlus,
        run: (_ed, pos) => onPickInlineImage(pos),
      },
      ...(onPickInlineAudio
        ? [
            {
              id: "audio",
              label: t(locale, "editorToolAudio"),
              keywords: "audio music sound mp3 音频 音乐 播放",
              icon: Music,
              run: (_ed: Editor, pos: number) => onPickInlineAudio(pos),
            },
          ]
        : []),
      ...(onPickInlineVideo
        ? [
            {
              id: "video",
              label: t(locale, "editorToolVideo"),
              keywords: "video mp4 movie clip 视频 播放",
              icon: Film,
              run: (_ed: Editor, pos: number) => onPickInlineVideo(pos),
            },
          ]
        : []),
      {
        id: "details",
        label: t(locale, "editorToolDetails"),
        keywords: "details collapse fold accordion 折叠 展开",
        icon: ChevronsUpDown,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .setDetails({ summary: t(locale, "editorDetailsSummary") })
            .run(),
      },
      {
        id: "tabs",
        label: t(locale, "editorToolTabs"),
        keywords: "tabs tab switch 标签 页签 切换",
        icon: PanelTop,
        run: (ed) => ed.chain().focus().setTabs(["Tab 1", "Tab 2"]).run(),
      },
      {
        id: "columns",
        label: t(locale, "editorToolColumns"),
        keywords: "columns column grid layout 分栏 多栏 双栏",
        icon: Columns2,
        run: (ed) => ed.chain().focus().setColumns(2).run(),
      },
      {
        id: "table",
        label: t(locale, "editorToolTable"),
        keywords: "table grid 表格",
        icon: Table,
        run: (ed) =>
          ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      },
      {
        id: "hr",
        label: t(locale, "editorToolDivider"),
        keywords: "hr rule divider 分隔线",
        icon: Minus,
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
    ],
    [insertCallout, locale, onPickInlineAudio, onPickInlineImage, onPickInlineVideo],
  );

  const filteredSlashItems = useMemo(() => {
    const q = slash?.query.trim().toLowerCase() ?? "";
    if (!q) return slashItems;
    return slashItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q),
    );
  }, [slash?.query, slashItems]);

  const filteredSlashRef = useRef(filteredSlashItems);
  filteredSlashRef.current = filteredSlashItems;

  const updateMenus = useCallback(() => {
    if (!editor || disabled || linkOpen || !editor.isEditable || !editor.view?.dom) {
      setBubble(null);
      setSlash(null);
      return;
    }

    const { selection } = editor.state;
    const { from, to, empty, $from } = selection;

    if (!empty && !editor.isActive("codeBlock")) {
      setSlash(null);
      try {
        const start = editor.view.coordsAtPos(from);
        const end = editor.view.coordsAtPos(to);
        const midX = (start.left + end.right) / 2;
        const pos = clampPosition(midX - 110, Math.min(start.top, end.top) - 48, 220, 44);
        setBubble(pos);
      } catch {
        setBubble(null);
      }
      return;
    }

    setBubble(null);

    if (empty && $from.parent.type.name === "paragraph") {
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
      const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBefore);
      if (match) {
        const query = match[1] ?? "";
        const slashFrom = from - query.length - 1;
        try {
          const coords = editor.view.coordsAtPos(from);
          const pos = clampPosition(coords.left, coords.bottom + 6, 240, 280);
          setSlash((prev) => {
            if (!prev || prev.query !== query) setSlashIndex(0);
            return { ...pos, from: slashFrom, to: from, query };
          });
          return;
        } catch {
          setSlash(null);
          return;
        }
      }
    }
    setSlash(null);
  }, [disabled, editor, linkOpen]);

  const scheduleUpdate = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      updateMenus();
    });
  }, [updateMenus]);

  useEffect(() => {
    scheduleUpdate();
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleUpdate]);

  const executeSlashItem = useCallback(
    (item: SlashItem) => {
      const active = slashRef.current;
      if (!editor || !active) return;
      editor.chain().focus().deleteRange({ from: active.from, to: active.to }).run();
      setSlash(null);
      item.run(editor, active.from);
    },
    [editor],
  );

  const openLinkDialog = useCallback(() => {
    if (!editor) return;
    const currentHref = String(editor.getAttributes("link").href ?? "");
    setLinkUrl(currentHref);
    setLinkError(null);
    setBubble(null);
    setSlash(null);
    setLinkOpen(true);
  }, [editor]);

  useEffect(() => {
    menusRef.current = {
      scheduleUpdate,
      openLinkDialog,
      handleEditorKeyDown: (event: KeyboardEvent) => {
        if (event.isComposing || event.keyCode === 229) return false;
        const active = slashRef.current;
        if (!active) return false;
        const items = filteredSlashRef.current;
        if (event.key === "Escape") {
          event.preventDefault();
          setSlash(null);
          return true;
        }
        if (items.length === 0) return false;
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setSlashIndex((i) => (i + 1) % items.length);
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setSlashIndex((i) => (i - 1 + items.length) % items.length);
          return true;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          const chosen = items[slashIndexRef.current % items.length];
          if (chosen) executeSlashItem(chosen);
          return true;
        }
        return false;
      },
    };
    return () => {
      menusRef.current = null;
    };
  }, [executeSlashItem, menusRef, openLinkDialog, scheduleUpdate]);

  function handleSaveLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const clean = linkUrl.trim();
    if (!clean) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!isSafeLinkUrl(clean)) {
      setLinkError(t(locale, "letterWebsiteInvalid"));
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: clean }).run();
    setLinkOpen(false);
  }

  return (
    <>
      {bubble && editor ? (
        <div
          className="editor-popover od-cluster editor-tools"
          style={{ left: bubble.left, top: bubble.top }}
          role="toolbar"
          aria-label={t(locale, "editorToolLink")}
        >
          <button
            type="button"
            className="button"
            aria-label={t(locale, "editorToolBold")}
            aria-pressed={editor.isActive("bold")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Icon icon={Bold} size={15} />
          </button>
          <button
            type="button"
            className="button"
            aria-label={t(locale, "editorToolItalic")}
            aria-pressed={editor.isActive("italic")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Icon icon={Italic} size={15} />
          </button>
          <button
            type="button"
            className="button"
            aria-label={t(locale, "editorToolStrike")}
            aria-pressed={editor.isActive("strike")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Icon icon={Strikethrough} size={15} />
          </button>
          <button
            type="button"
            className="button"
            aria-label={t(locale, "editorToolCode")}
            aria-pressed={editor.isActive("code")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Icon icon={Code} size={15} />
          </button>
          <button
            type="button"
            className="button"
            aria-label={t(locale, "editorToolLink")}
            aria-pressed={editor.isActive("link")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={openLinkDialog}
          >
            <Icon icon={Link2} size={15} />
          </button>
        </div>
      ) : null}

      {slash && filteredSlashItems.length > 0 ? (
        <div
          className="editor-popover slash-menu"
          style={{ left: slash.left, top: slash.top }}
          role="listbox"
          aria-label={t(locale, "editorBodyPlaceholder")}
        >
          {filteredSlashItems.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              className="slash-item"
              aria-selected={idx === slashIndex % filteredSlashItems.length}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSlashIndex(idx)}
              onClick={() => executeSlashItem(item)}
            >
              <Icon icon={item.icon} size={15} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}

      <Dialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title={t(locale, "editorToolLink")}
        initialFocusSelector="#editor-link-url"
      >
        <form className="form-stack" onSubmit={handleSaveLink} noValidate>
          <Field label={t(locale, "editorToolLink")} htmlFor="editor-link-url">
            <input
              id="editor-link-url"
              type="url"
              placeholder="https://example.com"
              value={linkUrl}
              aria-invalid={linkError ? "true" : undefined}
              onChange={(e) => {
                setLinkUrl(e.currentTarget.value);
                if (linkError) setLinkError(null);
              }}
            />
          </Field>
          <FieldError>{linkError}</FieldError>
          <div className="od-cluster">
            <Button type="submit" variant="primary">
              {t(locale, "save")}
            </Button>
            {editor?.isActive("link") ? (
              <Button
                tone="error"
                onClick={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setLinkOpen(false);
                }}
              >
                {t(locale, "remove")}
              </Button>
            ) : null}
            <Button onClick={() => setLinkOpen(false)}>{t(locale, "cancel")}</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
