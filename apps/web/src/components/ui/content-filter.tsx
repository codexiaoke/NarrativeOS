type FilterOption = { value: string; label: string; count?: number };

export function ContentFilter({ label, value, options, onChange, summary, sticky = false, scrollable = false }: {
  label: string;
  value: string;
  options: FilterOption[];
  onChange(value: string): void;
  summary?: string;
  sticky?: boolean;
  scrollable?: boolean;
}) {
  return <div className={`content-filter${sticky ? ' content-filter-sticky' : ''}${scrollable ? ' content-filter-scrollable' : ''}`}>
    <div className="content-filter-options" role="group" aria-label={label}>
      {options.map(option => <button type="button" key={option.value} className="content-filter-button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
        {option.label}{option.count !== undefined && <span>{option.count}</span>}
      </button>)}
    </div>
    {summary && <span className="content-filter-summary">{summary}</span>}
  </div>;
}
