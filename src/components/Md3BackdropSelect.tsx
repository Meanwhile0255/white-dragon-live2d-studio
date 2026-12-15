import { ChevronDown, Palette } from 'lucide-react';
import { OptionMenu } from './OptionMenu';
import { useI18n } from '../i18n/translations';
import { MD3_BACKDROPS, md3BackdropLabel, type Md3Backdrop } from '../stage/md3Backdrops';

interface Props {
  expanded?: boolean;
  current: Md3Backdrop | null;
  onSelect: (id: string) => void;
  onRestore?: () => void;
}

export function Md3BackdropSelect({ expanded, current, onSelect, onRestore }: Props) {
  const { t } = useI18n();
  const icon = current ? (
    <span aria-hidden className="size-3.5 shrink-0 rounded-full border border-[var(--md-sys-color-outline)]"
      style={{ backgroundColor: current.color }} />
  ) : <Palette size={14} />;
  if (!expanded) {
    return (
      <OptionMenu
        ariaLabel={t.bgMd3Select}
        title={current ? `${t.bgMd3Select} · ${t.bgColors[current.id]} ${current.color}` : t.bgMd3Select}
        label={current ? t.bgColors[current.id] : t.bgMd3}
        icon={icon}
        highlighted={!!current}
        items={[
          ...MD3_BACKDROPS.map((item) => ({
            id: item.id, label: t.bgColors[item.id], swatch: item.color,
            active: current?.id === item.id, onSelect: () => onSelect(item.id),
          })),
          ...(current && onRestore ? [{ id: 'restore', label: t.bgRestore, onSelect: onRestore }] : []),
        ]}
      />
    );
  }
  return (
    <label>
      {icon}
      <span>{t.bgMd3Select}
        <small className="block text-[var(--md-sys-color-on-surface-variant)]">
          {current ? t.bgColors[current.id] : t.bgMd3}
        </small>
      </span>
      <ChevronDown />
      <select
        aria-label={t.bgMd3Select}
        value={current?.id ?? ''}
        onKeyDown={(event) => event.stopPropagation()}
        onChange={(event) => {
          const id = event.currentTarget.value;
          if (id) onSelect(id);
          else onRestore?.();
        }}
      >
        <option value="" disabled={!current || !onRestore}>{current ? t.bgRestore : t.bgMd3Select}</option>
        {MD3_BACKDROPS.map((item) => (
          <option key={item.id} value={item.id} title={md3BackdropLabel(item)}>
            {t.bgColors[item.id]} · {item.color}
          </option>
        ))}
      </select>
    </label>
  );
}
