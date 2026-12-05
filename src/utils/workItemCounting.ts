import { WorkItem } from '../types';

export type OpnameStatusType = NonNullable<WorkItem['opnameStatus']>;
export type SatisfactionStatusType = 'Accepted' | 'Conditional' | 'Pending';

export interface CountableWorkUnit {
  /** Representative item counted as 1 unit (Sub if Area has Subs; Area if Area has no Subs/Components; direct/orphan Component otherwise) */
  item: WorkItem;
  /** Hierarchy level of the representative item (1 = Area, 2 = Sub, 3 = Component) */
  level: 1 | 2 | 3;
  /** Leaf/component rows represented by this unit for progress/status/cost aggregation */
  constituents: WorkItem[];
  /** True when the representative row itself has qty or unit filled */
  hasDirectScope: boolean;
}

export interface WorkItemsSummaryMetrics {
  countableUnits: CountableWorkUnit[];
  totalItemsCount: number;
  completedItemsCount: number;
  inProgressItemsCount: number;
  pendingItemsCount: number;
  averageProgressPercent: number;
  measurableLeaves: WorkItem[];
  totalWeightKg: number;
  totalCost: number;
}

/**
 * Checks whether a single WorkItem row has Qty (> 0) or a valid Satuan/Unit filled.
 * Empty/placeholder strings ("", "-", "0") are treated as unfilled.
 */
export function hasDirectQtyOrUnit(item: Partial<WorkItem> | null | undefined): boolean {
  if (!item) return false;
  const numQty = Number(item.qty);
  if (Number.isFinite(numQty) && numQty > 0) {
    return true;
  }
  const unitStr = typeof item.unit === 'string' ? item.unit.trim() : '';
  if (unitStr !== '' && unitStr !== '-' && unitStr !== '0') {
    return true;
  }
  return false;
}

function computeCategoryLevelMap(catItems: WorkItem[]): Map<string, 1 | 2 | 3> {
  const byId = new Map<string, WorkItem>();
  catItems.forEach((item) => byId.set(item.id, item));

  const memo = new Map<string, 1 | 2 | 3>();

  const resolveLevel = (item: WorkItem, visited: Set<string>): 1 | 2 | 3 => {
    const cached = memo.get(item.id);
    if (cached !== undefined) return cached;

    let lvl: 1 | 2 | 3 | undefined;
    if (item.itemLevel === 1 || item.isAreaHeader) {
      lvl = 1;
    } else if (item.itemLevel === 2) {
      lvl = 2;
    } else if (item.itemLevel === 3) {
      lvl = 3;
    } else if (item.parentId && !visited.has(item.id)) {
      const parent = byId.get(item.parentId);
      if (parent && parent.id !== item.id) {
        visited.add(item.id);
        const parentLvl = resolveLevel(parent, visited);
        lvl = parentLvl === 1 ? 2 : 3;
      }
    }

    if (lvl === undefined) {
      const parts = (item.itemNo || '').trim().split('.').filter(Boolean);
      if (parts.length <= 1 && (!item.type || item.type.trim() === '')) {
        lvl = 1;
      } else if (parts.length === 2) {
        lvl = 2;
      } else {
        lvl = 3;
      }
    }

    memo.set(item.id, lvl);
    return lvl;
  };

  catItems.forEach((item) => {
    resolveLevel(item, new Set());
  });

  return memo;
}

interface CategoryHierarchyStructure {
  levelMap: Map<string, 1 | 2 | 3>;
  areas: WorkItem[];
  subs: WorkItem[];
  components: WorkItem[];
  areaSubsMap: Map<string, WorkItem[]>;
  areaDirectCompsMap: Map<string, WorkItem[]>;
  subCompsMap: Map<string, WorkItem[]>;
  orphanSubs: WorkItem[];
  orphanComps: WorkItem[];
  childrenMap: Map<string, WorkItem[]>;
}

