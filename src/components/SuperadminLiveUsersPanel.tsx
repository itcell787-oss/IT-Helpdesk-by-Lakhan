import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Radio,
  Users,
  Wifi,
  WifiOff,
  Clock,
  RefreshCw,
  Search,
  LayoutGrid,
  List,
  LogOut,
  Monitor,
  Building2,
  MapPin,
  Shield,
  UserX,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  ArrowUpDown,
} from 'lucide-react';
import { LiveUserPresence, LiveUsersMonitorResponse, UserRole } from '../types';
import { api } from '../services/api';

interface SuperadminLiveUsersPanelProps {
  currentUserId?: string;
  onOnlineCountChange?: (count: number) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  manager: 'Team Manager',
  technician: 'Technician',
  inventory_manager: 'Inventory Mgr',
  auditor: 'Auditor',
  requester: 'End User',
};

const ROLE_BADGE_STYLES: Record<UserRole, string> = {
  superadmin: 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300 border-violet-300 dark:border-violet-700/60',
  admin: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700/60',
  manager: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300 dark:border-amber-700/60',
  technician: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border-blue-300 dark:border-blue-700/60',
  inventory_manager: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border-teal-300 dark:border-teal-700/60',
  auditor: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700/60',
  requester: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700',
};

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationHuman(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'Just now';
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 45) return 'Just now';
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  if (days < 30) return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  const months = Math.floor(days / 30);
  const remDays = days % 30;
  return remDays > 0 ? `${months}mo ${remDays}d` : `${months}mo`;
}

function formatRelativeAgo(iso: string | null | undefined, refNowMs: number): string {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Never';
  const diff = Math.max(0, refNowMs - ts);
  const dur = formatDurationHuman(diff);
  return dur === 'Just now' ? 'Just now' : `${dur} ago`;
}

// Single source of truth for presence strings so Tiles View and List View ALWAYS show identical, accurate data
function getPresenceDisplay(u: LiveUserPresence, refNowMs: number) {
  const lastLoginRelative = u.lastLoginAt ? formatRelativeAgo(u.lastLoginAt, refNowMs) : 'Never';
  const lastLoginFormatted = u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'No login recorded';

  if (u.isOnline) {
    const pingRel = u.lastActiveAt ? formatRelativeAgo(u.lastActiveAt, refNowMs) : 'Just now';
    const sessionWord = u.activeSessionCount === 1 ? 'session' : 'sessions';
    return {
      statusKey: 'online' as const,
      statusLabel: 'Online',
      lastLoginPrimary: lastLoginRelative,
      lastLoginSecondary: lastLoginFormatted,
      offlinePrimary: 'Online Now',
      offlineSecondary: `Active · ${u.activeSessionCount} ${sessionWord} (${pingRel})`,
      deviceDisplay: u.deviceLabel || 'Web Browser',
    };
  }

  if (u.offlineSince) {
    const offTs = Date.parse(u.offlineSince);
    const diffMs = Number.isFinite(offTs) ? Math.max(0, refNowMs - offTs) : (u.offlineDurationMs ?? 0);
    const dur = formatDurationHuman(diffMs);
    return {
      statusKey: 'offline' as const,
      statusLabel: 'Offline',
      lastLoginPrimary: lastLoginRelative,
      lastLoginSecondary: lastLoginFormatted,
      offlinePrimary: dur === 'Just now' ? 'Just went offline' : `Offline ${dur}`,
      offlineSecondary: `Since ${formatDateTime(u.offlineSince)}`,
      deviceDisplay: '—',
    };
  }

  return {
    statusKey: 'never' as const,
    statusLabel: 'Never Logged In',
    lastLoginPrimary: 'Never',
    lastLoginSecondary: 'No login recorded',
    offlinePrimary: 'Inactive',
    offlineSecondary: 'Never logged in',
    deviceDisplay: '—',
  };
}

