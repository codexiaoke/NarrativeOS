import { Select } from 'radix-ui';
import { cn } from 'cn';

export type SelectOption = { value: string; label: string };
export function SelectMenu({ value, onValueChange, options, placeholder, ariaLabel, disabled, className }: {
  value?: string;
  onValueChange(value: string): void;
  options: readonly SelectOption[];
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}) {
  return <Select.Root {...(value ? { value } : {})} onValueChange={onValueChange} disabled={disabled ?? false}>
    <Select.Trigger aria-label={ariaLabel} className={cn('ui-select-trigger', className)}>
      <Select.Value placeholder={placeholder} />
      <Select.Icon aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m3.5 6 4.5 4 4.5-4" /></svg></Select.Icon>
    </Select.Trigger>
    <Select.Portal><Select.Content position="popper" sideOffset={6} collisionPadding={12} className="ui-select-content">
      <Select.Viewport className="ui-select-viewport">{options.map(option => <Select.Item key={option.value} value={option.value} className="ui-select-item">
        <Select.ItemText>{option.label}</Select.ItemText>
        <Select.ItemIndicator aria-hidden="true" className="ui-select-check">✓</Select.ItemIndicator>
      </Select.Item>)}</Select.Viewport>
    </Select.Content></Select.Portal>
  </Select.Root>;
}