function buildCategoryHierarchy(catItems: WorkItem[]): CategoryHierarchyStructure {
  const levelMap = computeCategoryLevelMap(catItems);
  const byId = new Map<string, WorkItem>();
  catItems.forEach((item) => byId.set(item.id, item));

  const areas: WorkItem[] = [];
  const subs: WorkItem[] = [];
  const components: WorkItem[] = [];

  const areaByItemNo = new Map<string, WorkItem>();
  const subByItemNo = new Map<string, WorkItem>();

  catItems.forEach((item) => {
    const lvl = levelMap.get(item.id) || 3;
    const cleanNo = (item.itemNo || '').trim();
    if (lvl === 1) {
      areas.push(item);
      if (cleanNo && !areaByItemNo.has(cleanNo)) areaByItemNo.set(cleanNo, item);
    } else if (lvl === 2) {
      subs.push(item);
      if (cleanNo && !subByItemNo.has(cleanNo)) subByItemNo.set(cleanNo, item);
    } else {
      components.push(item);
    }
  });

  const areaSubsMap = new Map<string, WorkItem[]>();
  const areaDirectCompsMap = new Map<string, WorkItem[]>();
  const subCompsMap = new Map<string, WorkItem[]>();
  const childrenMap = new Map<string, WorkItem[]>();

  const pushChild = (map: Map<string, WorkItem[]>, parentId: string, child: WorkItem) => {
    const list = map.get(parentId);
    if (list) list.push(child);
    else map.set(parentId, [child]);

    const allChildren = childrenMap.get(parentId);
    if (allChildren) allChildren.push(child);
    else childrenMap.set(parentId, [child]);
  };

  const orphanSubs: WorkItem[] = [];
  subs.forEach((sub) => {
    let parentArea: WorkItem | undefined;
    if (sub.parentId) {
      const p = byId.get(sub.parentId);
      if (p && levelMap.get(p.id) === 1) {
        parentArea = p;
      }
    }
    if (!parentArea && sub.itemNo) {
      const cleanNo = sub.itemNo.trim();
      const dotIdx = cleanNo.indexOf('.');
      if (dotIdx > 0) {
        const areaNo = cleanNo.slice(0, dotIdx);
        parentArea = areaByItemNo.get(areaNo);
      }
    }
    if (parentArea) {
      pushChild(areaSubsMap, parentArea.id, sub);
    } else {
      orphanSubs.push(sub);
    }
  });

  const orphanComps: WorkItem[] = [];
  components.forEach((comp) => {
    let parentSub: WorkItem | undefined;
    let directParentArea: WorkItem | undefined;

    if (comp.parentId) {
      const p = byId.get(comp.parentId);
      if (p) {
        const pLvl = levelMap.get(p.id);
        if (pLvl === 2) parentSub = p;
        else if (pLvl === 1) directParentArea = p;
      }
    }

    if (!parentSub && !directParentArea && comp.itemNo) {
      const parts = comp.itemNo.trim().split('.').filter(Boolean);
      if (parts.length >= 3) {
        parentSub = subByItemNo.get(`${parts[0]}.${parts[1]}`);
        if (!parentSub) {
          directParentArea = areaByItemNo.get(parts[0]);
        }
      } else if (parts.length === 2) {
        parentSub = subByItemNo.get(`${parts[0]}.${parts[1]}`);
        if (!parentSub) {
          directParentArea = areaByItemNo.get(parts[0]);
        }
      }
    }

    if (parentSub) {
      pushChild(subCompsMap, parentSub.id, comp);
    } else if (directParentArea) {
      pushChild(areaDirectCompsMap, directParentArea.id, comp);
    } else {
      orphanComps.push(comp);
    }
  });

  return {
    levelMap,
    areas,
    subs,
    components,
    areaSubsMap,
    areaDirectCompsMap,
    subCompsMap,
    orphanSubs,
    orphanComps,
    childrenMap,
  };
}

