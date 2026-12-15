// Card library, shown only inside the SAR card page. Laid out like the accessory library: a Library tab
// (built-in, mine and GitHub cards with favourites, plus the repos you follow and a sync button), an In use
// tab (what is on the card now) and an Upload tab (make card art / effects, import, publish on GitHub).
// Storage: own items in IndexedDB, followed repos and favourites in localStorage. No server.
import { useI18n } from '../i18n/translations';
import { copyTextToClipboard, selectCopyField } from '../utils/clipboard';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FolderOpen, Github, Heart, Layers, Library, Pencil, RefreshCw, Save, Sparkles, Star, Trash2, Upload, WandSparkles, X } from 'lucide-react';
import type { PackLocale } from '../characters/types';
import { writeZip } from '../export/zipWriter';
import { PACKAGE_LIMITS, PACKAGE_TEMPLATE_REPO_URL } from '../packages/packageProtocol';
import { SAR_WORKSHOP_COPY } from './sarWorkshopI18n';
import { itemToFile, type SarItem, type SarItemKind } from './sarPresets';
import { publicationFiles, publishedCardUrl } from './sarPublication';
import { downloadBlob, downloadItem } from './sarWorkshopStore';

export type LibraryTab = 'library' | 'inuse' | 'upload';
type Filter = SarItemKind | 'all' | 'fav';
type Source = 'builtin' | 'mine' | 'repo';

export interface LibraryRepo {
  spec: string;
  status: 'loading' | 'ready' | 'error';
  count: number;
}

export interface InUseSlot {
  name: string;
  cover?: string;
  source: Source;
  repo?: string;
  /** The user's own saved item: edited in place instead of copied. */
  own: boolean;
}

interface Props {
  locale: PackLocale;
  tab: LibraryTab;
  onTab: (tab: LibraryTab) => void;
  onClose: () => void;
  disabled: boolean;
  /** Built-in card art and effects, as items (ids 'default' and 'builtin:N'). */
  builtins: readonly SarItem[];
  mine: readonly SarItem[];
  recentIds: readonly string[];
  onNewFace: () => void;
  /** Cards from followed repos and from packages loaded with ?pkg=. */
  remote: readonly SarItem[];
  activeFace: string;
  activeEffect: string;
  favorites: ReadonlySet<string>;
  onToggleFavorite: (id: string) => void;
  onApply: (item: SarItem) => void;
  onDelete: (item: SarItem) => void;
  repos: readonly LibraryRepo[];
  /** Returns an error message, or null when the repo was added. */
  onAddRepo: (input: string) => string | null;
  onRemoveRepo: (spec: string) => void;
  onSync: () => void;
  syncing: boolean;
  syncedAt: number | null;
  face: InUseSlot;
  effect: InUseSlot;
  onEditFace: (edit: boolean) => void;
  onEditEffect: (edit: boolean) => void;
  onSaveCard: () => void;
  onExportCurrent: () => void;
  onImport: () => void;
  /** While an editor is open it replaces the tab content. */
  editor: React.ReactNode;
  /** Result of the last library action (save, import, delete…). */
  message: React.ReactNode;
}

const KIND_ICON = { card: WandSparkles, face: Layers, effect: Sparkles } as const;

