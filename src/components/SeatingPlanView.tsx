import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
  Copy,
  ClipboardPaste,
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  BookmarkPlus,
  FolderOpen,
  ArrowRightLeft,
  CheckSquare,
  Hash,
  MousePointer2,
  UserMinus,
  GripVertical,
} from 'lucide-react';
import {
  Asset,
  Organization,
  SeatingBuilding,
  SeatingCell,
  SeatingCellKind,
  SeatingFloor,
  SeatingFloorTemplate,
  User as UserType,
  UserRole,
} from '../types';
import { api } from '../services/api';
import { SearchableEmployeeSelect } from './SearchableEmployeeSelect';
import { getBrandTitle, getSafeBrandLogoUrl, getBrandFileSlug } from '../utils/printBranding';

interface SeatingPlanViewProps {
  organization?: Organization | null;
  organizations: Organization[];
  users: UserType[];
  assets: Asset[];
  currentUser?: UserType | null;
  currentUserRole?: UserRole;
  onUpdateAsset?: (id: string, data: Partial<Asset>) => Promise<unknown> | void;
  onRefreshAssets?: () => Promise<void> | void;
  onRefreshUsers?: () => Promise<void> | void;
}

type DesignerTool = 'select' | SeatingCellKind | 'erase';
type ViewMode = 'diagram' | 'table' | 'split';

const ASSIGNABLE_CELL_KINDS: SeatingCellKind[] = ['seat', 'meeting_cabin', 'server_room', 'reception'];
const isAssignableCellKind = (kind: SeatingCellKind): boolean => ASSIGNABLE_CELL_KINDS.includes(kind);