function getCountableUnitsForCategory(catItems: WorkItem[]): CountableWorkUnit[] {
  if (catItems.length === 0) return [];
  const hierarchy = buildCategoryHierarchy(catItems);
  const units: CountableWorkUnit[] = [];

  const evaluateSub = (sub: WorkItem) => {
    const subComps = hierarchy.subCompsMap.get(sub.id) || [];
    const filledComps = subComps.filter(hasDirectQtyOrUnit);
    const directFilled = hasDirectQtyOrUnit(sub);

    if (directFilled || filledComps.length > 0) {
      units.push({
        item: sub,
        level: 2,
        constituents: filledComps.length > 0 ? filledComps : subComps.length > 0 ? subComps : [sub],
        hasDirectScope: directFilled,
      });
    }
  };

  hierarchy.areas.forEach((area) => {
    const childSubs = hierarchy.areaSubsMap.get(area.id) || [];
    const directComps = hierarchy.areaDirectCompsMap.get(area.id) || [];

    if (childSubs.length > 0) {
      // Area has Subs -> only count Subs; Area row and Components under Subs are not added as separate items.
      childSubs.forEach(evaluateSub);
      // If any direct components sit outside Subs under this Area, only ignore them when Subs exist per rule:
      // "jika dalam area ada sub, maka sub nya saja yang terhitung area & komponen tidak perlu"
    } else if (directComps.length > 0) {
      // Area has NO Subs, only direct Components -> count filled Components, not the Area header
      directComps.forEach((comp) => {
        if (hasDirectQtyOrUnit(comp)) {
          units.push({
            item: comp,
            level: 3,
            constituents: [comp],
            hasDirectScope: true,
          });
        }
      });
    } else {
      // Standalone Area with NO Subs and NO Components -> count Area itself if qty or unit is filled
      if (hasDirectQtyOrUnit(area)) {
        units.push({
          item: area,
          level: 1,
          constituents: [area],
          hasDirectScope: true,
        });
      }
    }
  });

  // Orphan Subs (when parent Area does not exist in dataset)
  hierarchy.orphanSubs.forEach(evaluateSub);

  // Orphan Components (when neither parent Area nor parent Sub exists in dataset)
  hierarchy.orphanComps.forEach((comp) => {
    if (hasDirectQtyOrUnit(comp)) {
      units.push({
        item: comp,
        level: 3,
        constituents: [comp],
        hasDirectScope: true,
      });
    }
  });

  return units;
}

/**
 * Returns the canonical list of CountableWorkUnit entries for a collection of WorkItems.
 *
 * Rules:
 * - Only rows/units with Qty (> 0) or valid Satuan/Unit filled are counted.
 * - If an Area (Level 1) has Subs (Level 2): ONLY the Subs are counted (Area and Components are not counted separately).
 *   A Sub counts as 1 item if the Sub itself has Qty/Unit filled OR any of its Components has Qty/Unit filled.
 * - If an Area has NO Subs and NO Components: the Area itself counts if Qty/Unit is filled (e.g. 1, 2, 3, 4 = 4 items).
 * - If an Area has NO Subs but has direct Components: filled Components are counted.
 *
 * When `contextItems` is supplied (e.g. computing filtered subset counts against full project items),
 * units are resolved on `contextItems` first and then matched against `items` so Sub counts remain stable.
 */
