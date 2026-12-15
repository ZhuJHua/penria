export interface CodeLanguageOption {
  value: string;
  label: string;
}

export const CODE_LANGUAGES: readonly CodeLanguageOption[] = [
  { value: "", label: "Plain text" },
  { value: "mermaid", label: "Mermaid" },
  { value: "math", label: "Math" },
  { value: "latex", label: "LaTeX" },
  { value: "katex", label: "KaTeX" },
  { value: "markdown", label: "Markdown" },
  { value: "javascript", label: "JavaScript" },
  { value: "jsx", label: "JSX" },
  { value: "typescript", label: "TypeScript" },
  { value: "tsx", label: "TSX" },
  { value: "html", label: "HTML" },
  { value: "css", label: "CSS" },
  { value: "json", label: "JSON" },
  { value: "bash", label: "Shell" },
  { value: "python", label: "Python" },
  { value: "sql", label: "SQL" },
  { value: "yaml", label: "YAML" },
  { value: "toml", label: "TOML" },
  { value: "diff", label: "Diff" },
  { value: "dart", label: "Dart" },
  { value: "rust", label: "Rust" },
  { value: "go", label: "Go" },
] as const;

export const CALLOUT_VARIANTS = ["info", "tip", "warning", "danger"] as const;
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number];
