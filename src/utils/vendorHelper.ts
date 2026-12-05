import { WorkItem } from '../types';

// Helper: Check if an item has physical scope (QTY or WEIGHT > 0)
export const hasDirectWorkScope = (item: WorkItem): boolean => {
  const qty = typeof item.qty === 'string' ? parseFloat(item.qty) || 0 : (item.qty ?? 0);
  const weight = typeof item.weightKg === 'string' ? parseFloat(item.weightKg) || 0 : (item.weightKg ?? 0);
  return qty > 0 || weight > 0;
};

// Helper: Get all descendant items for a parent (matching by parentId or hierarchy number prefix)
export const getDescendants = (parent: WorkItem, allItems: WorkItem[]): WorkItem[] => {
  const result: WorkItem[] = [];
  const queue: string[] = [parent.id];
  const visited = new Set<string>([parent.id]);

  while (queue.length > 0) {
    const curId = queue.shift()!;
    allItems.forEach((w) => {
      if (visited.has(w.id)) return;
      const isDirectChild = w.parentId === curId;
      const isNumberChild = Boolean(
        parent.categoryId === w.categoryId &&
          parent.itemNo &&
          w.itemNo &&
          w.itemNo.startsWith(`${parent.itemNo}.`)
      );

      if (isDirectChild || isNumberChild) {
        visited.add(w.id);
        result.push(w);
        queue.push(w.id);
      }
    });
  }

  return result;
};

export interface ResolvedVendorInfo {
  directVendor: string;
  hasScope: boolean;
  isInherited: boolean;
  displayVendor: string;
  childVendors: string[];
  scopedChildCount: number;
  scopedChildWithVendorCount: number;
}

// Helper: Resolve vendor information considering hierarchy and QTY/WEIGHT
export const getResolvedVendorInfo = (item: WorkItem, allItems: WorkItem[]): ResolvedVendorInfo => {
  const directVendor = (item.subcontractor || item.assignedTo || '').trim();
  const hasScope = hasDirectWorkScope(item);

  if (hasScope) {
    return {
      directVendor,
      hasScope: true,
      isInherited: false,
      displayVendor: directVendor,
      childVendors: [],
      scopedChildCount: 0,
      scopedChildWithVendorCount: 0,
    };
  }

  // Not directly scoped: look at child components that have QTY/WEIGHT
  const descendants = getDescendants(item, allItems);
  const scopedChildren = descendants.filter(hasDirectWorkScope);
  const childVendorsSet = new Set<string>();
  let scopedChildWithVendorCount = 0;

  scopedChildren.forEach((child) => {
    const v = (child.subcontractor || child.assignedTo || '').trim();
    if (v) {
      childVendorsSet.add(v);
      scopedChildWithVendorCount++;
    }
  });

  const childVendors = Array.from(childVendorsSet);

  if (childVendors.length === 1) {
    return {
      directVendor,
      hasScope: false,
      isInherited: true,
      displayVendor: childVendors[0],
      childVendors,
      scopedChildCount: scopedChildren.length,
      scopedChildWithVendorCount,
    };
  } else if (childVendors.length > 1) {
    return {
      directVendor,
      hasScope: false,
      isInherited: true,
      displayVendor: childVendors.join(', '),
      childVendors,
      scopedChildCount: scopedChildren.length,
      scopedChildWithVendorCount,
    };
  } else {
    return {
      directVendor,
      hasScope: false,
      isInherited: false,
      displayVendor: directVendor,
      childVendors: [],
      scopedChildCount: scopedChildren.length,
      scopedChildWithVendorCount: 0,
    };
  }
};