export function getCountableWorkUnits(items: WorkItem[], contextItems?: WorkItem[]): CountableWorkUnit[] {
  if (!items || items.length === 0) return [];

  if (contextItems && contextItems.length > 0 && contextItems.length !== items.length) {
    const activeIds = new Set(items.map((i) => i.id));
    const allUnits = getCountableWorkUnits(contextItems);
    const matched: CountableWorkUnit[] = [];

    allUnits.forEach((unit) => {
      const unitMatchedDirect = activeIds.has(unit.item.id);
      const matchedConstituents = unit.constituents.filter((c) => activeIds.has(c.id));
      if (unitMatchedDirect || matchedConstituents.length > 0) {
        matched.push({
          ...unit,
          constituents: matchedConstituents.length > 0 ? matchedConstituents : unit.constituents,
        });
      }
    });

    return matched;
  }

  const byCategory = new Map<string, WorkItem[]>();
  items.forEach((item) => {
    const key = item.categoryId || '__uncategorized__';
    const list = byCategory.get(key);
    if (list) list.push(item);
    else byCategory.set(key, [item]);
  });

  const result: CountableWorkUnit[] = [];
  byCategory.forEach((catItems) => {
    result.push(...getCountableUnitsForCategory(catItems));
  });

  return result;
}

/**
 * Returns the canonical item count according to the hierarchical Qty/Unit rule.
 */
export function countWorkItems(items: WorkItem[], contextItems?: WorkItem[]): number {
  return getCountableWorkUnits(items, contextItems).length;
}

/**
 * Returns a Set of item IDs representing the countable representative items.
 */
export function getCountableItemIdSet(items: WorkItem[], contextItems?: WorkItem[]): Set<string> {
  return new Set(getCountableWorkUnits(items, contextItems).map((u) => u.item.id));
}

/**
 * Returns measurable leaf items used to sum Cost (RAB) & Steel Tonnage accurately
 * without double-counting parent rows (Area/Sub) that summarize children underneath.
 * Preserves ALL Component costs & tonnages even when only Subs are counted in item counts.
 */
export function getMeasurableLeafItems(items: WorkItem[]): WorkItem[] {
  if (!items || items.length === 0) return [];

  const byCategory = new Map<string, WorkItem[]>();
  items.forEach((item) => {
    const key = item.categoryId || '__uncategorized__';
    const list = byCategory.get(key);
    if (list) list.push(item);
    else byCategory.set(key, [item]);
  });

  const leaves: WorkItem[] = [];

  byCategory.forEach((catItems) => {
    const hierarchy = buildCategoryHierarchy(catItems);

    const getDescendantsRecursive = (nodeId: string, visited = new Set<string>()): WorkItem[] => {
      if (visited.has(nodeId)) return [];
      visited.add(nodeId);
      const direct = hierarchy.childrenMap.get(nodeId) || [];
      const acc: WorkItem[] = [];
      direct.forEach((child) => {
        acc.push(child);
        acc.push(...getDescendantsRecursive(child.id, visited));
      });
      return acc;
    };

    catItems.forEach((item) => {
      const descendants = getDescendantsRecursive(item.id);
      if (descendants.length === 0) {
        leaves.push(item);
        return;
      }

      // If parent has children, check whether children hold actual costs/weights/scope.
      const childrenHaveValuesOrScope = descendants.some(
        (d) =>
          (Number(d.totalPrice) || 0) > 0 ||
          (Number(d.weightKg) || 0) > 0 ||
          (Number(d.unitPrice) || 0) > 0 ||
          hasDirectQtyOrUnit(d)
      );

      if (!childrenHaveValuesOrScope && ((Number(item.totalPrice) || 0) > 0 || (Number(item.weightKg) || 0) > 0)) {
        leaves.push(item);
      }
    });
  });

  return leaves;
}

export function getMeasurableLeafIdSet(items: WorkItem[]): Set<string> {
  return new Set(getMeasurableLeafItems(items).map((i) => i.id));
}

/**
 * Computes aggregated progress % (0-100) for a CountableWorkUnit.
 */
