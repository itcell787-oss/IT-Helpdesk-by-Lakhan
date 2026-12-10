import React, { useState, useEffect, useCallback } from 'react';
import {
  Play,
  Square,
  Coffee,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Flame,
  Timer,
  X,
  CheckSquare,
  Ban,
  ClipboardList,
  RotateCcw,
} from 'lucide-react';
import { User, TechnicianAttendanceSession, TechnicianAssignedTask } from '../types';
import { api } from '../services/api';

export function formatHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatHM(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${safe}s`;
}

export const MAX_OVERTIME_HOURS_PER_DAY = 6;
export const MAX_OVERTIME_SECONDS_PER_DAY = MAX_OVERTIME_HOURS_PER_DAY * 3600;

export const DEFAULT_ATTENDANCE_ROLES = ['superadmin', 'admin', 'technician'] as const;

export function isUserAttendanceEligible(
  user?: Pick<User, 'role' | 'attendanceEnabled'> | null
): boolean {
  if (!user || user.role === 'requester') return false;
  if (user.attendanceEnabled === true) return true;
  if (user.attendanceEnabled === false) return false;
  return (DEFAULT_ATTENDANCE_ROLES as readonly string[]).includes(user.role);
}

export interface LiveAttendanceState {
  isEligible: boolean;
  loading: boolean;
  actionLoading: boolean;
  currentStatus: 'working' | 'on_break' | 'stopped' | 'not_started';
  activeSession: TechnicianAttendanceSession | null;
  todaySessions: TechnicianAttendanceSession[];
  assignedWorkHoursPerDay: number;
  assignedShiftLabel?: string;
  maxOvertimeHoursPerDay: number;
  liveWorkSeconds: number;
  liveBreakSeconds: number;
  liveOvertimeSeconds: number;
  isOvertime: boolean;
  overtimeCapReached: boolean;
  needsFirstLoginStart: boolean;
  pendingRegularizations: TechnicianAttendanceSession[];
  needsRegularization: boolean;
  regularizationModalOpen: boolean;
  openRegularizationModal: () => void;
  closeRegularizationModal: () => void;
  assignedTasks: TechnicianAssignedTask[];
  error: string | null;
  refresh: () => Promise<void>;
  startTimer: (notes?: string) => Promise<void>;
  stopTimer: (notes?: string) => Promise<void>;
  startBreak: (reason?: string) => Promise<void>;
  stopBreak: () => Promise<void>;
  submitRegularization: (sessionId: string, actualStopTime: string, reason: string) => Promise<boolean>;
  toggleAssignedTaskComplete: (task: TechnicianAssignedTask) => Promise<void>;
  cancelAssignedTask: (taskId: string, cancelReason: string) => Promise<void>;
}

function toLocalDateTimeInputValue(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function computeLiveFromSessions(
  activeSession: TechnicianAttendanceSession | null,
  todaySessions: TechnicianAttendanceSession[],
  assignedHours: number,
  nowMs: number
) {
  const calcSession = (s: TechnicianAttendanceSession) => {
    const startMs = new Date(s.startTime).getTime();
    if (isNaN(startMs)) {
      return { work: s.totalWorkSeconds || 0, brk: s.totalBreakSeconds || 0 };
    }
    let closedBreak = 0;
    let openBreakStartMs: number | null = null;
    let activeBreak = 0;

    for (const b of s.breaks || []) {
      if (b.endTime) {
        const bs = new Date(b.startTime).getTime();
        const be = new Date(b.endTime).getTime();
        closedBreak += !isNaN(bs) && !isNaN(be) ? Math.max(0, Math.floor((be - bs) / 1000)) : (b.durationSeconds || 0);
      } else if (b.startTime) {
        const bs = new Date(b.startTime).getTime();
        if (!isNaN(bs)) {
          openBreakStartMs = bs;
          const endRef = s.status === 'stopped' && s.stopTime ? new Date(s.stopTime).getTime() : nowMs;
          activeBreak += Math.max(0, Math.floor((endRef - bs) / 1000));
        }
      }
    }

    let endMs = nowMs;
    if (s.status === 'stopped' && s.stopTime) {
      const ps = new Date(s.stopTime).getTime();
      if (!isNaN(ps)) endMs = ps;
    } else if (s.status === 'on_break' && openBreakStartMs !== null) {
      endMs = openBreakStartMs;
    }

    const gross = Math.max(0, Math.floor((endMs - startMs) / 1000));
    const work = Math.max(0, gross - closedBreak);
    return { work, brk: closedBreak + activeBreak };
  };

  const merged = new Map<string, TechnicianAttendanceSession>();
  for (const s of todaySessions) merged.set(s.id, s);
  if (activeSession) merged.set(activeSession.id, activeSession);

  let totalWork = 0;
  let totalBreak = 0;
  for (const s of merged.values()) {
    const res = calcSession(s);
    totalWork += res.work;
    totalBreak += res.brk;
  }

  const targetSec = Math.round((assignedHours || 8) * 3600);
  const uncappedOvertime = Math.max(0, totalWork - targetSec);
  const overtime = Math.min(MAX_OVERTIME_SECONDS_PER_DAY, uncappedOvertime);
  const overtimeCapReached = uncappedOvertime >= MAX_OVERTIME_SECONDS_PER_DAY;
  return { totalWork, totalBreak, overtime, uncappedOvertime, overtimeCapReached };
}

export function useTechnicianAttendance(
  currentUser: User | null,
  onToast?: (msg: string) => void
): LiveAttendanceState {
  const isEligible = isUserAttendanceEligible(currentUser);

  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [currentStatus, setCurrentStatus] = useState<'working' | 'on_break' | 'stopped' | 'not_started'>('not_started');
  const [activeSession, setActiveSession] = useState<TechnicianAttendanceSession | null>(null);
  const [todaySessions, setTodaySessions] = useState<TechnicianAttendanceSession[]>([]);
  const [assignedWorkHoursPerDay, setAssignedWorkHoursPerDay] = useState<number>(8);
  const [assignedShiftLabel, setAssignedShiftLabel] = useState<string | undefined>(undefined);
  const [maxOvertimeHoursPerDay, setMaxOvertimeHoursPerDay] = useState<number>(MAX_OVERTIME_HOURS_PER_DAY);
  const [pendingRegularizations, setPendingRegularizations] = useState<TechnicianAttendanceSession[]>([]);
  const [needsRegularization, setNeedsRegularization] = useState<boolean>(false);
  const [regularizationDismissed, setRegularizationDismissed] = useState<boolean>(false);
  const [assignedTasks, setAssignedTasks] = useState<TechnicianAssignedTask[]>([]);
  const [needsFirstLoginStart, setNeedsFirstLoginStart] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const capAutoRefreshSentRef = React.useRef<string | null>(null);
  const prevPendingIdsRef = React.useRef<string>('');

  const applyServerStatus = useCallback((res: any) => {
    if (!res) return;
    setCurrentStatus(res.currentStatus || 'not_started');
    setActiveSession(res.activeSession || null);
    setTodaySessions(Array.isArray(res.todaySessions) ? res.todaySessions : []);
    setAssignedWorkHoursPerDay(res.assignedWorkHoursPerDay || 8);
    setAssignedShiftLabel(res.assignedShiftLabel);
    setMaxOvertimeHoursPerDay(res.maxOvertimeHoursPerDay || MAX_OVERTIME_HOURS_PER_DAY);
    const pending: TechnicianAttendanceSession[] = Array.isArray(res.pendingRegularizations)
      ? res.pendingRegularizations
      : [];
    setPendingRegularizations(pending);
    const hasPending = Boolean(res.needsRegularization || pending.length > 0);
    setNeedsRegularization(hasPending);
    const pendingSignature = pending.map((p) => p.id).join(',');
    if (hasPending && pendingSignature !== prevPendingIdsRef.current) {
      setRegularizationDismissed(false);
    }
    prevPendingIdsRef.current = pendingSignature;
    setNeedsFirstLoginStart(Boolean(res.needsFirstLoginStart) && !hasPending);
    setNowMs(Date.now());
  }, []);

  const refresh = useCallback(async () => {
    if (!isEligible) return;
    try {
      const [res, tasks] = await Promise.all([
        api.getMyAttendanceStatus(),
        api.getTechnicianTasks().catch(() => [] as TechnicianAssignedTask[]),
      ]);
      applyServerStatus(res);
      if (Array.isArray(tasks)) setAssignedTasks(tasks);
    } catch {
      // Silent poll error
    }
  }, [isEligible, applyServerStatus]);

  useEffect(() => {
    setRegularizationDismissed(false);
    prevPendingIdsRef.current = '';
    capAutoRefreshSentRef.current = null;
  }, [currentUser?.id]);

  useEffect(() => {
    if (!isEligible) {
      setCurrentStatus('not_started');
      setActiveSession(null);
      setTodaySessions([]);
      setPendingRegularizations([]);
      setNeedsRegularization(false);
      setAssignedTasks([]);
      setNeedsFirstLoginStart(false);
      return;
    }
    setLoading(true);
    refresh().finally(() => setLoading(false));

    const poll = setInterval(refresh, 15000);
    return () => clearInterval(poll);
  }, [isEligible, refresh]);

  // 1-second local ticker whenever working or on break
  useEffect(() => {
    if (!isEligible) return;
    if (currentStatus !== 'working' && currentStatus !== 'on_break') return;
    const ticker = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(ticker);
  }, [isEligible, currentStatus]);

  const computed = computeLiveFromSessions(activeSession, todaySessions, assignedWorkHoursPerDay, nowMs);

  // Immediately sync with backend if live working timer crosses the 6-hour overtime cap
  useEffect(() => {
    if (
      isEligible &&
      activeSession &&
      (currentStatus === 'working' || currentStatus === 'on_break') &&
      computed.uncappedOvertime > MAX_OVERTIME_SECONDS_PER_DAY &&
      capAutoRefreshSentRef.current !== activeSession.id
    ) {
      capAutoRefreshSentRef.current = activeSession.id;
      refresh();
    }
  }, [isEligible, activeSession, currentStatus, computed.uncappedOvertime, refresh]);

  const startTimer = async (notes?: string) => {
    if (needsRegularization) {
      setRegularizationDismissed(false);
      setError('Please submit regularization for your auto-stopped shift before starting a new timer.');
      return;
    }
    setActionLoading(true);
    setError(null);
    try {
      const res = await api.startShiftTimer(notes);
      applyServerStatus(res.status);
      onToast?.('Shift working timer started!');
    } catch (err: any) {
      const msg = err.message || 'Failed to start timer';
      setError(msg);
      if (msg.toLowerCase().includes('regulariz')) {
        setRegularizationDismissed(false);
        await refresh();
      }
    } finally {
      setActionLoading(false);
    }
  };

  const stopTimer = async (notes?: string) => {
    setActionLoading(true);
    setError(null);
    try {
      const res = await api.stopShiftTimer(notes);
      applyServerStatus(res.status);
      onToast?.('Shift timer stopped and attendance recorded.');
    } catch (err: any) {
      setError(err.message || 'Failed to stop timer');
    } finally {
      setActionLoading(false);
    }
  };

  const startBreak = async (reason?: string) => {
    setActionLoading(true);
    setError(null);
    try {
      const res = await api.startBreakTimer(reason);
      applyServerStatus(res.status);
      onToast?.('Break timer started. Work clock paused.');
    } catch (err: any) {
      setError(err.message || 'Failed to start break timer');
    } finally {
      setActionLoading(false);
    }
  };

  const stopBreak = async () => {
    setActionLoading(true);
    setError(null);
    try {
      const res = await api.stopBreakTimer();
      applyServerStatus(res.status);
      onToast?.('Break ended. Work timer resumed!');
    } catch (err: any) {
      setError(err.message || 'Failed to stop break timer');
    } finally {
      setActionLoading(false);
    }
  };

  const submitRegularization = async (
    sessionId: string,
    actualStopTime: string,
    reason: string
  ): Promise<boolean> => {
    setActionLoading(true);
    setError(null);
    try {
      const res = await api.submitAttendanceRegularization({
        sessionId,
        actualStopTime,
        reason,
      });
      applyServerStatus(res.status);
      onToast?.(res.message || 'Shift regularization submitted successfully.');
      return true;
    } catch (err: any) {
      setError(err.message || 'Failed to submit shift regularization');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const toggleAssignedTaskComplete = async (task: TechnicianAssignedTask) => {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    setActionLoading(true);
    setError(null);
    try {
      const updated = await api.updateTechnicianTask(task.id, { status: nextStatus });
      setAssignedTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      onToast?.(
        nextStatus === 'completed'
          ? `Task "${task.subject}" marked COMPLETED!`
          : `Task "${task.subject}" marked PENDING.`
      );
    } catch (err: any) {
      setError(err.message || 'Failed to update task status');
    } finally {
      setActionLoading(false);
    }
  };

  const cancelAssignedTask = async (taskId: string, cancelReason: string) => {
    if (!cancelReason.trim()) {
      setError('Please provide a reason before cancelling a task.');
      return;
    }
    setActionLoading(true);
    setError(null);
    try {
      const updated = await api.updateTechnicianTask(taskId, {
        status: 'cancelled',
        cancelReason: cancelReason.trim(),
      });
      setAssignedTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      onToast?.(`Task "${updated.subject}" cancelled with reason logged.`);
    } catch (err: any) {
      setError(err.message || 'Failed to cancel task');
    } finally {
      setActionLoading(false);
    }
  };

  return {
    isEligible,
    loading,
    actionLoading,
    currentStatus,
    activeSession,
    todaySessions,
    assignedWorkHoursPerDay,
    assignedShiftLabel,
    maxOvertimeHoursPerDay,
    liveWorkSeconds: computed.totalWork,
    liveBreakSeconds: computed.totalBreak,
    liveOvertimeSeconds: computed.overtime,
    isOvertime: computed.overtime > 0,
    overtimeCapReached: computed.overtimeCapReached,
    needsFirstLoginStart,
    pendingRegularizations,
    needsRegularization,
    regularizationModalOpen: needsRegularization && !regularizationDismissed,
    openRegularizationModal: () => setRegularizationDismissed(false),
    closeRegularizationModal: () => setRegularizationDismissed(true),
    assignedTasks,
    error,
    refresh,
    startTimer,
    stopTimer,
    startBreak,
    stopBreak,
    submitRegularization,
    toggleAssignedTaskComplete,
    cancelAssignedTask,
  };
}

/* ========================================================================= */
/* 1. Compact Navbar Live Timer Widget (Always visible for Technicians)       */
/* ========================================================================= */
export const TechnicianNavbarTimerWidget: React.FC<{
  attendance: LiveAttendanceState;
}> = ({ attendance }) => {
  const {
    currentStatus,
    liveWorkSeconds,
    liveBreakSeconds,
    liveOvertimeSeconds,
    isOvertime,
    assignedWorkHoursPerDay,
    needsRegularization,
    pendingRegularizations,
    openRegularizationModal,
    actionLoading,
    startTimer,
    stopTimer,
    startBreak,
    stopBreak,
  } = attendance;

  return (
    <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-slate-100/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-2xs shrink-0 whitespace-nowrap">
      {/* Live Status Indicator */}
      <div className="flex items-center gap-1.5 pr-1.5 border-r border-slate-200 dark:border-slate-800">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            needsRegularization
              ? 'bg-amber-500 animate-pulse'
              : currentStatus === 'working'
                ? 'bg-emerald-500 animate-pulse'
                : currentStatus === 'on_break'
                  ? 'bg-amber-500 animate-pulse'
                  : currentStatus === 'stopped'
                    ? 'bg-slate-400'
                    : 'bg-rose-500'
          }`}
        />
        <div className="flex flex-col leading-none">
          <span className="font-mono text-[11px] font-extrabold tabular-nums text-slate-900 dark:text-white">
            {currentStatus === 'on_break' ? formatHMS(liveBreakSeconds) : formatHMS(liveWorkSeconds)}
          </span>
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {needsRegularization
              ? `Reg. Req (${pendingRegularizations.length})`
              : currentStatus === 'working'
                ? isOvertime
                  ? `OT +${formatHM(liveOvertimeSeconds)}`
                  : `Work / ${assignedWorkHoursPerDay}h`
                : currentStatus === 'on_break'
                  ? 'On Break'
                  : currentStatus === 'stopped'
                    ? 'Shift Done'
                    : 'Shift'}
          </span>
        </div>
      </div>

      {/* Timer Action Controls */}
      {needsRegularization ? (
        <button
          type="button"
          onClick={openRegularizationModal}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
          title="Overtime exceeded 6h cap — click to regularize your forgotten shift clock-out with reason"
        >
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>Regularize</span>
        </button>
      ) : currentStatus === 'not_started' || currentStatus === 'stopped' ? (
        <button
          type="button"
          disabled={actionLoading}
          onClick={() => startTimer()}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all cursor-pointer disabled:opacity-50 shadow-2xs whitespace-nowrap shrink-0"
          title={currentStatus === 'stopped' ? 'Resume Working Shift Timer' : 'Start Working Shift Timer'}
        >
          <Play className="w-3 h-3 fill-current shrink-0" />
          <span className="hidden 2xl:inline">{currentStatus === 'stopped' ? 'Resume' : 'Start'}</span>
        </button>
      ) : currentStatus === 'working' ? (
        <>
          <button
            type="button"
            disabled={actionLoading}
            onClick={() => startBreak('Break')}
            className="flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Start Break Timer (Pauses work clock)"
          >
            <Coffee className="w-3 h-3 shrink-0" />
            <span className="hidden 2xl:inline">Break</span>
          </button>
          <button
            type="button"
            disabled={actionLoading}
            onClick={() => stopTimer()}
            className="flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Stop Shift Timer & Clock Out"
          >
            <Square className="w-3 h-3 fill-current shrink-0" />
            <span className="hidden 2xl:inline">Stop</span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={actionLoading}
            onClick={() => stopBreak()}
            className="flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Stop Break Timer & Resume Work"
          >
            <Play className="w-3 h-3 fill-current shrink-0" />
            <span className="hidden 2xl:inline">Resume</span>
          </button>
          <button
            type="button"
            disabled={actionLoading}
            onClick={() => stopTimer()}
            className="flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Stop Shift Timer & Clock Out"
          >
            <Square className="w-3 h-3 fill-current shrink-0" />
            <span className="hidden 2xl:inline">Stop</span>
          </button>
        </>
      )}
    </div>
  );
};

