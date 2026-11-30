import type { AnchorCategory, TFunction } from '@wai/shared';
import { CATEGORY_ICONS } from '../ui/icons';

/** Stored categories may come from another version; never trust object prototypes. */
export function isKnownCategory(category: string): category is AnchorCategory {
  return Object.prototype.hasOwnProperty.call(CATEGORY_ICONS, category);
}

/** Display an honest fallback without changing the stored value. */
export function categoryLabel(category: string, t: TFunction): string {
  return isKnownCategory(category) ? t(`app.anchor.categories.${category}`) : t('app.anchor.unknownCategory');
}
