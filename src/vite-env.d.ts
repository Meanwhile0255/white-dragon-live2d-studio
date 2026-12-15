/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly HAS_DEFAULT_MUSIC: boolean;
  readonly HAS_SAR_ART: boolean;
  /** Set to `true` or `1` at build time to include the Dafeiyu character pack. Default: hidden. */
  readonly VITE_SHOW_DAFEIYU?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