export const SuperadminLiveUsersPanel: React.FC<SuperadminLiveUsersPanelProps> = ({
  currentUserId,
  onOnlineCountChange,
}) => {
  const [data, setData] = useState<LiveUsersMonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Tiles view is default; seamlessly switchable to List view
  const [viewMode, setViewMode] = useState<'tiles' | 'list'>(() => {
    try {
      const saved = window.localStorage.getItem('superadmin_live_users_view_mode');
      if (saved === 'list' || saved === 'tiles') return saved;
    } catch {}
    return 'tiles';
  });

  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline' | 'never'>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [loginSort, setLoginSort] = useState<'default' | 'newest' | 'oldest'>('default');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmLogoutUserId, setConfirmLogoutUserId] = useState<string | null>(null);
  const [forcingUserId, setForcingUserId] = useState<string | null>(null);

  const handleSetViewMode = (mode: 'tiles' | 'list') => {
    setViewMode(mode);
    try {
      window.localStorage.setItem('superadmin_live_users_view_mode', mode);
    } catch {}
  };

  const fetchLiveUsers = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await api.getSuperadminLiveUsers();
        const localNow = Date.now();
        const serverNow = Date.parse(res.serverTime);
        if (Number.isFinite(serverNow)) {
          setClockOffsetMs(serverNow - localNow);
        }
        setData(res);
        setError(null);
        setNowMs(localNow);
        onOnlineCountChange?.(res.summary.onlineCount);
      } catch (err: any) {
        setError(err?.message || 'Unable to load live users monitor.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onOnlineCountChange]
  );

  useEffect(() => {
    fetchLiveUsers(false);
  }, [fetchLiveUsers]);

  // Auto-refresh every 15 seconds while live sync is on
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      fetchLiveUsers(true);
    }, 15_000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchLiveUsers]);

  // Tick every 15s for smooth relative durations
  useEffect(() => {
    const ticker = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(ticker);
  }, []);

  const refNowMs = nowMs + clockOffsetMs;

  const handleForceLogout = async (user: LiveUserPresence) => {
    setForcingUserId(user.userId);
    setActionBanner(null);
    try {
      await api.forceLogoutUser(user.userId);
      setConfirmLogoutUserId(null);
      setActionBanner({
        type: 'success',
        text: `Ended active session(s) for ${user.name}. User is now marked offline.`,
      });
      await fetchLiveUsers(true);
    } catch (err: any) {
      setActionBanner({
        type: 'error',
        text: err?.message || `Failed to end session for ${user.name}.`,
      });
    } finally {
      setForcingUserId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const list = data?.users || [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = list.filter((u) => {
      if (statusFilter === 'online' && !u.isOnline) return false;
      if (statusFilter === 'offline' && (u.isOnline || !u.offlineSince)) return false;
      if (statusFilter === 'never' && (u.isOnline || Boolean(u.offlineSince))) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (q) {
        const hay = [
          u.name,
          u.email,
          u.employeeCode || '',
          u.organizationName || '',
          u.team || '',
          u.department || '',
          u.assignedDeskNo || '',
          ROLE_LABELS[u.role] || u.role,
          u.deviceLabel || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (loginSort === 'default') return filtered;

    const getLoginTs = (u: LiveUserPresence): number | null => {
      if (!u.lastLoginAt) return null;
      const ts = Date.parse(u.lastLoginAt);
      return Number.isFinite(ts) ? ts : null;
    };

    return [...filtered].sort((a, b) => {
      const tsA = getLoginTs(a);
      const tsB = getLoginTs(b);
      // Users with a recorded login always appear ahead of "Never Logged In" so both Newest and Oldest highlight real logins first
      if (tsA !== null && tsB === null) return -1;
      if (tsA === null && tsB !== null) return 1;
      if (tsA === null && tsB === null) return a.name.localeCompare(b.name);
      if (tsA !== tsB) {
        return loginSort === 'oldest' ? tsA! - tsB! : tsB! - tsA!;
      }
      return a.name.localeCompare(b.name);
    });
  }, [data, statusFilter, roleFilter, loginSort, searchQuery]);

  const summary = data?.summary || {
    totalUsers: 0,
    onlineCount: 0,
    offlineCount: 0,
    neverLoggedInCount: 0,
    activeSessionsCount: 0,
  };

  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <div className="space-y-5">
      {/* Standalone Header Bar */}
      <div className="neu-card p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-3 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0">
            <Radio className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Live Users &amp; Presence Monitor
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                {summary.onlineCount} Online Now
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Monitor currently logged-in users, last login timestamps, and offline durations across all portal accounts.
            </p>
          </div>
        </div>

        {/* Controls: Auto-Refresh, Refresh, Tiles/List Toggle */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
              autoRefresh
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/60'
                : 'neu-btn text-slate-600 dark:text-slate-400 border-slate-300 dark:border-white/10'
            }`}
            title="Toggle automatic 15-second live polling"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{autoRefresh ? 'Live Sync: On' : 'Live Sync: Paused'}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchLiveUsers(false)}
            disabled={refreshing}
            className="neu-btn px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-cyan-600 dark:hover:text-cyan-400 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Refresh live user status now"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-cyan-500' : ''}`} />
            <span>Refresh</span>
          </button>

          {/* Tiles (Default) / List Switcher */}
          <div className="flex items-center p-1 rounded-xl bg-slate-200/80 dark:bg-slate-900 border border-slate-300/80 dark:border-white/10">
            <button
              type="button"
              onClick={() => handleSetViewMode('tiles')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'tiles'
                  ? 'bg-white dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Tiles View (Default)"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Tiles</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('list')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="List View"
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {actionBanner && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            actionBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700/60 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700/60 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Presence KPI Filter Deck */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'online' ? 'all' : 'online')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'online'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-500 ring-2 ring-emerald-500/20'
              : 'neu-card border-slate-200/90 dark:border-white/10 hover:border-emerald-400/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Live Online
            </span>
            <Wifi className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
              {summary.onlineCount}
            </span>
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              {summary.activeSessionsCount} active session{summary.activeSessionsCount === 1 ? '' : 's'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'offline' ? 'all' : 'offline')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'offline'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-500 ring-2 ring-amber-500/20'
              : 'neu-card border-slate-200/90 dark:border-white/10 hover:border-amber-400/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Offline / Inactive
            </span>
            <WifiOff className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
              {summary.offlineCount}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Previously logged in
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'never' ? 'all' : 'never')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'never'
              ? 'bg-slate-100 dark:bg-slate-800/70 border-slate-400 dark:border-slate-500 ring-2 ring-slate-400/20'
              : 'neu-card border-slate-200/90 dark:border-white/10 hover:border-slate-400/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Never Logged In
            </span>
            <UserX className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
              {summary.neverLoggedInCount}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              No login recorded
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'all'
              ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-400 dark:border-cyan-500 ring-2 ring-cyan-500/20'
              : 'neu-card border-slate-200/90 dark:border-white/10 hover:border-cyan-400/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
              Total Monitored
            </span>
            <Users className="w-4 h-4 text-cyan-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
              {summary.totalUsers}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              All portal accounts
            </span>
          </div>
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="neu-card p-3.5 rounded-2xl border border-slate-200/90 dark:border-white/10 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by user name, email, employee code, organization, desk, or device..."
            className="w-full pl-9 pr-3 py-2 text-xs neu-input bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-white/10 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 text-[11px] font-bold">
            {(
              [
                { id: 'all', label: `All (${summary.totalUsers})` },
                { id: 'online', label: `Online (${summary.onlineCount})` },
                { id: 'offline', label: `Offline (${summary.offlineCount})` },
                { id: 'never', label: `Never (${summary.neverLoggedInCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-xs font-bold neu-select bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-white/10 rounded-xl text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            <option value="all">All Roles</option>
            <option value="superadmin">Super Admins</option>
            <option value="admin">Admins</option>
            <option value="manager">Team Managers</option>
            <option value="technician">Technicians</option>
            <option value="inventory_manager">Inventory Managers</option>
            <option value="auditor">Auditors</option>
            <option value="requester">End Users</option>
          </select>

          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 absolute left-2.5 pointer-events-none" />
            <select
              value={loginSort}
              onChange={(e) => setLoginSort(e.target.value as 'default' | 'newest' | 'oldest')}
              aria-label="Sort users by login time"
              title="Sort users by Last Login time"
              className="pl-8 pr-3 py-2 text-xs font-bold neu-select bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-white/10 rounded-xl text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="default">Sort: Online First</option>
              <option value="newest">Login: Newest First</option>
              <option value="oldest">Login: Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* Loading / Empty / Content */}
      {loading && !data ? (
        <div className="neu-card p-12 rounded-2xl border border-slate-200/90 dark:border-white/10 text-center space-y-3">
          <div className="w-8 h-8 rounded-full border-2 border-cyan-500 border-t-transparent animate-spin mx-auto" />
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Loading live user sessions &amp; presence status...
          </div>
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="neu-card p-12 rounded-2xl border border-slate-200/90 dark:border-white/10 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
            No matching users found
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try clearing your search query or switching the status / role filter above.
          </p>
        </div>
      ) : viewMode === 'tiles' ? (
        /* ============================================================= */
        /* TILES VIEW (DEFAULT)                                          */
        /* ============================================================= */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredUsers.map((u) => {
            const isSelf = currentUserId && u.userId === currentUserId;
            const presence = getPresenceDisplay(u, refNowMs);

            return (
              <div
                key={u.userId}
                className={`neu-card rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition-all ${
                  u.isOnline
                    ? 'border-emerald-400/60 dark:border-emerald-500/40 bg-gradient-to-br from-emerald-50/40 via-white to-white dark:from-emerald-950/20 dark:via-slate-900 dark:to-slate-900 shadow-sm'
                    : 'border-slate-200/90 dark:border-white/10'
                }`}
              >
                {/* Top Identity Row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      {u.avatar ? (
                        <img
                          src={u.avatar}
                          alt={u.name}
                          className="w-11 h-11 rounded-2xl object-cover border border-slate-200 dark:border-white/15"
                        />
                      ) : (
                        <div
                          className={`w-11 h-11 rounded-2xl flex items-center justify-center font-extrabold text-sm border ${
                            u.isOnline
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700/60'
                              : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {getInitials(u.name)}
                        </div>
                      )}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 ${
                          presence.statusKey === 'online'
                            ? 'bg-emerald-500'
                            : presence.statusKey === 'offline'
                            ? 'bg-amber-400'
                            : 'bg-slate-400'
                        }`}
                        title={presence.statusLabel}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {u.name}
                        </h3>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 text-[9px] font-extrabold uppercase rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {u.email}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-md border ${ROLE_BADGE_STYLES[u.role]}`}
                        >
                          {ROLE_LABELS[u.role] || u.role}
                        </span>
                        {u.employeeCode && (
                          <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                            #{u.employeeCode}
                          </span>
                        )}
                        {u.accountStatus === 'suspended' && (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Suspended
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Presence Status Pill */}
                  <div className="shrink-0">
                    {presence.statusKey === 'online' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Online
                      </span>
                    ) : presence.statusKey === 'offline' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60">
                        Offline
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-300 dark:border-slate-700">
                        Inactive
                      </span>
                    )}
                  </div>
                </div>

                {/* Context Metadata */}
                <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-600 dark:text-slate-400">
                  {u.organizationName && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[160px]" title={u.organizationName}>
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{u.organizationName}</span>
                    </span>
                  )}
                  {u.assignedDeskNo && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[150px]" title={u.assignedDeskNo}>
                      <MapPin className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span className="truncate font-medium">{u.assignedDeskNo}</span>
                    </span>
                  )}
                  {u.isOnline && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <Monitor className="w-3.5 h-3.5 shrink-0" />
                      <span>{presence.deviceDisplay}</span>
                    </span>
                  )}
                </div>

                {/* Last Login & Offline Since Grid */}
                <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-slate-200/80 dark:border-white/10">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-white/5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-cyan-500" />
                      Last Login
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 mt-1">
                      {presence.lastLoginPrimary}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {presence.lastLoginSecondary}
                    </div>
                  </div>

                  <div
                    className={`p-2.5 rounded-xl border ${
                      u.isOnline
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50'
                        : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200/70 dark:border-white/5'
                    }`}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      {u.isOnline ? (
                        <>
                          <Wifi className="w-3 h-3 text-emerald-500" />
                          Live Status
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3 h-3 text-amber-500" />
                          Offline Since
                        </>
                      )}
                    </div>
                    <div
                      className={`text-xs font-bold mt-1 ${
                        presence.statusKey === 'online'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : presence.statusKey === 'offline'
                          ? 'text-amber-800 dark:text-amber-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {presence.offlinePrimary}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {presence.offlineSecondary}
                    </div>
                  </div>
                </div>

                {/* Force Logout Action (for other online users) */}
                {u.isOnline && !isSelf && (
                  <div className="flex items-center justify-end pt-1">
                    {confirmLogoutUserId === u.userId ? (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">End session?</span>
                        <button
                          type="button"
                          disabled={forcingUserId === u.userId}
                          onClick={() => handleForceLogout(u)}
                          className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-50"
                        >
                          {forcingUserId === u.userId ? 'Ending...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLogoutUserId(null)}
                          className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmLogoutUserId(u.userId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-300 dark:hover:border-rose-800/50 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3 h-3" />
                        <span>End Session</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* ============================================================= */
        /* LIST VIEW (CLEAN, PROPORTIONED, IDENTICAL LIVE DATA)          */
        /* ============================================================= */
        <div className="neu-card rounded-2xl border border-slate-200/90 dark:border-white/10 overflow-hidden">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-white/10 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-3.5 w-[108px]">Status</th>
                  <th className="py-3 px-3.5 min-w-[210px]">User</th>
                  <th className="py-3 px-3.5 min-w-[155px]">Role &amp; Organization</th>
                  <th className="py-3 px-3.5 min-w-[155px]">Last Login</th>
                  <th className="py-3 px-3.5 min-w-[175px]">Offline Since</th>
                  <th className="py-3 px-3.5 min-w-[130px]">Device / Session</th>
                  <th className="py-3 px-3.5 text-right w-[125px]">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                {filteredUsers.map((u) => {
                  const isSelf = currentUserId && u.userId === currentUserId;
                  const presence = getPresenceDisplay(u, refNowMs);

                  return (
                    <tr
                      key={u.userId}
                      className={`transition-colors align-middle ${
                        u.isOnline
                          ? 'bg-emerald-50/35 dark:bg-emerald-950/15 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/25'
                          : 'hover:bg-slate-50 dark:hover:bg-white/5'
                      }`}
                    >
                      {/* Status */}
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        {presence.statusKey === 'online' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Online
                          </span>
                        ) : presence.statusKey === 'offline' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            Offline
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-300 dark:border-slate-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Inactive
                          </span>
                        )}
                      </td>

                      {/* User Identity */}
                      <td className="py-3 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="relative shrink-0">
                            {u.avatar ? (
                              <img
                                src={u.avatar}
                                alt={u.name}
                                className="w-8 h-8 rounded-xl object-cover border border-slate-200 dark:border-white/15"
                              />
                            ) : (
                              <div
                                className={`w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-[11px] border ${
                                  u.isOnline
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700/60'
                                    : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {getInitials(u.name)}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                              <span className="truncate max-w-[160px]">{u.name}</span>
                              {isSelf && (
                                <span className="px-1.5 py-0.5 text-[9px] font-extrabold uppercase rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                                  You
                                </span>
                              )}
                              {u.employeeCode && (
                                <span className="text-[10px] font-mono text-slate-400">#{u.employeeCode}</span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Role & Organization */}
                      <td className="py-3 px-3.5">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`w-fit px-2 py-0.5 text-[10px] font-bold rounded-md border ${ROLE_BADGE_STYLES[u.role]}`}
                          >
                            {ROLE_LABELS[u.role] || u.role}
                          </span>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[180px]" title={u.organizationName}>
                            {u.organizationName || 'Unspecified'}
                            {u.assignedDeskNo ? ` · ${u.assignedDeskNo}` : ''}
                          </div>
                        </div>
                      </td>

                      {/* Last Login */}
                      <td className="py-3 px-3.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {presence.lastLoginPrimary}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {presence.lastLoginSecondary}
                        </div>
                      </td>

                      {/* Offline Since */}
                      <td className="py-3 px-3.5">
                        <div
                          className={`font-bold ${
                            presence.statusKey === 'online'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : presence.statusKey === 'offline'
                              ? 'text-amber-800 dark:text-amber-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {presence.offlinePrimary}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {presence.offlineSecondary}
                        </div>
                      </td>

                      {/* Device / Session */}
                      <td className="py-3 px-3.5">
                        {u.isOnline ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                              <Monitor className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              <span className="truncate max-w-[130px]">{presence.deviceDisplay}</span>
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {u.activeSessionCount} active {u.activeSessionCount === 1 ? 'session' : 'sessions'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px]">—</span>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        {u.isOnline && !isSelf ? (
                          confirmLogoutUserId === u.userId ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={forcingUserId === u.userId}
                                onClick={() => handleForceLogout(u)}
                                className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {forcingUserId === u.userId ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmLogoutUserId(null)}
                                className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmLogoutUserId(u.userId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>End Session</span>
                            </button>
                          )
                        ) : (
                          <span className="text-[10px] text-slate-400 font-mono">
                            {isSelf ? 'Current Session' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Footer Sync Info */}
      {data?.serverTime && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1 flex-wrap gap-2">
          <div className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-cyan-500" />
            <span>
              Users with activity within the last {Math.round((data.onlineThresholdSeconds || 300) / 60)} minutes are marked Online.
            </span>
          </div>
          <span className="font-mono">
            Last synced: {formatDateTime(data.serverTime)}
          </span>
        </div>
      )}
    </div>
  );
};