export function getUnitProgressPercent(unit: CountableWorkUnit): number {
  const { item, constituents } = unit;
  if (constituents.length === 0 || (constituents.length === 1 && constituents[0].id === item.id)) {
    return item.progressPercent !== undefined ? item.progressPercent : item.isCompleted ? 100 : 0;
  }

  let totalWeight = 0;
  let weightedSum = 0;
  let anyConstituentProgress = false;

  constituents.forEach((c) => {
    const p = c.progressPercent !== undefined ? c.progressPercent : c.isCompleted ? 100 : 0;
    if (p > 0) anyConstituentProgress = true;
    const w =
      (Number(c.totalPrice) || 0) > 0
        ? Number(c.totalPrice)
        : (Number(c.weightKg) || 0) > 0
        ? Number(c.weightKg)
        : 1;
    totalWeight += w;
    weightedSum += p * w;
  });

  if (!anyConstituentProgress && (item.progressPercent || 0) > 0) {
    return item.progressPercent || 0;
  }

  if (totalWeight <= 0) return 0;
  return Math.round((weightedSum / totalWeight) * 10) / 10;
}

export function isUnitCompleted(unit: CountableWorkUnit): boolean {
  const { item, constituents } = unit;
  if (constituents.length === 0 || (constituents.length === 1 && constituents[0].id === item.id)) {
    return Boolean(item.isCompleted) || (item.progressPercent || 0) >= 100;
  }
  const allConstituentsCompleted = constituents.every(
    (c) => Boolean(c.isCompleted) || (c.progressPercent || 0) >= 100
  );
  if (allConstituentsCompleted) return true;
  const anyConstituentTouched = constituents.some(
    (c) => Boolean(c.isCompleted) || (c.progressPercent || 0) > 0
  );
  if (!anyConstituentTouched && (Boolean(item.isCompleted) || (item.progressPercent || 0) >= 100)) {
    return true;
  }
  return false;
}

export function getUnitOpnameStatus(unit: CountableWorkUnit): OpnameStatusType {
  const { item, constituents } = unit;
  if (constituents.length === 0 || (constituents.length === 1 && constituents[0].id === item.id)) {
    if (item.opnameStatus) return item.opnameStatus;
    if ((item.opnamePercent || 0) >= 100) return 'Terverifikasi';
    if ((item.opnamePercent || 0) > 0) return 'Dalam Pemeriksaan';
    return 'Belum Diperiksa';
  }

  const statuses = constituents.map((c) => {
    if (c.opnameStatus) return c.opnameStatus;
    if ((c.opnamePercent || 0) >= 100) return 'Terverifikasi';
    if ((c.opnamePercent || 0) > 0) return 'Dalam Pemeriksaan';
    return 'Belum Diperiksa';
  });

  const allDefault = statuses.every((s) => s === 'Belum Diperiksa');
  if (allDefault && item.opnameStatus && item.opnameStatus !== 'Belum Diperiksa') {
    return item.opnameStatus;
  }

  if (statuses.every((s) => s === 'Ditolak')) return 'Ditolak';
  if (statuses.some((s) => s === 'Revisi / Temuan' || s === 'Ditolak')) return 'Revisi / Temuan';
  if (statuses.every((s) => s === 'Terverifikasi')) return 'Terverifikasi';
  if (statuses.some((s) => s === 'Dalam Pemeriksaan' || s === 'Terverifikasi')) return 'Dalam Pemeriksaan';
  return 'Belum Diperiksa';
}

export function isUnitOpnameVerified(unit: CountableWorkUnit): boolean {
  const status = getUnitOpnameStatus(unit);
  if (status === 'Terverifikasi') return true;
  if (unit.constituents.length === 1 && unit.constituents[0].id === unit.item.id) {
    return (unit.item.opnamePercent || 0) >= 100;
  }
  return false;
}

