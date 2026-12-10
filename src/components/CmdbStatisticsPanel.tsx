import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Filter,
  DollarSign,
  Layers,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  Boxes,
  CheckCircle2,
  TrendingUp,
  Cpu,
  Building,
  UserCheck,
  Maximize2,
  Minimize2,
  X,
  Users,
  Briefcase,
  User as UserIcon,
  Search,
} from 'lucide-react';
import { Asset, User } from '../types';

interface CmdbStatisticsPanelProps {
  assets: Asset[];
  users?: User[];
  defaultCurrency?: string;
  isCostVisible?: boolean;
  onClose?: () => void;
  isModal?: boolean;
}

export const CmdbStatisticsPanel: React.FC<CmdbStatisticsPanelProps> = ({
  assets,
  users = [],
  defaultCurrency = '₹',
  isCostVisible = true,
  onClose,
  isModal = false,
}) => {
  // Filter Settings State
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterManufacturer, setFilterManufacturer] = useState<string>('all');
  const [filterAssignment, setFilterAssignment] = useState<'all' | 'assigned' | 'unassigned'>('all');
  const [filterWarranty, setFilterWarranty] = useState<'all' | 'valid' | 'expiring_soon' | 'expired'>('all');
  const [filterCostRange, setFilterCostRange] = useState<'all' | 'under_50k' | '50k_to_150k' | 'above_150k'>('all');
  const [filterDepartment, setFilterDepartment] = useState<string>('all');
  const [filterTeamManager, setFilterTeamManager] = useState<string>('all');
  const [filterUserId, setFilterUserId] = useState<string>('all');
  const [userSearchTerm, setUserSearchTerm] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // Prevent background page scroll while fullscreen overlay is active
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  const now = useMemo(() => new Date(), []);
  const ninetyDaysFromNow = useMemo(() => new Date(Date.now() + 90 * 24 * 3600 * 1000), []);

  // Format currency helper
  const fmtMoney = (val: number, cur: string = defaultCurrency) => {
    return `${cur}${val.toLocaleString('en-IN')}`;
  };

  // Lookup maps for Users, Departments, and Team Managers
  const usersById = useMemo(() => {
    const map = new Map<string, User>();
    users.forEach((u) => map.set(u.id, u));
    return map;
  }, [users]);

  const getUserDepartment = (u?: User | null): string => {
    if (!u) return '';
    return (u.departmentId || u.team || u.groupName || '').trim();
  };

  // Distinct departments derived from users
  const departments = useMemo(() => {
    const set = new Set<string>();
    users.forEach((u) => {
      const dept = getUserDepartment(u);
      if (dept) set.add(dept);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [users]);

  // Team managers list (role === 'manager' OR referenced by any user's managerId)
  const teamManagers = useMemo(() => {
    const referencedManagerIds = new Set<string>();
    users.forEach((u) => {
      if (u.managerId && u.managerId.toUpperCase() !== 'NA') {
        referencedManagerIds.add(u.managerId);
      }
    });
    return users
      .filter((u) => u.role === 'manager' || referencedManagerIds.has(u.id))
      .sort((a, b) => {
        if (a.role === 'manager' && b.role !== 'manager') return -1;
        if (a.role !== 'manager' && b.role === 'manager') return 1;
        return a.name.localeCompare(b.name);
      });
  }, [users]);

  // Helper: Resolve all user IDs reporting under a given Team Manager
  const getUserIdsUnderManager = useMemo(() => {
    const cache = new Map<string, Set<string>>();
    teamManagers.forEach((mgr) => {
      const set = new Set<string>();
      const mgrGroup = (mgr.groupId || '').trim();
      users.forEach((u) => {
        if (u.managerId === mgr.id) {
          set.add(u.id);
        } else if (mgrGroup && u.groupId === mgrGroup && u.id !== mgr.id) {
          set.add(u.id);
        }
      });
      cache.set(mgr.id, set);
    });
    return cache;
  }, [teamManagers, users]);

  // Users eligible for the "Select Particular User" dropdown (scoped cleanly by Department & Team Manager if chosen)
  const selectableUsers = useMemo(() => {
    const managerMemberSet = filterTeamManager !== 'all' ? getUserIdsUnderManager.get(filterTeamManager) : null;
    const q = userSearchTerm.trim().toLowerCase();

    return users
      .filter((u) => {
        if (filterDepartment !== 'all') {
          if (getUserDepartment(u).toLowerCase() !== filterDepartment.toLowerCase()) return false;
        }
        if (managerMemberSet && !managerMemberSet.has(u.id)) {
          return false;
        }
        if (q) {
          const hay = `${u.name} ${u.employeeCode || ''} ${u.email || ''} ${getUserDepartment(u)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users, filterDepartment, filterTeamManager, getUserIdsUnderManager, userSearchTerm]);

  // Asset count per user (for helpful labels in dropdown)
  const assetCountByUserId = useMemo(() => {
    const counts = new Map<string, number>();
    assets.forEach((a) => {
      if (a.assignedUserId) {
        counts.set(a.assignedUserId, (counts.get(a.assignedUserId) || 0) + 1);
      }
    });
    return counts;
  }, [assets]);

  // Distinct manufacturers
  const manufacturers = useMemo(() => {
    const set = new Set<string>();
    assets.forEach((a) => {
      if (a.manufacturer?.trim()) set.add(a.manufacturer.trim());
    });
    return Array.from(set).sort();
  }, [assets]);

  // Distinct types
  const types = useMemo(() => {
    const set = new Set<string>();
    assets.forEach((a) => {
      if (a.type) set.add(a.type);
    });
    return Array.from(set).sort();
  }, [assets]);

  // Filtered assets according to ALL filter settings (including Department, Team Manager, Particular User)
  const filtered = useMemo(() => {
    const managerMemberSet = filterTeamManager !== 'all' ? getUserIdsUnderManager.get(filterTeamManager) : null;

    return assets.filter((a) => {
      // Type
      if (filterType !== 'all' && a.type !== filterType) return false;

      // Status
      if (filterStatus !== 'all' && a.lifecycleStatus !== filterStatus) return false;

      // Manufacturer
      if (filterManufacturer !== 'all' && a.manufacturer?.trim().toLowerCase() !== filterManufacturer.toLowerCase()) {
        return false;
      }

      // Assignment
      if (filterAssignment === 'assigned' && !a.assignedUserId) return false;
      if (filterAssignment === 'unassigned' && !!a.assignedUserId) return false;

      // Department filter (via assigned user's department/team/group)
      if (filterDepartment !== 'all') {
        const assignedUser = a.assignedUserId ? usersById.get(a.assignedUserId) : undefined;
        const userDept = getUserDepartment(assignedUser);
        if (!userDept || userDept.toLowerCase() !== filterDepartment.toLowerCase()) return false;
      }

      // Team Manager filter (all users under selected Team Manager)
      if (managerMemberSet) {
        if (!a.assignedUserId || !managerMemberSet.has(a.assignedUserId)) return false;
      }

      // Specific User filter
      if (filterUserId !== 'all') {
        if (a.assignedUserId !== filterUserId) return false;
      }

      // Warranty
      if (a.warrantyExpiry) {
        const expiry = new Date(a.warrantyExpiry);
        if (filterWarranty === 'valid' && expiry <= now) return false;
        if (filterWarranty === 'expiring_soon' && (expiry <= now || expiry > ninetyDaysFromNow)) return false;
        if (filterWarranty === 'expired' && expiry > now) return false;
      } else if (filterWarranty !== 'all') {
        return false;
      }

      // Cost Range
      const cost = a.purchaseCost || 0;
      if (filterCostRange === 'under_50k' && cost >= 50000) return false;
      if (filterCostRange === '50k_to_150k' && (cost < 50000 || cost > 150000)) return false;
      if (filterCostRange === 'above_150k' && cost <= 150000) return false;

      return true;
    });
  }, [
    assets,
    filterType,
    filterStatus,
    filterManufacturer,
    filterAssignment,
    filterDepartment,
    filterTeamManager,
    filterUserId,
    filterWarranty,
    filterCostRange,
    getUserIdsUnderManager,
    usersById,
    now,
    ninetyDaysFromNow,
  ]);

  // Calculate statistics metrics
  const stats = useMemo(() => {
    const totalCount = filtered.length;
    let totalCost = 0;
    let inServiceCost = 0;
    let inStockCost = 0;
    let inRepairCost = 0;
    let retiredCost = 0;

    let inServiceCount = 0;
    let inStockCount = 0;
    let inRepairCount = 0;
    let retiredCount = 0;

    let assignedCount = 0;
    let unassignedCount = 0;

    let warrantyValidCount = 0;
    let warrantyValidCost = 0;
    let warrantyExpiringSoonCount = 0;
    let warrantyExpiredCount = 0;

    // Type Breakdown map
    const byTypeMap: Record<string, { count: number; cost: number }> = {};
    // Manufacturer Breakdown map
    const byMfgMap: Record<string, { count: number; cost: number }> = {};
    // Per-User Breakdown map (for Team Manager / Department drilldown)
    const byUserMap: Record<string, { userId: string; userName: string; empCode?: string; dept?: string; count: number; cost: number }> = {};

    filtered.forEach((a) => {
      const c = Number(a.purchaseCost) || 0;
      totalCost += c;

      if (a.lifecycleStatus === 'in_service') {
        inServiceCount++;
        inServiceCost += c;
      } else if (a.lifecycleStatus === 'in_stock') {
        inStockCount++;
        inStockCost += c;
      } else if (a.lifecycleStatus === 'in_repair') {
        inRepairCount++;
        inRepairCost += c;
      } else if (a.lifecycleStatus === 'retired') {
        retiredCount++;
        retiredCost += c;
      }

      if (a.assignedUserId) {
        assignedCount++;
        const u = usersById.get(a.assignedUserId);
        if (!byUserMap[a.assignedUserId]) {
          byUserMap[a.assignedUserId] = {
            userId: a.assignedUserId,
            userName: u?.name || a.assignedUserName || 'Assigned User',
            empCode: u?.employeeCode,
            dept: getUserDepartment(u),
            count: 0,
            cost: 0,
          };
        }
        byUserMap[a.assignedUserId].count++;
        byUserMap[a.assignedUserId].cost += c;
      } else {
        unassignedCount++;
      }

      // Warranty checks
      if (a.warrantyExpiry) {
        const exp = new Date(a.warrantyExpiry);
        if (exp > now) {
          warrantyValidCount++;
          warrantyValidCost += c;
          if (exp <= ninetyDaysFromNow) {
            warrantyExpiringSoonCount++;
          }
        } else {
          warrantyExpiredCount++;
        }
      }

      // Group by type
      const t = a.type || 'other';
      if (!byTypeMap[t]) byTypeMap[t] = { count: 0, cost: 0 };
      byTypeMap[t].count++;
      byTypeMap[t].cost += c;

      // Group by manufacturer
      const m = a.manufacturer?.trim() || 'Unknown';
      if (!byMfgMap[m]) byMfgMap[m] = { count: 0, cost: 0 };
      byMfgMap[m].count++;
      byMfgMap[m].cost += c;
    });

    // Active Capital Asset Valuation = In Service + In Stock Pool (Repair & Scrap are EXCLUDED)
    const activeCapitalPrice = inServiceCost + inStockCost;
    const excludedMaintenanceScrapPrice = inRepairCost + retiredCost;
    const avgCost = totalCount > 0 ? Math.round(totalCost / totalCount) : 0;

    return {
      totalCount,
      totalCost,
      inServiceCount,
      inServiceCost,
      inStockCount,
      inStockCost,
      inRepairCount,
      inRepairCost,
      retiredCount,
      retiredCost,
      activeCapitalPrice,
      excludedMaintenanceScrapPrice,
      assignedCount,
      unassignedCount,
      warrantyValidCount,
      warrantyValidCost,
      warrantyExpiringSoonCount,
      warrantyExpiredCount,
      avgCost,
      byType: Object.entries(byTypeMap).sort((a, b) => b[1].cost - a[1].cost),
      byMfg: Object.entries(byMfgMap).sort((a, b) => b[1].cost - a[1].cost),
      byUser: Object.values(byUserMap).sort((a, b) => b.cost - a.cost || b.count - a.count),
    };
  }, [filtered, usersById, now, ninetyDaysFromNow]);

  const selectedUserObj = filterUserId !== 'all' ? usersById.get(filterUserId) : undefined;
  const selectedUserManager = selectedUserObj?.managerId ? usersById.get(selectedUserObj.managerId) : undefined;
  const selectedTeamManagerObj = filterTeamManager !== 'all' ? usersById.get(filterTeamManager) : undefined;
  const teamManagerMemberCount =
    filterTeamManager !== 'all' ? getUserIdsUnderManager.get(filterTeamManager)?.size || 0 : 0;

  const resetFilters = () => {
    setFilterType('all');
    setFilterStatus('all');
    setFilterManufacturer('all');
    setFilterAssignment('all');
    setFilterWarranty('all');
    setFilterCostRange('all');
    setFilterDepartment('all');
    setFilterTeamManager('all');
    setFilterUserId('all');
    setUserSearchTerm('');
  };

  const hasActiveFilters =
    filterType !== 'all' ||
    filterStatus !== 'all' ||
    filterManufacturer !== 'all' ||
    filterAssignment !== 'all' ||
    filterWarranty !== 'all' ||
    filterCostRange !== 'all' ||
    filterDepartment !== 'all' ||
    filterTeamManager !== 'all' ||
    filterUserId !== 'all';

  const headerBar = (
    <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-white/10 shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/20 shrink-0">
          <BarChart3 className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center flex-wrap gap-2">
            <span>Hardware &amp; IT Assets CMDB Statistics &amp; Analytics</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300 font-bold border border-violet-300 dark:border-violet-800/60">
              Filtered: {stats.totalCount} of {assets.length} Assets
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            Interactive financial valuation, department &amp; team manager allocation, user item cost audit, and warranty health.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="neu-btn px-2.5 py-1.5 text-xs font-bold rounded-xl text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-1.5 cursor-pointer"
            title="Reset all filters"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          className="neu-btn p-2 rounded-xl text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 flex items-center justify-center cursor-pointer shadow-xs border border-violet-400/30"
          title={isFullscreen ? 'Minimize' : 'Maximize Fullscreen'}
          aria-label={isFullscreen ? 'Minimize' : 'Maximize Fullscreen'}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        {onClose && (
          <button
            type="button"
            onClick={() => {
              if (isFullscreen) {
                setIsFullscreen(false);
                if (document.fullscreenElement && document.exitFullscreen) {
                  document.exitFullscreen().catch(() => {});
                }
              }
              onClose();
            }}
            className="p-2 rounded-xl text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center cursor-pointer transition-colors"
            title="Close Statistics"
            aria-label="Close Statistics"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        )}
      </div>
    </div>
  );

  const bodyContent = (
    <div className="space-y-5">
      {/* FILTER SETTINGS CONTROLS BAR */}
      <div className="p-4 rounded-2xl neu-flat border border-slate-200 dark:border-white/10 space-y-3 bg-slate-50/60 dark:bg-slate-900/40">
        <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <span>Statistics Filter Settings</span>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Real-time re-aggregation active
          </span>
        </div>

        {/* Row 1: People & Organizational Scope Filters (Department, Team Manager, Particular User) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-3 border-b border-slate-200/80 dark:border-white/10">
          {/* Department Filter */}
          <div>
            <label className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-1">
              <Briefcase className="w-3 h-3" />
              Department / Team
            </label>
            <select
              value={filterDepartment}
              onChange={(e) => {
                setFilterDepartment(e.target.value);
                setFilterUserId('all');
              }}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-indigo-300/70 dark:border-indigo-500/30 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Departments ({departments.length})</option>
              {departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          {/* Team Manager Filter (All users under selected Team Manager) */}
          <div>
            <label className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-1">
              <Users className="w-3 h-3" />
              Team Manager (All Team Users)
            </label>
            <select
              value={filterTeamManager}
              onChange={(e) => {
                setFilterTeamManager(e.target.value);
                setFilterUserId('all');
              }}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-violet-300/70 dark:border-violet-500/30 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Team Managers ({teamManagers.length})</option>
              {teamManagers.map((mgr) => {
                const membersCount = getUserIdsUnderManager.get(mgr.id)?.size || 0;
                return (
                  <option key={mgr.id} value={mgr.id}>
                    {mgr.name} {mgr.employeeCode ? `[${mgr.employeeCode}]` : ''} ({membersCount} users)
                  </option>
                );
              })}
            </select>
          </div>

          {/* Particular User Filter (Inspect items & cost used by a specific user) */}
          <div>
            <label className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400 mb-1">
              <UserIcon className="w-3 h-3" />
              Select Particular User (Items &amp; Cost)
            </label>
            <div className="space-y-1.5">
              <div className="relative">
                <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={userSearchTerm}
                  onChange={(e) => setUserSearchTerm(e.target.value)}
                  placeholder="Search user name or code..."
                  className="w-full pl-7 pr-2.5 py-1 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-lg text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:border-cyan-500"
                />
              </div>
              <select
                value={filterUserId}
                onChange={(e) => setFilterUserId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-cyan-400/70 dark:border-cyan-500/40 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="all">All Users ({selectableUsers.length})</option>
                {selectableUsers.map((u) => {
                  const cnt = assetCountByUserId.get(u.id) || 0;
                  return (
                    <option key={u.id} value={u.id}>
                      {u.name} {u.employeeCode ? `[${u.employeeCode}]` : ''} — {cnt} {cnt === 1 ? 'item' : 'items'}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
        </div>

        {/* Row 2: Hardware Attribute Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {/* 1. Category / Type */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              Category / Type
            </label>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Categories ({assets.length})</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {t.toUpperCase()} ({assets.filter((a) => a.type === t).length})
                </option>
              ))}
            </select>
          </div>

          {/* 2. Lifecycle Status */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              Lifecycle Status
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="in_service">In Service / Active</option>
              <option value="in_stock">In Stock (Pool)</option>
              <option value="in_repair">In Repair</option>
              <option value="retired">Retired / Scrap</option>
            </select>
          </div>

          {/* 3. Manufacturer */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              Manufacturer
            </label>
            <select
              value={filterManufacturer}
              onChange={(e) => setFilterManufacturer(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Manufacturers</option>
              {manufacturers.map((m) => (
                <option key={m} value={m}>
                  {m} ({assets.filter((a) => a.manufacturer?.trim().toLowerCase() === m.toLowerCase()).length})
                </option>
              ))}
            </select>
          </div>

          {/* 4. Assignment */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              Assignment
            </label>
            <select
              value={filterAssignment}
              onChange={(e) => setFilterAssignment(e.target.value as any)}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Allocations</option>
              <option value="assigned">Assigned to Staff</option>
              <option value="unassigned">Unassigned (In Pool)</option>
            </select>
          </div>

          {/* 5. Warranty Period / Expiry */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              Warranty Status
            </label>
            <select
              value={filterWarranty}
              onChange={(e) => setFilterWarranty(e.target.value as any)}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Warranty States</option>
              <option value="valid">Active &amp; Covered</option>
              <option value="expiring_soon">Expiring in &le; 90 Days</option>
              <option value="expired">Expired Warranty</option>
            </select>
          </div>

          {/* 6. Cost Range */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              Cost Tier
            </label>
            <select
              value={filterCostRange}
              onChange={(e) => setFilterCostRange(e.target.value as any)}
              className="w-full px-2.5 py-1.5 text-xs font-bold neu-select bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/15 rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="all">All Price Ranges</option>
              <option value="under_50k">Under {defaultCurrency}50,000</option>
              <option value="50k_to_150k">{defaultCurrency}50,000 &ndash; {defaultCurrency}1,50,000</option>
              <option value="above_150k">Above {defaultCurrency}1,50,000</option>
            </select>
          </div>
        </div>
      </div>

      {/* PARTICULAR USER ITEM & COST INSPECTOR (when a specific user is selected) */}
      {selectedUserObj && (
        <div className="p-4 rounded-2xl neu-card border-2 border-cyan-500/40 bg-gradient-to-br from-cyan-500/10 via-transparent to-transparent space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2.5 border-b border-cyan-500/20">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white font-black text-sm flex items-center justify-center shrink-0">
                {selectedUserObj.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center flex-wrap gap-2">
                  <span>{selectedUserObj.name}</span>
                  {selectedUserObj.employeeCode && (
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded-full bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-800">
                      {selectedUserObj.employeeCode}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                  <span>{selectedUserObj.email}</span>
                  {getUserDepartment(selectedUserObj) && (
                    <span>Dept: <strong>{getUserDepartment(selectedUserObj)}</strong></span>
                  )}
                  {selectedUserManager && (
                    <span>Team Manager: <strong>{selectedUserManager.name}</strong></span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Items In Use</div>
                <div className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  {filtered.length}
                </div>
              </div>
              {isCostVisible && (
                <div className="text-right pl-4 border-l border-cyan-500/20">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Total Asset Cost
                  </div>
                  <div className="text-lg font-black font-mono text-emerald-700 dark:text-emerald-300">
                    {fmtMoney(stats.totalCost)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {filtered.length > 0 ? (
            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/90 dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 uppercase text-[10px] font-extrabold">
                  <tr>
                    <th className="py-2 px-2.5 rounded-l-lg">Asset ID</th>
                    <th className="py-2 px-2.5">Item Name</th>
                    <th className="py-2 px-2.5">Category</th>
                    <th className="py-2 px-2.5">Serial / Desk</th>
                    <th className="py-2 px-2.5">Status</th>
                    {isCostVisible && <th className="py-2 px-2.5 text-right rounded-r-lg">Cost</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-white/60 dark:hover:bg-slate-900/40">
                      <td className="py-2 px-2.5 font-mono font-bold text-cyan-700 dark:text-cyan-400 whitespace-nowrap">
                        {item.id}
                      </td>
                      <td className="py-2 px-2.5 font-semibold text-slate-900 dark:text-white">
                        <div>{item.name}</div>
                        {(item.manufacturer || item.model) && (
                          <div className="text-[10px] text-slate-500">
                            {item.manufacturer} {item.model}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 uppercase font-mono text-[10px] text-slate-600 dark:text-slate-300">
                        {item.type}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <div>{item.serialNumber || '—'}</div>
                        {item.locationDesk && <div className="text-[10px] text-cyan-600 dark:text-cyan-400">Desk: {item.locationDesk}</div>}
                      </td>
                      <td className="py-2 px-2.5 uppercase text-[10px] font-bold text-slate-700 dark:text-slate-300">
                        {item.lifecycleStatus.replace(/_/g, ' ')}
                      </td>
                      {isCostVisible && (
                        <td className="py-2 px-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {fmtMoney(Number(item.purchaseCost) || 0, item.costCurrency || defaultCurrency)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                {isCostVisible && (
                  <tfoot>
                    <tr className="border-t-2 border-cyan-500/30 font-extrabold text-slate-900 dark:text-white">
                      <td colSpan={5} className="py-2.5 px-2.5 text-right text-xs">
                        Total Cost for {selectedUserObj.name} ({filtered.length} {filtered.length === 1 ? 'item' : 'items'}):
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-sm text-emerald-700 dark:text-emerald-300">
                        {fmtMoney(stats.totalCost)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              No hardware or license items currently assigned to {selectedUserObj.name} under the active filters.
            </div>
          )}
        </div>
      )}

      {/* TEAM MANAGER / DEPARTMENT USER COST SUMMARY (when filtered by Team Manager or Department without picking one user) */}
      {!selectedUserObj && (selectedTeamManagerObj || filterDepartment !== 'all') && (
        <div className="p-4 rounded-2xl neu-flat border border-violet-300/60 dark:border-violet-500/30 bg-violet-50/40 dark:bg-violet-950/20 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-violet-200 dark:border-violet-800/40">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Users className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>
                {selectedTeamManagerObj
                  ? `Team Members under ${selectedTeamManagerObj.name} (${teamManagerMemberCount} users)`
                  : `Department Staff Asset Usage — ${filterDepartment}`}
              </span>
            </div>
            <span className="text-[11px] font-mono text-violet-700 dark:text-violet-300 font-bold">
              Click any user to inspect their items &amp; cost
            </span>
          </div>

          {stats.byUser.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto custom-scrollbar pr-1">
              {stats.byUser.map((entry) => (
                <button
                  key={entry.userId}
                  type="button"
                  onClick={() => setFilterUserId(entry.userId)}
                  className="text-left p-2.5 rounded-xl neu-card bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-white/10 hover:border-cyan-500/60 transition-all cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {entry.userName} {entry.empCode ? `[${entry.empCode}]` : ''}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {entry.count} {entry.count === 1 ? 'item' : 'items'}
                      {entry.dept ? ` · ${entry.dept}` : ''}
                    </div>
                  </div>
                  {isCostVisible && (
                    <span className="font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-400 shrink-0">
                      {fmtMoney(entry.cost)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              No assigned assets found for users matching this team/department filter.
            </div>
          )}
        </div>
      )}

      {/* CORE FINANCIAL VALUATION & CAPITAL ASSET SUMMARY DECK */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* TOTAL CAPITAL ASSET PRICE (Active Valuation) */}
        <div className="p-4 rounded-2xl neu-card border-2 border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              Total Active Asset Price
            </span>
            <span className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-300">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
            {isCostVisible ? fmtMoney(stats.activeCapitalPrice) : `${stats.inServiceCount + stats.inStockCount} Units`}
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-tight">
            {isCostVisible ? (
              <>
                Includes <strong className="text-emerald-600 dark:text-emerald-400">In Service ({fmtMoney(stats.inServiceCost)})</strong> +{' '}
                <strong className="text-cyan-600 dark:text-cyan-400">In Stock Pool ({fmtMoney(stats.inStockCost)})</strong>.
              </>
            ) : (
              <>In Service ({stats.inServiceCount}) + In Stock Pool ({stats.inStockCount})</>
            )}
          </div>
          <div className="text-[10px] text-slate-500 font-medium pt-1 border-t border-emerald-500/20">
            * Repair &amp; Scrap costs strictly excluded from active capital price.
          </div>
        </div>

        {/* IN SERVICE / ACTIVE VALUATION */}
        <div className="p-4 rounded-2xl neu-card border border-emerald-300/80 dark:border-emerald-500/30 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              In Service / Active
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
            {isCostVisible ? fmtMoney(stats.inServiceCost) : `${stats.inServiceCount} Units`}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Inventory Count:</span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
              {stats.inServiceCount} Units ({stats.totalCount > 0 ? Math.round((stats.inServiceCount / stats.totalCount) * 100) : 0}%)
            </span>
          </div>
        </div>

        {/* IN STOCK (POOL) VALUATION */}
        <div className="p-4 rounded-2xl neu-card border border-cyan-300/80 dark:border-cyan-500/30 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              In Stock (Pool)
            </span>
            <Boxes className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="text-xl font-bold font-mono text-cyan-700 dark:text-cyan-400 tabular-nums">
            {isCostVisible ? fmtMoney(stats.inStockCost) : `${stats.inStockCount} Units`}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Inventory Count:</span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
              {stats.inStockCount} Units ({stats.totalCount > 0 ? Math.round((stats.inStockCount / stats.totalCount) * 100) : 0}%)
            </span>
          </div>
        </div>

        {/* IN REPAIR & RETIRED SCRAP (EXCLUDED) */}
        <div className="p-4 rounded-2xl neu-card border border-amber-300/80 dark:border-amber-500/30 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              In Repair &amp; Scrap (Excluded)
            </span>
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-xl font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums">
            {isCostVisible ? fmtMoney(stats.excludedMaintenanceScrapPrice) : `${stats.inRepairCount + stats.retiredCount} Units`}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
            <div className="flex justify-between">
              <span>Repair: {isCostVisible ? fmtMoney(stats.inRepairCost) : '—'}</span>
              <span className="font-mono font-bold text-amber-600">{stats.inRepairCount} units</span>
            </div>
            <div className="flex justify-between">
              <span>Scrap: {isCostVisible ? fmtMoney(stats.retiredCost) : '—'}</span>
              <span className="font-mono font-bold text-slate-500">{stats.retiredCount} units</span>
            </div>
          </div>
        </div>
      </div>

      {/* DETAILED STATISTICAL FIELD BREAKDOWNS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Breakdown by Category / Device Type */}
        <div className="p-4 rounded-2xl neu-flat border border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Category &amp; Device Type Breakdown</span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {stats.byType.length} Active Categories
            </span>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar pr-1">
            {stats.byType.map(([typeKey, data]) => {
              const pct = stats.totalCost > 0
                ? Math.round((data.cost / stats.totalCost) * 100)
                : stats.totalCount > 0
                  ? Math.round((data.count / stats.totalCount) * 100)
                  : 0;
              return (
                <div key={typeKey} className="p-2.5 rounded-xl neu-card bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-white/5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900 dark:text-white capitalize flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-cyan-600" />
                      {typeKey}
                    </span>
                    <div className="text-right">
                      {isCostVisible && (
                        <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                          {fmtMoney(data.cost)}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-500 ml-1.5">({data.count} units)</span>
                    </div>
                  </div>
                  <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-indigo-600 dark:bg-indigo-400 h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(pct, 4)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {stats.byType.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400">
                No asset categories match current filter settings.
              </div>
            )}
          </div>
        </div>

        {/* Breakdown by Manufacturer & Brand */}
        <div className="p-4 rounded-2xl neu-flat border border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Building className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <span>Manufacturer &amp; Brand Valuation</span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {stats.byMfg.length} Vendors
            </span>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar pr-1">
            {stats.byMfg.map(([mfgKey, data]) => {
              const pct = stats.totalCost > 0
                ? Math.round((data.cost / stats.totalCost) * 100)
                : stats.totalCount > 0
                  ? Math.round((data.count / stats.totalCount) * 100)
                  : 0;
              return (
                <div key={mfgKey} className="p-2.5 rounded-xl neu-card bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-white/5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {mfgKey}
                    </span>
                    <div className="text-right">
                      {isCostVisible && (
                        <span className="font-mono font-extrabold text-cyan-700 dark:text-cyan-400">
                          {fmtMoney(data.cost)}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-500 ml-1.5">({data.count} units)</span>
                    </div>
                  </div>
                  <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-cyan-600 dark:bg-cyan-400 h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(pct, 4)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {stats.byMfg.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400">
                No manufacturers match current filter settings.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* WARRANTY & WORKFORCE ALLOCATION METRICS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-3.5 rounded-xl neu-card border border-slate-200 dark:border-white/10 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-semibold">
            <span>Average Unit Cost</span>
            <DollarSign className="w-4 h-4 text-violet-600" />
          </div>
          <div className="text-lg font-bold font-mono text-slate-900 dark:text-white">
            {isCostVisible ? fmtMoney(stats.avgCost) : '—'}
          </div>
          <div className="text-[10px] text-slate-500">Across {stats.totalCount} filtered hardware units</div>
        </div>

        <div className="p-3.5 rounded-xl neu-card border border-slate-200 dark:border-white/10 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-semibold">
            <span>Warranty Compliance</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
            {stats.warrantyValidCount} Valid Units
          </div>
          <div className="text-[10px] text-slate-500">
            {stats.warrantyExpiringSoonCount} expiring in 90 days · {stats.warrantyExpiredCount} expired
          </div>
        </div>

        <div className="p-3.5 rounded-xl neu-card border border-slate-200 dark:border-white/10 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-semibold">
            <span>Workforce Allocation</span>
            <UserCheck className="w-4 h-4 text-cyan-600" />
          </div>
          <div className="text-lg font-bold font-mono text-cyan-600 dark:text-cyan-400">
            {stats.assignedCount} Deployed
          </div>
          <div className="text-[10px] text-slate-500">
            {stats.unassignedCount} units unassigned in pool
          </div>
        </div>
      </div>
    </div>
  );

  // Fullscreen rendered into document.body via Portal so it fills 100% of the browser tab edge-to-edge cleanly
  if (isFullscreen) {
    const fullscreenNode = (
      <div className="fixed inset-0 z-[100] w-screen h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden animate-in fade-in">
        <div className="px-5 sm:px-7 pt-4 bg-white dark:bg-slate-900 shadow-xs shrink-0">
          {headerBar}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 sm:px-7 py-5">
          <div className="w-full max-w-[1600px] mx-auto">
            {bodyContent}
          </div>
        </div>
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(fullscreenNode, document.body) : fullscreenNode;
  }

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
        <div className="glass-modal max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden rounded-3xl border border-violet-500/30 shadow-2xl">
          <div className="px-6 pt-5 shrink-0">
            {headerBar}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-6 py-4">
            {bodyContent}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="neu-flat p-5 rounded-3xl border border-slate-200 dark:border-white/10 shadow-sm space-y-5 animate-in fade-in">
      {headerBar}
      {bodyContent}
    </div>
  );
};
