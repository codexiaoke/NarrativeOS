export function ImageFilePicker({ label, fileName, disabled, onFile }: {
  label: string;
  fileName?: string | undefined;
  disabled?: boolean;
  onFile(file?: File): void;
}) {
  return <div className="image-file-picker">
    <label className="image-file-picker-button" aria-disabled={disabled}>
      <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" aria-label={label} disabled={disabled} onChange={event => onFile(event.target.files?.[0])} />
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="2.5" y="3" width="15" height="14" rx="2" /><circle cx="7" cy="7.5" r="1" /><path d="m3 14 5-5 3 3 2-2 4 4" /></svg>
      选择图片
    </label>
    {fileName && <span className="image-file-picker-name" title={fileName}>{fileName}</span>}
  </div>;
}