export function getUnitOpnamePercent(unit: CountableWorkUnit): number {
  const { item, constituents } = unit;
  if (constituents.length === 0 || (constituents.length === 1 && constituents[0].id === item.id)) {
    const isVer = item.opnameStatus === 'Terverifikasi' || (item.opnamePercent || 0) >= 100;
    return Number(item.opnamePercent !== undefined ? item.opnamePercent : isVer ? 100 : 0);
  }

  const sum = constituents.reduce((acc, c) => {
    const isVer = c.opnameStatus === 'Terverifikasi' || (c.opnamePercent || 0) >= 100;
    return acc + Number(c.opnamePercent !== undefined ? c.opnamePercent : isVer ? 100 : 0);
  }, 0);

  if (sum === 0 && (item.opnamePercent || 0) > 0) {
    return item.opnamePercent || 0;
  }
  return Math.round(sum / constituents.length);
}

export function getUnitResolvedVendor(unit: CountableWorkUnit): string {
  const direct = (unit.item.subcontractor || unit.item.assignedTo || '').trim();
  if (direct) return direct;
  const childVendors = Array.from(
    new Set(
      unit.constituents
        .map((c) => (c.subcontractor || c.assignedTo || '').trim())
        .filter(Boolean)
    )
  );
  return childVendors[0] || '';
}

export function getUnitHasNote(
  unit: CountableWorkUnit,
  notesMap: Record<string, string>
): boolean {
  if (notesMap[unit.item.id] && notesMap[unit.item.id].trim().length > 0) return true;
  return unit.constituents.some((c) => Boolean(notesMap[c.id] && notesMap[c.id].trim().length > 0));
}

export function getUnitSatisfactionStatus(
  unit: CountableWorkUnit,
  notesMap: Record<string, string>,
  customStatusMap: Record<string, SatisfactionStatusType>,
  deriveSingle: (
    item: WorkItem,
    notes: Record<string, string>,
    custom: Record<string, SatisfactionStatusType>
  ) => SatisfactionStatusType
): SatisfactionStatusType {
  if (customStatusMap[unit.item.id]) return customStatusMap[unit.item.id];

  const { item, constituents } = unit;
  if (constituents.length === 0 || (constituents.length === 1 && constituents[0].id === item.id)) {
    return deriveSingle(item, notesMap, customStatusMap);
  }

  const childStatuses = constituents.map((c) => deriveSingle(c, notesMap, customStatusMap));
  if (childStatuses.some((s) => s === 'Conditional')) return 'Conditional';
  if (childStatuses.every((s) => s === 'Accepted')) return 'Accepted';
  if (deriveSingle(item, notesMap, customStatusMap) === 'Accepted' && childStatuses.every((s) => s === 'Pending')) {
    return 'Accepted';
  }
  return 'Pending';
}

/**
 * Computes complete, consistent project summary metrics (countable items, progress %, weight kg, cost Rp).
 */
export function summarizeWorkItems(items: WorkItem[]): WorkItemsSummaryMetrics {
  const countableUnits = getCountableWorkUnits(items);
  const measurableLeaves = getMeasurableLeafItems(items);

  const totalItemsCount = countableUnits.length;
  let completedItemsCount = 0;
  let inProgressItemsCount = 0;
  let pendingItemsCount = 0;
  let progressSum = 0;

  countableUnits.forEach((unit) => {
    const prog = getUnitProgressPercent(unit);
    progressSum += prog;
    if (isUnitCompleted(unit) || prog >= 100) {
      completedItemsCount++;
    } else if (prog > 0) {
      inProgressItemsCount++;
    } else {
      pendingItemsCount++;
    }
  });

  const averageProgressPercent =
    totalItemsCount > 0 ? Number((progressSum / totalItemsCount).toFixed(1)) : 0;

  const totalWeightKg = measurableLeaves.reduce((acc, i) => acc + (Number(i.weightKg) || 0), 0);
  const totalCost = measurableLeaves.reduce((acc, i) => acc + (Number(i.totalPrice) || 0), 0);

  return {
    countableUnits,
    totalItemsCount,
    completedItemsCount,
    inProgressItemsCount,
    pendingItemsCount,
    averageProgressPercent,
    measurableLeaves,
    totalWeightKg,
    totalCost,
  };
}
