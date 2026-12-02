/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the team API (the stack's ApiUrl), without a trailing slash. Leave empty for sample data only. */
  readonly VITE_API_BASE_URL?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }
