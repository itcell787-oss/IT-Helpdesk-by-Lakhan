import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Building2,
  Layers,
  Plus,
  Search,
  Edit2,
  Trash2,
  Save,
  RotateCcw,
  Download,
  User as UserIcon,
  Monitor,
  Laptop,
  Server,
  HardDrive,
  Cpu,
  LayoutGrid,
  Table as TableIcon,
  Columns2,
  Eraser,
  Square,
  Check,
  X,
  MapPin,
  PackagePlus,
  Unlink,
  RefreshCw,
  AlertCircle,
  Grid3X3,
  Printer,
  FileSpreadsheet,
} from 'lucide-react';
import {
  Asset,
  Organization,
  SeatingBuilding,
  SeatingCell,
  SeatingCellKind,
  SeatingFloor,
  User as UserType,
  UserRole,
} from '../types';
import { api } from '../services/api';
import { SearchableEmployeeSelect } from './SearchableEmployeeSelect';

interface SeatingPlanViewProps {
  organizations: Organization[];
  users: UserType[];
  assets: Asset[];
  currentUser?: UserType | null;
  currentUserRole?: UserRole;
  onUpdateAsset?: (id: string, data: Partial<Asset>) => Promise<unknown> | void;
  onRefreshAssets?: () => Promise<void> | void;
}

type DesignerTool = 'select' | SeatingCellKind | 'erase';
type ViewMode = 'diagram' | 'table' | 'split';

const ZONE_META: Record<
  SeatingCellKind,
  {
    label: string;
    shortLabel: string;
    defaultColSpan: number;
    defaultRowSpan: number;
    cellClass: string;
    swatchClass: string;
  }
> = {
  seat: {
    label: 'Workstation Desk',
    shortLabel: 'Desk',
    defaultColSpan: 1,
    defaultRowSpan: 1,
    cellClass:
      'bg-yellow-300 text-slate-950 border-slate-600/70 dark:bg-amber-300 dark:text-slate-950 dark:border-slate-700',
    swatchClass: 'bg-yellow-300 border-slate-500',
  },
  meeting_cabin: {
    label: 'Meeting Cabin',
    shortLabel: 'Meeting Cabin',
    defaultColSpan: 2,
    defaultRowSpan: 2,
    cellClass:
      'bg-white text-slate-900 border-slate-700/80 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-500',
    swatchClass: 'bg-white border-slate-600',
  },
  conference_room: {
    label: 'Conference Room',
    shortLabel: 'Conference',
    defaultColSpan: 4,
    defaultRowSpan: 2,
    cellClass:
      'bg-yellow-300 text-slate-950 border-slate-700/80 dark:bg-amber-300 dark:text-slate-950 dark:border-slate-700',
    swatchClass: 'bg-yellow-300 border-slate-700',
  },
  entry: {
    label: 'Entry',
    shortLabel: 'Entry',
    defaultColSpan: 1,
    defaultRowSpan: 2,
    cellClass:
      'bg-slate-50 text-slate-900 border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-100 dark:border-slate-500',
    swatchClass: 'bg-slate-100 border-slate-600',
  },
  lift: {
    label: 'Lift',
    shortLabel: 'Lift',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    cellClass:
      'bg-slate-400 text-slate-950 border-slate-700/80 dark:bg-slate-500 dark:text-white dark:border-slate-400',
    swatchClass: 'bg-slate-400 border-slate-600',
  },
  server_room: {
    label: 'Server Room',
    shortLabel: 'Server Room',
    defaultColSpan: 1,
    defaultRowSpan: 1,
    cellClass:
      'bg-cyan-300 text-slate-950 border-slate-700/80 dark:bg-cyan-400 dark:text-slate-950 dark:border-cyan-700',
    swatchClass: 'bg-cyan-300 border-cyan-700',
  },
  pantry: {
    label: 'Pantry',
    shortLabel: 'Pantry',
    defaultColSpan: 1,
    defaultRowSpan: 2,
    cellClass:
      'bg-white text-slate-900 border-slate-700/80 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-500',
    swatchClass: 'bg-white border-slate-500',
  },
  washroom_m: {
    label: 'Washroom (Men)',
    shortLabel: 'Washroom M',
    defaultColSpan: 1,
    defaultRowSpan: 2,
    cellClass: 'bg-blue-600 text-white border-blue-900 dark:bg-blue-600 dark:text-white dark:border-blue-400',
    swatchClass: 'bg-blue-600 border-blue-800',
  },
  washroom_f: {
    label: 'Washroom (Women)',
    shortLabel: 'Washroom F',
    defaultColSpan: 1,
    defaultRowSpan: 2,
    cellClass:
      'bg-fuchsia-500 text-white border-fuchsia-900 dark:bg-fuchsia-500 dark:text-white dark:border-fuchsia-300',
    swatchClass: 'bg-fuchsia-500 border-fuchsia-800',
  },
  wall: {
    label: 'Wall',
    shortLabel: 'Wall',
    defaultColSpan: 2,
    defaultRowSpan: 1,
    cellClass: 'bg-red-600 text-white border-red-900 dark:bg-red-600 dark:text-white dark:border-red-400',
    swatchClass: 'bg-red-600 border-red-800',
  },
  custom_zone: {
    label: 'Custom Zone',
    shortLabel: 'Zone',
    defaultColSpan: 2,
    defaultRowSpan: 1,
    cellClass:
      'bg-emerald-100 text-emerald-950 border-emerald-700/70 dark:bg-emerald-900/70 dark:text-emerald-100 dark:border-emerald-500',
    swatchClass: 'bg-emerald-300 border-emerald-700',
  },
};

function getReadableTextColor(hex?: string): string {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return '#0f172a';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#0f172a' : '#ffffff';
}

function summarizeUserAssets(userAssets: Asset[]): string {
  if (userAssets.length === 0) return 'No assets assigned';
  const counts = new Map<string, number>();
  for (const a of userAssets) {
    // Give clean readable names (detect Keyboard/Mouse/Headset in peripheral names when possible)
    let bucket = a.type.charAt(0).toUpperCase() + a.type.slice(1);
    const lowerName = (a.name || '').toLowerCase();
    if (a.type === 'peripheral') {
      if (lowerName.includes('keyboard')) bucket = 'Keyboard';
      else if (lowerName.includes('mouse')) bucket = 'Mouse';
      else if (lowerName.includes('headset') || lowerName.includes('headphone')) bucket = 'Headset';
      else if (lowerName.includes('dock')) bucket = 'Dock';
      else if (lowerName.includes('webcam') || lowerName.includes('camera')) bucket = 'Webcam';
      else bucket = 'Peripheral';
    } else if (a.type === 'desktop') {
      bucket = 'CPU / Desktop';
    }
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, qty]) => `${qty} ${label}`)
    .join(' · ');
}

function buildOfficeTemplateClient(prefix: string): { rows: number; cols: number; cells: SeatingCell[] } {
  const cells: SeatingCell[] = [];
  let seq = 1;
  const seat = (row: number, col: number) => {
    const code = `${prefix}-D${String(seq++).padStart(2, '0')}`;
    cells.push({
      id: `cell-${prefix.toLowerCase()}-r${row}-c${col}-${Date.now()}-${seq}`,
      row,
      col,
      rowSpan: 1,
      colSpan: 1,
      kind: 'seat',
      seatCode: code,
    });
  };
  [0, 1, 2, 3].forEach((c) => seat(0, c));
  [0, 1, 2, 3].forEach((c) => seat(1, c));
  [0, 1, 2, 3].forEach((c) => seat(3, c));
  [0, 1, 2, 3, 4].forEach((c) => seat(4, c));
  [0, 1, 2, 3, 4].forEach((c) => seat(6, c));
  [0, 1, 2, 3].forEach((c) => seat(7, c));
  [7, 8, 9].forEach((c) => seat(7, c));
  [0, 1, 2, 3, 4, 5, 6].forEach((r) => seat(r, 10));
  [0, 1, 3, 4, 6].forEach((r) => seat(r, 12));
  [10, 11, 12].forEach((c) => seat(9, c));
  [10, 11, 12].forEach((c) => seat(10, c));

  const stamp = Date.now();
  cells.push(
    { id: `z-meet-${stamp}`, row: 0, col: 5, rowSpan: 2, colSpan: 2, kind: 'meeting_cabin', label: 'Meeting Cabin' },
    { id: `z-entry-${stamp}`, row: 2, col: 6, rowSpan: 2, colSpan: 1, kind: 'entry', label: 'Entry' },
    { id: `z-lift-${stamp}`, row: 4, col: 7, rowSpan: 2, colSpan: 3, kind: 'lift', label: 'Lift' },
    { id: `z-srv-${stamp}`, row: 7, col: 10, rowSpan: 1, colSpan: 1, kind: 'server_room', label: 'Server Room' },
    { id: `z-conf-${stamp}`, row: 9, col: 0, rowSpan: 3, colSpan: 7, kind: 'conference_room', label: 'Conference Room' },
    { id: `z-pan-${stamp}`, row: 9, col: 7, rowSpan: 3, colSpan: 1, kind: 'pantry', label: 'Pantry' },
    { id: `z-wm-${stamp}`, row: 9, col: 8, rowSpan: 3, colSpan: 1, kind: 'washroom_m', label: 'Washroom' },
    { id: `z-wf-${stamp}`, row: 9, col: 9, rowSpan: 3, colSpan: 1, kind: 'washroom_f', label: 'Washroom' },
    { id: `z-wall-${stamp}`, row: 11, col: 10, rowSpan: 1, colSpan: 3, kind: 'wall', label: 'Wall' }
  );
  return { rows: 12, cols: 13, cells };
}

function buildDeskRowsClient(prefix: string, rows: number, cols: number, targetSeats: number): SeatingCell[] {
  const cells: SeatingCell[] = [];
  let seq = 0;
  const limit = Math.max(1, Math.min(targetSeats, rows * cols));
  for (let r = 0; r < rows && seq < limit; r++) {
    if (r % 3 === 2 && rows >= 6) continue;
    for (let c = 0; c < cols && seq < limit; c++) {
      if (cols >= 8 && c === Math.floor(cols / 2)) continue;
      seq += 1;
      cells.push({
        id: `cell-${prefix.toLowerCase()}-r${r}-c${c}-${Date.now()}-${seq}`,
        row: r,
        col: c,
        rowSpan: 1,
        colSpan: 1,
        kind: 'seat',
        seatCode: `${prefix}-D${String(seq).padStart(2, '0')}`,
      });
    }
  }
  return cells;
}

export const SeatingPlanView: React.FC<SeatingPlanViewProps> = ({
  organizations,
  users,
  assets,
  currentUser,
  currentUserRole = 'admin',
  onUpdateAsset,
  onRefreshAssets,
}) => {
  const canManage = currentUserRole === 'superadmin' || currentUserRole === 'admin';

  const [buildings, setBuildings] = useState<SeatingBuilding[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [selectedOrgId, setSelectedOrgId] = useState<string>(() => {
    if (currentUser?.organizationId && organizations.some((o) => o.id === currentUser.organizationId)) {
      return currentUser.organizationId;
    }
    return organizations[0]?.id || '';
  });
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>('');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('');

  const [viewMode, setViewMode] = useState<ViewMode>('diagram');
  const [tableScope, setTableScope] = useState<'floor' | 'building'>('floor');
  const [showEmptyInTable, setShowEmptyInTable] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Floor designer & draft state
  const [designMode, setDesignMode] = useState(false);
  const [activeTool, setActiveTool] = useState<DesignerTool>('select');
  const [draftRows, setDraftRows] = useState(12);
  const [draftCols, setDraftCols] = useState(13);
  const [draftCells, setDraftCells] = useState<SeatingCell[]>([]);
  const [gridDensity, setGridDensity] = useState<'normal' | 'compact'>('normal');
  const [hoverCoord, setHoverCoord] = useState<{ row: number; col: number } | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [syncDeskToAssetsOnSave, setSyncDeskToAssetsOnSave] = useState(true);
  const [savingFloor, setSavingFloor] = useState(false);

  // Selected cell in schema
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [quickAssignAssetId, setQuickAssignAssetId] = useState('');
  const [assigningAssetBusy, setAssigningAssetBusy] = useState(false);

  // Building / Floor Modals
  const [showBuildingModal, setShowBuildingModal] = useState(false);
  const [editingBuilding, setEditingBuilding] = useState<SeatingBuilding | null>(null);
  const [bldgName, setBldgName] = useState('');
  const [bldgAddress, setBldgAddress] = useState('');
  const [bldgFloorCount, setBldgFloorCount] = useState(4);
  const [bldgPerFloorCap, setBldgPerFloorCap] = useState(100);
  const [bldgTotalCap, setBldgTotalCap] = useState(400);
  const [bldgPreset, setBldgPreset] = useState<'office_template' | 'desk_rows' | 'blank'>('office_template');
  const [bldgNotes, setBldgNotes] = useState('');
  const [submittingModal, setSubmittingModal] = useState(false);

  const [showFloorModal, setShowFloorModal] = useState(false);
  const [editingFloor, setEditingFloor] = useState<SeatingFloor | null>(null);
  const [flrName, setFlrName] = useState('');
  const [flrLevel, setFlrLevel] = useState(1);
  const [flrCapacity, setFlrCapacity] = useState(100);
  const [flrRows, setFlrRows] = useState(12);
  const [flrCols, setFlrCols] = useState(13);
  const [flrPreset, setFlrPreset] = useState<'office_template' | 'desk_rows' | 'blank'>('office_template');

  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'building'; building: SeatingBuilding }
    | { kind: 'floor'; building: SeatingBuilding; floor: SeatingFloor }
    | null
  >(null);

  const loadBuildings = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getSeatingBuildings();
      setBuildings(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load seating floor plans.' });
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    loadBuildings();
  }, [loadBuildings]);

  // Always resolve to an organization that actually exists in the dropdown (guards against stale/deleted user.organizationId)
  const effectiveOrgId = useMemo(() => {
    if (selectedOrgId && organizations.some((o) => o.id === selectedOrgId)) {
      return selectedOrgId;
    }
    if (currentUser?.organizationId && organizations.some((o) => o.id === currentUser.organizationId)) {
      return currentUser.organizationId;
    }
    if (organizations.length > 0) {
      return organizations[0].id;
    }
    return selectedOrgId || buildings[0]?.organizationId || '';
  }, [selectedOrgId, organizations, currentUser?.organizationId, buildings]);

  // Keep selectedOrgId state synchronized with effectiveOrgId
  useEffect(() => {
    if (effectiveOrgId && selectedOrgId !== effectiveOrgId) {
      setSelectedOrgId(effectiveOrgId);
    }
  }, [effectiveOrgId, selectedOrgId]);

  const orgBuildings = useMemo(
    () => buildings.filter((b) => b.organizationId === effectiveOrgId),
    [buildings, effectiveOrgId]
  );

  // Sync selected building when org changes
  useEffect(() => {
    if (orgBuildings.length === 0) {
      setSelectedBuildingId('');
      setSelectedFloorId('');
      return;
    }
    if (!orgBuildings.some((b) => b.id === selectedBuildingId)) {
      setSelectedBuildingId(orgBuildings[0].id);
    }
  }, [orgBuildings, selectedBuildingId]);

  const activeBuilding = useMemo(
    () => orgBuildings.find((b) => b.id === selectedBuildingId) || null,
    [orgBuildings, selectedBuildingId]
  );

  // Sync selected floor when building changes
  useEffect(() => {
    if (!activeBuilding || activeBuilding.floors.length === 0) {
      setSelectedFloorId('');
      return;
    }
    if (!activeBuilding.floors.some((f) => f.id === selectedFloorId)) {
      setSelectedFloorId(activeBuilding.floors[0].id);
    }
  }, [activeBuilding, selectedFloorId]);

  const activeFloor = useMemo(
    () => activeBuilding?.floors.find((f) => f.id === selectedFloorId) || null,
    [activeBuilding, selectedFloorId]
  );

  // Hydrate draft state whenever active floor changes
  useEffect(() => {
    if (activeFloor) {
      setDraftRows(activeFloor.rows || 12);
      setDraftCols(activeFloor.cols || 13);
      setDraftCells(activeFloor.cells || []);
      setHasUnsavedChanges(false);
      setSelectedCellId(null);
    } else {
      setDraftCells([]);
      setHasUnsavedChanges(false);
      setSelectedCellId(null);
    }
  }, [activeFloor]);

  // Index assets by userId and lowercased userName for instant O(1) lookup on every desk
  const assetsByUserId = useMemo(() => {
    const map = new Map<string, Asset[]>();
    for (const asset of assets) {
      const uid = asset.assignedUserId || asset.assignedToUserId;
      if (uid) {
        const list = map.get(uid) || [];
        list.push(asset);
        map.set(uid, list);
      }
    }
    return map;
  }, [assets]);

  const assetsByUserName = useMemo(() => {
    const map = new Map<string, Asset[]>();
    for (const asset of assets) {
      const uname = (asset.assignedUserName || asset.assignedToUserName || '').trim().toLowerCase();
      if (uname) {
        const list = map.get(uname) || [];
        list.push(asset);
        map.set(uname, list);
      }
    }
    return map;
  }, [assets]);

  const usersById = useMemo(() => {
    const map = new Map<string, UserType>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const getAssetsForCell = useCallback(
    (cell: SeatingCell): Asset[] => {
      if (cell.kind === 'server_room') {
        return assets.filter(
          (a) =>
            (a.type === 'server' || a.type === 'switch') &&
            ((a.locationDesk || '').toLowerCase().includes('server') ||
              (a.locationDesk || '').toLowerCase().includes('rack'))
        );
      }
      if (cell.assignedUserId && assetsByUserId.has(cell.assignedUserId)) {
        return assetsByUserId.get(cell.assignedUserId) || [];
      }
      if (cell.assignedUserName) {
        return assetsByUserName.get(cell.assignedUserName.trim().toLowerCase()) || [];
      }
      return [];
    },
    [assets, assetsByUserId, assetsByUserName]
  );

  // Map occupied coordinates to prevent overlapping cells
  const occupiedMap = useMemo(() => {
    const map = new Map<string, SeatingCell>();
    for (const cell of draftCells) {
      const rSpan = Math.max(1, cell.rowSpan || 1);
      const cSpan = Math.max(1, cell.colSpan || 1);
      for (let r = cell.row; r < cell.row + rSpan; r++) {
        for (let c = cell.col; c < cell.col + cSpan; c++) {
          map.set(`${r}:${c}`, cell);
        }
      }
    }
    return map;
  }, [draftCells]);

  const selectedCell = useMemo(
    () => draftCells.find((c) => c.id === selectedCellId) || null,
    [draftCells, selectedCellId]
  );

  // Search matching logic across seats & assigned assets
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const isCellMatchingSearch = useCallback(
    (cell: SeatingCell): boolean => {
      if (!normalizedSearch) return false;
      const cellAssets = getAssetsForCell(cell);
      const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
      return (
        (cell.seatCode || '').toLowerCase().includes(normalizedSearch) ||
        (cell.assignedUserName || '').toLowerCase().includes(normalizedSearch) ||
        (cell.label || '').toLowerCase().includes(normalizedSearch) ||
        (emp?.employeeCode || '').toLowerCase().includes(normalizedSearch) ||
        (emp?.email || '').toLowerCase().includes(normalizedSearch) ||
        cellAssets.some(
          (a) =>
            a.id.toLowerCase().includes(normalizedSearch) ||
            a.name.toLowerCase().includes(normalizedSearch) ||
            a.type.toLowerCase().includes(normalizedSearch) ||
            (a.serialNumber || '').toLowerCase().includes(normalizedSearch) ||
            (a.model || '').toLowerCase().includes(normalizedSearch)
        )
      );
    },
    [normalizedSearch, getAssetsForCell, usersById]
  );

  // Floor statistics
  const floorStats = useMemo(() => {
    const seats = draftCells.filter((c) => c.kind === 'seat');
    const occupied = seats.filter((c) => Boolean(c.assignedUserId || c.assignedUserName));
    const vacant = seats.length - occupied.length;
    const seenAssetIds = new Set<string>();
    for (const s of occupied) {
      for (const a of getAssetsForCell(s)) seenAssetIds.add(a.id);
    }
    return {
      placedSeats: seats.length,
      occupiedSeats: occupied.length,
      vacantSeats: vacant,
      assignedAssetCount: seenAssetIds.size,
      capacity: activeFloor?.seatingCapacity || 0,
    };
  }, [draftCells, getAssetsForCell, activeFloor]);

  // Helper: check if a rectangle fits within grid without colliding with other cells
  const canPlaceRect = (
    row: number,
    col: number,
    rowSpan: number,
    colSpan: number,
    ignoreCellId?: string
  ): boolean => {
    if (row < 0 || col < 0 || row + rowSpan > draftRows || col + colSpan > draftCols) return false;
    for (let r = row; r < row + rowSpan; r++) {
      for (let c = col; c < col + colSpan; c++) {
        const existing = occupiedMap.get(`${r}:${c}`);
        if (existing && existing.id !== ignoreCellId) return false;
      }
    }
    return true;
  };

  const generateNextSeatCode = (cells: SeatingCell[], floor?: SeatingFloor | null): string => {
    const prefix = `F${floor?.levelNumber ?? 1}`;
    const existingNums = new Set<number>();
    for (const c of cells) {
      if (c.kind === 'seat' && c.seatCode) {
        const m = c.seatCode.match(/(\d+)$/);
        if (m) existingNums.add(Number(m[1]));
      }
    }
    let next = 1;
    while (existingNums.has(next)) next += 1;
    return `${prefix}-D${String(next).padStart(2, '0')}`;
  };

  const handleEmptyGridCellClick = (row: number, col: number) => {
    if (!designMode || !canManage) return;
    if (activeTool === 'select' || activeTool === 'erase') {
      setSelectedCellId(null);
      return;
    }

    const meta = ZONE_META[activeTool];
    // Try default span first, fall back to 1x1 if default span doesn't fit
    let rSpan = meta.defaultRowSpan;
    let cSpan = meta.defaultColSpan;
    if (!canPlaceRect(row, col, rSpan, cSpan)) {
      rSpan = 1;
      cSpan = 1;
      if (!canPlaceRect(row, col, 1, 1)) return;
    }

    const newCell: SeatingCell = {
      id: `cell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      row,
      col,
      rowSpan: rSpan,
      colSpan: cSpan,
      kind: activeTool,
      ...(activeTool === 'seat'
        ? { seatCode: generateNextSeatCode(draftCells, activeFloor) }
        : { label: meta.label }),
    };

    setDraftCells((prev) => [...prev, newCell]);
    setSelectedCellId(newCell.id);
    setHasUnsavedChanges(true);
  };

  const handleOccupiedCellClick = (cell: SeatingCell) => {
    if (designMode && canManage && activeTool === 'erase') {
      setDraftCells((prev) => prev.filter((c) => c.id !== cell.id));
      if (selectedCellId === cell.id) setSelectedCellId(null);
      setHasUnsavedChanges(true);
      return;
    }
    setSelectedCellId(cell.id);
  };

  const updateSelectedCell = (patch: Partial<SeatingCell>) => {
    if (!selectedCell) return;
    const nextRowSpan = patch.rowSpan !== undefined ? Math.max(1, patch.rowSpan) : selectedCell.rowSpan || 1;
    const nextColSpan = patch.colSpan !== undefined ? Math.max(1, patch.colSpan) : selectedCell.colSpan || 1;
    if (
      (patch.rowSpan !== undefined || patch.colSpan !== undefined) &&
      !canPlaceRect(selectedCell.row, selectedCell.col, nextRowSpan, nextColSpan, selectedCell.id)
    ) {
      setFeedback({
        type: 'error',
        text: 'Cannot resize block because it overlaps an adjacent desk/zone or exceeds grid bounds.',
      });
      return;
    }
    setDraftCells((prev) =>
      prev.map((c) => (c.id === selectedCell.id ? { ...c, ...patch, rowSpan: nextRowSpan, colSpan: nextColSpan } : c))
    );
    setHasUnsavedChanges(true);
  };

  const deleteSelectedCell = () => {
    if (!selectedCell) return;
    setDraftCells((prev) => prev.filter((c) => c.id !== selectedCell.id));
    setSelectedCellId(null);
    setHasUnsavedChanges(true);
  };

  const handleSaveFloor = async (overrideCells?: SeatingCell[]) => {
    if (!activeBuilding || !activeFloor || !canManage) return;
    setSavingFloor(true);
    setFeedback(null);
    try {
      const res = await api.updateSeatingFloor(activeBuilding.id, activeFloor.id, {
        rows: draftRows,
        cols: draftCols,
        cells: overrideCells || draftCells,
        syncAssetLocations: syncDeskToAssetsOnSave,
      });
      setBuildings((prev) => prev.map((b) => (b.id === res.building.id ? res.building : b)));
      setHasUnsavedChanges(false);
      if (res.syncedAssetsCount && res.syncedAssetsCount > 0 && onRefreshAssets) {
        await onRefreshAssets();
      }
      setFeedback({
        type: 'success',
        text: `Saved ${activeBuilding.name} · ${activeFloor.name}${
          res.syncedAssetsCount ? ` (synced desk location on ${res.syncedAssetsCount} assigned asset${res.syncedAssetsCount === 1 ? '' : 's'})` : ''
        }.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save floor plan.' });
    } finally {
      setSavingFloor(false);
    }
  };

  // Assign user to selected seat (and auto-save immediately if not in bulk design mode)
  const handleAssignUserToSeat = async (userId: string) => {
    if (!selectedCell || selectedCell.kind !== 'seat') return;
    const emp = usersById.get(userId);
    const nextCells = draftCells.map((c) => {
      if (c.id === selectedCell.id) {
        return {
          ...c,
          assignedUserId: emp ? emp.id : undefined,
          assignedUserName: emp ? emp.name : undefined,
        };
      }
      return c;
    });
    setDraftCells(nextCells);
    if (!designMode && canManage) {
      await handleSaveFloor(nextCells);
    } else {
      setHasUnsavedChanges(true);
    }
  };

  const handleAssignAssetToSeatedUser = async () => {
    if (!selectedCell || !quickAssignAssetId || !onUpdateAsset || !canManage) return;
    const targetUserId = selectedCell.assignedUserId;
    const targetUser = targetUserId ? usersById.get(targetUserId) : undefined;
    const targetName = targetUser?.name || selectedCell.assignedUserName;
    if (!targetUserId && !targetName) return;

    setAssigningAssetBusy(true);
    setFeedback(null);
    try {
      const deskString = `${activeBuilding?.name || ''} • ${activeFloor?.name || ''}${
        selectedCell.seatCode ? ` • ${selectedCell.seatCode}` : ''
      }`.trim();

      await onUpdateAsset(quickAssignAssetId, {
        assignedUserId: targetUserId,
        assignedUserName: targetName,
        assignedToUserId: targetUserId,
        assignedToUserName: targetName,
        assignedToUserEmail: targetUser?.email,
        lifecycleStatus: 'in_service',
        locationDesk: deskString,
      });
      setQuickAssignAssetId('');
      setFeedback({
        type: 'success',
        text: `Assigned asset ${quickAssignAssetId} to ${targetName} at ${selectedCell.seatCode || 'selected desk'}.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to assign asset.' });
    } finally {
      setAssigningAssetBusy(false);
    }
  };

  const handleUnassignAssetFromUser = async (asset: Asset) => {
    if (!onUpdateAsset || !canManage) return;
    setAssigningAssetBusy(true);
    try {
      await onUpdateAsset(asset.id, {
        assignedUserId: '',
        assignedUserName: '',
        assignedToUserId: '',
        assignedToUserName: '',
        assignedToUserEmail: '',
        lifecycleStatus: 'in_stock',
      });
      setFeedback({ type: 'success', text: `Moved asset ${asset.id} (${asset.name}) back to In Stock pool.` });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to unassign asset.' });
    } finally {
      setAssigningAssetBusy(false);
    }
  };

  // Building CRUD handlers
  const openCreateBuildingModal = () => {
    setEditingBuilding(null);
    setBldgName('');
    setBldgAddress('');
    setBldgFloorCount(4);
    setBldgPerFloorCap(100);
    setBldgTotalCap(400);
    setBldgPreset('office_template');
    setBldgNotes('');
    setShowBuildingModal(true);
  };

  const openEditBuildingModal = (b: SeatingBuilding) => {
    setEditingBuilding(b);
    setBldgName(b.name);
    setBldgAddress(b.address || '');
    setBldgTotalCap(b.totalCapacity);
    setBldgNotes(b.notes || '');
    setShowBuildingModal(true);
  };

  const handleBuildingModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bldgName.trim()) return;
    setSubmittingModal(true);
    setFeedback(null);
    try {
      if (editingBuilding) {
        const updated = await api.updateSeatingBuilding(editingBuilding.id, {
          name: bldgName.trim(),
          address: bldgAddress.trim(),
          totalCapacity: Math.max(1, Number(bldgTotalCap) || 100),
          notes: bldgNotes.trim(),
        });
        setBuildings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        setFeedback({ type: 'success', text: `Updated building "${updated.name}".` });
      } else {
        const created = await api.createSeatingBuilding({
          organizationId: effectiveOrgId || organizations[0]?.id || '',
          name: bldgName.trim(),
          address: bldgAddress.trim() || undefined,
          totalCapacity: Math.max(1, Number(bldgTotalCap) || bldgFloorCount * bldgPerFloorCap),
          initialFloorCount: Math.max(1, Math.min(30, Number(bldgFloorCount) || 1)),
          defaultFloorCapacity: Math.max(1, Number(bldgPerFloorCap) || 100),
          layoutPreset: bldgPreset,
          notes: bldgNotes.trim() || undefined,
        });
        setBuildings((prev) => [...prev, created]);
        if (created.organizationId) setSelectedOrgId(created.organizationId);
        setSelectedBuildingId(created.id);
        if (created.floors[0]) setSelectedFloorId(created.floors[0].id);
        setFeedback({
          type: 'success',
          text: `Created "${created.name}" with ${created.floors.length} floor${created.floors.length === 1 ? '' : 's'} (${created.totalCapacity} total seating).`,
        });
      }
      setShowBuildingModal(false);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save building.' });
    } finally {
      setSubmittingModal(false);
    }
  };

  // Floor CRUD handlers
  const openAddFloorModal = () => {
    if (!activeBuilding) return;
    const nextLvl = activeBuilding.floors.reduce((m, f) => Math.max(m, f.levelNumber || 0), 0) + 1;
    setEditingFloor(null);
    setFlrName(`Floor ${nextLvl}`);
    setFlrLevel(nextLvl);
    setFlrCapacity(100);
    setFlrRows(12);
    setFlrCols(13);
    setFlrPreset('office_template');
    setShowFloorModal(true);
  };

  const openEditFloorModal = (flr: SeatingFloor) => {
    setEditingFloor(flr);
    setFlrName(flr.name);
    setFlrLevel(flr.levelNumber);
    setFlrCapacity(flr.seatingCapacity);
    setFlrRows(flr.rows);
    setFlrCols(flr.cols);
    setShowFloorModal(true);
  };

  const handleFloorModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBuilding || !flrName.trim()) return;
    setSubmittingModal(true);
    setFeedback(null);
    try {
      if (editingFloor) {
        const res = await api.updateSeatingFloor(activeBuilding.id, editingFloor.id, {
          name: flrName.trim(),
          levelNumber: Number(flrLevel) || 1,
          seatingCapacity: Math.max(1, Number(flrCapacity) || 100),
          rows: Math.max(4, Math.min(150, Number(flrRows) || 12)),
          cols: Math.max(4, Math.min(150, Number(flrCols) || 13)),
        });
        setBuildings((prev) => prev.map((b) => (b.id === res.building.id ? res.building : b)));
        setFeedback({ type: 'success', text: `Updated ${res.floor.name}.` });
      } else {
        const res = await api.addSeatingFloor(activeBuilding.id, {
          name: flrName.trim(),
          levelNumber: Number(flrLevel) || 1,
          seatingCapacity: Math.max(1, Number(flrCapacity) || 100),
          rows: Math.max(4, Math.min(150, Number(flrRows) || 12)),
          cols: Math.max(4, Math.min(150, Number(flrCols) || 13)),
          layoutPreset: flrPreset,
        });
        setBuildings((prev) => prev.map((b) => (b.id === res.building.id ? res.building : b)));
        setSelectedFloorId(res.floor.id);
        setFeedback({ type: 'success', text: `Added ${res.floor.name} (${res.floor.seatingCapacity} seating) to ${activeBuilding.name}.` });
      }
      setShowFloorModal(false);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save floor.' });
    } finally {
      setSubmittingModal(false);
    }
  };

  const executeConfirmDelete = async () => {
    if (!confirmDelete) return;
    setSubmittingModal(true);
    setFeedback(null);
    try {
      if (confirmDelete.kind === 'building') {
        await api.deleteSeatingBuilding(confirmDelete.building.id);
        setBuildings((prev) => prev.filter((b) => b.id !== confirmDelete.building.id));
        setFeedback({ type: 'success', text: `Deleted building "${confirmDelete.building.name}".` });
      } else {
        const res = await api.deleteSeatingFloor(confirmDelete.building.id, confirmDelete.floor.id);
        setBuildings((prev) => prev.map((b) => (b.id === res.building.id ? res.building : b)));
        setFeedback({ type: 'success', text: `Deleted ${confirmDelete.floor.name} from ${confirmDelete.building.name}.` });
      }
      setConfirmDelete(null);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to delete item.' });
    } finally {
      setSubmittingModal(false);
    }
  };

  // Directory table rows (current floor or all floors in building)
  const directoryRows = useMemo(() => {
    if (!activeBuilding) return [];
    const targetFloors: SeatingFloor[] =
      tableScope === 'building'
        ? activeBuilding.floors
        : activeFloor
        ? [{ ...activeFloor, cells: draftCells }]
        : [];

    const rows: Array<{
      floorId: string;
      floorName: string;
      cell: SeatingCell;
      user?: UserType;
      assets: Asset[];
      summary: string;
    }> = [];

    for (const flr of targetFloors) {
      const seatCells = flr.cells.filter((c) => c.kind === 'seat');
      for (const cell of seatCells) {
        const isOccupied = Boolean(cell.assignedUserId || cell.assignedUserName);
        if (!showEmptyInTable && !isOccupied) continue;
        const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
        const cellAssets = getAssetsForCell(cell);
        const summary = summarizeUserAssets(cellAssets);

        if (normalizedSearch) {
          const hit =
            flr.name.toLowerCase().includes(normalizedSearch) ||
            (cell.seatCode || '').toLowerCase().includes(normalizedSearch) ||
            (cell.assignedUserName || '').toLowerCase().includes(normalizedSearch) ||
            (emp?.employeeCode || '').toLowerCase().includes(normalizedSearch) ||
            (emp?.email || '').toLowerCase().includes(normalizedSearch) ||
            summary.toLowerCase().includes(normalizedSearch) ||
            cellAssets.some(
              (a) =>
                a.id.toLowerCase().includes(normalizedSearch) ||
                a.name.toLowerCase().includes(normalizedSearch) ||
                (a.serialNumber || '').toLowerCase().includes(normalizedSearch)
            );
          if (!hit) continue;
        }

        rows.push({
          floorId: flr.id,
          floorName: flr.name,
          cell,
          user: emp,
          assets: cellAssets,
          summary,
        });
      }
    }

    return rows.sort((a, b) => {
      if (a.floorName !== b.floorName) return a.floorName.localeCompare(b.floorName);
      return (a.cell.seatCode || '').localeCompare(b.cell.seatCode || '');
    });
  }, [activeBuilding, activeFloor, draftCells, tableScope, showEmptyInTable, usersById, getAssetsForCell, normalizedSearch]);

  const escapeCsvCell = (raw: unknown): string => {
    const str = String(raw ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const escapeHtml = (raw: unknown): string =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const handleExportSeatingCsv = () => {
    if (!activeBuilding) return;
    const org = organizations.find((o) => o.id === effectiveOrgId);
    const headers = [
      'Organization',
      'Building',
      'Floor',
      'Desk Code',
      'Status',
      'Employee Name',
      'Employee Code',
      'Email',
      'Asset Count',
      'Assigned Inventory Summary',
      'Assigned Asset Details',
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    const floorsToExport =
      tableScope === 'building'
        ? activeBuilding.floors
        : activeFloor
        ? [{ ...activeFloor, cells: draftCells }]
        : [];

    for (const flr of floorsToExport) {
      for (const cell of flr.cells.filter((c) => c.kind === 'seat')) {
        const isOcc = Boolean(cell.assignedUserId || cell.assignedUserName);
        const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
        const cellAssets = getAssetsForCell(cell);
        const cols = [
          org?.name || '',
          activeBuilding.name,
          flr.name,
          cell.seatCode || `R${cell.row + 1}C${cell.col + 1}`,
          isOcc ? 'Occupied' : 'Empty',
          cell.assignedUserName || '',
          emp?.employeeCode || '',
          emp?.email || '',
          String(cellAssets.length),
          summarizeUserAssets(cellAssets),
          cellAssets.map((a) => `${a.id} ${a.name} (${a.serialNumber || a.type})`).join(' | '),
        ].map(escapeCsvCell);
        lines.push(cols.join(','));
      }
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `seating_roster_${activeBuilding.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Visual 2D Floor Schema CSV export (exact row x column spreadsheet map + desk inventory key)
  const handleExportFloorSchemaCsv = () => {
    if (!activeBuilding || !activeFloor) return;
    const org = organizations.find((o) => o.id === effectiveOrgId);

    // Determine active bounding box so large canvases (e.g. 150x150) export cleanly without trailing empty rows/cols
    let boundRows = 1;
    let boundCols = 1;
    for (const c of draftCells) {
      boundRows = Math.max(boundRows, Math.min(draftRows, c.row + (c.rowSpan || 1)));
      boundCols = Math.max(boundCols, Math.min(draftCols, c.col + (c.colSpan || 1)));
    }
    if (draftCells.length === 0) {
      boundRows = Math.min(draftRows, 12);
      boundCols = Math.min(draftCols, 13);
    }

    const matrix: string[][] = Array.from({ length: boundRows }, () =>
      Array.from({ length: boundCols }, () => '')
    );

    for (const cell of draftCells) {
      if (cell.row < 0 || cell.col < 0 || cell.row >= boundRows || cell.col >= boundCols) continue;
      const rSpan = Math.max(1, Math.min(boundRows - cell.row, cell.rowSpan || 1));
      const cSpan = Math.max(1, Math.min(boundCols - cell.col, cell.colSpan || 1));

      if (cell.kind === 'seat') {
        const isOcc = Boolean(cell.assignedUserId || cell.assignedUserName);
        const cellAssets = getAssetsForCell(cell);
        const codeTag = cell.seatCode ? ` [${cell.seatCode}]` : '';
        const assetTag = cellAssets.length > 0 ? ` (${summarizeUserAssets(cellAssets)})` : '';
        matrix[cell.row][cell.col] = isOcc
          ? `${cell.assignedUserName || 'Assigned'}${codeTag}${assetTag}`
          : `Empty${codeTag}`;
      } else {
        const label = cell.label || ZONE_META[cell.kind].label;
        if (cell.kind === 'wall') {
          for (let r = cell.row; r < cell.row + rSpan; r++) {
            for (let c = cell.col; c < cell.col + cSpan; c++) {
              matrix[r][c] = label;
            }
          }
        } else {
          matrix[cell.row][cell.col] = label;
        }
      }
    }

    const lines: string[] = [];
    lines.push(
      [
        'Floor Plan Visual Schema',
        `${org?.name || 'Organization'} — ${activeBuilding.name} · ${activeFloor.name}`,
        `Grid: ${boundRows} Rows x ${boundCols} Cols`,
        `Occupied: ${floorStats.occupiedSeats}`,
        `Empty: ${floorStats.vacantSeats}`,
        `Assigned Assets: ${floorStats.assignedAssetCount}`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    lines.push('');

    // Column Header Row (Row \ Col, C1, C2, ...)
    const colHeader = ['Row \\ Col', ...Array.from({ length: boundCols }, (_, idx) => `C${idx + 1}`)];
    lines.push(colHeader.map(escapeCsvCell).join(','));

    // Visual 2D Matrix Rows
    for (let r = 0; r < boundRows; r++) {
      const rowValues = [`R${r + 1}`, ...matrix[r]];
      lines.push(rowValues.map(escapeCsvCell).join(','));
    }

    // Compact Seated Employee & Inventory Reference below the visual map
    const seatedCells = draftCells
      .filter((c) => c.kind === 'seat' && (c.assignedUserId || c.assignedUserName))
      .sort((a, b) => (a.seatCode || '').localeCompare(b.seatCode || ''));

    if (seatedCells.length > 0) {
      lines.push('');
      lines.push('');
      lines.push(
        ['Desk Code', 'Grid Pos', 'Employee Name', 'Employee Code', 'Assigned Asset Count', 'Assigned IT Inventory']
          .map(escapeCsvCell)
          .join(',')
      );
      for (const cell of seatedCells) {
        const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
        const cellAssets = getAssetsForCell(cell);
        lines.push(
          [
            cell.seatCode || `R${cell.row + 1}C${cell.col + 1}`,
            `R${cell.row + 1}C${cell.col + 1}`,
            cell.assignedUserName || '',
            emp?.employeeCode || '',
            String(cellAssets.length),
            summarizeUserAssets(cellAssets) || 'None',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
    }

    const bSlug = activeBuilding.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const fSlug = activeFloor.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `floor_schema_${bSlug}_${fSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({
      type: 'success',
      text: `Exported visual floor schema CSV for ${activeBuilding.name} · ${activeFloor.name} (${boundRows}×${boundCols}).`,
    });
  };

  // Print Visual Floor Schema via sandbox-safe hidden iframe (exact colors & merged rooms)
  const handlePrintFloorSchema = () => {
    if (!activeBuilding || !activeFloor) return;
    const org = organizations.find((o) => o.id === effectiveOrgId);

    let boundRows = 1;
    let boundCols = 1;
    for (const c of draftCells) {
      boundRows = Math.max(boundRows, Math.min(draftRows, c.row + (c.rowSpan || 1)));
      boundCols = Math.max(boundCols, Math.min(draftCols, c.col + (c.colSpan || 1)));
    }
    if (draftCells.length === 0) {
      boundRows = Math.min(draftRows, 12);
      boundCols = Math.min(draftCols, 13);
    }

    const anchorMap = new Map<string, SeatingCell>();
    const coveredSet = new Set<string>();
    for (const cell of draftCells) {
      if (cell.row < 0 || cell.col < 0 || cell.row >= boundRows || cell.col >= boundCols) continue;
      anchorMap.set(`${cell.row}:${cell.col}`, cell);
      const rSpan = Math.max(1, Math.min(boundRows - cell.row, cell.rowSpan || 1));
      const cSpan = Math.max(1, Math.min(boundCols - cell.col, cell.colSpan || 1));
      for (let r = cell.row; r < cell.row + rSpan; r++) {
        for (let c = cell.col; c < cell.col + cSpan; c++) {
          if (r !== cell.row || c !== cell.col) {
            coveredSet.add(`${r}:${c}`);
          }
        }
      }
    }

    const getPrintStyle = (cell: SeatingCell, isOcc: boolean): string => {
      if (cell.kind === 'seat') {
        return isOcc
          ? 'background:#ffffff;color:#0f172a;border:1px solid #334155;'
          : 'background:#fde047;color:#0f172a;border:1px solid #475569;';
      }
      if (cell.kind === 'custom_zone' && cell.customColor && /^#[0-9a-fA-F]{6}$/.test(cell.customColor)) {
        const txt = getReadableTextColor(cell.customColor);
        return `background:${cell.customColor};color:${txt};border:1px solid #334155;`;
      }
      switch (cell.kind) {
        case 'meeting_cabin':
          return 'background:#ffffff;color:#0f172a;border:1.5px solid #334155;';
        case 'conference_room':
          return 'background:#fde047;color:#0f172a;border:1.5px solid #334155;';
        case 'entry':
          return 'background:#f8fafc;color:#0f172a;border:1.5px solid #334155;';
        case 'lift':
          return 'background:#94a3b8;color:#0f172a;border:1.5px solid #334155;';
        case 'server_room':
          return 'background:#67e8f9;color:#0f172a;border:1.5px solid #0e7490;';
        case 'pantry':
          return 'background:#ffffff;color:#0f172a;border:1.5px solid #334155;';
        case 'washroom_m':
          return 'background:#2563eb;color:#ffffff;border:1.5px solid #1e3a8a;';
        case 'washroom_f':
          return 'background:#d946ef;color:#ffffff;border:1.5px solid #701a75;';
        case 'wall':
          return 'background:#dc2626;color:#ffffff;border:1.5px solid #7f1d1d;';
        default:
          return 'background:#e2e8f0;color:#0f172a;border:1px solid #475569;';
      }
    };

    const compactFont = boundCols > 18 || boundRows > 18 ? '8px' : '10px';
    const cellHeight = boundCols > 18 || boundRows > 18 ? '22px' : '32px';

    let tableRowsHtml = '';
    for (let r = 0; r < boundRows; r++) {
      let rowCellsHtml = `<th class="rc-hdr">R${r + 1}</th>`;
      for (let c = 0; c < boundCols; c++) {
        const key = `${r}:${c}`;
        if (coveredSet.has(key)) continue;
        const cell = anchorMap.get(key);
        if (!cell) {
          rowCellsHtml += `<td class="aisle"></td>`;
          continue;
        }
        const rSpan = Math.max(1, Math.min(boundRows - cell.row, cell.rowSpan || 1));
        const cSpan = Math.max(1, Math.min(boundCols - cell.col, cell.colSpan || 1));
        const spanAttrs = `${rSpan > 1 ? ` rowspan="${rSpan}"` : ''}${cSpan > 1 ? ` colspan="${cSpan}"` : ''}`;

        if (cell.kind === 'seat') {
          const isOcc = Boolean(cell.assignedUserId || cell.assignedUserName);
          const cellAssets = getAssetsForCell(cell);
          const style = getPrintStyle(cell, isOcc);
          const mainLabel = isOcc ? escapeHtml(cell.assignedUserName || 'Assigned') : 'Empty';
          const subParts: string[] = [];
          if (cell.seatCode) subParts.push(escapeHtml(cell.seatCode));
          if (isOcc && cellAssets.length > 0) subParts.push(`${cellAssets.length} IT`);
          const subLine = subParts.length > 0 ? `<div class="sub">${subParts.join(' · ')}</div>` : '';
          rowCellsHtml += `<td${spanAttrs} style="${style}" class="cell seat"><div class="lbl">${mainLabel}</div>${subLine}</td>`;
        } else {
          const style = getPrintStyle(cell, false);
          const label = escapeHtml(cell.label || ZONE_META[cell.kind].label);
          rowCellsHtml += `<td${spanAttrs} style="${style}" class="cell zone"><div class="lbl">${label}</div></td>`;
        }
      }
      tableRowsHtml += `<tr>${rowCellsHtml}</tr>`;
    }

    const colHdrHtml =
      `<th class="rc-hdr"></th>` +
      Array.from({ length: boundCols }, (_, i) => `<th class="rc-hdr">C${i + 1}</th>`).join('');

    const seatedCells = draftCells
      .filter((c) => c.kind === 'seat' && (c.assignedUserId || c.assignedUserName))
      .sort((a, b) => (a.seatCode || '').localeCompare(b.seatCode || ''));

    const rosterHtml =
      seatedCells.length > 0
        ? `
      <div class="roster-section">
        <h2>Seated Employees &amp; Assigned IT Inventory (${seatedCells.length})</h2>
        <table class="roster-table">
          <thead>
            <tr>
              <th>Desk</th>
              <th>Employee</th>
              <th>Code</th>
              <th>Assigned IT Inventory</th>
            </tr>
          </thead>
          <tbody>
            ${seatedCells
              .map((cell) => {
                const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
                const cellAssets = getAssetsForCell(cell);
                return `<tr>
                  <td class="mono">${escapeHtml(cell.seatCode || `R${cell.row + 1}C${cell.col + 1}`)}</td>
                  <td><strong>${escapeHtml(cell.assignedUserName || '')}</strong></td>
                  <td class="mono">${escapeHtml(emp?.employeeCode || '—')}</td>
                  <td>${escapeHtml(summarizeUserAssets(cellAssets) || 'No IT assets assigned')}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`
        : '';

    const printedAt = new Date().toLocaleString();
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(activeBuilding.name)} - ${escapeHtml(activeFloor.name)} Floor Schema</title>
  <style>
    @page { size: landscape; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 0; background: #ffffff; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .hdr h1 { margin: 0; font-size: 16px; font-weight: 800; }
    .hdr .meta { font-size: 11px; color: #475569; margin-top: 2px; }
    .stats { display: flex; gap: 14px; font-size: 11px; font-weight: 600; }
    .stats span strong { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    table.schema { width: 100%; border-collapse: collapse; table-layout: fixed; }
    table.schema th.rc-hdr { font-size: 8px; font-family: ui-monospace, monospace; color: #64748b; background: #f8fafc; border: 1px solid #cbd5e1; padding: 2px; text-align: center; width: 22px; }
    table.schema td.aisle { border: 1px solid #e2e8f0; background: #f8fafc; height: ${cellHeight}; }
    table.schema td.cell { height: ${cellHeight}; text-align: center; vertical-align: middle; padding: 2px 3px; overflow: hidden; }
    table.schema td.seat .lbl { font-size: ${compactFont}; font-weight: 700; line-height: 1.15; word-break: break-word; }
    table.schema td.seat .sub { font-size: 7.5px; font-family: ui-monospace, monospace; color: #334155; margin-top: 1px; }
    table.schema td.zone .lbl { font-size: ${compactFont}; font-weight: 800; line-height: 1.15; }
    .legend { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; font-size: 9.5px; color: #334155; align-items: center; }
    .lg-item { display: inline-flex; align-items: center; gap: 4px; }
    .sw { width: 11px; height: 11px; display: inline-block; border: 1px solid #334155; }
    .roster-section { margin-top: 16px; page-break-before: auto; }
    .roster-section h2 { font-size: 12px; font-weight: 700; margin: 0 0 6px 0; }
    table.roster-table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
    table.roster-table th, table.roster-table td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
    table.roster-table th { background: #f1f5f9; font-weight: 700; }
    table.roster-table tr { page-break-inside: avoid; }
    .mono { font-family: ui-monospace, monospace; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>${escapeHtml(org?.name || 'Organization')} — ${escapeHtml(activeBuilding.name)} · ${escapeHtml(activeFloor.name)}</h1>
      <div class="meta">Visual Seating &amp; Floor Plan Schema (${boundRows} Rows × ${boundCols} Columns) · Printed ${escapeHtml(printedAt)}</div>
    </div>
    <div class="stats">
      <span>Capacity: <strong>${floorStats.capacity}</strong></span>
      <span>Desks: <strong>${floorStats.placedSeats}</strong></span>
      <span>Occupied: <strong>${floorStats.occupiedSeats}</strong></span>
      <span>Empty: <strong>${floorStats.vacantSeats}</strong></span>
      <span>Assigned Assets: <strong>${floorStats.assignedAssetCount}</strong></span>
    </div>
  </div>
  <table class="schema">
    <thead><tr>${colHdrHtml}</tr></thead>
    <tbody>${tableRowsHtml}</tbody>
  </table>
  <div class="legend">
    <span class="lg-item"><span class="sw" style="background:#ffffff;"></span>Occupied Seat</span>
    <span class="lg-item"><span class="sw" style="background:#fde047;"></span>Empty Seat / Conference</span>
    <span class="lg-item"><span class="sw" style="background:#94a3b8;"></span>Lift</span>
    <span class="lg-item"><span class="sw" style="background:#67e8f9;"></span>Server Room</span>
    <span class="lg-item"><span class="sw" style="background:#2563eb;"></span>Washroom (Men)</span>
    <span class="lg-item"><span class="sw" style="background:#d946ef;"></span>Washroom (Women)</span>
    <span class="lg-item"><span class="sw" style="background:#dc2626;"></span>Wall</span>
  </div>
  ${rosterHtml}
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const cleanup = () => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      cleanup();
      setFeedback({ type: 'error', text: 'Unable to open print preview in this browser.' });
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    iframe.contentWindow.onafterprint = cleanup;
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(cleanup, 2000);
      }
    }, 150);
  };

  // Active employees sorted with current organization first for Seat Inspector searchable dropdown
  const selectableEmployees = useMemo(() => {
    return users
      .filter((u) => u.status !== 'suspended')
      .sort((a, b) => {
        const aSameOrg = a.organizationId === effectiveOrgId ? 0 : 1;
        const bSameOrg = b.organizationId === effectiveOrgId ? 0 : 1;
        if (aSameOrg !== bSameOrg) return aSameOrg - bSameOrg;
        return a.name.localeCompare(b.name);
      });
  }, [users, effectiveOrgId]);

  // Available / unassigned assets for quick assignment from seat inspector
  const assignableAssets = useMemo(() => {
    return assets
      .filter((a) => a.lifecycleStatus !== 'retired')
      .sort((a, b) => {
        const aUnassigned = !a.assignedUserId ? 0 : 1;
        const bUnassigned = !b.assignedUserId ? 0 : 1;
        if (aUnassigned !== bUnassigned) return aUnassigned - bUnassigned;
        return a.id.localeCompare(b.id);
      });
  }, [assets]);

  const cellW = gridDensity === 'compact' ? 68 : 92;
  const cellH = gridDensity === 'compact' ? 34 : 42;

  const applyDraftRows = (rawVal: number) => {
    const next = Math.max(4, Math.min(150, Math.floor(rawVal) || 4));
    setDraftRows(next);
    setDraftCells((prev) =>
      prev
        .filter((c) => c.row < next)
        .map((c) => ({
          ...c,
          rowSpan: Math.min(Math.max(1, c.rowSpan || 1), next - c.row),
        }))
    );
    setHasUnsavedChanges(true);
  };

  const applyDraftCols = (rawVal: number) => {
    const next = Math.max(4, Math.min(150, Math.floor(rawVal) || 4));
    setDraftCols(next);
    setDraftCells((prev) =>
      prev
        .filter((c) => c.col < next)
        .map((c) => ({
          ...c,
          colSpan: Math.min(Math.max(1, c.colSpan || 1), next - c.col),
        }))
    );
    setHasUnsavedChanges(true);
  };

  const handleCanvasBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!designMode || !canManage) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const col = Math.floor((e.clientX - rect.left) / cellW);
    const row = Math.floor((e.clientY - rect.top) / cellH);
    if (row < 0 || row >= draftRows || col < 0 || col >= draftCols) return;
    if (occupiedMap.has(`${row}:${col}`)) return;
    handleEmptyGridCellClick(row, col);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!designMode || !canManage) {
      if (hoverCoord) setHoverCoord(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const col = Math.floor((e.clientX - rect.left) / cellW);
    const row = Math.floor((e.clientY - rect.top) / cellH);
    if (row < 0 || row >= draftRows || col < 0 || col >= draftCols) {
      if (hoverCoord) setHoverCoord(null);
      return;
    }
    if (!hoverCoord || hoverCoord.row !== row || hoverCoord.col !== col) {
      setHoverCoord({ row, col });
    }
  };

  const activeOrg = organizations.find((o) => o.id === effectiveOrgId);

  if (!canManage) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Administrator access is required to view or edit Seating &amp; Floor Plans.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700/60 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Hierarchy Navigation Bar: Organization -> Building -> Floor */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="seating-org-select"
                className="text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap"
              >
                Organization
              </label>
              <select
                id="seating-org-select"
                value={effectiveOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {organizations.map((org) => {
                  const orgBldgCount = buildings.filter((b) => b.organizationId === org.id).length;
                  return (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.domain}){orgBldgCount > 0 ? ` · ${orgBldgCount} ${orgBldgCount === 1 ? 'building' : 'buildings'}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {activeBuilding && (
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
                <span aria-hidden="true">·</span>
                <span>
                  Building Capacity:{' '}
                  <strong className="text-slate-900 dark:text-slate-100 font-mono">
                    {activeBuilding.totalCapacity}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Floors:{' '}
                  <strong className="text-slate-900 dark:text-slate-100 font-mono">
                    {activeBuilding.floors.length}
                  </strong>
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {activeBuilding && activeFloor && (
              <>
                <button
                  type="button"
                  onClick={handlePrintFloorSchema}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  title="Print visual floor plan diagram (or Save as PDF)"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Schema
                </button>
                <button
                  type="button"
                  onClick={handleExportFloorSchemaCsv}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  title="Export 2D visual floor schema grid as CSV for Excel / Google Sheets"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export Schema CSV
                </button>
              </>
            )}
            {activeBuilding && (
              <button
                type="button"
                onClick={handleExportSeatingCsv}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                title="Export tabular seating & assigned IT inventory roster as CSV"
              >
                <Download className="w-3.5 h-3.5" />
                Export Roster CSV
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={openCreateBuildingModal}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Building / House
              </button>
            )}
          </div>
        </div>

        {/* Building Tabs */}
        {orgBuildings.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" /> Buildings:
              </span>
              {orgBuildings.map((b) => {
                const isActive = b.id === activeBuilding?.id;
                const bOccupied = b.floors.reduce(
                  (sum, flr) =>
                    sum + flr.cells.filter((c) => c.kind === 'seat' && (c.assignedUserId || c.assignedUserName)).length,
                  0
                );
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBuildingId(b.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                      isActive
                        ? 'bg-slate-900 text-white dark:bg-cyan-600 dark:text-white'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{b.name}</span>
                    <span className={`font-mono text-[11px] tabular-nums ${isActive ? 'text-cyan-200 dark:text-cyan-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      {bOccupied}/{b.totalCapacity}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeBuilding && canManage && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditBuildingModal(activeBuilding)}
                  className="px-2.5 py-1 text-xs font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1"
                  title="Edit building name or capacity"
                >
                  <Edit2 className="w-3 h-3" /> Edit Building
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete({ kind: 'building', building: activeBuilding })}
                  className="px-2.5 py-1 text-xs font-medium rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer flex items-center gap-1"
                  title="Delete building"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </div>
            )}
          </div>
        )}

        {/* Floor Tabs inside Active Building */}
        {activeBuilding && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" /> Floors:
              </span>
              {activeBuilding.floors
                .slice()
                .sort((a, b) => (a.levelNumber || 0) - (b.levelNumber || 0))
                .map((flr) => {
                  const isActive = flr.id === activeFloor?.id;
                  const occCount = flr.cells.filter(
                    (c) => c.kind === 'seat' && (c.assignedUserId || c.assignedUserName)
                  ).length;
                  return (
                    <button
                      key={flr.id}
                      type="button"
                      onClick={() => setSelectedFloorId(flr.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                        isActive
                          ? 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-200 border border-cyan-400 dark:border-cyan-700 font-semibold'
                          : 'bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span>{flr.name}</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-80">
                        ({occCount}/{flr.seatingCapacity})
                      </span>
                    </button>
                  );
                })}

              {canManage && (
                <button
                  type="button"
                  onClick={openAddFloorModal}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold text-cyan-700 dark:text-cyan-400 border border-dashed border-cyan-400/80 dark:border-cyan-700 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 cursor-pointer whitespace-nowrap flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add Floor
                </button>
              )}
            </div>

            {activeFloor && canManage && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditFloorModal(activeFloor)}
                  className="px-2.5 py-1 text-xs font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1"
                >
                  <Edit2 className="w-3 h-3" /> Floor Settings
                </button>
                {activeBuilding.floors.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({ kind: 'floor', building: activeBuilding, floor: activeFloor })
                    }
                    className="px-2 py-1 text-xs font-medium rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    title="Delete current floor"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Empty State if Organization has no Buildings */}
      {!loading && orgBuildings.length === 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
            <Building2 className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            No seating floor plans yet for {activeOrg?.name || 'this organization'}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Create your first building (for example, House 1 with 4 floors of 100 seats each) to map desks, assign employees, and view their hardware inventory visually.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateBuildingModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Create First Building &amp; Floors
            </button>
          )}
        </div>
      )}

      {/* Active Floor Workspace */}
      {activeBuilding && activeFloor && (
        <>
          {/* Controls, Search, Live Metrics, and View Mode Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            {/* Search & Live Stats */}
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[240px] max-w-sm">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Find employee, desk code, laptop, monitor, serial..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                <span>
                  Capacity <strong className="font-mono text-slate-900 dark:text-white">{floorStats.capacity}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Desks <strong className="font-mono text-slate-900 dark:text-white">{floorStats.placedSeats}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Occupied{' '}
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                    {floorStats.occupiedSeats}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Empty{' '}
                  <strong className="font-mono text-amber-700 dark:text-amber-400">
                    {floorStats.vacantSeats}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Assigned Assets{' '}
                  <strong className="font-mono text-cyan-700 dark:text-cyan-400">
                    {floorStats.assignedAssetCount}
                  </strong>
                </span>
              </div>
            </div>

            {/* Segmented View Switcher & Design Mode */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode('diagram')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'diagram'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Floor Schema
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'table'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <TableIcon className="w-3.5 h-3.5" /> Seating Table
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'split'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" /> Split View
                </button>
              </div>

              {canManage && viewMode !== 'table' && (
                <button
                  type="button"
                  onClick={() => {
                    setDesignMode((prev) => !prev);
                    setActiveTool('select');
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    designMode
                      ? 'bg-amber-500 text-slate-950 border-amber-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-cyan-500'
                  }`}
                >
                  <Grid3X3 className="w-3.5 h-3.5" />
                  {designMode ? 'Exit Designer' : 'Design Floor Layout'}
                </button>
              )}
            </div>
          </div>

          {/* Floor Schema Designer Toolbar */}
          {designMode && canManage && viewMode !== 'table' && (
            <div className="bg-slate-50 dark:bg-slate-900/95 rounded-xl border border-amber-400/70 dark:border-amber-500/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Floor Layout Designer — Click empty grid cells to place desks or rooms; click existing cells to inspect or erase.
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={syncDeskToAssetsOnSave}
                      onChange={(e) => setSyncDeskToAssetsOnSave(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Sync desk codes to assigned assets
                  </label>
                  {hasUnsavedChanges && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftRows(activeFloor.rows);
                        setDraftCols(activeFloor.cols);
                        setDraftCells(activeFloor.cells);
                        setHasUnsavedChanges(false);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Discard
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingFloor}
                    onClick={() => handleSaveFloor()}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingFloor ? 'Saving...' : hasUnsavedChanges ? 'Save Floor Plan *' : 'Save Floor Plan'}
                  </button>
                </div>
              </div>

              {/* Paint Palette */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                    activeTool === 'select'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-600 dark:border-cyan-500'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  Select / Inspect
                </button>
                {(Object.keys(ZONE_META) as SeatingCellKind[]).map((kind) => {
                  const meta = ZONE_META[kind];
                  const active = activeTool === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setActiveTool(kind)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-600 dark:border-cyan-500'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-xs border ${meta.swatchClass}`} />
                      {meta.shortLabel}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setActiveTool('erase')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                    activeTool === 'erase'
                      ? 'bg-rose-600 text-white border-rose-700'
                      : 'bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 border-rose-300 dark:border-rose-800'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" /> Erase (Aisle)
                </button>
              </div>

              {/* Grid Dimensions & Quick Templates */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-3 font-mono tabular-nums flex-wrap">
                  <div className="flex items-center gap-1">
                    <span className="font-sans text-slate-600 dark:text-slate-400 mr-0.5">Rows (4–150):</span>
                    <button
                      type="button"
                      onClick={() => applyDraftRows(draftRows - 1)}
                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={4}
                      max={150}
                      value={draftRows}
                      onChange={(e) => applyDraftRows(Number(e.target.value))}
                      aria-label="Schema grid rows"
                      className="w-14 px-1.5 py-0.5 text-center font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => applyDraftRows(draftRows + 1)}
                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="font-sans text-slate-600 dark:text-slate-400 mr-0.5">Cols (4–150):</span>
                    <button
                      type="button"
                      onClick={() => applyDraftCols(draftCols - 1)}
                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={4}
                      max={150}
                      value={draftCols}
                      onChange={(e) => applyDraftCols(Number(e.target.value))}
                      aria-label="Schema grid columns"
                      className="w-14 px-1.5 py-0.5 text-center font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => applyDraftCols(draftCols + 1)}
                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const tpl = buildOfficeTemplateClient(`F${activeFloor.levelNumber || 1}`);
                      setDraftRows(tpl.rows);
                      setDraftCols(tpl.cols);
                      setDraftCells(tpl.cells);
                      setSelectedCellId(null);
                      setHasUnsavedChanges(true);
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Load Office Blueprint Template
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetCap = Math.max(10, Math.min(5000, activeFloor.seatingCapacity || 100));
                      const colsNeeded = Math.max(draftCols, 13);
                      const seatsPerBandRow = Math.max(1, colsNeeded >= 8 ? colsNeeded - 1 : colsNeeded);
                      const neededDeskRows = Math.ceil(targetCap / seatsPerBandRow);
                      const rowsNeeded = Math.max(
                        draftRows,
                        Math.min(150, Math.ceil(neededDeskRows * 1.5) + 2)
                      );
                      setDraftRows(rowsNeeded);
                      setDraftCols(colsNeeded);
                      setDraftCells(
                        buildDeskRowsClient(`F${activeFloor.levelNumber || 1}`, rowsNeeded, colsNeeded, targetCap)
                      );
                      setSelectedCellId(null);
                      setHasUnsavedChanges(true);
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Auto-Fill Desk Bays ({activeFloor.seatingCapacity})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftCells([]);
                      setSelectedCellId(null);
                      setHasUnsavedChanges(true);
                    }}
                    className="px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    Clear Canvas
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Floor Schema Diagram + Side Inspector */}
          {(viewMode === 'diagram' || viewMode === 'split') && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Interactive Blueprint Grid (Coordinate-positioned for 60fps up to 150x150) */}
              <div className="xl:col-span-8 2xl:col-span-9 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span>
                      {activeBuilding.name} <span className="text-slate-400 mx-1">/</span> {activeFloor.name} Floor Schema
                    </span>
                    <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      ({draftRows} × {draftCols})
                    </span>
                    {designMode && hoverCoord && (
                      <span className="font-mono text-[11px] text-cyan-700 dark:text-cyan-400 tabular-nums">
                        · R{hoverCoord.row + 1}, C{hoverCoord.col + 1}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400 flex-wrap">
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-3 rounded-xs bg-white border border-slate-600 inline-block" /> Occupied Desk
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-3 rounded-xs bg-yellow-300 border border-slate-600 inline-block" /> Empty Seat
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-3 rounded-xs bg-cyan-300 border border-cyan-700 inline-block" /> Server Room
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-3 rounded-xs bg-slate-400 border border-slate-600 inline-block" /> Lift
                    </span>

                    <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setGridDensity('normal')}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                          gridDensity === 'normal'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Normal
                      </button>
                      <button
                        type="button"
                        onClick={() => setGridDensity('compact')}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                          gridDensity === 'compact'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Compact
                      </button>
                    </div>
                  </div>
                </div>

                <div className="p-3 overflow-auto max-h-[72vh] bg-slate-100/70 dark:bg-slate-950/70">
                  <div
                    onClick={handleCanvasBackgroundClick}
                    onMouseMove={handleCanvasMouseMove}
                    onMouseLeave={() => setHoverCoord(null)}
                    className={`relative bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 ${
                      designMode && canManage && activeTool !== 'select' && activeTool !== 'erase'
                        ? 'cursor-crosshair'
                        : ''
                    }`}
                    style={{
                      width: `${draftCols * cellW}px`,
                      height: `${draftRows * cellH}px`,
                      backgroundImage:
                        'linear-gradient(to right, rgba(148,163,184,0.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.28) 1px, transparent 1px)',
                      backgroundSize: `${cellW}px ${cellH}px`,
                    }}
                  >
                    {/* Hover Cell Highlight in Design Mode */}
                    {designMode &&
                      canManage &&
                      hoverCoord &&
                      !occupiedMap.has(`${hoverCoord.row}:${hoverCoord.col}`) && (
                        <div
                          className="pointer-events-none absolute bg-cyan-400/20 border border-cyan-500/80"
                          style={{
                            left: `${hoverCoord.col * cellW}px`,
                            top: `${hoverCoord.row * cellH}px`,
                            width: `${cellW}px`,
                            height: `${cellH}px`,
                          }}
                        />
                      )}

                    {/* Placed Desks & Structural Zones */}
                    {draftCells.map((cell) => {
                      const isSelected = cell.id === selectedCellId;
                      const isSearchMatch = isCellMatchingSearch(cell);
                      const rSpan = Math.max(1, cell.rowSpan || 1);
                      const cSpan = Math.max(1, cell.colSpan || 1);
                      const posStyle: React.CSSProperties = {
                        left: `${cell.col * cellW}px`,
                        top: `${cell.row * cellH}px`,
                        width: `${cSpan * cellW}px`,
                        height: `${rSpan * cellH}px`,
                      };

                      if (cell.kind === 'seat') {
                        const isOccupied = Boolean(cell.assignedUserId || cell.assignedUserName);
                        const cellAssets = getAssetsForCell(cell);
                        const summaryText = cellAssets.length > 0 ? summarizeUserAssets(cellAssets) : '';
                        return (
                          <button
                            key={cell.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOccupiedCellClick(cell);
                            }}
                            style={posStyle}
                            title={
                              isOccupied
                                ? `${cell.assignedUserName} (${cell.seatCode || 'Desk'}) — ${
                                    summaryText || 'No assigned assets'
                                  }`
                                : `Empty Desk (${cell.seatCode || 'Unlabeled'}) — Click to assign employee`
                            }
                            className={`absolute border px-1.5 py-0.5 text-left flex flex-col justify-center overflow-hidden transition-colors cursor-pointer select-none ${
                              isOccupied
                                ? 'bg-white text-slate-900 border-slate-700/80 hover:bg-cyan-50/70 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-500 dark:hover:bg-slate-700/80'
                                : 'bg-yellow-300 text-slate-950 border-slate-600/80 hover:bg-yellow-200 dark:bg-amber-300 dark:text-slate-950 dark:border-slate-700'
                            } ${
                              isSelected
                                ? 'ring-2 ring-inset ring-cyan-600 dark:ring-cyan-400 z-10'
                                : isSearchMatch
                                ? 'ring-2 ring-inset ring-emerald-500 z-10'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 w-full">
                              <span className={`${gridDensity === 'compact' ? 'text-[10px]' : 'text-[11px]'} font-semibold leading-tight truncate`}>
                                {isOccupied ? cell.assignedUserName : 'Empty'}
                              </span>
                              {isOccupied && cellAssets.length > 0 && (
                                <span className="text-[9px] font-mono font-bold text-cyan-800 dark:text-cyan-300 shrink-0 tabular-nums">
                                  {cellAssets.length}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-1 w-full">
                              <span className="text-[9px] font-mono opacity-70 truncate">
                                {cell.seatCode || ''}
                              </span>
                              {isOccupied && cellAssets.length > 0 && gridDensity === 'normal' && (
                                <span className="text-[8px] text-slate-500 dark:text-slate-400 truncate max-w-[65%]">
                                  {summaryText}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      }

                      // Structural / Room Zone
                      const meta = ZONE_META[cell.kind] || ZONE_META.custom_zone;
                      const customStyle =
                        cell.kind === 'custom_zone' && cell.customColor
                          ? {
                              backgroundColor: cell.customColor,
                              color: getReadableTextColor(cell.customColor),
                            }
                          : undefined;

                      return (
                        <button
                          key={cell.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOccupiedCellClick(cell);
                          }}
                          style={{
                            ...posStyle,
                            ...customStyle,
                          }}
                          className={`absolute border px-2 py-1 flex items-center justify-center text-center font-bold text-xs leading-tight transition-colors cursor-pointer select-none ${
                            customStyle ? 'border-slate-700/70' : meta.cellClass
                          } ${
                            isSelected
                              ? 'ring-2 ring-inset ring-cyan-500 z-10'
                              : isSearchMatch
                              ? 'ring-2 ring-inset ring-emerald-500 z-10'
                              : ''
                          }`}
                        >
                          <span className="truncate">{cell.label || meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right-Side Desk & Assigned Asset Inspector */}
              <div className="xl:col-span-4 2xl:col-span-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                {!selectedCell ? (
                  <div className="py-8 text-center space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Select a Desk or Room
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Click any seat on the floor diagram to view the assigned employee and their IT hardware inventory (laptops, monitors, CPU, keyboard, mouse, servers).
                    </p>
                  </div>
                ) : selectedCell.kind === 'seat' ? (
                  (() => {
                    const emp = selectedCell.assignedUserId
                      ? usersById.get(selectedCell.assignedUserId)
                      : undefined;
                    const seatAssets = getAssetsForCell(selectedCell);
                    const isOccupied = Boolean(selectedCell.assignedUserId || selectedCell.assignedUserName);

                    return (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                          <div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                              {activeBuilding.name} · {activeFloor.name}
                            </div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                              Desk {selectedCell.seatCode || `R${selectedCell.row + 1}C${selectedCell.col + 1}`}
                            </h4>
                          </div>
                          {designMode && canManage && (
                            <button
                              type="button"
                              onClick={deleteSelectedCell}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="Remove desk from floor"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {/* Desk Code Editor */}
                        {canManage && (
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Desk / Seat Code
                              </label>
                              <input
                                type="text"
                                value={selectedCell.seatCode || ''}
                                onChange={(e) => updateSelectedCell({ seatCode: e.target.value })}
                                placeholder="e.g. F1-D12"
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div className="flex items-end">
                              {hasUnsavedChanges && !designMode && (
                                <button
                                  type="button"
                                  onClick={() => handleSaveFloor()}
                                  disabled={savingFloor}
                                  className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                                >
                                  {savingFloor ? 'Saving...' : 'Save Desk'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Assigned Employee Section */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <UserIcon className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                              Assigned Employee
                            </span>
                            {isOccupied && canManage && (
                              <button
                                type="button"
                                onClick={() => handleAssignUserToSeat('')}
                                className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                              >
                                Mark Empty
                              </button>
                            )}
                          </div>

                          {isOccupied ? (
                            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1">
                              <div className="text-xs font-bold text-slate-900 dark:text-white">
                                {selectedCell.assignedUserName}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                {emp?.employeeCode && <span className="font-mono">{emp.employeeCode}</span>}
                                {emp?.employeeCode && emp?.title && <span aria-hidden="true">·</span>}
                                {emp?.title && <span>{emp.title}</span>}
                              </div>
                              {emp?.email && (
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                  {emp.email}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-lg bg-yellow-50 dark:bg-amber-950/30 border border-yellow-300/70 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200">
                              Seat is currently vacant (Empty).
                            </div>
                          )}

                          {canManage && (
                            <div className="pt-1">
                              <SearchableEmployeeSelect
                                users={selectableEmployees}
                                selectedUserId={selectedCell.assignedUserId || ''}
                                onSelect={(user) => handleAssignUserToSeat(user ? user.id : '')}
                                allowUnassigned={true}
                                unassignedLabel="Empty Seat (Unassigned)"
                                unassignedSublabel="Mark this desk as vacant / available"
                                align="right"
                                placeholder="Search user by name, email, code..."
                              />
                            </div>
                          )}
                        </div>

                        {/* Assigned Hardware Inventory */}
                        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <HardDrive className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                              Assigned IT Inventory
                            </span>
                            <span className="text-xs font-mono font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                              {seatAssets.length} item{seatAssets.length === 1 ? '' : 's'}
                            </span>
                          </div>

                          {seatAssets.length > 0 && (
                            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2">
                              {summarizeUserAssets(seatAssets)}
                            </div>
                          )}

                          {seatAssets.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {isOccupied
                                ? 'No IT assets are currently assigned to this employee.'
                                : 'Assign an employee to this desk to see or link their hardware inventory.'}
                            </p>
                          ) : (
                            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                              {seatAssets.map((a) => (
                                <div
                                  key={a.id}
                                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-start justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                      {a.name}
                                    </div>
                                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                      {a.id} · {a.type} · {a.serialNumber || a.model}
                                    </div>
                                  </div>
                                  {canManage && onUpdateAsset && (
                                    <button
                                      type="button"
                                      disabled={assigningAssetBusy}
                                      onClick={() => handleUnassignAssetFromUser(a)}
                                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                                      title="Return asset to stock pool"
                                    >
                                      <Unlink className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Quick Assign Asset directly to Seated Employee */}
                          {isOccupied && canManage && onUpdateAsset && (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Assign Hardware Asset to {selectedCell.assignedUserName}
                              </label>
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={quickAssignAssetId}
                                  onChange={(e) => setQuickAssignAssetId(e.target.value)}
                                  className="flex-1 min-w-0 px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                                >
                                  <option value="">Select asset to assign...</option>
                                  {assignableAssets.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      [{a.assignedUserId ? 'Reassign' : 'In Stock'}] {a.id} — {a.name} ({a.type})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={!quickAssignAssetId || assigningAssetBusy}
                                  onClick={handleAssignAssetToSeatedUser}
                                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer shrink-0 flex items-center gap-1"
                                >
                                  <PackagePlus className="w-3.5 h-3.5" /> Assign
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  /* Structural Room / Zone Inspector */
                  (() => {
                    const zoneAssets = getAssetsForCell(selectedCell);
                    return (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                          <div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">Floor Room / Zone</div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                              {selectedCell.label || ZONE_META[selectedCell.kind].label}
                            </h4>
                          </div>
                          {canManage && (
                            <button
                              type="button"
                              onClick={deleteSelectedCell}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="Remove zone"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {canManage && (
                          <div className="space-y-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Room / Zone Label
                              </label>
                              <input
                                type="text"
                                value={selectedCell.label || ''}
                                onChange={(e) => updateSelectedCell({ label: e.target.value })}
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                  Width (Columns)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={draftCols - selectedCell.col}
                                  value={selectedCell.colSpan || 1}
                                  onChange={(e) =>
                                    updateSelectedCell({ colSpan: Math.max(1, Number(e.target.value) || 1) })
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                  Height (Rows)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={draftRows - selectedCell.row}
                                  value={selectedCell.rowSpan || 1}
                                  onChange={(e) =>
                                    updateSelectedCell({ rowSpan: Math.max(1, Number(e.target.value) || 1) })
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            {selectedCell.kind === 'custom_zone' && (
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                  Zone Fill Color
                                </label>
                                <input
                                  type="color"
                                  value={selectedCell.customColor || '#a7f3d0'}
                                  onChange={(e) => updateSelectedCell({ customColor: e.target.value })}
                                  className="w-full h-8 rounded cursor-pointer border border-slate-300 dark:border-slate-700"
                                />
                              </div>
                            )}

                            {hasUnsavedChanges && (
                              <button
                                type="button"
                                onClick={() => handleSaveFloor()}
                                disabled={savingFloor}
                                className="w-full py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                              >
                                {savingFloor ? 'Saving...' : 'Save Floor Layout'}
                              </button>
                            )}
                          </div>
                        )}

                        {selectedCell.kind === 'server_room' && (
                          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <Server className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                              Server Room Infrastructure ({zoneAssets.length})
                            </div>
                            {zoneAssets.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                No server/switch hardware tagged to Server Room or Rack yet.
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {zoneAssets.map((a) => (
                                  <div
                                    key={a.id}
                                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs"
                                  >
                                    <div className="font-semibold text-slate-900 dark:text-white">{a.name}</div>
                                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      {a.id} · {a.locationDesk}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          )}

          {/* Seating & Assigned Asset Roster Table */}
          {(viewMode === 'table' || viewMode === 'split') && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Seating &amp; Assigned Inventory Directory
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Showing {directoryRows.length} seat{directoryRows.length === 1 ? '' : 's'} in{' '}
                    {tableScope === 'building'
                      ? `${activeBuilding.name} (All Floors)`
                      : `${activeBuilding.name} · ${activeFloor.name}`}
                  </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showEmptyInTable}
                      onChange={(e) => setShowEmptyInTable(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Include empty seats
                  </label>

                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setTableScope('floor')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        tableScope === 'floor'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Current Floor
                    </button>
                    <button
                      type="button"
                      onClick={() => setTableScope('building')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        tableScope === 'building'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      All Floors in Building
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/70 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Floor &amp; Desk</th>
                      <th className="py-2.5 px-3">Assigned Employee</th>
                      <th className="py-2.5 px-3">Inventory Breakdown</th>
                      <th className="py-2.5 px-3">Assigned Hardware Assets</th>
                      <th className="py-2.5 px-3 text-right">Locate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {directoryRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                          No seats match your current filter. Click any desk on the Floor Schema to assign an employee.
                        </td>
                      </tr>
                    ) : (
                      directoryRows.map((row) => {
                        const isOccupied = Boolean(row.cell.assignedUserId || row.cell.assignedUserName);
                        return (
                          <tr
                            key={`${row.floorId}-${row.cell.id}`}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-900 dark:text-white">
                                {row.cell.seatCode || `R${row.cell.row + 1}C${row.cell.col + 1}`}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.floorName}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              {isOccupied ? (
                                <div>
                                  <div className="font-semibold text-slate-900 dark:text-white">
                                    {row.cell.assignedUserName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                    {row.user?.employeeCode ? `${row.user.employeeCode} · ` : ''}
                                    {row.user?.email || row.user?.title || 'Assigned staff'}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-amber-700 dark:text-amber-400 font-medium">Empty Seat</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                                {row.summary}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              {row.assets.length === 0 ? (
                                <span className="text-slate-400">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {row.assets.map((a) => (
                                    <div key={a.id} className="text-[11px] text-slate-700 dark:text-slate-300">
                                      <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-400">
                                        {a.id}
                                      </span>{' '}
                                      {a.name}{' '}
                                      <span className="text-slate-400 font-mono">
                                        ({a.serialNumber || a.type})
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedFloorId(row.floorId);
                                  setSelectedCellId(row.cell.id);
                                  if (viewMode === 'table') setViewMode('diagram');
                                }}
                                className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500 hover:text-cyan-700 dark:hover:text-cyan-400 cursor-pointer"
                              >
                                View on Map
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal: Create / Edit Building */}
      {showBuildingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 max-w-lg w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                {editingBuilding ? `Edit Building — ${editingBuilding.name}` : 'Create Seating Building / House'}
              </h3>
              <button
                type="button"
                onClick={() => setShowBuildingModal(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBuildingModalSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Building / House Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Confiance House 1, HQ Tower B"
                  value={bldgName}
                  onChange={(e) => setBldgName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Campus / Street Address (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Corporate Park, Wing A"
                  value={bldgAddress}
                  onChange={(e) => setBldgAddress(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              {!editingBuilding ? (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Number of Floors *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        required
                        value={bldgFloorCount}
                        onChange={(e) => {
                          const cnt = Math.max(1, Math.min(30, Number(e.target.value) || 1));
                          setBldgFloorCount(cnt);
                          setBldgTotalCap(cnt * bldgPerFloorCap);
                        }}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Seats per Floor *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={5000}
                        required
                        value={bldgPerFloorCap}
                        onChange={(e) => {
                          const per = Math.max(1, Number(e.target.value) || 1);
                          setBldgPerFloorCap(per);
                          setBldgTotalCap(bldgFloorCount * per);
                        }}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Total Seating
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50000}
                        required
                        value={bldgTotalCap}
                        onChange={(e) => setBldgTotalCap(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Starting Floor Layout Template
                    </label>
                    <select
                      value={bldgPreset}
                      onChange={(e) => setBldgPreset(e.target.value as 'office_template' | 'desk_rows' | 'blank')}
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <option value="office_template">
                        Office Blueprint Template (Desks, Meeting Cabin, Lift, Server Room, Conference, Pantry, Washrooms)
                      </option>
                      <option value="desk_rows">Auto-Fill Workstation Desk Rows with Aisles</option>
                      <option value="blank">Blank Grid Canvas (Design from Scratch)</option>
                    </select>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Total Seating Capacity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50000}
                    required
                    value={bldgTotalCap}
                    onChange={(e) => setBldgTotalCap(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={bldgNotes}
                  onChange={(e) => setBldgNotes(e.target.value)}
                  placeholder="Floor allocation remarks, department wings..."
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowBuildingModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingModal}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submittingModal ? 'Saving...' : editingBuilding ? 'Save Building' : 'Create Building'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Floor */}
      {showFloorModal && activeBuilding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 max-w-md w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                {editingFloor ? `Floor Settings — ${editingFloor.name}` : `Add Floor to ${activeBuilding.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setShowFloorModal(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleFloorModalSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Floor Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={flrName}
                    onChange={(e) => setFlrName(e.target.value)}
                    placeholder="e.g. Floor 3"
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Level Number
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    required
                    value={flrLevel}
                    onChange={(e) => setFlrLevel(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Seating Cap.
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={flrCapacity}
                    onChange={(e) => setFlrCapacity(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Grid Rows
                  </label>
                  <input
                    type="number"
                    min={4}
                    max={150}
                    required
                    value={flrRows}
                    onChange={(e) => setFlrRows(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Grid Cols (max 150)
                  </label>
                  <input
                    type="number"
                    min={4}
                    max={150}
                    required
                    value={flrCols}
                    onChange={(e) => setFlrCols(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {!editingFloor && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Initial Floor Layout
                  </label>
                  <select
                    value={flrPreset}
                    onChange={(e) => setFlrPreset(e.target.value as 'office_template' | 'desk_rows' | 'blank')}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="office_template">Office Blueprint Template</option>
                    <option value="desk_rows">Auto-Fill Desk Bays</option>
                    <option value="blank">Blank Grid</option>
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowFloorModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingModal}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submittingModal ? 'Saving...' : editingFloor ? 'Save Floor' : 'Add Floor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirm Delete Building or Floor */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 max-w-md w-full p-6 rounded-2xl border border-rose-500/40 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-500" />
              {confirmDelete.kind === 'building'
                ? `Delete Building "${confirmDelete.building.name}"?`
                : `Delete ${confirmDelete.floor.name}?`}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {confirmDelete.kind === 'building'
                ? `This removes "${confirmDelete.building.name}" and all ${confirmDelete.building.floors.length} floor layout(s). Employee accounts and IT hardware assets remain intact.`
                : `This removes the floor plan for "${confirmDelete.floor.name}" from "${confirmDelete.building.name}". Assigned IT hardware assets remain intact.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingModal}
                onClick={executeConfirmDelete}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {submittingModal ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
