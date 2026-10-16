import { Icon } from '@/components/ui/icon';

export function AssetAdoptionBadge({ count, overlay = false }: { count?: number; overlay?: boolean }) {
  return <span className={`asset-adoption-badge${overlay ? ' asset-adoption-overlay' : ''}`}><Icon name="check" />已采用{count !== undefined ? ` ${count} 张` : ''}</span>;
}