/* ========================================================================= */
/* 1B. Next-Login Overtime Cap (>6h) Shift Regularization Modal              */
/* ========================================================================= */
const REGULARIZATION_QUICK_REASONS = [
  'Forgot to stop shift timer at end of shift',
  'Closed browser / shut down workstation before clocking out',
  'Network / VPN disconnection prevented stopping the timer',
  'Left for field / on-site support and missed stopping the timer',
];

export const TechnicianRegularizationModal: React.FC<{
  isOpen: boolean;
  user: User;
  attendance: LiveAttendanceState;
}> = ({ isOpen, user, attendance }) => {
  const session = attendance.pendingRegularizations[0] || null;
  const [actualStopTime, setActualStopTime] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    const startMs = new Date(session.startTime).getTime();
    const breakSec = session.totalBreakSeconds || 0;
    const targetSec = Math.round((session.assignedWorkHours || attendance.assignedWorkHoursPerDay || 8) * 3600);
    const defaultStopMs = !isNaN(startMs)
      ? Math.min(Date.now(), startMs + (targetSec + breakSec) * 1000)
      : Date.now();
    const prefillIso = session.regularizedStopTime || new Date(defaultStopMs).toISOString();
    setActualStopTime(toLocalDateTimeInputValue(prefillIso));
    setReason(session.regularizationReason || '');
    setLocalError(null);
  }, [session?.id, session?.startTime, session?.assignedWorkHours, session?.totalBreakSeconds, session?.regularizedStopTime, session?.regularizationReason, attendance.assignedWorkHoursPerDay]);

  if (!isOpen || !attendance.needsRegularization || !session) return null;

  const startMs = new Date(session.startTime).getTime();
  const parsedStopMs = actualStopTime ? new Date(actualStopTime).getTime() : NaN;
  const breakSec = session.totalBreakSeconds || 0;
  const targetHours = session.assignedWorkHours || attendance.assignedWorkHoursPerDay || 8;
  const targetSec = Math.round(targetHours * 3600);
  const maxWorkSec = targetSec + MAX_OVERTIME_SECONDS_PER_DAY;

  const previewWorkSec =
    !isNaN(startMs) && !isNaN(parsedStopMs) && parsedStopMs > startMs
      ? Math.max(0, Math.floor((parsedStopMs - startMs) / 1000) - breakSec)
      : 0;
  const previewOtSec = Math.max(0, previewWorkSec - targetSec);
  const exceedsCap = previewWorkSec > maxWorkSec;
  const isInFuture = !isNaN(parsedStopMs) && parsedStopMs > Date.now() + 60_000;
  const isBeforeStart = !isNaN(startMs) && !isNaN(parsedStopMs) && parsedStopMs <= startMs;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!actualStopTime || isNaN(parsedStopMs)) {
      setLocalError('Please enter your actual clock-out date and time.');
      return;
    }
    if (isBeforeStart) {
      setLocalError('Actual clock-out time must be after your clock-in time.');
      return;
    }
    if (isInFuture) {
      setLocalError('Actual clock-out time cannot be in the future.');
      return;
    }
    if (exceedsCap) {
      setLocalError(
        `Overtime cannot exceed ${MAX_OVERTIME_HOURS_PER_DAY} hours/day (max ${targetHours + MAX_OVERTIME_HOURS_PER_DAY}h total work). Please enter your actual shift end time.`
      );
      return;
    }
    if (reason.trim().length < 5) {
      setLocalError('Please provide a clear regularization reason (at least 5 characters).');
      return;
    }

    const ok = await attendance.submitRegularization(
      session.id,
      new Date(parsedStopMs).toISOString(),
      reason.trim()
    );
    if (ok) {
      setReason('');
      setLocalError(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg max-h-[90vh] flex flex-col neu-modal rounded-2xl border border-amber-500/40 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-amber-500/20 bg-amber-500/10 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 to-rose-600 flex items-center justify-center text-white shadow-lg shadow-amber-500/25 shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Shift Attendance Regularization Required
                </h2>
                {attendance.pendingRegularizations.length > 1 && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/40">
                    1 of {attendance.pendingRegularizations.length}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {user.name} · Overtime exceeded the {attendance.maxOvertimeHoursPerDay}-hour daily cap
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={attendance.closeRegularizationModal}
            className="p-1.5 rounded-xl neu-btn text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
            title="Minimize for now (shift start remains paused until regularized)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <strong>Timer Auto-Stopped ({attendance.maxOvertimeHoursPerDay}h OT Cap):</strong>{' '}
            Your shift timer ran beyond the maximum {attendance.maxOvertimeHoursPerDay}-hour daily overtime limit, which indicates you forgot to stop your timer. Please confirm your <strong>actual clock-out time</strong> and provide a <strong>reason</strong> before starting a new shift.
          </div>

          {session.regularizationStatus === 'rejected' && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 space-y-1">
              <div className="font-bold">Re-submission Requested by Admin</div>
              <div>{session.regularizationReviewNote || 'Please update your actual clock-out time and reason and submit again.'}</div>
            </div>
          )}

          {/* Flagged Session Details */}
          <div className="p-4 rounded-xl neu-pressed grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                Shift Date
              </div>
              <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                {session.date}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                Assigned Target / OT Cap
              </div>
              <div className="font-mono font-bold text-cyan-700 dark:text-cyan-400 mt-0.5">
                {targetHours}h shift · max +{attendance.maxOvertimeHoursPerDay}h OT
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                Clock-In Time
              </div>
              <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                {new Date(session.startTime).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-rose-500">
                Auto-Stopped At (6h Cap)
              </div>
              <div className="font-mono font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
                {session.stopTime
                  ? new Date(session.stopTime).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Capped'}
              </div>
            </div>
          </div>

          {/* Actual Clock-Out Time Picker */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Actual Shift Clock-Out Date &amp; Time <span className="text-rose-500">*</span>
            </label>
            <input
              type="datetime-local"
              required
              value={actualStopTime}
              onChange={(e) => {
                setActualStopTime(e.target.value);
                setLocalError(null);
              }}
              className="w-full px-3 py-2 text-xs font-mono neu-input rounded-xl focus:outline-none"
            />
            {!isNaN(parsedStopMs) && !isBeforeStart && !isInFuture && (
              <div className="flex items-center justify-between text-[11px] px-1 pt-0.5">
                <span className="text-slate-500 dark:text-slate-400">
                  Recalculated Work:{' '}
                  <strong className="font-mono text-cyan-700 dark:text-cyan-400">
                    {formatHM(previewWorkSec)}
                  </strong>
                  {breakSec > 0 && ` (excl. ${formatHM(breakSec)} break)`}
                </span>
                <span
                  className={`font-mono font-bold ${
                    exceedsCap
                      ? 'text-rose-600 dark:text-rose-400'
                      : previewOtSec > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {exceedsCap
                    ? `Exceeds ${MAX_OVERTIME_HOURS_PER_DAY}h OT Cap!`
                    : previewOtSec > 0
                      ? `OT: +${formatHM(previewOtSec)}`
                      : 'No Overtime'}
                </span>
              </div>
            )}
          </div>

          {/* Quick-Pick Reasons + Mandatory Textarea */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Regularization Reason <span className="text-rose-500">*</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {REGULARIZATION_QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReason(preset);
                    setLocalError(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
                    reason === preset
                      ? 'bg-amber-500/20 border-amber-500 text-amber-800 dark:text-amber-200'
                      : 'neu-btn border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setLocalError(null);
              }}
              placeholder="Explain why the timer was not stopped on time (e.g., Forgot to stop timer when leaving office at 6:30 PM)..."
              className="w-full px-3 py-2 text-xs neu-input rounded-xl focus:outline-none resize-none"
            />
          </div>

          {(localError || attendance.error) && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{localError || attendance.error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={attendance.closeRegularizationModal}
              className="px-4 py-2 text-xs font-semibold neu-btn rounded-xl text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Later
            </button>
            <button
              type="submit"
              disabled={attendance.actionLoading || exceedsCap || isBeforeStart || isInFuture || reason.trim().length < 5}
              className="flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl text-slate-950 bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 shadow-lg shadow-amber-500/20 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{attendance.actionLoading ? 'Submitting...' : 'Submit Regularization'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 2. First-Login Shift Prompt Modal (Shown on Technician's First Login)     */
/* ========================================================================= */
export const TechnicianFirstLoginTimerModal: React.FC<{
  isOpen: boolean;
  user: User;
  attendance: LiveAttendanceState;
  onDismiss: () => void;
}> = ({ isOpen, user, attendance, onDismiss }) => {
  const [notes, setNotes] = useState('');

  if (!isOpen || !attendance.needsFirstLoginStart || attendance.needsRegularization) return null;

  const handleStart = async () => {
    await attendance.startTimer(notes);
    onDismiss();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-md neu-modal rounded-2xl border border-cyan-500/30 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 p-6 space-y-5">
        <button
          type="button"
          onClick={onDismiss}
          className="absolute right-4 top-4 p-1.5 rounded-xl neu-btn text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          title="Remind me later"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-600 flex items-center justify-center text-white shadow-lg shadow-emerald-500/25 shrink-0">
            <Timer className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Start Your Shift Working Timer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Welcome back, <strong className="text-slate-800 dark:text-slate-200">{user.name}</strong> ({user.employeeCode || user.role.replace('_', ' ')})
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl neu-pressed space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Attendance Date</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white">
              {new Date().toLocaleDateString([], { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Assigned Work Hours</span>
            <span className="font-mono font-bold text-cyan-700 dark:text-cyan-400">
              {attendance.assignedWorkHoursPerDay} hrs / day
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Max Overtime Cap</span>
            <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
              {attendance.maxOvertimeHoursPerDay} hrs / day (auto-stop)
            </span>
          </div>
          {attendance.assignedShiftLabel && (
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Shift Schedule</span>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                {attendance.assignedShiftLabel}
              </span>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            Shift Handover / Check-in Note (Optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Morning L1/L2 queue shift started"
            className="w-full px-3 py-2 text-xs neu-input rounded-xl focus:outline-none"
          />
        </div>

        {attendance.error && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-medium">
            {attendance.error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-2 text-xs font-semibold neu-btn rounded-xl text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            Later
          </button>
          <button
            type="button"
            disabled={attendance.actionLoading}
            onClick={handleStart}
            className="flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl text-white bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 shadow-lg shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{attendance.actionLoading ? 'Starting...' : 'Start Shift Timer'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ========================================================================= */
/* 3. Dashboard Shift Attendance & Break Control Panel (For Technicians)      */
/* ========================================================================= */
export const TechnicianShiftCard: React.FC<{
  attendance: LiveAttendanceState;
  user: User;
}> = ({ attendance, user }) => {
  const [breakReason, setBreakReason] = useState('Lunch / Tea Break');
  const [showBreakInput, setShowBreakInput] = useState(false);
  const [cancellingTaskId, setCancellingTaskId] = useState<string | null>(null);
  const [cancelReasonText, setCancelReasonText] = useState('');
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'completed' | 'cancelled'>('all');

  const {
    currentStatus,
    activeSession,
    todaySessions,
    assignedWorkHoursPerDay,
    maxOvertimeHoursPerDay,
    liveWorkSeconds,
    liveBreakSeconds,
    liveOvertimeSeconds,
    isOvertime,
    needsRegularization,
    pendingRegularizations,
    openRegularizationModal,
    actionLoading,
    startTimer,
    stopTimer,
    startBreak,
    stopBreak,
  } = attendance;

  const targetSeconds = Math.max(1, Math.round(assignedWorkHoursPerDay * 3600));
  const progressPercent = Math.min(100, Math.round((liveWorkSeconds / targetSeconds) * 100));

  const allBreaksToday = todaySessions.flatMap((s) => s.breaks || []);

  return (
    <div className="neu-flat rounded-2xl border border-slate-200 dark:border-white/10 p-5 space-y-4">
      {needsRegularization && (
        <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold">
                Shift Regularization Pending ({pendingRegularizations.length})
              </div>
              <div className="text-[11px] opacity-90 mt-0.5">
                A previous shift exceeded the {maxOvertimeHoursPerDay}-hour overtime cap and was auto-stopped. Submit your actual clock-out time &amp; reason to unlock starting a new shift.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={openRegularizationModal}
            className="px-4 py-2 rounded-xl text-xs font-extrabold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
          >
            Regularize Now
          </button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
              currentStatus === 'working'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                : currentStatus === 'on_break'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                  : 'bg-slate-200/70 dark:bg-slate-800 border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Clock className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Staff &amp; Technician Shift Attendance &amp; Break Tracker
              </h2>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase font-mono border ${
                  currentStatus === 'working'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/50'
                    : currentStatus === 'on_break'
                      ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700/50'
                      : currentStatus === 'stopped'
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10'
                        : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700/50'
                }`}
              >
                {currentStatus === 'working'
                  ? '● Working'
                  : currentStatus === 'on_break'
                    ? '☕ On Break'
                    : currentStatus === 'stopped'
                      ? '✓ Shift Completed'
                      : '○ Not Started'}
              </span>
              {isOvertime && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase font-mono bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/40 flex items-center gap-1">
                  <Flame className="w-3 h-3" />
                  Overtime +{formatHMS(liveOvertimeSeconds)} (Max {maxOvertimeHoursPerDay}h)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {user.name} · Assigned Daily Target:{' '}
              <strong className="font-mono text-cyan-700 dark:text-cyan-400">
                {assignedWorkHoursPerDay} hrs/day
              </strong>
              {' · '}OT Cap:{' '}
              <strong className="font-mono text-amber-700 dark:text-amber-400">
                {maxOvertimeHoursPerDay}h max
              </strong>
              {activeSession?.startTime && (
                <>
                  {' · '}Clocked In:{' '}
                  <strong className="font-mono text-slate-700 dark:text-slate-300">
                    {new Date(activeSession.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </strong>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Live Counters + Control Buttons */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl neu-pressed">
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                Work Time
              </div>
              <div className="font-mono text-base font-extrabold tabular-nums text-cyan-700 dark:text-cyan-400">
                {formatHMS(liveWorkSeconds)}
              </div>
            </div>
            <div className="w-px h-7 bg-slate-300 dark:bg-white/10" />
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                Break Time
              </div>
              <div className="font-mono text-base font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                {formatHMS(liveBreakSeconds)}
              </div>
            </div>
            {isOvertime && (
              <>
                <div className="w-px h-7 bg-slate-300 dark:bg-white/10" />
                <div>
                  <div className="text-[10px] uppercase tracking-wider font-bold text-rose-500">
                    Overtime (Cap {maxOvertimeHoursPerDay}h)
                  </div>
                  <div className="font-mono text-base font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
                    +{formatHMS(liveOvertimeSeconds)}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {(currentStatus === 'not_started' || currentStatus === 'stopped') && (
              needsRegularization ? (
                <button
                  type="button"
                  onClick={openRegularizationModal}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl text-slate-950 bg-amber-500 hover:bg-amber-400 shadow-md cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Regularize Shift First</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => startTimer()}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl text-white bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 shadow-md cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{currentStatus === 'stopped' ? 'Start New Session' : 'Start Timer'}</span>
                </button>
              )
            )}

            {currentStatus === 'working' && (
              <>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => setShowBreakInput(!showBreakInput)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/40 cursor-pointer disabled:opacity-50"
                >
                  <Coffee className="w-3.5 h-3.5" />
                  <span>Start Break</span>
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => stopTimer()}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Timer</span>
                </button>
              </>
            )}

            {currentStatus === 'on_break' && (
              <>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => stopBreak()}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Break &amp; Resume</span>
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => stopTimer()}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Shift</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Optional Break Reason Bar */}
      {showBreakInput && currentStatus === 'working' && (
        <div className="p-3 rounded-xl neu-card border border-amber-500/30 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 animate-in fade-in">
          <input
            type="text"
            value={breakReason}
            onChange={(e) => setBreakReason(e.target.value)}
            placeholder="Break reason (e.g. Lunch Break, Tea Break)"
            className="flex-1 px-3 py-1.5 text-xs neu-input rounded-lg focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBreakInput(false)}
              className="neu-btn px-3 py-1.5 text-xs rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={actionLoading}
              onClick={async () => {
                await startBreak(breakReason);
                setShowBreakInput(false);
              }}
              className="px-4 py-1.5 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
            >
              Confirm Break Start
            </button>
          </div>
        </div>
      )}

      {/* Progress Bar Toward Assigned Hours */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold">
          <span className="text-slate-600 dark:text-slate-400">
            Daily Target Progress ({formatHM(liveWorkSeconds)} / {assignedWorkHoursPerDay}h assigned)
          </span>
          <span className={`font-mono font-bold ${isOvertime ? 'text-rose-600 dark:text-rose-400' : 'text-cyan-700 dark:text-cyan-400'}`}>
            {isOvertime ? `100% + ${formatHM(liveOvertimeSeconds)} Overtime (Max ${maxOvertimeHoursPerDay}h)` : `${progressPercent}%`}
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isOvertime
                ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                : 'bg-gradient-to-r from-cyan-500 to-emerald-500'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Break & Session History Summary Today */}
      {(todaySessions.length > 0 || allBreaksToday.length > 0) && (
        <div className="pt-2 border-t border-slate-200 dark:border-white/5 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            Sessions today: <strong className="font-mono text-slate-900 dark:text-slate-200">{todaySessions.length}</strong>
          </span>
          <span>•</span>
          <span className="font-semibold flex items-center gap-1">
            <Coffee className="w-3.5 h-3.5 text-amber-500" />
            Breaks taken: <strong className="font-mono text-slate-900 dark:text-slate-200">{allBreaksToday.length}</strong> ({formatHM(liveBreakSeconds)})
          </span>
          {allBreaksToday.length > 0 && (
            <div className="flex flex-wrap gap-1.5 ml-auto">
              {allBreaksToday.slice(-3).map((b) => (
                <span
                  key={b.id}
                  className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 font-mono text-[10px]"
                >
                  {b.reason || 'Break'}: {new Date(b.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {b.endTime ? `–${new Date(b.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ' (Active)'}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {attendance.error && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{attendance.error}</span>
        </div>
      )}

      {/* Superadmin-Assigned Operational Tasks Checklist */}
      <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Assigned Tasks from Superadmin
            </h3>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
              {attendance.assignedTasks.filter((t) => t.status === 'pending').length} Pending
            </span>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              {attendance.assignedTasks.filter((t) => t.status === 'completed').length} Completed
            </span>
          </div>

          {attendance.assignedTasks.length > 0 && (
            <div className="flex items-center gap-1 text-[10px] font-bold">
              {(['all', 'pending', 'completed', 'cancelled'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTaskFilter(f)}
                  className={`px-2 py-1 rounded-lg capitalize cursor-pointer transition-colors ${
                    taskFilter === f
                      ? 'bg-cyan-600 text-white'
                      : 'neu-btn text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>

        {attendance.assignedTasks.length === 0 ? (
          <div className="p-3 rounded-xl neu-pressed text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-slate-400" />
            <span>No extra operational tasks assigned by Superadmin right now.</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {attendance.assignedTasks
              .filter((t) => taskFilter === 'all' || t.status === taskFilter)
              .map((task) => {
                const isCancelling = cancellingTaskId === task.id;
                const isCompleted = task.status === 'completed';
                const isCancelled = task.status === 'cancelled';

                return (
                  <div
                    key={task.id}
                    className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                      isCompleted
                        ? 'neu-pressed border-emerald-500/30 bg-emerald-500/5'
                        : isCancelled
                          ? 'neu-pressed border-rose-500/30 bg-rose-500/5'
                          : 'neu-card border-cyan-500/30'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={isCompleted}
                        disabled={attendance.actionLoading}
                        onChange={() => attendance.toggleAssignedTaskComplete(task)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                        title={isCompleted ? 'Mark task as Pending' : 'Tick to mark task as Completed'}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span
                            className={`text-xs font-extrabold ${
                              isCompleted
                                ? 'line-through text-slate-500 dark:text-slate-400'
                                : isCancelled
                                  ? 'line-through text-rose-700 dark:text-rose-300'
                                  : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {task.subject}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {task.priority && task.priority !== 'normal' && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase font-mono bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                                {task.priority}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border ${
                                isCompleted
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/50'
                                  : isCancelled
                                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700/50'
                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700/50'
                              }`}
                            >
                              {isCompleted ? '✓ Completed' : isCancelled ? '✕ Cancelled' : '⏳ Pending'}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap">
                          {task.description}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                          <span>
                            Assigned by {task.assignedByName} · {new Date(task.assignedAt).toLocaleDateString()}
                            {task.dueDate ? ` · Due: ${task.dueDate}` : ''}
                          </span>
                          {!isCancelled && !isCancelling && (
                            <button
                              type="button"
                              disabled={attendance.actionLoading}
                              onClick={() => {
                                setCancellingTaskId(task.id);
                                setCancelReasonText('');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-bold cursor-pointer"
                              title="Cancel this task with a mandatory reason"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Cancel</span>
                            </button>
                          )}
                          {isCancelled && (
                            <button
                              type="button"
                              disabled={attendance.actionLoading}
                              onClick={() => attendance.toggleAssignedTaskComplete(task)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 font-bold cursor-pointer"
                              title="Reopen as Completed"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Mark Completed</span>
                            </button>
                          )}
                        </div>

                        {isCancelled && task.cancelReason && (
                          <div className="mt-2 p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300">
                            <strong>Cancel Reason:</strong> {task.cancelReason}
                          </div>
                        )}
                      </div>
                    </div>

                    {isCancelling && (
                      <div className="pt-2 border-t border-rose-500/20 space-y-2 animate-in fade-in">
                        <label className="block text-[11px] font-bold text-rose-700 dark:text-rose-300">
                          Cancellation Reason *
                        </label>
                        <input
                          type="text"
                          required
                          value={cancelReasonText}
                          onChange={(e) => setCancelReasonText(e.target.value)}
                          placeholder="Enter mandatory reason for cancelling this task..."
                          className="w-full px-2.5 py-1.5 text-xs neu-input rounded-lg focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingTaskId(null);
                              setCancelReasonText('');
                            }}
                            className="neu-btn px-2.5 py-1 text-[11px] rounded-lg cursor-pointer"
                          >
                            Back
                          </button>
                          <button
                            type="button"
                            disabled={attendance.actionLoading || !cancelReasonText.trim()}
                            onClick={async () => {
                              await attendance.cancelAssignedTask(task.id, cancelReasonText);
                              setCancellingTaskId(null);
                              setCancelReasonText('');
                            }}
                            className="px-3 py-1 text-[11px] font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                          >
                            Confirm Cancel Task
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
};
