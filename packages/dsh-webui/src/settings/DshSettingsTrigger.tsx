import type { ReactNode } from 'react';
import { IconSettingsOutline14, IconSettingsOutline16 } from '../primitives/index.ts';
import css from './SettingsRoot.module.css';

export interface DshSettingsTriggerProps {
  wide: boolean;
  label?: string;
  icon?: ReactNode;
  onClick(): void;
}

/** Official DSH sidebar settings trigger adapted to NarrativeOS navigation. */
export function DshSettingsTrigger({
  wide,
  label = '设置',
  icon,
  onClick,
}: DshSettingsTriggerProps) {
  return (
    <button
      type="button"
      className={`${css.trigger} ${wide ? '' : css.rail}`}
      aria-label={label}
      onClick={onClick}
    >
      {icon ?? (wide ? <IconSettingsOutline16 size={16} /> : <IconSettingsOutline14 size={18} />)}
      {wide && <span className={css.triggerLabel}>{label}</span>}
    </button>
  );
}