export function SarLibraryPanel(props: Props) {
  const { locale, tab, onTab, disabled, favorites, activeFace, activeEffect } = props;
  const ws = SAR_WORKSHOP_COPY[locale];
  const [filter, setFilter] = useState<Filter>('all');
  const [confirming, setConfirming] = useState<SarItem | null>(null);
  const [repoInput, setRepoInput] = useState('');
  const [publishRepo, setPublishRepo] = useState('');
  const [publishPath, setPublishPath] = useState('');
  const [batch, setBatch] = useState(0);
  const [zipError, setZipError] = useState(false);
  const [repoError, setRepoError] = useState('');
  const { t } = useI18n();
  const [manual, setManual] = useState<'snippet' | 'link' | null>(null);
  const [copied, setCopied] = useState<'snippet' | 'link' | null>(null);

  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!props.recentIds.length) return;
    setFilter('all');
    if (body.current) body.current.scrollTop = 0;
  }, [props.recentIds]);

  const sourceOf = (it: SarItem): Source => (it.source ? 'repo' : props.builtins.includes(it) ? 'builtin' : 'mine');
  const all = useMemo(() => {
    const seen = new Set<string>();
    return [...props.builtins, ...props.mine, ...props.remote].filter((it) => !seen.has(it.id) && seen.add(it.id));
  }, [props.builtins, props.mine, props.remote]);
  const matches = (it: SarItem, f: Filter) => (f === 'all' ? true : f === 'fav' ? favorites.has(it.id) : it.kind === f);
  // Reveal freshly saved and imported items first, then favourites, then the existing order.
  const recent = new Set(props.recentIds);
  const rank = (it: SarItem) => recent.has(it.id) ? 2 : Number(favorites.has(it.id));
  const shown = all.filter((it) => matches(it, filter)).sort((a, b) => rank(b) - rank(a));
  const isActive = (it: SarItem) =>
    it.kind === 'card' ? activeFace === `card:${it.id}` && activeEffect === activeFace : it.kind === 'face' ? activeFace === it.id : activeEffect === it.id;

  const sourceLabel = (s: Source, repo?: string) => (s === 'builtin' ? ws.builtin : s === 'mine' ? ws.mine : (repo ?? 'GitHub'));

  const addRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const err = props.onAddRepo(repoInput);
    setRepoError(err ?? '');
    if (!err) setRepoInput('');
  };

  // Publishing: the user's own items as files under sar-cards/.
  const files = useMemo(() => publicationFiles(props.mine), [props.mine]);
  const limit = PACKAGE_LIMITS.maxSarCardsPerRepo;
  const batches = Math.ceil(files.length / limit);
  const start = Math.max(0, Math.min(batch, batches - 1)) * limit;
  const manifest = files.slice(start, start + limit);
  const snippet = '"sarCards": ' + JSON.stringify(manifest.map((f) => f.path), null, 2);
  const target = manifest.find((f) => f.path === publishPath) ?? manifest.find((f) => f.it.kind === 'card') ?? manifest[0];
  const link = useMemo(
    () => publishedCardUrl(location.href, publishRepo, target?.path ?? ''),
    [publishRepo, target?.path]
  );
  const copy = async (what: 'snippet' | 'link', text: string) => {
    const ok = await copyTextToClipboard(text);
    setCopied(ok ? what : null);
    setManual(ok ? null : what);
    if (ok) setTimeout(() => setCopied(null), 1600);
  };
  const codeBlock = (what: 'snippet' | 'link', text: string) => manual === what ? (
    <label className="block text-sm">
      {t.manualCopyText}
      <textarea readOnly className="sar-code w-full" rows={3} value={text}
        onClick={selectCopyField} onFocus={selectCopyField} />
    </label>
  ) : <pre className={what === 'link' ? 'sar-code sar-wrap' : 'sar-code'}>{text}</pre>;
  const exportAll = () => {
    try {
      const encoder = new TextEncoder();
      const entries = files.map(({ it, path }) => ({ path, data: encoder.encode(itemToFile(it)) }));
      downloadBlob(writeZip(entries), 'sar-cards.zip');
      setZipError(false);
    } catch {
      setZipError(true);
    }
  };

  const tabs: Array<[LibraryTab, string]> = [
    ['library', ws.tabLibrary],
    ['inuse', ws.tabInUse],
    ['upload', ws.tabUpload],
  ];

  const slot = (label: string, s: InUseSlot, onEdit: (edit: boolean) => void, tall: boolean) => (
    <div className="sar-use">
      <i className={tall ? 'sar-tall' : undefined} style={s.cover ? { backgroundImage: `url("${s.cover}")` } : undefined} />
      <div>
        <span className="sar-dim">{label}</span>
        <strong>{s.name}</strong>
        <span className="sar-dim">{sourceLabel(s.source, s.repo)}</span>
        <button type="button" className="sar-mini" onClick={() => onEdit(s.own)} disabled={disabled}>
          <Pencil />
          {s.own ? ws.edit : ws.saveCopy}
        </button>
      </div>
    </div>
  );

  return (
    <section className="sar-lib" aria-label={ws.library}>
      <header className="sar-row sar-lib-head">
        <h2>
          <Library />
          {ws.library}
        </h2>
        <button type="button" className="sar-icon" onClick={props.onClose} aria-label={ws.close} title={ws.close}>
          <X />
        </button>
      </header>

      {props.editor ? (
        <div className="sar-lib-body">{props.editor}</div>
      ) : (
        <>
          <div className="sar-lib-tabs" role="group" aria-label={ws.library}>
            {tabs.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => onTab(id)}>
                {label}
              </button>
            ))}
          </div>

          <div className="sar-lib-body" ref={body} key={tab}>
            {props.message}
            {tab === 'library' && (
              <>
                {confirming && (
                  <dialog className="sar-confirm" role="alertdialog" aria-label={ws.delete}
                    ref={node => { if (node && !node.open) node.showModal(); }}
                    onCancel={() => setConfirming(null)}>
                    {ws.confirmDelete(confirming.name)}
                    <span className="sar-row" style={{ justifyContent: 'flex-start', gap: 8, marginTop: 8 }}>
                      <button
                        type="button"
                        className="sar-danger"
                        onClick={() => {
                          props.onDelete(confirming);
                          setConfirming(null);
                        }}
                      >
                        {ws.delete}
                      </button>
                      <button type="button" className="sar-mini" autoFocus onClick={() => setConfirming(null)}>
                        {ws.cancel}
                      </button>
                    </span>
                  </dialog>
                )}
                <div className="sar-pills" role="group">
                  {(['all', 'card', 'face', 'effect', 'fav'] as const).map((k) => (
                    <button key={k} type="button" aria-label={k === 'fav' ? ws.favorite : undefined} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                      {k === 'fav' ? <Star /> : null}
                      {k === 'fav' ? '' : ws.kinds[k]} {all.filter((it) => matches(it, k)).length}
                    </button>
                  ))}
                </div>
                {shown.length === 0 ? (
                  <p className="sar-dim sar-empty">{ws.empty}</p>
                ) : (
                  <div className="sar-grid">
                    {shown.map((it) => {
                      const src = sourceOf(it);
                      const Icon = KIND_ICON[it.kind];
                      const fav = favorites.has(it.id);
                      const active = isActive(it);
                      return (
                        <div key={it.id} className="sar-tile" data-active={active || undefined}>
                          <button type="button" className="sar-tile-pick" onClick={() => props.onApply(it)} disabled={disabled} aria-pressed={active} title={it.name}>
                            <i style={it.cover ? { backgroundImage: `url("${it.cover}")` } : undefined}>{!it.cover && <Icon />}</i>
                            <span className="sar-badge">
                              {src === 'repo' ? <Github /> : <Icon />}
                              {ws.kinds[it.kind]}
                            </span>
                            {active && (
                              <span className="sar-on">
                                <Check />
                              </span>
                            )}
                            <strong>{it.name}</strong>
                            <span className="sar-dim">{it.author && src !== 'builtin' ? it.author : sourceLabel(src, it.source?.repoSpec)}</span>
                          </button>
                          <span className="sar-tile-bar">
                            <button
                              type="button"
                              className={`sar-icon${fav ? ' sar-fav' : ''}`}
                              onClick={() => props.onToggleFavorite(it.id)}
                              aria-pressed={fav}
                              aria-label={`${fav ? ws.unfavorite : ws.favorite}: ${it.name}`}
                              title={fav ? ws.unfavorite : ws.favorite}
                            >
                              <Heart fill={fav ? 'currentColor' : 'none'} />
                            </button>
                            {src !== 'builtin' && (
                              <button type="button" className="sar-icon" onClick={() => downloadItem(it)} aria-label={`${ws.exportFile}: ${it.name}`} title={ws.exportFile}>
                                <Download />
                              </button>
                            )}
                            {src === 'mine' && (
                              <button type="button" className="sar-icon" onClick={() => setConfirming(it)} aria-label={`${ws.delete}: ${it.name}`} title={ws.delete}>
                                <Trash2 />
                              </button>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <section className="sar-repos">
                  <h3>
                    <Github />
                    {ws.repos}
                  </h3>
                  <p className="sar-dim">{ws.reposHint}</p>
                  <form className="sar-row" style={{ gap: 8 }} onSubmit={addRepo}>
                    <input
                      type="text"
                      className="sar-input"
                      value={repoInput}
                      onChange={(e) => { setRepoInput(e.target.value); setRepoError(''); }} autoCapitalize="none" spellCheck={false}
                      placeholder={ws.repoInput}
                      aria-label={ws.repoInput}
                    />
                    <button type="submit" className="sar-mini" disabled={!repoInput.trim()}>
                      {ws.addRepo}
                    </button>
                  </form>
                  {repoError && (
                    <p className="sar-msg" role="status">
                      {repoError}
                    </p>
                  )}
                  {props.repos.map((r) => (
                    <div key={r.spec} className="sar-repo sar-row">
                      <a href={`https://github.com/${r.spec.split('@')[0]}`} target="_blank" rel="noopener noreferrer">
                        {r.spec}
                      </a>
                      <span className="sar-row" style={{ gap: 6 }}>
                        <span className={r.status === 'error' ? 'sar-bad' : 'sar-dim'}>
                          {r.status === 'loading' ? ws.syncing : r.status === 'error' ? ws.repoError : r.count ? ws.repoCount(r.count) : ws.repoEmpty}
                        </span>
                        <button type="button" className="sar-icon" onClick={() => props.onRemoveRepo(r.spec)} aria-label={`${ws.removeRepo}: ${r.spec}`} title={ws.removeRepo}>
                          <X />
                        </button>
                      </span>
                    </div>
                  ))}
                  <div className="sar-row" style={{ justifyContent: 'flex-start', gap: 10 }}>
                    <button type="button" className="sar-mini" onClick={props.onSync} disabled={props.syncing || props.repos.length === 0}>
                      <RefreshCw className={props.syncing ? 'sar-spin' : undefined} />
                      {props.syncing ? ws.syncing : ws.sync}
                    </button>
                    {props.syncedAt !== null && props.repos.length > 0 && props.repos.every((r) => r.status === 'ready') && (
                      <span className="sar-dim">{ws.syncedAt(new Date(props.syncedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))}</span>
                    )}
                  </div>
                </section>
              </>
            )}

            {tab === 'inuse' && (
              <>
                <p className="sar-dim">{ws.inUseHint}</p>
                {slot(ws.currentFace, props.face, props.onEditFace, true)}
                {slot(ws.currentEffect, props.effect, props.onEditEffect, false)}
                <div className="sar-actions">
                  <button type="button" className="sar-chip" onClick={props.onSaveCard} disabled={disabled}>
                    <Save />
                    {ws.saveCard}
                  </button>
                  <button type="button" className="sar-chip" onClick={props.onExportCurrent} disabled={disabled}>
                    <Download />
                    {ws.exportFile}
                  </button>
                </div>
              </>
            )}

            {tab === 'upload' && (
              <>
                <p className="sar-dim">{ws.uploadHint}</p>
                <div className="sar-make">
                  <button type="button" onClick={props.onNewFace} disabled={disabled}>
                    <Layers />
                    {ws.uploadFace}
                  </button>
                  <button type="button" onClick={() => props.onEditEffect(false)} disabled={disabled}>
                    <Sparkles />
                    {ws.makeEffect}
                  </button>
                </div>
                <button type="button" className="sar-chip" onClick={props.onImport} disabled={disabled} style={{ alignSelf: 'flex-start' }}>
                  <FolderOpen />
                  {ws.importFile}
                </button>
                <p className="sar-dim">{ws.localNote}</p>

                <section className="sar-publish">
                  <h3>
                    <Upload />
                    {ws.publish}
                  </h3>
                  <ol>
                    {ws.publishSteps.map((s, i) => (
                      <li key={i}>
                        {s}
                        {i === 0 && (
                          <>
                            {' '}
                            <a href={PACKAGE_TEMPLATE_REPO_URL} target="_blank" rel="noopener noreferrer">
                              {ws.template}
                            </a>
                          </>
                        )}
                      </li>
                    ))}
                  </ol>
                  {files.length === 0 ? (
                    <p className="sar-dim">{ws.nothingToPublish}</p>
                  ) : (
                    <>
                      {batches > 1 && (
                        <label className="sar-form">
                          {ws.publishBatch}
                          <select value={start / limit} onChange={(e) => {
                            setBatch(Number(e.target.value)); setManual(null); setCopied(null);
                          }}>
                            {Array.from({ length: batches }, (_, i) => (
                              <option key={i} value={i}>{i * limit + 1} – {Math.min(files.length, (i + 1) * limit)}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      <div className="sar-row">
                        <span>{ws.snippet}</span>
                        <span className="sar-row" style={{ gap: 6 }}>
                          <button type="button" className="sar-mini" onClick={exportAll} title="ZIP">
                            <Download />
                            {ws.exportAll} · {files.length}
                          </button>
                          <button type="button" className="sar-mini" onClick={() => void copy('snippet', snippet)}>
                            {copied === 'snippet' ? <Check /> : <Copy />}
                            {copied === 'snippet' ? ws.copied : ws.copy}
                          </button>
                        </span>
                      </div>
                      {zipError && <p className="sar-msg" role="alert">{ws.zipError}</p>}
                      {codeBlock('snippet', snippet)}
                      <div className="sar-form">
                        <label>
                          {ws.repos}
                          <input type="text" value={publishRepo} placeholder={ws.repoInput} autoCapitalize="none" spellCheck={false}
                            onChange={(e) => { setPublishRepo(e.target.value); setManual(null); setCopied(null); }} />
                        </label>
                        {publishRepo.trim() && !link && <p className="sar-msg" role="status">{ws.repoInvalid}</p>}
                        <label>
                          {ws.publishItem}
                          <select value={target?.path ?? ''} onChange={(e) => {
                            setPublishPath(e.target.value); setManual(null); setCopied(null);
                          }}>
                            {manifest.map(({ path, it }) => (
                              <option key={path} value={path}>{ws.kinds[it.kind]} · {it.name}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="sar-row">
                        <span>{ws.shareLink}</span>
                        <button type="button" className="sar-mini" disabled={!link} onClick={() => link && void copy('link', link)}>
                          {copied === 'link' ? <Check /> : <Copy />}
                          {copied === 'link' ? ws.copied : ws.copy}
                        </button>
                      </div>
                      {link && codeBlock('link', link)}
                    </>
                  )}
                </section>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