function formatCellDeskLabel(
  buildingName: string | undefined,
  floorName: string | undefined,
  cell: SeatingCell
): string {
  const bName = (buildingName || '').trim();
  const fName = (floorName || '').trim();
  const roomFallback =
    cell.kind === 'meeting_cabin'
      ? 'Meeting Cabin'
      : cell.kind === 'server_room'
      ? 'Server Room'
      : cell.kind === 'reception'
      ? 'Reception'
      : '';
  const code = (cell.seatCode || '').trim();
  const roomLabel = (cell.label || '').trim() || roomFallback;
  let slotPart = '';
  if (cell.kind === 'seat') {
    slotPart = code || `R${cell.row + 1}C${cell.col + 1}`;
  } else {
    slotPart = code && roomLabel && code.toLowerCase() !== roomLabel.toLowerCase()
      ? `${roomLabel} (${code})`
      : code || roomLabel || `R${cell.row + 1}C${cell.col + 1}`;
  }
  return [bName, fName, slotPart].filter(Boolean).join(' • ');
}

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
  reception: {
    label: 'Reception',
    shortLabel: 'Reception',
    defaultColSpan: 2,
    defaultRowSpan: 1,
    cellClass:
      'bg-teal-200 text-teal-950 border-teal-700/80 dark:bg-teal-400 dark:text-slate-950 dark:border-teal-700',
    swatchClass: 'bg-teal-300 border-teal-700',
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
  organization,
  organizations,
  users,
  assets,
  currentUser,
  currentUserRole = 'admin',
  onUpdateAsset,
  onRefreshAssets,
  onRefreshUsers,
}) => {
  const canManage =
    currentUserRole === 'manager'
      ? false
      : currentUserRole === 'superadmin' ||
        currentUser?.privileges?.canManageSeating === true ||
        (currentUserRole === 'admin' && currentUser?.privileges?.canManageSeating !== false);
  const canView =
    canManage ||
    currentUser?.privileges?.canViewSeating === true ||
    currentUser?.privileges?.canManageSeating === true ||
    (Array.isArray(currentUser?.privileges?.allowedViews) &&
      currentUser.privileges.allowedViews.includes('seating-plans'));

  // Draggable split slider between Floor Schema (left) and Desk Description / Inspector (right)
  const [schemaSplitPct, setSchemaSplitPct] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('seating_schema_split_pct'));
      if (Number.isFinite(saved) && saved >= 35 && saved <= 82) return saved;
    } catch {}
    return 68;
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);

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
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [activeTool, setActiveTool] = useState<DesignerTool>('select');
  const [draftRows, setDraftRows] = useState(12);
  const [draftCols, setDraftCols] = useState(13);
  const [draftCells, setDraftCells] = useState<SeatingCell[]>([]);
  const [gridDensity, setGridDensity] = useState<'normal' | 'compact' | 'mini'>('normal');
  const [hoverCoord, setHoverCoord] = useState<{ row: number; col: number } | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [syncDeskToAssetsOnSave, setSyncDeskToAssetsOnSave] = useState(true);
  const [savingFloor, setSavingFloor] = useState(false);

  // Undo / Redo history
  const [undoStack, setUndoStack] = useState<Array<{ rows: number; cols: number; cells: SeatingCell[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ rows: number; cols: number; cells: SeatingCell[] }>>([]);

  // Single + Multi-Cell Selection & Marquee Drag
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [selectedCoords, setSelectedCoords] = useState<string[]>([]);
  const [selectionAnchor, setSelectionAnchor] = useState<{ row: number; col: number } | null>(null);
  const [dragBox, setDragBox] = useState<{
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
    additive: boolean;
  } | null>(null);
  const isPaintingRef = useRef(false);
  const paintedCoordsRef = useRef<Set<string>>(new Set());
  const skipNextClickRef = useRef(false);

  // Cross-floor Cell / Block Clipboard
  const [clipboard, setClipboard] = useState<{
    cells: Array<Omit<SeatingCell, 'id'> & { relRow: number; relCol: number }>;
    width: number;
    height: number;
    sourceLabel: string;
  } | null>(null);
  const [pasteKeepEmpty, setPasteKeepEmpty] = useState(true);

  // Mass Update Panel Controls
  const [massDeskPrefix, setMassDeskPrefix] = useState('F1-D');
  const [massDeskStart, setMassDeskStart] = useState(1);
  const [massDeskPad, setMassDeskPad] = useState(2);
  const [massDeskDirection, setMassDeskDirection] = useState<'row' | 'col'>('row');
  const [massIncludeEmptySlots, setMassIncludeEmptySlots] = useState(true);
  const [massZoneKind, setMassZoneKind] = useState<SeatingCellKind>('seat');
  const [massZoneLabel, setMassZoneLabel] = useState('');
  const [massZoneColor, setMassZoneColor] = useState('#38bdf8');

  // Custom Floor Templates & Floor-to-Floor Copy
  const [templates, setTemplates] = useState<SeatingFloorTemplate[]>([]);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplDescription, setTplDescription] = useState('');

  const [showCopyFloorModal, setShowCopyFloorModal] = useState(false);
  const [copySourceKey, setCopySourceKey] = useState(''); // `${buildingId}::${floorId}`
  const [copyTargetKeys, setCopyTargetKeys] = useState<string[]>([]);
  const [copyClearUsers, setCopyClearUsers] = useState(true);
  const [copyAutoPrefix, setCopyAutoPrefix] = useState(true);
  const [copyGridDims, setCopyGridDims] = useState(true);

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
  const [bldgPreset, setBldgPreset] = useState<string>('office_template');
  const [bldgNotes, setBldgNotes] = useState('');
  const [submittingModal, setSubmittingModal] = useState(false);

  const [showFloorModal, setShowFloorModal] = useState(false);
  const [editingFloor, setEditingFloor] = useState<SeatingFloor | null>(null);
  const [flrName, setFlrName] = useState('');
  const [flrLevel, setFlrLevel] = useState(1);
  const [flrCapacity, setFlrCapacity] = useState(100);
  const [flrRows, setFlrRows] = useState(12);
  const [flrCols, setFlrCols] = useState(13);
  const [flrPreset, setFlrPreset] = useState<string>('office_template');

  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'building'; building: SeatingBuilding }
    | { kind: 'floor'; building: SeatingBuilding; floor: SeatingFloor }
    | null
  >(null);

  const loadBuildings = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [bldgData, tplData] = await Promise.all([
        api.getSeatingBuildings(),
        api.getSeatingTemplates().catch(() => []),
      ]);
      setBuildings(Array.isArray(bldgData) ? bldgData : []);
      setTemplates(Array.isArray(tplData) ? tplData : []);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load seating floor plans.' });
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    loadBuildings();
  }, [loadBuildings]);

  // Smooth horizontal drag resizing between Floor Schema and Desk Description panel
  useEffect(() => {
    if (!isResizingSplit) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const updateSplitFromClientX = (clientX: number) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((clientX - rect.left) / rect.width) * 100;
      const clamped = Math.round(Math.max(35, Math.min(82, rawPct)) * 10) / 10;
      setSchemaSplitPct(clamped);
    };

    const onMouseMove = (e: MouseEvent) => {
      updateSplitFromClientX(e.clientX);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        updateSplitFromClientX(e.touches[0].clientX);
      }
    };
    const onStop = () => {
      setIsResizingSplit(false);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onStop);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onStop);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onStop);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onStop);
    };
  }, [isResizingSplit]);

  useEffect(() => {
    try {
      window.localStorage.setItem('seating_schema_split_pct', String(schemaSplitPct));
    } catch {}
  }, [schemaSplitPct]);

  // Lock background page scroll while browser-tab full-screen designer is active
  useEffect(() => {
    if (!isFullScreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullScreen]);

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
      setSelectedCoords([]);
      setSelectionAnchor(null);
      setUndoStack([]);
      setRedoStack([]);
      setMassDeskPrefix(`F${activeFloor.levelNumber || 1}-D`);
    } else {
      setDraftCells([]);
      setHasUnsavedChanges(false);
      setSelectedCellId(null);
      setSelectedCoords([]);
      setSelectionAnchor(null);
      setUndoStack([]);
      setRedoStack([]);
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

  const getUserAssetsForCell = useCallback(
    (cell: SeatingCell): Asset[] => {
      if (cell.assignedUserId && assetsByUserId.has(cell.assignedUserId)) {
        return assetsByUserId.get(cell.assignedUserId) || [];
      }
      if (cell.assignedUserName) {
        return assetsByUserName.get(cell.assignedUserName.trim().toLowerCase()) || [];
      }
      return [];
    },
    [assetsByUserId, assetsByUserName]
  );

  const getServerInfraAssets = useCallback((): Asset[] => {
    return assets.filter(
      (a) =>
        (a.type === 'server' || a.type === 'switch') &&
        ((a.locationDesk || '').toLowerCase().includes('server') ||
          (a.locationDesk || '').toLowerCase().includes('rack'))
    );
  }, [assets]);

  const getAssetsForCell = useCallback(
    (cell: SeatingCell): Asset[] => {
      const userAssets = getUserAssetsForCell(cell);
      if (cell.kind === 'server_room') {
        const infra = getServerInfraAssets();
        if (userAssets.length === 0) return infra;
        const seen = new Set(userAssets.map((a) => a.id));
        return [...userAssets, ...infra.filter((a) => !seen.has(a.id))];
      }
      return userAssets;
    },
    [getUserAssetsForCell, getServerInfraAssets]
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
    const occupiedSeats = seats.filter((c) => Boolean(c.assignedUserId || c.assignedUserName));
    const occupiedRooms = draftCells.filter(
      (c) => c.kind !== 'seat' && isAssignableCellKind(c.kind) && Boolean(c.assignedUserId || c.assignedUserName)
    );
    const vacant = seats.length - occupiedSeats.length;
    const seenAssetIds = new Set<string>();
    for (const s of [...occupiedSeats, ...occupiedRooms]) {
      for (const a of getUserAssetsForCell(s)) seenAssetIds.add(a.id);
    }
    return {
      placedSeats: seats.length,
      occupiedSeats: occupiedSeats.length + occupiedRooms.length,
      vacantSeats: vacant,
      assignedAssetCount: seenAssetIds.size,
      capacity: activeFloor?.seatingCapacity || 0,
    };
  }, [draftCells, getUserAssetsForCell, activeFloor]);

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

  const selectedCoordSet = useMemo(() => new Set(selectedCoords), [selectedCoords]);

  const selectedCells = useMemo(() => {
    const map = new Map<string, SeatingCell>();
    for (const key of selectedCoords) {
      const cell = occupiedMap.get(key);
      if (cell) map.set(cell.id, cell);
    }
    if (map.size === 0 && selectedCellId) {
      const single = draftCells.find((c) => c.id === selectedCellId);
      if (single) map.set(single.id, single);
    }
    return Array.from(map.values());
  }, [selectedCoords, occupiedMap, selectedCellId, draftCells]);

  const selectedCellIdSet = useMemo(() => new Set(selectedCells.map((c) => c.id)), [selectedCells]);

  const selectedEmptyCoords = useMemo(() => {
    const out: Array<{ row: number; col: number }> = [];
    for (const key of selectedCoords) {
      if (!occupiedMap.has(key)) {
        const [rStr, cStr] = key.split(':');
        const row = Number(rStr);
        const col = Number(cStr);
        if (Number.isInteger(row) && Number.isInteger(col) && row >= 0 && col >= 0 && row < draftRows && col < draftCols) {
          out.push({ row, col });
        }
      }
    }
    return out;
  }, [selectedCoords, occupiedMap, draftRows, draftCols]);

  const isMultiOrEmptySelection =
    selectedCells.length > 1 ||
    selectedCoords.length > 1 ||
    (selectedEmptyCoords.length > 0 && selectedCells.length === 0);

  const pushHistory = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-39), { rows: draftRows, cols: draftCols, cells: draftCells }]);
    setRedoStack([]);
  }, [draftRows, draftCols, draftCells]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((rPrev) => [...rPrev.slice(-39), { rows: draftRows, cols: draftCols, cells: draftCells }]);
      setDraftRows(last.rows);
      setDraftCols(last.cols);
      setDraftCells(last.cells);
      setHasUnsavedChanges(true);
      return prev.slice(0, -1);
    });
  }, [draftRows, draftCols, draftCells]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((uPrev) => [...uPrev.slice(-39), { rows: draftRows, cols: draftCols, cells: draftCells }]);
      setDraftRows(next.rows);
      setDraftCols(next.cols);
      setDraftCells(next.cells);
      setHasUnsavedChanges(true);
      return prev.slice(0, -1);
    });
  }, [draftRows, draftCols, draftCells]);

  const clearSelection = useCallback(() => {
    setSelectedCellId(null);
    setSelectedCoords([]);
    setSelectionAnchor(null);
  }, []);

  const getRectCoords = (r1: number, c1: number, r2: number, c2: number): string[] => {
    const minR = Math.max(0, Math.min(r1, r2));
    const maxR = Math.min(draftRows - 1, Math.max(r1, r2));
    const minC = Math.max(0, Math.min(c1, c2));
    const maxC = Math.min(draftCols - 1, Math.max(c1, c2));
    const coords: string[] = [];
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        coords.push(`${r}:${c}`);
      }
    }
    return coords;
  };

  const handleCopySelection = useCallback(() => {
    if (selectedCells.length === 0) {
      setFeedback({ type: 'error', text: 'Select one or more desks/rooms first to copy.' });
      return;
    }
    let minR = Infinity;
    let minC = Infinity;
    let maxR = -1;
    let maxC = -1;
    for (const c of selectedCells) {
      minR = Math.min(minR, c.row);
      minC = Math.min(minC, c.col);
      maxR = Math.max(maxR, c.row + (c.rowSpan || 1) - 1);
      maxC = Math.max(maxC, c.col + (c.colSpan || 1) - 1);
    }
    const items = selectedCells.map((c) => {
      const { id: _ignore, ...rest } = c;
      return {
        ...rest,
        relRow: c.row - minR,
        relCol: c.col - minC,
      };
    });
    const srcLabel = activeFloor ? `${activeBuilding?.name || ''} · ${activeFloor.name}` : 'Floor';
    setClipboard({
      cells: items,
      width: maxC - minC + 1,
      height: maxR - minR + 1,
      sourceLabel: srcLabel,
    });
    setFeedback({
      type: 'success',
      text: `Copied ${items.length} cell${items.length === 1 ? '' : 's'} from ${srcLabel}. Click any destination cell and press Paste (Ctrl+V).`,
    });
  }, [selectedCells, activeFloor, activeBuilding]);

  const handlePasteAtAnchor = useCallback(
    (explicitRow?: number, explicitCol?: number) => {
      if (!canManage || !clipboard || clipboard.cells.length === 0) return;
      const baseRow = explicitRow ?? selectionAnchor?.row ?? hoverCoord?.row ?? 0;
      const baseCol = explicitCol ?? selectionAnchor?.col ?? hoverCoord?.col ?? 0;

      // Auto-expand grid if needed up to 150x150
      const requiredRows = Math.min(150, Math.max(draftRows, baseRow + clipboard.height));
      const requiredCols = Math.min(150, Math.max(draftCols, baseCol + clipboard.width));

      pushHistory();
      const nextOccupied = new Set<string>(occupiedMap.keys());
      const workingCells = [...draftCells];
      const pastedIds: string[] = [];
      const pastedCoords: string[] = [];
      let skipped = 0;

      for (let i = 0; i < clipboard.cells.length; i++) {
        const item = clipboard.cells[i];
        const targetR = baseRow + item.relRow;
        const targetC = baseCol + item.relCol;
        const rSpan = Math.max(1, item.rowSpan || 1);
        const cSpan = Math.max(1, item.colSpan || 1);

        if (targetR < 0 || targetC < 0 || targetR + rSpan > requiredRows || targetC + cSpan > requiredCols) {
          skipped += 1;
          continue;
        }
        let collides = false;
        for (let r = targetR; r < targetR + rSpan; r++) {
          for (let c = targetC; c < targetC + cSpan; c++) {
            if (nextOccupied.has(`${r}:${c}`)) {
              collides = true;
              break;
            }
          }
          if (collides) break;
        }
        if (collides) {
          skipped += 1;
          continue;
        }

        const newId = `cell-paste-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`;
        const { relRow: _rr, relCol: _rc, ...rest } = item;
        const nextCell: SeatingCell = {
          ...rest,
          id: newId,
          row: targetR,
          col: targetC,
          rowSpan: rSpan,
          colSpan: cSpan,
          ...(item.kind === 'seat'
            ? {
                seatCode: generateNextSeatCode(workingCells, activeFloor),
                ...(pasteKeepEmpty ? { assignedUserId: undefined, assignedUserName: undefined } : {}),
              }
            : {}),
        };
        workingCells.push(nextCell);
        pastedIds.push(newId);
        for (let r = targetR; r < targetR + rSpan; r++) {
          for (let c = targetC; c < targetC + cSpan; c++) {
            nextOccupied.add(`${r}:${c}`);
            pastedCoords.push(`${r}:${c}`);
          }
        }
      }

      if (pastedIds.length === 0) {
        setFeedback({
          type: 'error',
          text: 'Could not paste here because target cells are occupied or out of grid bounds. Click an empty space and try Paste again.',
        });
        return;
      }

      if (requiredRows !== draftRows) setDraftRows(requiredRows);
      if (requiredCols !== draftCols) setDraftCols(requiredCols);
      setDraftCells(workingCells);
      setSelectedCoords(pastedCoords);
      setSelectedCellId(pastedIds.length === 1 ? pastedIds[0] : null);
      setSelectionAnchor({ row: baseRow, col: baseCol });
      setHasUnsavedChanges(true);
      setFeedback({
        type: 'success',
        text: `Pasted ${pastedIds.length} cell${pastedIds.length === 1 ? '' : 's'} at R${baseRow + 1}, C${baseCol + 1}${
          skipped > 0 ? ` (${skipped} skipped due to overlap)` : ''
        }.`,
      });
    },
    [canManage, clipboard, selectionAnchor, hoverCoord, draftRows, draftCols, draftCells, occupiedMap, activeFloor, pasteKeepEmpty, pushHistory]
  );

  // Mass Update Handlers
  const handleMassMarkEmpty = () => {
    const targetSeats = selectedCells.filter((c) => c.kind === 'seat');
    if (targetSeats.length === 0) {
      setFeedback({ type: 'error', text: 'No desks selected to mark empty.' });
      return;
    }
    const idSet = new Set(targetSeats.map((c) => c.id));
    pushHistory();
    setDraftCells((prev) =>
      prev.map((c) => (idSet.has(c.id) ? { ...c, assignedUserId: undefined, assignedUserName: undefined } : c))
    );
    setHasUnsavedChanges(true);
    setFeedback({
      type: 'success',
      text: `Marked ${targetSeats.length} selected desk${targetSeats.length === 1 ? '' : 's'} as Empty.`,
    });
  };

  const handleMassDeleteSelected = useCallback(() => {
    if (!canManage || selectedCells.length === 0) return;
    const idSet = new Set(selectedCells.map((c) => c.id));
    pushHistory();
    setDraftCells((prev) => prev.filter((c) => !idSet.has(c.id)));
    clearSelection();
    setHasUnsavedChanges(true);
    setFeedback({
      type: 'success',
      text: `Removed ${idSet.size} selected cell${idSet.size === 1 ? '' : 's'} from canvas.`,
    });
  }, [canManage, selectedCells, pushHistory, clearSelection]);

  const handleMassApplyDeskNumbers = () => {
    const existingSeats = selectedCells.filter((c) => c.kind === 'seat');
    const emptyTargets = massIncludeEmptySlots ? selectedEmptyCoords : [];
    if (existingSeats.length === 0 && emptyTargets.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Select desks (or empty grid cells with "Create empty desks in blank slots" checked) to assign custom desk numbers.',
      });
      return;
    }

    type TargetItem =
      | { isNew: false; cell: SeatingCell; row: number; col: number }
      | { isNew: true; row: number; col: number };

    const items: TargetItem[] = [
      ...existingSeats.map((cell) => ({ isNew: false as const, cell, row: cell.row, col: cell.col })),
      ...emptyTargets.map((pt) => ({ isNew: true as const, row: pt.row, col: pt.col })),
    ];

    items.sort((a, b) =>
      massDeskDirection === 'row'
        ? a.row !== b.row
          ? a.row - b.row
          : a.col - b.col
        : a.col !== b.col
        ? a.col - b.col
        : a.row - b.row
    );

    const startNum = Math.max(0, Math.floor(Number(massDeskStart) || 1));
    const padLen = Math.max(1, Math.min(5, Math.floor(Number(massDeskPad) || 2)));
    const prefix = massDeskPrefix;

    const updatedCodeById = new Map<string, string>();
    const createdSeats: SeatingCell[] = [];

    items.forEach((item, idx) => {
      const code = `${prefix}${String(startNum + idx).padStart(padLen, '0')}`;
      if (!item.isNew) {
        updatedCodeById.set(item.cell.id, code);
      } else {
        createdSeats.push({
          id: `cell-mass-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          row: item.row,
          col: item.col,
          rowSpan: 1,
          colSpan: 1,
          kind: 'seat',
          seatCode: code,
        });
      }
    });

    pushHistory();
    setDraftCells((prev) => [
      ...prev.map((c) => (updatedCodeById.has(c.id) ? { ...c, seatCode: updatedCodeById.get(c.id)! } : c)),
      ...createdSeats,
    ]);
    setHasUnsavedChanges(true);
    const firstCode = `${prefix}${String(startNum).padStart(padLen, '0')}`;
    const lastCode = `${prefix}${String(startNum + items.length - 1).padStart(padLen, '0')}`;
    setFeedback({
      type: 'success',
      text: `Applied custom desk numbers ${firstCode} → ${lastCode} across ${items.length} desk${items.length === 1 ? '' : 's'}${
        createdSeats.length > 0 ? ` (created ${createdSeats.length} new empty desks)` : ''
      }.`,
    });
  };

  const handleMassFillOrConvert = (mergeIntoSingleRoom: boolean) => {
    if (selectedCoords.length === 0 && selectedCells.length === 0) return;

    const allCoords = selectedCoords.length > 0
      ? selectedCoords
      : selectedCells.flatMap((c) => getRectCoords(c.row, c.col, c.row + (c.rowSpan || 1) - 1, c.col + (c.colSpan || 1) - 1));

    const parsed = allCoords
      .map((k) => {
        const [r, c] = k.split(':').map(Number);
        return { row: r, col: c };
      })
      .filter((p) => Number.isInteger(p.row) && Number.isInteger(p.col));
    if (parsed.length === 0) return;

    pushHistory();
    const meta = ZONE_META[massZoneKind];

    if (mergeIntoSingleRoom && massZoneKind !== 'seat') {
      const minR = Math.min(...parsed.map((p) => p.row));
      const maxR = Math.max(...parsed.map((p) => p.row));
      const minC = Math.min(...parsed.map((p) => p.col));
      const maxC = Math.max(...parsed.map((p) => p.col));
      const rSpan = maxR - minR + 1;
      const cSpan = maxC - minC + 1;

      // Remove any cells overlapping the bounding box
      const remaining = draftCells.filter((c) => {
        const cEndR = c.row + (c.rowSpan || 1) - 1;
        const cEndC = c.col + (c.colSpan || 1) - 1;
        return cEndR < minR || c.row > maxR || cEndC < minC || c.col > maxC;
      });

      const mergedCell: SeatingCell = {
        id: `cell-zone-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        row: minR,
        col: minC,
        rowSpan: rSpan,
        colSpan: cSpan,
        kind: massZoneKind,
        label: massZoneLabel.trim() || meta.label,
        ...(massZoneKind === 'custom_zone' ? { customColor: massZoneColor } : {}),
      };
      setDraftCells([...remaining, mergedCell]);
      setSelectedCellId(mergedCell.id);
      setSelectedCoords(getRectCoords(minR, minC, maxR, maxC));
      setHasUnsavedChanges(true);
      setFeedback({
        type: 'success',
        text: `Merged ${rSpan}×${cSpan} block into "${mergedCell.label}".`,
      });
      return;
    }

    // Per-cell fill/convert across every selected coordinate
    const removeIds = new Set(selectedCells.map((c) => c.id));
    const working = draftCells.filter((c) => !removeIds.has(c.id));
    const nextCells: SeatingCell[] = [...working];
    const startNum = Math.max(0, Math.floor(Number(massDeskStart) || 1));
    const padLen = Math.max(1, Math.min(5, Math.floor(Number(massDeskPad) || 2)));

    const sortedPts = [...parsed].sort((a, b) =>
      massDeskDirection === 'row'
        ? a.row !== b.row
          ? a.row - b.row
          : a.col - b.col
        : a.col !== b.col
        ? a.col - b.col
        : a.row - b.row
    );

    sortedPts.forEach((pt, idx) => {
      if (massZoneKind === 'seat') {
        nextCells.push({
          id: `cell-fill-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          row: pt.row,
          col: pt.col,
          rowSpan: 1,
          colSpan: 1,
          kind: 'seat',
          seatCode: `${massDeskPrefix}${String(startNum + idx).padStart(padLen, '0')}`,
        });
      } else {
        nextCells.push({
          id: `cell-fill-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          row: pt.row,
          col: pt.col,
          rowSpan: 1,
          colSpan: 1,
          kind: massZoneKind,
          label: massZoneLabel.trim() || meta.label,
          ...(massZoneKind === 'custom_zone' ? { customColor: massZoneColor } : {}),
        });
      }
    });

    setDraftCells(nextCells);
    setHasUnsavedChanges(true);
    setFeedback({
      type: 'success',
      text: `Updated ${sortedPts.length} cell${sortedPts.length === 1 ? '' : 's'} as ${meta.label}.`,
    });
  };

  const handleSelectQuickGroup = (group: 'all_seats' | 'empty_seats' | 'occupied_seats' | 'all') => {
    const matched = draftCells.filter((c) => {
      if (group === 'all') return true;
      if (c.kind !== 'seat') return false;
      const isOcc = Boolean(c.assignedUserId || c.assignedUserName);
      if (group === 'all_seats') return true;
      if (group === 'empty_seats') return !isOcc;
      return isOcc;
    });
    const coords = matched.map((c) => `${c.row}:${c.col}`);
    setSelectedCoords(coords);
    setSelectedCellId(matched.length === 1 ? matched[0].id : null);
    if (matched.length > 0) {
      setSelectionAnchor({ row: matched[0].row, col: matched[0].col });
    }
    setFeedback({
      type: 'success',
      text: `Selected ${matched.length} ${
        group === 'empty_seats' ? 'empty desk' : group === 'occupied_seats' ? 'occupied desk' : group === 'all_seats' ? 'desk' : 'cell'
      }${matched.length === 1 ? '' : 's'}.`,
    });
  };

  // Keyboard shortcuts for Floor Layout Designer
  useEffect(() => {
    if (!canManage || !activeFloor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() || '';
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (isTyping) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'c' && selectedCells.length > 0) {
        e.preventDefault();
        handleCopySelection();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v' && designMode && clipboard) {
        e.preventDefault();
        handlePasteAtAnchor();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z' && designMode) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y' && designMode) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && designMode && selectedCells.length > 0) {
        e.preventDefault();
        handleMassDeleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        if (selectedCoords.length > 0 || selectedCellId) {
          clearSelection();
        } else if (isFullScreen) {
          setIsFullScreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canManage,
    activeFloor,
    designMode,
    selectedCells.length,
    selectedCoords.length,
    selectedCellId,
    clipboard,
    isFullScreen,
    handleCopySelection,
    handlePasteAtAnchor,
    handleUndo,
    handleRedo,
    handleMassDeleteSelected,
    clearSelection,
  ]);

  const handleEmptyGridCellClick = (row: number, col: number, e?: React.MouseEvent) => {
    if (!designMode || !canManage) return;
    const coordKey = `${row}:${col}`;

    if (activeTool === 'select') {
      if (e?.shiftKey && selectionAnchor) {
        const range = getRectCoords(selectionAnchor.row, selectionAnchor.col, row, col);
        setSelectedCoords(range);
        setSelectedCellId(null);
      } else if (e?.ctrlKey || e?.metaKey) {
        setSelectedCoords((prev) =>
          prev.includes(coordKey) ? prev.filter((k) => k !== coordKey) : [...prev, coordKey]
        );
        setSelectedCellId(null);
        setSelectionAnchor({ row, col });
      } else {
        setSelectedCoords([coordKey]);
        setSelectedCellId(null);
        setSelectionAnchor({ row, col });
      }
      return;
    }

    if (activeTool === 'erase') {
      clearSelection();
      return;
    }

    const meta = ZONE_META[activeTool];
    let rSpan = meta.defaultRowSpan;
    let cSpan = meta.defaultColSpan;
    if (!canPlaceRect(row, col, rSpan, cSpan)) {
      rSpan = 1;
      cSpan = 1;
      if (!canPlaceRect(row, col, 1, 1)) return;
    }

    pushHistory();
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
    setSelectedCoords([coordKey]);
    setSelectionAnchor({ row, col });
    setHasUnsavedChanges(true);
  };

  const handleOccupiedCellClick = (cell: SeatingCell, e?: React.MouseEvent) => {
    if (designMode && canManage && activeTool === 'erase') {
      pushHistory();
      setDraftCells((prev) => prev.filter((c) => c.id !== cell.id));
      if (selectedCellId === cell.id) setSelectedCellId(null);
      setSelectedCoords((prev) => prev.filter((k) => occupiedMap.get(k)?.id !== cell.id));
      setHasUnsavedChanges(true);
      return;
    }

    const coordKey = `${cell.row}:${cell.col}`;
    if (designMode && canManage && activeTool === 'select') {
      if (e?.shiftKey && selectionAnchor) {
        const range = getRectCoords(selectionAnchor.row, selectionAnchor.col, cell.row, cell.col);
        setSelectedCoords(range);
        setSelectedCellId(null);
        return;
      }
      if (e?.ctrlKey || e?.metaKey) {
        const already = selectedCellIdSet.has(cell.id);
        if (already) {
          const nextCoords = selectedCoords.filter((k) => occupiedMap.get(k)?.id !== cell.id);
          setSelectedCoords(nextCoords);
          if (selectedCellId === cell.id) setSelectedCellId(null);
        } else {
          const nextCoords = Array.from(new Set([...selectedCoords, coordKey]));
          setSelectedCoords(nextCoords);
          setSelectedCellId(nextCoords.length === 1 ? cell.id : null);
        }
        setSelectionAnchor({ row: cell.row, col: cell.col });
        return;
      }
    }

    setSelectedCellId(cell.id);
    setSelectedCoords([coordKey]);
    setSelectionAnchor({ row: cell.row, col: cell.col });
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
    pushHistory();
    setDraftCells((prev) =>
      prev.map((c) => (c.id === selectedCell.id ? { ...c, ...patch, rowSpan: nextRowSpan, colSpan: nextColSpan } : c))
    );
    setHasUnsavedChanges(true);
  };

  const deleteSelectedCell = () => {
    if (!selectedCell) return;
    pushHistory();
    setDraftCells((prev) => prev.filter((c) => c.id !== selectedCell.id));
    clearSelection();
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
      if (onRefreshAssets) {
        await onRefreshAssets();
      }
      if (onRefreshUsers) {
        await onRefreshUsers();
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

  // Assign user to selected seat, meeting cabin, server room, or reception (auto-saves immediately if not in bulk design mode)
  const handleAssignUserToSeat = async (userId: string) => {
    if (!selectedCell || !isAssignableCellKind(selectedCell.kind)) return;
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
      const deskString = formatCellDeskLabel(activeBuilding?.name, activeFloor?.name, selectedCell);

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
        text: `Assigned asset ${quickAssignAssetId} to ${targetName} at ${selectedCell.seatCode || selectedCell.label || ZONE_META[selectedCell.kind].label}.`,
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
        const isCustomTpl = bldgPreset.startsWith('tpl:');
        const created = await api.createSeatingBuilding({
          organizationId: effectiveOrgId || organizations[0]?.id || '',
          name: bldgName.trim(),
          address: bldgAddress.trim() || undefined,
          totalCapacity: Math.max(1, Number(bldgTotalCap) || bldgFloorCount * bldgPerFloorCap),
          initialFloorCount: Math.max(1, Math.min(30, Number(bldgFloorCount) || 1)),
          defaultFloorCapacity: Math.max(1, Number(bldgPerFloorCap) || 100),
          layoutPreset: isCustomTpl ? 'blank' : (bldgPreset as 'office_template' | 'desk_rows' | 'blank'),
          templateId: isCustomTpl ? bldgPreset.slice(4) : undefined,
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
        const isCustomTpl = flrPreset.startsWith('tpl:');
        const res = await api.addSeatingFloor(activeBuilding.id, {
          name: flrName.trim(),
          levelNumber: Number(flrLevel) || 1,
          seatingCapacity: Math.max(1, Number(flrCapacity) || 100),
          rows: Math.max(4, Math.min(150, Number(flrRows) || 12)),
          cols: Math.max(4, Math.min(150, Number(flrCols) || 13)),
          layoutPreset: isCustomTpl ? 'blank' : (flrPreset as 'office_template' | 'desk_rows' | 'blank'),
          templateId: isCustomTpl ? flrPreset.slice(4) : undefined,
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

  // Custom Floor Templates Handlers
  const openSaveTemplateModal = () => {
    if (!activeFloor) return;
    setTplName(`${activeBuilding?.name || 'Office'} — ${activeFloor.name} Template`);
    setTplDescription(`${draftRows}×${draftCols} grid with ${floorStats.placedSeats} desks`);
    setShowSaveTemplateModal(true);
  };

  const handleSaveCustomTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim()) return;
    setSubmittingModal(true);
    setFeedback(null);
    try {
      const created = await api.createSeatingTemplate({
        organizationId: effectiveOrgId || undefined,
        name: tplName.trim(),
        description: tplDescription.trim() || undefined,
        rows: draftRows,
        cols: draftCols,
        cells: draftCells.map((c) => ({
          ...c,
          assignedUserId: undefined,
          assignedUserName: undefined,
        })),
      });
      setTemplates((prev) => [created, ...prev]);
      setShowSaveTemplateModal(false);
      setFeedback({
        type: 'success',
        text: `Saved custom template "${created.name}" (${created.rows}×${created.cols}, ${
          created.cells.filter((c) => c.kind === 'seat').length
        } desks).`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save custom template.' });
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleApplyCustomTemplateToCurrentFloor = (tpl: SeatingFloorTemplate) => {
    if (!activeFloor) return;
    pushHistory();
    const prefix = `F${activeFloor.levelNumber || 1}`;
    const clonedCells: SeatingCell[] = tpl.cells.map((c, idx) => ({
      ...c,
      id: `cell-tpl-${Date.now()}-${idx}`,
      seatCode: c.kind === 'seat' && c.seatCode ? c.seatCode.replace(/^F\d+/i, prefix) : c.seatCode,
      assignedUserId: undefined,
      assignedUserName: undefined,
    }));
    setDraftRows(Math.max(4, Math.min(150, tpl.rows || 12)));
    setDraftCols(Math.max(4, Math.min(150, tpl.cols || 13)));
    setDraftCells(clonedCells);
    clearSelection();
    setHasUnsavedChanges(true);
    setDesignMode(true);
    setShowTemplatesModal(false);
    setFeedback({
      type: 'success',
      text: `Applied template "${tpl.name}" to ${activeFloor.name}. Click Save Floor Plan to persist.`,
    });
  };

  const handleDeleteCustomTemplate = async (tpl: SeatingFloorTemplate) => {
    try {
      await api.deleteSeatingTemplate(tpl.id);
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      setFeedback({ type: 'success', text: `Deleted custom template "${tpl.name}".` });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to delete template.' });
    }
  };

  // Copy Floor -> Floor (e.g. Floor 1 -> Floor 2, Floor 3, Floor 4)
  const openCopyFloorModal = () => {
    if (!activeBuilding || !activeFloor) return;
    const srcKey = `${activeBuilding.id}::${activeFloor.id}`;
    setCopySourceKey(srcKey);
    const otherFloorInSameBldg = activeBuilding.floors.find((f) => f.id !== activeFloor.id);
    setCopyTargetKeys(otherFloorInSameBldg ? [`${activeBuilding.id}::${otherFloorInSameBldg.id}`] : []);
    setCopyClearUsers(true);
    setCopyAutoPrefix(true);
    setCopyGridDims(true);
    setShowCopyFloorModal(true);
  };

  const handleExecuteCopyFloorToFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copySourceKey || copyTargetKeys.length === 0) return;
    const [srcBldgId, srcFloorId] = copySourceKey.split('::');
    const srcBuilding = orgBuildings.find((b) => b.id === srcBldgId);
    const srcFloor = srcBuilding?.floors.find((f) => f.id === srcFloorId);
    if (!srcBuilding || !srcFloor) return;

    // If copying from the currently active floor, use live draftCells/draftRows/draftCols so unsaved edits are included!
    const isCopyingActiveFloor = activeBuilding?.id === srcBldgId && activeFloor?.id === srcFloorId;
    const sourceRows = isCopyingActiveFloor ? draftRows : srcFloor.rows;
    const sourceCols = isCopyingActiveFloor ? draftCols : srcFloor.cols;
    const sourceCells = isCopyingActiveFloor ? draftCells : srcFloor.cells;

    setSubmittingModal(true);
    setFeedback(null);
    try {
      const updatedNames: string[] = [];
      let latestBuildings = [...buildings];

      for (const targetKey of copyTargetKeys) {
        if (targetKey === copySourceKey) continue;
        const [tgtBldgId, tgtFloorId] = targetKey.split('::');
        const tgtBuilding = latestBuildings.find((b) => b.id === tgtBldgId);
        const tgtFloor = tgtBuilding?.floors.find((f) => f.id === tgtFloorId);
        if (!tgtBuilding || !tgtFloor) continue;

        const tgtPrefix = `F${tgtFloor.levelNumber || 1}`;
        const clonedCells: SeatingCell[] = sourceCells.map((c, idx) => ({
          ...c,
          id: `cell-copy-${tgtFloor.id}-${Date.now()}-${idx}`,
          seatCode:
            copyAutoPrefix && c.kind === 'seat' && c.seatCode
              ? c.seatCode.replace(/^F\d+/i, tgtPrefix)
              : c.seatCode,
          ...(copyClearUsers ? { assignedUserId: undefined, assignedUserName: undefined } : {}),
        }));

        const res = await api.updateSeatingFloor(tgtBuilding.id, tgtFloor.id, {
          ...(copyGridDims ? { rows: sourceRows, cols: sourceCols } : {}),
          cells: clonedCells,
          syncAssetLocations: false,
        });
        latestBuildings = latestBuildings.map((b) => (b.id === res.building.id ? res.building : b));
        updatedNames.push(
          tgtBuilding.id === srcBuilding.id ? tgtFloor.name : `${tgtBuilding.name} · ${tgtFloor.name}`
        );

        // If target happens to be the currently viewed floor, hydrate draft immediately
        if (activeBuilding?.id === tgtBuilding.id && activeFloor?.id === tgtFloor.id) {
          if (copyGridDims) {
            setDraftRows(sourceRows);
            setDraftCols(sourceCols);
          }
          setDraftCells(res.floor.cells);
          setHasUnsavedChanges(false);
        }
      }

      setBuildings(latestBuildings);
      setShowCopyFloorModal(false);
      setFeedback({
        type: 'success',
        text: `Copied ${srcFloor.name} layout template to ${updatedNames.join(', ')}${
          copyClearUsers ? ' (desks set to Empty)' : ''
        }.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to copy floor layout.' });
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
      const assignableCells = flr.cells.filter(
        (c) =>
          c.kind === 'seat' ||
          (isAssignableCellKind(c.kind) && Boolean(c.assignedUserId || c.assignedUserName))
      );
      for (const cell of assignableCells) {
        const isOccupied = Boolean(cell.assignedUserId || cell.assignedUserName);
        if (!showEmptyInTable && !isOccupied) continue;
        const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
        const cellAssets = getUserAssetsForCell(cell);
        const summary = summarizeUserAssets(cellAssets);

        if (normalizedSearch) {
          const hit =
            flr.name.toLowerCase().includes(normalizedSearch) ||
            (cell.seatCode || '').toLowerCase().includes(normalizedSearch) ||
            (cell.label || '').toLowerCase().includes(normalizedSearch) ||
            ZONE_META[cell.kind].label.toLowerCase().includes(normalizedSearch) ||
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
      const exportCells = flr.cells.filter(
        (c) =>
          c.kind === 'seat' ||
          (isAssignableCellKind(c.kind) && Boolean(c.assignedUserId || c.assignedUserName))
      );
      for (const cell of exportCells) {
        const isOcc = Boolean(cell.assignedUserId || cell.assignedUserName);
        const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
        const cellAssets = getUserAssetsForCell(cell);
        const deskOrZone =
          cell.kind === 'seat'
            ? cell.seatCode || `R${cell.row + 1}C${cell.col + 1}`
            : cell.seatCode
            ? `${cell.label || ZONE_META[cell.kind].label} (${cell.seatCode})`
            : cell.label || ZONE_META[cell.kind].label;
        const cols = [
          org?.name || '',
          activeBuilding.name,
          flr.name,
          deskOrZone,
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

    const primaryBrandOrg = (org?.branding?.productName || org?.branding?.logoUrl) ? org : (organization || organizations[0] || org);
    const brandSlug = getBrandFileSlug(primaryBrandOrg);
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${brandSlug}_seating_roster_${activeBuilding.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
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
        } else if (isAssignableCellKind(cell.kind) && (cell.assignedUserId || cell.assignedUserName)) {
          const cellAssets = getUserAssetsForCell(cell);
          const codeTag = cell.seatCode ? ` [${cell.seatCode}]` : '';
          const assetTag = cellAssets.length > 0 ? ` (${summarizeUserAssets(cellAssets)})` : '';
          matrix[cell.row][cell.col] = `${label}${codeTag} — ${cell.assignedUserName || 'Assigned'}${assetTag}`;
        } else {
          matrix[cell.row][cell.col] = cell.seatCode ? `${label} [${cell.seatCode}]` : label;
        }
      }
    }

    const primaryBrandOrg = (org?.branding?.productName || org?.branding?.logoUrl) ? org : (organization || organizations[0] || org);
    const brandTitle = getBrandTitle(primaryBrandOrg);
    const brandSlug = getBrandFileSlug(primaryBrandOrg);
    const lines: string[] = [];
    lines.push(
      [
        `${brandTitle} — Floor Plan Visual Schema`,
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
      .filter((c) => isAssignableCellKind(c.kind) && (c.assignedUserId || c.assignedUserName))
      .sort((a, b) => (a.seatCode || a.label || '').localeCompare(b.seatCode || b.label || ''));

    if (seatedCells.length > 0) {
      lines.push('');
      lines.push('');
      lines.push(
        ['Desk / Room', 'Grid Pos', 'Employee Name', 'Employee Code', 'Assigned Asset Count', 'Assigned IT Inventory']
          .map(escapeCsvCell)
          .join(',')
      );
      for (const cell of seatedCells) {
        const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
        const cellAssets = getUserAssetsForCell(cell);
        const deskOrRoom =
          cell.kind === 'seat'
            ? cell.seatCode || `R${cell.row + 1}C${cell.col + 1}`
            : cell.seatCode
            ? `${cell.label || ZONE_META[cell.kind].label} (${cell.seatCode})`
            : cell.label || ZONE_META[cell.kind].label;
        lines.push(
          [
            deskOrRoom,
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
    a.download = `${brandSlug}_floor_schema_${bSlug}_${fSlug}.csv`;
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
        case 'reception':
          return 'background:#99f6e4;color:#0f172a;border:1.5px solid #0f766e;';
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
          const cellAssets = getUserAssetsForCell(cell);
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
          const isOccRoom = isAssignableCellKind(cell.kind) && Boolean(cell.assignedUserId || cell.assignedUserName);
          const roomUserAssets = isOccRoom ? getUserAssetsForCell(cell) : [];
          const subParts: string[] = [];
          if (isOccRoom) subParts.push(escapeHtml(cell.assignedUserName || 'Assigned'));
          if (cell.seatCode) subParts.push(escapeHtml(cell.seatCode));
          if (isOccRoom && roomUserAssets.length > 0) subParts.push(`${roomUserAssets.length} IT`);
          const subLine = subParts.length > 0 ? `<div class="sub">${subParts.join(' · ')}</div>` : '';
          rowCellsHtml += `<td${spanAttrs} style="${style}" class="cell zone"><div class="lbl">${label}</div>${subLine}</td>`;
        }
      }
      tableRowsHtml += `<tr>${rowCellsHtml}</tr>`;
    }

    const colHdrHtml =
      `<th class="rc-hdr"></th>` +
      Array.from({ length: boundCols }, (_, i) => `<th class="rc-hdr">C${i + 1}</th>`).join('');

    const seatedCells = draftCells
      .filter((c) => isAssignableCellKind(c.kind) && (c.assignedUserId || c.assignedUserName))
      .sort((a, b) => (a.seatCode || a.label || '').localeCompare(b.seatCode || b.label || ''));

    const rosterHtml =
      seatedCells.length > 0
        ? `
      <div class="roster-section">
        <h2>Seated Employees &amp; Assigned IT Inventory (${seatedCells.length})</h2>
        <table class="roster-table">
          <thead>
            <tr>
              <th>Desk / Room</th>
              <th>Employee</th>
              <th>Code</th>
              <th>Assigned IT Inventory</th>
            </tr>
          </thead>
          <tbody>
            ${seatedCells
              .map((cell) => {
                const emp = cell.assignedUserId ? usersById.get(cell.assignedUserId) : undefined;
                const cellAssets = getUserAssetsForCell(cell);
                const deskOrRoom =
                  cell.kind === 'seat'
                    ? cell.seatCode || `R${cell.row + 1}C${cell.col + 1}`
                    : cell.seatCode
                    ? `${cell.label || ZONE_META[cell.kind].label} (${cell.seatCode})`
                    : cell.label || ZONE_META[cell.kind].label;
                return `<tr>
                  <td class="mono">${escapeHtml(deskOrRoom)}</td>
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

    const primaryBrandOrg = (org?.branding?.productName || org?.branding?.logoUrl) ? org : (organization || organizations[0] || org);
    const brandTitle = getBrandTitle(primaryBrandOrg);
    const brandLogoUrl = getSafeBrandLogoUrl(primaryBrandOrg);
    const printedAt = new Date().toLocaleString();
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(brandTitle)} — ${escapeHtml(activeBuilding.name)} - ${escapeHtml(activeFloor.name)} Floor Schema</title>
  <style>
    @page { size: landscape; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 0; background: #ffffff; }
    .hdr { display: flex; justify-content: space-between; align-items: center; gap: 14px; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .hdr-left { display: flex; align-items: center; gap: 12px; }
    .hdr-logo { height: 38px; max-width: 150px; object-fit: contain; }
    .hdr .brand-tag { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #0284c7; margin-bottom: 2px; }
    .hdr h1 { margin: 0; font-size: 15px; font-weight: 800; }
    .hdr .meta { font-size: 10.5px; color: #475569; margin-top: 2px; }
    .stats { display: flex; gap: 14px; font-size: 11px; font-weight: 600; flex-wrap: wrap; justify-content: flex-end; }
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
    <div class="hdr-left">
      ${brandLogoUrl ? `<img class="hdr-logo" src="${escapeHtml(brandLogoUrl)}" alt="${escapeHtml(brandTitle)}" />` : ''}
      <div>
        <div class="brand-tag">${escapeHtml(brandTitle)}</div>
        <h1>${escapeHtml(org?.name || 'Organization')} — ${escapeHtml(activeBuilding.name)} · ${escapeHtml(activeFloor.name)}</h1>
        <div class="meta">Visual Seating &amp; Floor Plan Schema (${boundRows} Rows × ${boundCols} Columns) · Printed ${escapeHtml(printedAt)}</div>
      </div>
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
    <span class="lg-item"><span class="sw" style="background:#99f6e4;"></span>Reception</span>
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

  const cellW = gridDensity === 'mini' ? 48 : gridDensity === 'compact' ? 68 : 92;
  const cellH = gridDensity === 'mini' ? 24 : gridDensity === 'compact' ? 34 : 42;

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

  const getCoordFromMouseEvent = (e: React.MouseEvent<HTMLDivElement>): { row: number; col: number } | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const col = Math.floor((e.clientX - rect.left) / cellW);
    const row = Math.floor((e.clientY - rect.top) / cellH);
    if (row < 0 || row >= draftRows || col < 0 || col >= draftCols) return null;
    return { row, col };
  };

  const paintOrEraseAtCoord = (row: number, col: number) => {
    const key = `${row}:${col}`;
    if (paintedCoordsRef.current.has(key)) return;
    paintedCoordsRef.current.add(key);

    if (activeTool === 'erase') {
      const target = occupiedMap.get(key);
      if (target) {
        setDraftCells((prev) => prev.filter((c) => c.id !== target.id));
        setHasUnsavedChanges(true);
      }
      return;
    }

    if (activeTool === 'seat' || activeTool === 'wall') {
      if (occupiedMap.has(key)) return;
      setDraftCells((prev) => {
        // Double-check against latest state during rapid drag
        const occupied = prev.some(
          (c) =>
            row >= c.row &&
            row < c.row + (c.rowSpan || 1) &&
            col >= c.col &&
            col < c.col + (c.colSpan || 1)
        );
        if (occupied) return prev;
        const nextCell: SeatingCell = {
          id: `cell-drag-${Date.now()}-${row}-${col}-${Math.random().toString(36).slice(2, 5)}`,
          row,
          col,
          rowSpan: 1,
          colSpan: 1,
          kind: activeTool,
          ...(activeTool === 'seat'
            ? { seatCode: generateNextSeatCode(prev, activeFloor) }
            : { label: ZONE_META[activeTool].label }),
        };
        return [...prev, nextCell];
      });
      setHasUnsavedChanges(true);
    }
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!designMode || !canManage || e.button !== 0) return;
    const coord = getCoordFromMouseEvent(e);
    if (!coord) return;

    if (activeTool === 'select') {
      setDragBox({
        startRow: coord.row,
        startCol: coord.col,
        endRow: coord.row,
        endCol: coord.col,
        additive: e.ctrlKey || e.metaKey,
      });
      return;
    }

    if (activeTool === 'seat' || activeTool === 'wall' || activeTool === 'erase') {
      pushHistory();
      isPaintingRef.current = true;
      paintedCoordsRef.current = new Set();
      paintOrEraseAtCoord(coord.row, coord.col);
      skipNextClickRef.current = true;
    }
  };

  const handleCanvasMouseUp = () => {
    if (isPaintingRef.current) {
      isPaintingRef.current = false;
      paintedCoordsRef.current.clear();
    }
    if (dragBox) {
      const moved = dragBox.startRow !== dragBox.endRow || dragBox.startCol !== dragBox.endCol;
      if (moved) {
        const range = getRectCoords(dragBox.startRow, dragBox.startCol, dragBox.endRow, dragBox.endCol);
        setSelectedCoords((prev) => (dragBox.additive ? Array.from(new Set([...prev, ...range])) : range));
        setSelectedCellId(null);
        setSelectionAnchor({ row: Math.min(dragBox.startRow, dragBox.endRow), col: Math.min(dragBox.startCol, dragBox.endCol) });
        skipNextClickRef.current = true;
      }
      setDragBox(null);
    }
  };

  const handleCanvasBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }
    if (!designMode || !canManage) return;
    const coord = getCoordFromMouseEvent(e);
    if (!coord) return;
    if (occupiedMap.has(`${coord.row}:${coord.col}`)) return;
    handleEmptyGridCellClick(coord.row, coord.col, e);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!designMode || !canManage) {
      if (hoverCoord) setHoverCoord(null);
      return;
    }
    const coord = getCoordFromMouseEvent(e);
    if (!coord) {
      if (hoverCoord) setHoverCoord(null);
      return;
    }
    if (!hoverCoord || hoverCoord.row !== coord.row || hoverCoord.col !== coord.col) {
      setHoverCoord(coord);
    }
    if (dragBox) {
      if (dragBox.endRow !== coord.row || dragBox.endCol !== coord.col) {
        setDragBox((prev) => (prev ? { ...prev, endRow: coord.row, endCol: coord.col } : null));
      }
    } else if (isPaintingRef.current) {
      paintOrEraseAtCoord(coord.row, coord.col);
    }
  };

  const activeOrg = organizations.find((o) => o.id === effectiveOrgId);

  if (!canView) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Seating &amp; Floor Plans permission is required to view or manage floor plans.
        </p>
      </div>
    );
  }

  return (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden p-3 sm:p-4 gap-2.5'
          : 'space-y-4'
      }
    >
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`shrink-0 px-4 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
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

      {/* Compact Full-Screen Header Bar */}
      {isFullScreen && activeBuilding && activeFloor && (
        <div className="shrink-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              {activeBuilding.name}
            </span>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <div className="flex items-center gap-1 flex-wrap">
              {activeBuilding.floors
                .slice()
                .sort((a, b) => (a.levelNumber || 0) - (b.levelNumber || 0))
                .map((flr) => {
                  const active = flr.id === activeFloor.id;
                  return (
                    <button
                      key={flr.id}
                      type="button"
                      onClick={() => setSelectedFloorId(flr.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-cyan-600 text-white font-semibold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {flr.name}
                    </button>
                  );
                })}
              <button
                type="button"
                onClick={openAddFloorModal}
                className="px-2 py-1 rounded-md text-xs font-semibold text-cyan-700 dark:text-cyan-400 border border-dashed border-cyan-400 dark:border-cyan-700 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 cursor-pointer flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Floor
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search user, desk, room..."
                className="w-44 pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setDesignMode((prev) => !prev);
                  setActiveTool('select');
                }}
                className={`flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  designMode
                    ? 'bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-500'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Edit2 className="w-3.5 h-3.5" /> {designMode ? 'Exit Designer' : 'Design Layout'}
              </button>
            )}
            <button
              type="button"
              onClick={openCopyFloorModal}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Copy floor layout template to another floor"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" /> Copy Floor
            </button>
            <button
              type="button"
              onClick={() => setShowTemplatesModal(true)}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Templates{templates.length > 0 ? ` (${templates.length})` : ''}
            </button>
            <button
              type="button"
              onClick={handlePrintFloorSchema}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={handleExportFloorSchemaCsv}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => setIsFullScreen(false)}
              className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
              title="Exit Full Screen (Esc)"
            >
              <Minimize2 className="w-3.5 h-3.5" /> Exit Full Screen
            </button>
          </div>
        </div>
      )}

      {/* Hierarchy Navigation Bar: Organization -> Building -> Floor */}
      {!isFullScreen && (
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
      )}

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
          {!isFullScreen && (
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

            {/* Segmented View Switcher, Templates, Copy Floor & Full-Screen Designer */}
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
                <>
                  <button
                    type="button"
                    onClick={openCopyFloorModal}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer whitespace-nowrap"
                    title="Copy one floor layout template to another floor (e.g. Floor 1 to Floor 2)"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" /> Copy Floor
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTemplatesModal(true)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer whitespace-nowrap"
                    title="Browse or apply custom floor layout templates"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Templates{templates.length > 0 ? ` (${templates.length})` : ''}
                  </button>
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
                  <button
                    type="button"
                    onClick={() => {
                      setDesignMode(true);
                      setIsFullScreen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-cyan-600/60 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-900/60 cursor-pointer whitespace-nowrap"
                    title="Expand Floor Layout Designer to full browser tab"
                  >
                    <Maximize2 className="w-3.5 h-3.5" /> Full Screen
                  </button>
                </>
              )}
            </div>
          </div>
          )}

          {/* Floor Schema Designer Toolbar */}
          {designMode && canManage && viewMode !== 'table' && (
            <div className="shrink-0 bg-slate-50 dark:bg-slate-900/95 rounded-xl border border-amber-400/70 dark:border-amber-500/40 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  <span>Floor Layout Designer</span>
                  <span className="font-normal text-[11px] text-slate-500 dark:text-slate-400">
                    Drag to multi-select · Ctrl+Click add/remove · Drag with Desk/Wall/Erase to paint · Ctrl+C / Ctrl+V
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-cyan-500 cursor-pointer"
                    title="Undo (Ctrl+Z)"
                  >
                    <Undo2 className="w-3.5 h-3.5" /> Undo
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-cyan-500 cursor-pointer"
                    title="Redo (Ctrl+Y)"
                  >
                    <Redo2 className="w-3.5 h-3.5" /> Redo
                  </button>
                  <button
                    type="button"
                    onClick={openSaveTemplateModal}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                    title="Save this floor layout as a reusable custom template"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" /> Save Template
                  </button>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none ml-1">
                    <input
                      type="checkbox"
                      checked={syncDeskToAssetsOnSave}
                      onChange={(e) => setSyncDeskToAssetsOnSave(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Sync desks to assets
                  </label>
                  {hasUnsavedChanges && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftRows(activeFloor.rows);
                        setDraftCols(activeFloor.cols);
                        setDraftCells(activeFloor.cells);
                        clearSelection();
                        setUndoStack([]);
                        setRedoStack([]);
                        setHasUnsavedChanges(false);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Discard
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingFloor}
                    onClick={() => handleSaveFloor()}
                    className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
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
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                    activeTool === 'select'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-600 dark:border-cyan-500'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" /> Select / Multi-Select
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

              {/* Clipboard, Quick Multi-Select, Grid Size & Preset Templates */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleCopySelection}
                    disabled={selectedCells.length === 0}
                    className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-cyan-500 cursor-pointer"
                    title="Copy selected desks/rooms (Ctrl+C)"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy{selectedCells.length > 0 ? ` (${selectedCells.length})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePasteAtAnchor()}
                    disabled={!clipboard}
                    className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-cyan-500 cursor-pointer"
                    title={clipboard ? `Paste ${clipboard.cells.length} copied cells (Ctrl+V)` : 'Copy cells first'}
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" /> Paste{clipboard ? ` (${clipboard.cells.length})` : ''}
                  </button>
                  <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none px-1">
                    <input
                      type="checkbox"
                      checked={pasteKeepEmpty}
                      onChange={(e) => setPasteKeepEmpty(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Paste as Empty
                  </label>

                  <span className="text-slate-300 dark:text-slate-700 mx-0.5">|</span>

                  <button
                    type="button"
                    onClick={() => handleSelectQuickGroup('all_seats')}
                    className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    <CheckSquare className="w-3 h-3" /> All Desks
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectQuickGroup('empty_seats')}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Empty Desks
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectQuickGroup('occupied_seats')}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Occupied
                  </button>
                  {(selectedCoords.length > 0 || selectedCellId) && (
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="px-2 py-1 rounded-md border border-cyan-400 dark:border-cyan-700 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-200 font-semibold cursor-pointer"
                    >
                      Deselect ({Math.max(selectedCoords.length, selectedCells.length)})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <div className="flex items-center gap-1">
                      <span className="font-sans text-slate-600 dark:text-slate-400">Rows:</span>
                      <button
                        type="button"
                        onClick={() => applyDraftRows(draftRows - 1)}
                        className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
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
                        className="w-12 px-1 py-0.5 text-center font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => applyDraftRows(draftRows + 1)}
                        className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
                      >
                        +
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="font-sans text-slate-600 dark:text-slate-400">Cols:</span>
                      <button
                        type="button"
                        onClick={() => applyDraftCols(draftCols - 1)}
                        className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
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
                        className="w-12 px-1 py-0.5 text-center font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => applyDraftCols(draftCols + 1)}
                        className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:border-cyan-500"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      pushHistory();
                      const tpl = buildOfficeTemplateClient(`F${activeFloor.levelNumber || 1}`);
                      setDraftRows(tpl.rows);
                      setDraftCols(tpl.cols);
                      setDraftCells(tpl.cells);
                      clearSelection();
                      setHasUnsavedChanges(true);
                    }}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Office Preset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushHistory();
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
                      clearSelection();
                      setHasUnsavedChanges(true);
                    }}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Auto-Fill ({activeFloor.seatingCapacity})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushHistory();
                      setDraftCells([]);
                      clearSelection();
                      setHasUnsavedChanges(true);
                    }}
                    className="px-2 py-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    Clear Canvas
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Floor Schema Diagram + Draggable Slider Resizer + Side Inspector */}
          {(viewMode === 'diagram' || viewMode === 'split' || isFullScreen) && (
            <div
              ref={splitContainerRef}
              style={{ '--schema-split': `${schemaSplitPct}%` } as React.CSSProperties}
              className={
                isFullScreen
                  ? 'flex-1 min-h-0 flex flex-col xl:flex-row items-stretch gap-3 xl:gap-0'
                  : 'flex flex-col xl:flex-row items-start xl:items-stretch gap-4 xl:gap-0'
              }
            >
              {/* Interactive Blueprint Grid (Coordinate-positioned for 60fps up to 150x150) */}
              <div
                className={`w-full xl:w-[var(--schema-split)] xl:shrink-0 min-w-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden ${
                  isFullScreen ? 'flex flex-col min-h-0 h-full' : ''
                }`}
              >
                <div className="shrink-0 px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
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
                    {clipboard && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-200">
                        Clipboard: {clipboard.cells.length} cell{clipboard.cells.length === 1 ? '' : 's'}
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
                      <button
                        type="button"
                        onClick={() => setGridDensity('mini')}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                          gridDensity === 'mini'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Mini
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsFullScreen((prev) => !prev)}
                      className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:border-cyan-500 cursor-pointer transition-colors"
                      title={
                        isFullScreen
                          ? `Restore ${activeFloor.name} Floor Schema`
                          : `Maximize ${activeFloor.name} Floor Schema in browser`
                      }
                      aria-label={
                        isFullScreen
                          ? `Restore ${activeFloor.name} Floor Schema`
                          : `Maximize ${activeFloor.name} Floor Schema in browser`
                      }
                    >
                      {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div
                  className={`p-3 overflow-auto bg-slate-100/70 dark:bg-slate-950/70 ${
                    isFullScreen ? 'flex-1 min-h-0' : 'max-h-[72vh]'
                  }`}
                >
                  <div
                    onMouseDown={handleCanvasMouseDown}
                    onMouseUp={handleCanvasMouseUp}
                    onClick={handleCanvasBackgroundClick}
                    onMouseMove={handleCanvasMouseMove}
                    onMouseLeave={() => {
                      setHoverCoord(null);
                      handleCanvasMouseUp();
                    }}
                    className={`relative select-none bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 ${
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

                    {/* Selected Empty Grid Slots (for Mass Fill / Merge / Paste Anchor) */}
                    {selectedEmptyCoords.map((pt) => (
                      <div
                        key={`sel-empty-${pt.row}-${pt.col}`}
                        className="pointer-events-none absolute bg-cyan-500/20 border-2 border-dashed border-cyan-600 dark:border-cyan-400 z-10"
                        style={{
                          left: `${pt.col * cellW}px`,
                          top: `${pt.row * cellH}px`,
                          width: `${cellW}px`,
                          height: `${cellH}px`,
                        }}
                      />
                    ))}

                    {/* Live Drag-Selection Marquee Box */}
                    {dragBox && (
                      <div
                        className="pointer-events-none absolute bg-cyan-500/15 border-2 border-cyan-500 z-20"
                        style={{
                          left: `${Math.min(dragBox.startCol, dragBox.endCol) * cellW}px`,
                          top: `${Math.min(dragBox.startRow, dragBox.endRow) * cellH}px`,
                          width: `${(Math.abs(dragBox.endCol - dragBox.startCol) + 1) * cellW}px`,
                          height: `${(Math.abs(dragBox.endRow - dragBox.startRow) + 1) * cellH}px`,
                        }}
                      />
                    )}

                    {/* Placed Desks & Structural Zones */}
                    {draftCells.map((cell) => {
                      const isSelected = selectedCellIdSet.has(cell.id) || cell.id === selectedCellId;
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
                              if (skipNextClickRef.current) {
                                skipNextClickRef.current = false;
                                return;
                              }
                              handleOccupiedCellClick(cell, e);
                            }}
                            style={posStyle}
                            title={
                              isOccupied
                                ? `${cell.assignedUserName} (${cell.seatCode || 'Desk'}) — ${
                                    summaryText || 'No assigned assets'
                                  }`
                                : `Empty Desk (${cell.seatCode || 'Unlabeled'}) — Click to assign employee or Ctrl+Click to multi-select`
                            }
                            className={`absolute border ${
                              gridDensity === 'mini' ? 'px-1 py-0' : 'px-1.5 py-0.5'
                            } text-left flex flex-col justify-center overflow-hidden transition-colors cursor-pointer select-none ${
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
                            <div className="flex items-center justify-between gap-0.5 w-full">
                              <span
                                className={`${
                                  gridDensity === 'mini'
                                    ? 'text-[8px]'
                                    : gridDensity === 'compact'
                                    ? 'text-[10px]'
                                    : 'text-[11px]'
                                } font-semibold leading-tight truncate`}
                              >
                                {isOccupied ? cell.assignedUserName : 'Empty'}
                              </span>
                              {isOccupied && cellAssets.length > 0 && (
                                <span
                                  className={`${
                                    gridDensity === 'mini' ? 'text-[7px]' : 'text-[9px]'
                                  } font-mono font-bold text-cyan-800 dark:text-cyan-300 shrink-0 tabular-nums`}
                                >
                                  {cellAssets.length}
                                </span>
                              )}
                            </div>
                            {gridDensity !== 'mini' && (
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
                            )}
                          </button>
                        );
                      }

                      // Structural / Room Zone (with optional Employee & Asset overlay for Meeting Cabin, Server Room, Reception)
                      const meta = ZONE_META[cell.kind] || ZONE_META.custom_zone;
                      const customStyle =
                        cell.kind === 'custom_zone' && cell.customColor
                          ? {
                              backgroundColor: cell.customColor,
                              color: getReadableTextColor(cell.customColor),
                            }
                          : undefined;
                      const canHaveUser = isAssignableCellKind(cell.kind);
                      const isRoomOccupied = canHaveUser && Boolean(cell.assignedUserId || cell.assignedUserName);
                      const roomUserAssets = isRoomOccupied ? getUserAssetsForCell(cell) : [];
                      const roomSummary = roomUserAssets.length > 0 ? summarizeUserAssets(roomUserAssets) : '';
                      const roomTitleText = isRoomOccupied
                        ? `${cell.label || meta.label}${cell.seatCode ? ` (${cell.seatCode})` : ''} — ${
                            cell.assignedUserName
                          }${roomSummary ? ` · ${roomSummary}` : ''}`
                        : `${cell.label || meta.label}${cell.seatCode ? ` (${cell.seatCode})` : ''}${
                            canHaveUser ? ' — Click to assign employee & IT assets' : ''
                          }`;

                      return (
                        <button
                          key={cell.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (skipNextClickRef.current) {
                              skipNextClickRef.current = false;
                              return;
                            }
                            handleOccupiedCellClick(cell, e);
                          }}
                          style={{
                            ...posStyle,
                            ...customStyle,
                          }}
                          title={roomTitleText}
                          className={`absolute border ${
                            gridDensity === 'mini' ? 'px-1 py-0' : 'px-2 py-1'
                          } flex flex-col items-center justify-center text-center leading-tight overflow-hidden transition-colors cursor-pointer select-none ${
                            customStyle ? 'border-slate-700/70' : meta.cellClass
                          } ${
                            isSelected
                              ? 'ring-2 ring-inset ring-cyan-500 z-10'
                              : isSearchMatch
                              ? 'ring-2 ring-inset ring-emerald-500 z-10'
                              : ''
                          }`}
                        >
                          <span
                            className={`font-bold truncate max-w-full ${
                              gridDensity === 'mini'
                                ? 'text-[8px]'
                                : gridDensity === 'compact'
                                ? 'text-[10px]'
                                : 'text-xs'
                            }`}
                          >
                            {cell.label || meta.label}
                          </span>
                          {isRoomOccupied && (
                            <span
                              className={`truncate max-w-full font-medium opacity-90 ${
                                gridDensity === 'mini' ? 'text-[7px]' : 'text-[10px]'
                              }`}
                            >
                              {cell.assignedUserName}
                              {roomUserAssets.length > 0 ? ` (${roomUserAssets.length})` : ''}
                            </span>
                          )}
                          {!isRoomOccupied && cell.seatCode && gridDensity !== 'mini' && (
                            <span className="text-[9px] font-mono opacity-75 truncate max-w-full">
                              {cell.seatCode}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Draggable Slider Resizer Handle between Floor Schema and Desk Description */}
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize floor schema and desk description panels"
                aria-valuenow={Math.round(schemaSplitPct)}
                aria-valuemin={35}
                aria-valuemax={82}
                tabIndex={0}
                title="Drag to resize Floor Schema & Desk Description (double-click to reset)"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setIsResizingSplit(true);
                }}
                onTouchStart={() => {
                  setIsResizingSplit(true);
                }}
                onDoubleClick={() => setSchemaSplitPct(68)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    setSchemaSplitPct((p) => Math.max(35, Math.round((p - 2) * 10) / 10));
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    setSchemaSplitPct((p) => Math.min(82, Math.round((p + 2) * 10) / 10));
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    setSchemaSplitPct(35);
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    setSchemaSplitPct(82);
                  } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSchemaSplitPct(68);
                  }
                }}
                className="hidden xl:flex w-4 shrink-0 items-center justify-center cursor-col-resize group select-none focus:outline-none"
              >
                <div
                  className={`relative h-full min-h-[220px] w-1 rounded-full transition-colors ${
                    isResizingSplit
                      ? 'bg-cyan-500'
                      : 'bg-slate-200 dark:bg-slate-800 group-hover:bg-cyan-400 dark:group-hover:bg-cyan-500 group-focus-visible:bg-cyan-500'
                  }`}
                >
                  <div
                    className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center w-3.5 h-10 rounded-md border shadow-xs transition-colors ${
                      isResizingSplit
                        ? 'bg-cyan-600 border-cyan-500 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-500 group-hover:border-cyan-500 group-hover:text-cyan-600 dark:group-hover:text-cyan-400'
                    }`}
                  >
                    <GripVertical className="w-3 h-3" />
                  </div>
                </div>
              </div>

              {/* Right-Side Desk, Mass Update & Assigned Asset Inspector */}
              <div
                className={`w-full xl:flex-1 xl:min-w-[260px] min-w-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 ${
                  isFullScreen ? 'h-full overflow-y-auto' : ''
                }`}
              >
                {isMultiOrEmptySelection ? (
                  (() => {
                    const selectedSeatsCount = selectedCells.filter((c) => c.kind === 'seat').length;
                    const selectedRoomsCount = selectedCells.length - selectedSeatsCount;
                    const targetNumberCount =
                      selectedSeatsCount + (massIncludeEmptySlots ? selectedEmptyCoords.length : 0);
                    const startNum = Math.max(0, Math.floor(Number(massDeskStart) || 1));
                    const padLen = Math.max(1, Math.min(5, Math.floor(Number(massDeskPad) || 2)));
                    const previewSample = Array.from(
                      { length: Math.min(3, Math.max(1, targetNumberCount)) },
                      (_, i) => `${massDeskPrefix}${String(startNum + i).padStart(padLen, '0')}`
                    ).join(', ');

                    return (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                          <div>
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-cyan-700 dark:text-cyan-400">
                              Mass Update Selection
                            </div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                              {selectedSeatsCount} Desk{selectedSeatsCount === 1 ? '' : 's'}
                              {selectedRoomsCount > 0 ? ` · ${selectedRoomsCount} Room${selectedRoomsCount === 1 ? '' : 's'}` : ''}
                              {selectedEmptyCoords.length > 0 ? ` · ${selectedEmptyCoords.length} Blank` : ''}
                            </h4>
                          </div>
                          <button
                            type="button"
                            onClick={clearSelection}
                            className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Deselect
                          </button>
                        </div>

                        {/* Quick Bulk Actions */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={handleMassMarkEmpty}
                            disabled={selectedSeatsCount === 0}
                            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-40 cursor-pointer"
                          >
                            <UserMinus className="w-3.5 h-3.5" /> Mark Empty
                          </button>
                          <button
                            type="button"
                            onClick={handleCopySelection}
                            disabled={selectedCells.length === 0}
                            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:border-cyan-500 disabled:opacity-40 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copy Block
                          </button>
                          {clipboard && (
                            <button
                              type="button"
                              onClick={() => handlePasteAtAnchor()}
                              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 cursor-pointer"
                            >
                              <ClipboardPaste className="w-3.5 h-3.5" /> Paste Here
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleMassDeleteSelected}
                            disabled={selectedCells.length === 0}
                            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete Cells
                          </button>
                        </div>

                        {/* Mass Custom Desk Numbering */}
                        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
                          <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Hash className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                            Custom Desk Numbering
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Desk Prefix
                              </label>
                              <input
                                type="text"
                                value={massDeskPrefix}
                                onChange={(e) => setMassDeskPrefix(e.target.value)}
                                placeholder="e.g. F1-D"
                                className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Start #
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={massDeskStart}
                                onChange={(e) => setMassDeskStart(Number(e.target.value))}
                                className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Zero Padding
                              </label>
                              <select
                                value={massDeskPad}
                                onChange={(e) => setMassDeskPad(Number(e.target.value))}
                                className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                              >
                                <option value={1}>None (1, 2)</option>
                                <option value={2}>2 digits (01, 02)</option>
                                <option value={3}>3 digits (001, 002)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Sequence Order
                              </label>
                              <select
                                value={massDeskDirection}
                                onChange={(e) => setMassDeskDirection(e.target.value as 'row' | 'col')}
                                className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                              >
                                <option value="row">Row by Row (L→R)</option>
                                <option value="col">Column by Column (T→B)</option>
                              </select>
                            </div>
                          </div>

                          {selectedEmptyCoords.length > 0 && (
                            <label className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={massIncludeEmptySlots}
                                onChange={(e) => setMassIncludeEmptySlots(e.target.checked)}
                                className="rounded border-slate-300"
                              />
                              Also create empty desks in {selectedEmptyCoords.length} blank slot{selectedEmptyCoords.length === 1 ? '' : 's'}
                            </label>
                          )}

                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Preview: <strong className="text-slate-800 dark:text-slate-200">{previewSample}{targetNumberCount > 3 ? ', ...' : ''}</strong>
                          </div>

                          <button
                            type="button"
                            onClick={handleMassApplyDeskNumbers}
                            disabled={targetNumberCount === 0}
                            className="w-full py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40 cursor-pointer"
                          >
                            Apply Desk Numbers ({targetNumberCount})
                          </button>
                        </div>

                        {/* Mass Fill / Convert / Merge into Room */}
                        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            Fill, Convert or Merge Area
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                              Cell / Zone Type
                            </label>
                            <select
                              value={massZoneKind}
                              onChange={(e) => setMassZoneKind(e.target.value as SeatingCellKind)}
                              className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                            >
                              {(Object.keys(ZONE_META) as SeatingCellKind[]).map((k) => (
                                <option key={k} value={k}>
                                  {ZONE_META[k].label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {massZoneKind !== 'seat' && (
                            <div className="space-y-2">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                  Custom Room Label (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={massZoneLabel}
                                  onChange={(e) => setMassZoneLabel(e.target.value)}
                                  placeholder={ZONE_META[massZoneKind].label}
                                  className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                                />
                              </div>
                              {massZoneKind === 'custom_zone' && (
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-slate-600 dark:text-slate-400">Fill Color:</span>
                                  <input
                                    type="color"
                                    value={massZoneColor}
                                    onChange={(e) => setMassZoneColor(e.target.value)}
                                    className="h-6 w-12 rounded cursor-pointer border border-slate-300 dark:border-slate-700"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleMassFillOrConvert(false)}
                              className="flex-1 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-cyan-500 cursor-pointer"
                            >
                              Fill Each Cell
                            </button>
                            {massZoneKind !== 'seat' && (
                              <button
                                type="button"
                                onClick={() => handleMassFillOrConvert(true)}
                                className="flex-1 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-cyan-600 text-white hover:opacity-90 cursor-pointer"
                              >
                                Merge 1 Room
                              </button>
                            )}
                          </div>
                        </div>

                        {hasUnsavedChanges && (
                          <button
                            type="button"
                            disabled={savingFloor}
                            onClick={() => handleSaveFloor()}
                            className="w-full py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {savingFloor ? 'Saving...' : 'Save Floor Plan Changes'}
                          </button>
                        )}
                      </div>
                    );
                  })()
                ) : !selectedCell ? (
                  <div className="py-8 text-center space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Select a Desk, Room, or Drag Area
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Click any seat to view the assigned employee &amp; IT hardware, or drag across cells in Design Mode to copy, mass-number desks, mark empty, or merge rooms.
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
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={handleCopySelection}
                                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title="Copy desk (Ctrl+C)"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={deleteSelectedCell}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Remove desk from floor"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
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
                  /* Structural Room / Zone Inspector (with User & Asset Assignment for Meeting Cabin, Server Room & Reception) */
                  (() => {
                    const canAssignUserHere = isAssignableCellKind(selectedCell.kind);
                    const roomEmp = selectedCell.assignedUserId
                      ? usersById.get(selectedCell.assignedUserId)
                      : undefined;
                    const isRoomOccupied = Boolean(selectedCell.assignedUserId || selectedCell.assignedUserName);
                    const assignedUserAssets = canAssignUserHere ? getUserAssetsForCell(selectedCell) : [];
                    const serverInfraAssets = selectedCell.kind === 'server_room' ? getServerInfraAssets() : [];

                    return (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                          <div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                              {activeBuilding.name} · {activeFloor.name}
                            </div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                              {selectedCell.label || ZONE_META[selectedCell.kind].label}
                              {selectedCell.seatCode ? ` (${selectedCell.seatCode})` : ''}
                            </h4>
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={handleCopySelection}
                                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title="Copy room/zone (Ctrl+C)"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={deleteSelectedCell}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Remove zone"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>

                        {canManage && (
                          <div className="space-y-3">
                            <div className={canAssignUserHere ? 'grid grid-cols-2 gap-2' : ''}>
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                  Room / Zone Label
                                </label>
                                <input
                                  type="text"
                                  value={selectedCell.label || ''}
                                  onChange={(e) => updateSelectedCell({ label: e.target.value })}
                                  placeholder={ZONE_META[selectedCell.kind].label}
                                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                                />
                              </div>
                              {canAssignUserHere && (
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                    Room / Desk Code
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedCell.seatCode || ''}
                                    onChange={(e) => updateSelectedCell({ seatCode: e.target.value })}
                                    placeholder={
                                      selectedCell.kind === 'meeting_cabin'
                                        ? 'e.g. MC-01'
                                        : selectedCell.kind === 'server_room'
                                        ? 'e.g. SR-01'
                                        : 'e.g. REC-01'
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                                  />
                                </div>
                              )}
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

                        {/* Employee & IT Inventory Assignment for Meeting Cabin, Server Room, Reception */}
                        {canAssignUserHere && (
                          <>
                            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                  <UserIcon className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                                  Assigned Employee
                                </span>
                                {isRoomOccupied && canManage && (
                                  <button
                                    type="button"
                                    onClick={() => handleAssignUserToSeat('')}
                                    className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                  >
                                    Unassign
                                  </button>
                                )}
                              </div>

                              {isRoomOccupied ? (
                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1">
                                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                                    {selectedCell.assignedUserName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                    {roomEmp?.employeeCode && <span className="font-mono">{roomEmp.employeeCode}</span>}
                                    {roomEmp?.employeeCode && roomEmp?.title && <span aria-hidden="true">·</span>}
                                    {roomEmp?.title && <span>{roomEmp.title}</span>}
                                  </div>
                                  {roomEmp?.email && (
                                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                      {roomEmp.email}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                                  No employee currently assigned to this {ZONE_META[selectedCell.kind].label.toLowerCase()}.
                                </div>
                              )}

                              {canManage && (
                                <div className="pt-1">
                                  <SearchableEmployeeSelect
                                    users={selectableEmployees}
                                    selectedUserId={selectedCell.assignedUserId || ''}
                                    onSelect={(user) => handleAssignUserToSeat(user ? user.id : '')}
                                    allowUnassigned={true}
                                    unassignedLabel="Unassigned"
                                    unassignedSublabel={`Clear employee from this ${ZONE_META[selectedCell.kind].label.toLowerCase()}`}
                                    align="right"
                                    placeholder="Search user by name, email, code..."
                                  />
                                </div>
                              )}
                            </div>

                            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                  <HardDrive className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                                  Assigned IT Inventory
                                </span>
                                <span className="text-xs font-mono font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                                  {assignedUserAssets.length} item{assignedUserAssets.length === 1 ? '' : 's'}
                                </span>
                              </div>

                              {assignedUserAssets.length > 0 && (
                                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2">
                                  {summarizeUserAssets(assignedUserAssets)}
                                </div>
                              )}

                              {assignedUserAssets.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {isRoomOccupied
                                    ? 'No IT assets are currently assigned to this employee.'
                                    : `Assign an employee to this ${ZONE_META[selectedCell.kind].label.toLowerCase()} to manage their IT assets.`}
                                </p>
                              ) : (
                                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                                  {assignedUserAssets.map((a) => (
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

                              {isRoomOccupied && canManage && onUpdateAsset && (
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
                          </>
                        )}

                        {selectedCell.kind === 'server_room' && (
                          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <Server className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                              Server Room Infrastructure ({serverInfraAssets.length})
                            </div>
                            {serverInfraAssets.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                No server/switch hardware tagged to Server Room or Rack yet.
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {serverInfraAssets.map((a) => (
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
          {!isFullScreen && (viewMode === 'table' || viewMode === 'split') && (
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
                                {row.cell.kind === 'seat'
                                  ? row.cell.seatCode || `R${row.cell.row + 1}C${row.cell.col + 1}`
                                  : row.cell.seatCode
                                  ? `${row.cell.label || ZONE_META[row.cell.kind].label} (${row.cell.seatCode})`
                                  : row.cell.label || ZONE_META[row.cell.kind].label}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <span>{row.floorName}</span>
                                {row.cell.kind !== 'seat' && (
                                  <span className="px-1.5 py-0.2 rounded bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 text-[10px] font-medium">
                                    {ZONE_META[row.cell.kind].shortLabel}
                                  </span>
                                )}
                              </div>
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
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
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
                      onChange={(e) => setBldgPreset(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <optgroup label="Built-in Layouts">
                        <option value="office_template">
                          Office Blueprint Template (Desks, Meeting Cabin, Lift, Server Room, Conference, Pantry, Washrooms)
                        </option>
                        <option value="desk_rows">Auto-Fill Workstation Desk Rows with Aisles</option>
                        <option value="blank">Blank Grid Canvas (Design from Scratch)</option>
                      </optgroup>
                      {templates.length > 0 && (
                        <optgroup label="Custom Saved Templates">
                          {templates.map((t) => (
                            <option key={t.id} value={`tpl:${t.id}`}>
                              {t.name} ({t.rows}×{t.cols} · {t.cells.filter((c) => c.kind === 'seat').length} desks)
                            </option>
                          ))}
                        </optgroup>
                      )}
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
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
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
                    onChange={(e) => setFlrPreset(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <optgroup label="Built-in Layouts">
                      <option value="office_template">Office Blueprint Template</option>
                      <option value="desk_rows">Auto-Fill Desk Bays</option>
                      <option value="blank">Blank Grid</option>
                    </optgroup>
                    {templates.length > 0 && (
                      <optgroup label="Custom Saved Templates">
                        {templates.map((t) => (
                          <option key={t.id} value={`tpl:${t.id}`}>
                            {t.name} ({t.rows}×{t.cols} · {t.cells.filter((c) => c.kind === 'seat').length} desks)
                          </option>
                        ))}
                      </optgroup>
                    )}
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

      {/* Modal: Copy Floor -> Floor Template */}
      {showCopyFloorModal && activeBuilding && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 max-w-lg w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                Copy Floor Layout to Other Floors
              </h3>
              <button
                type="button"
                onClick={() => setShowCopyFloorModal(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExecuteCopyFloorToFloor} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Source Floor Layout
                </label>
                <select
                  value={copySourceKey}
                  onChange={(e) => {
                    const nextSrc = e.target.value;
                    setCopySourceKey(nextSrc);
                    setCopyTargetKeys((prev) => prev.filter((k) => k !== nextSrc));
                  }}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  {orgBuildings.map((b) => (
                    <optgroup key={b.id} label={b.name}>
                      {b.floors
                        .slice()
                        .sort((a, f2) => (a.levelNumber || 0) - (f2.levelNumber || 0))
                        .map((f) => {
                          const isLive = b.id === activeBuilding.id && f.id === activeFloor?.id;
                          return (
                            <option key={`${b.id}::${f.id}`} value={`${b.id}::${f.id}`}>
                              {b.name} · {f.name} ({isLive ? `${draftRows}×${draftCols}, Live Draft` : `${f.rows}×${f.cols}`})
                            </option>
                          );
                        })}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Target Floors (select one or more)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const [srcBldgId] = copySourceKey.split('::');
                      const bldg = orgBuildings.find((b) => b.id === srcBldgId) || activeBuilding;
                      const allOther = bldg.floors
                        .map((f) => `${bldg.id}::${f.id}`)
                        .filter((k) => k !== copySourceKey);
                      setCopyTargetKeys(allOther);
                    }}
                    className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    Select All Other Floors
                  </button>
                </div>

                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 divide-y divide-slate-200 dark:divide-slate-800">
                  {orgBuildings.flatMap((b) =>
                    b.floors
                      .slice()
                      .sort((a, f2) => (a.levelNumber || 0) - (f2.levelNumber || 0))
                      .map((f) => {
                        const key = `${b.id}::${f.id}`;
                        if (key === copySourceKey) return null;
                        const checked = copyTargetKeys.includes(key);
                        return (
                          <label
                            key={key}
                            className="flex items-center justify-between px-3 py-2 text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setCopyTargetKeys((prev) => Array.from(new Set([...prev, key])));
                                  } else {
                                    setCopyTargetKeys((prev) => prev.filter((k) => k !== key));
                                  }
                                }}
                                className="rounded border-slate-300"
                              />
                              <span className="font-semibold">{b.name}</span>
                              <span className="text-slate-400">·</span>
                              <span>{f.name}</span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {f.cells.filter((c) => c.kind === 'seat').length} desks
                            </span>
                          </label>
                        );
                      })
                  )}
                </div>
              </div>

              <div className="space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyClearUsers}
                    onChange={(e) => setCopyClearUsers(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Clear employee assignments on target floors (mark desks Empty)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyAutoPrefix}
                    onChange={(e) => setCopyAutoPrefix(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Auto-update desk code floor prefix (e.g. F1-D01 → F2-D01)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyGridDims}
                    onChange={(e) => setCopyGridDims(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Match target floor grid dimensions (Rows × Cols)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCopyFloorModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingModal || copyTargetKeys.length === 0}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40 cursor-pointer"
                >
                  {submittingModal
                    ? 'Copying...'
                    : `Copy Layout to ${copyTargetKeys.length} Floor${copyTargetKeys.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Save Custom Floor Template */}
      {showSaveTemplateModal && activeFloor && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 max-w-md w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BookmarkPlus className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                Save Custom Floor Template
              </h3>
              <button
                type="button"
                onClick={() => setShowSaveTemplateModal(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomTemplate} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Template Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="e.g. Standard 100-Seat Operations Floor"
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={260}
                  value={tplDescription}
                  onChange={(e) => setTplDescription(e.target.value)}
                  placeholder="Includes server room, 2 cabins, and 100 desks..."
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                Saves <strong className="text-slate-900 dark:text-white font-mono">{draftRows}×{draftCols}</strong> grid with{' '}
                <strong className="text-slate-900 dark:text-white font-mono">{floorStats.placedSeats}</strong> desks and{' '}
                <strong className="text-slate-900 dark:text-white font-mono">
                  {draftCells.filter((c) => c.kind !== 'seat').length}
                </strong>{' '}
                rooms/zones. Assigned employee names are cleared automatically so the template stays reusable.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSaveTemplateModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingModal || !tplName.trim()}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submittingModal ? 'Saving...' : 'Save Custom Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Custom Floor Templates Library */}
      {showTemplatesModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 max-w-xl w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                Custom Floor Layout Templates
              </h3>
              <div className="flex items-center gap-2">
                {activeFloor && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowTemplatesModal(false);
                      openSaveTemplateModal();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" /> Save Current Floor
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTemplatesModal(false)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {templates.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  No custom floor templates saved yet.
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Design any floor layout, click &ldquo;Save Template&rdquo;, and reuse it across floors or new buildings anytime.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {templates.map((tpl) => {
                  const deskCnt = tpl.cells.filter((c) => c.kind === 'seat').length;
                  const roomCnt = tpl.cells.length - deskCnt;
                  return (
                    <div
                      key={tpl.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{tpl.name}</div>
                        {tpl.description && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                            {tpl.description}
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                          {tpl.rows}×{tpl.cols} grid · {deskCnt} desks · {roomCnt} rooms
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {activeFloor && (
                          <button
                            type="button"
                            onClick={() => handleApplyCustomTemplateToCurrentFloor(tpl)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
                          >
                            Apply to {activeFloor.name}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomTemplate(tpl)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Delete template"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowTemplatesModal(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Delete Building or Floor */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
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
