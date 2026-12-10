import { db } from './db';
import {
  User,
  TechnicianAttendanceSession,
  TechnicianAttendanceOverviewItem,
  DailyAttendanceBreakdownRow,
  BreakInterval,
} from '../src/types';

export const DEFAULT_ATTENDANCE_ROLES = ['superadmin', 'admin', 'technician'] as const;
export const MAX_OVERTIME_HOURS_PER_DAY = 6;
export const MAX_OVERTIME_SECONDS_PER_DAY = MAX_OVERTIME_HOURS_PER_DAY * 3600;

export function isUserAttendanceEligible(
  user?: Pick<User, 'role' | 'attendanceEnabled'> | null
): boolean {
  if (!user || user.role === 'requester') return false;
  if (user.attendanceEnabled === true) return true;
  if (user.attendanceEnabled === false) return false;
  return (DEFAULT_ATTENDANCE_ROLES as readonly string[]).includes(user.role);
}

export function getLocalDateKey(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalMonthKey(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatDurationHM(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatDurationHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Dynamically computes live net work seconds and break seconds for a session.
 * - While status === 'working', work timer ticks forward cleanly excluding past breaks.
 * - While status === 'on_break', work timer pauses at the moment the break started and break timer ticks forward.
 * - While status === 'stopped', both timers are frozen at stopTime.
 */
export function computeSessionDurations(
  session: TechnicianAttendanceSession,
  nowMs: number = Date.now(),
  customAssignedHours?: number
): {
  totalWorkSeconds: number;
  totalBreakSeconds: number;
  overtimeSeconds: number;
} {
  const startMs = new Date(session.startTime).getTime();
  if (isNaN(startMs)) {
    return {
      totalWorkSeconds: session.totalWorkSeconds || 0,
      totalBreakSeconds: session.totalBreakSeconds || 0,
      overtimeSeconds: session.overtimeSeconds || 0,
    };
  }

  let closedBreakSeconds = 0;
  let openBreakStartMs: number | null = null;
  let activeBreakSeconds = 0;

  for (const br of session.breaks || []) {
    if (br.endTime) {
      const bStart = new Date(br.startTime).getTime();
      const bEnd = new Date(br.endTime).getTime();
      const dur = !isNaN(bStart) && !isNaN(bEnd)
        ? Math.max(0, Math.floor((bEnd - bStart) / 1000))
        : (br.durationSeconds || 0);
      closedBreakSeconds += dur;
    } else if (br.startTime) {
      const bStart = new Date(br.startTime).getTime();
      if (!isNaN(bStart)) {
        openBreakStartMs = bStart;
        const endRef = session.status === 'stopped' && session.stopTime
          ? new Date(session.stopTime).getTime()
          : nowMs;
        activeBreakSeconds += Math.max(0, Math.floor((endRef - bStart) / 1000));
      }
    }
  }

  let workEndMs = nowMs;
  if (session.status === 'stopped' && session.stopTime) {
    const parsedStop = new Date(session.stopTime).getTime();
    if (!isNaN(parsedStop)) workEndMs = parsedStop;
  } else if (session.status === 'on_break' && openBreakStartMs !== null) {
    workEndMs = openBreakStartMs;
  }

  const grossSeconds = Math.max(0, Math.floor((workEndMs - startMs) / 1000));
  const totalWorkSeconds = Math.max(0, grossSeconds - closedBreakSeconds);
  const totalBreakSeconds = closedBreakSeconds + activeBreakSeconds;

  const targetHours = customAssignedHours ?? session.assignedWorkHours ?? 8;
  const targetSeconds = Math.max(0, Math.round(targetHours * 3600));
  const rawOvertimeSeconds = Math.max(0, totalWorkSeconds - targetSeconds);
  const overtimeSeconds = Math.min(MAX_OVERTIME_SECONDS_PER_DAY, rawOvertimeSeconds);

  return {
    totalWorkSeconds,
    totalBreakSeconds,
    overtimeSeconds,
  };
}

/**
 * Computes raw (uncapped) net work seconds for a session to detect whether
 * a technician forgot to stop their shift timer (> assignedWorkHours + 6h OT).
 */
function computeRawSessionWorkAndClosedBreaks(
  session: TechnicianAttendanceSession,
  nowMs: number = Date.now()
): { rawWorkSeconds: number; closedBreakSeconds: number; totalBreakSeconds: number } {
  const startMs = new Date(session.startTime).getTime();
  if (isNaN(startMs)) {
    return {
      rawWorkSeconds: session.totalWorkSeconds || 0,
      closedBreakSeconds: session.totalBreakSeconds || 0,
      totalBreakSeconds: session.totalBreakSeconds || 0,
    };
  }

  let closedBreakSeconds = 0;
  let openBreakStartMs: number | null = null;
  let activeBreakSeconds = 0;

  for (const br of session.breaks || []) {
    if (br.endTime) {
      const bStart = new Date(br.startTime).getTime();
      const bEnd = new Date(br.endTime).getTime();
      const dur = !isNaN(bStart) && !isNaN(bEnd)
        ? Math.max(0, Math.floor((bEnd - bStart) / 1000))
        : (br.durationSeconds || 0);
      closedBreakSeconds += dur;
    } else if (br.startTime) {
      const bStart = new Date(br.startTime).getTime();
      if (!isNaN(bStart)) {
        openBreakStartMs = bStart;
        const endRef = session.status === 'stopped' && session.stopTime
          ? new Date(session.stopTime).getTime()
          : nowMs;
        activeBreakSeconds += Math.max(0, Math.floor((endRef - bStart) / 1000));
      }
    }
  }

  let workEndMs = nowMs;
  if (session.status === 'stopped' && session.stopTime) {
    const parsedStop = new Date(session.stopTime).getTime();
    if (!isNaN(parsedStop)) workEndMs = parsedStop;
  } else if (session.status === 'on_break' && openBreakStartMs !== null) {
    workEndMs = openBreakStartMs;
  }

  const grossSeconds = Math.max(0, Math.floor((workEndMs - startMs) / 1000));
  const rawWorkSeconds = Math.max(0, grossSeconds - closedBreakSeconds);
  return {
    rawWorkSeconds,
    closedBreakSeconds,
    totalBreakSeconds: closedBreakSeconds + activeBreakSeconds,
  };
}

/**
 * Enforces the 6-hour daily overtime cap per technician.
 * If an active session (or previously uncapped session) pushes daily overtime past 6 hours,
 * it indicates the technician forgot to stop their shift timer:
 * - Auto-stops active sessions cleanly at the 6h OT boundary
 * - Caps daily overtime at 6h (21,600s)
 * - Flags `overtimeCapExceeded = true` & `regularizationRequired = true` (pending)
 *   so the technician is prompted to submit regularization with actual clock-out time & reason on next login.
 */
export function enforceOvertimeCapAndDetectRegularization(
  nowMs: number = Date.now(),
  targetUserId?: string
): TechnicianAttendanceSession[] {
  const sessions = db.get('attendanceSessions') || [];
  if (sessions.length === 0) return [];

  const users = db.get('users') || [];
  const userMap = new Map(users.map((u) => [u.id, u]));
  const autoStoppedSessions: TechnicianAttendanceSession[] = [];
  let changed = false;
  const nowIso = new Date(nowMs).toISOString();

  // Compute already-stopped work per (technicianId, date) so multiple sessions in one day respect the 6h daily OT cap
  const stoppedWorkByTechDay = new Map<string, number>();
  for (const s of sessions) {
    if (s.status === 'stopped') {
      const key = `${s.technicianId}::${s.date}`;
      const u = userMap.get(s.technicianId);
      const assignedH = (u?.assignedWorkHoursPerDay && u.assignedWorkHoursPerDay > 0)
        ? u.assignedWorkHoursPerDay
        : (s.assignedWorkHours || 8);
      const targetSec = Math.round(assignedH * 3600);
      const maxDayWork = targetSec + MAX_OVERTIME_SECONDS_PER_DAY;
      const d = computeRawSessionWorkAndClosedBreaks(s, nowMs);
      const prev = stoppedWorkByTechDay.get(key) || 0;
      const cappedWork = Math.min(d.rawWorkSeconds, Math.max(0, maxDayWork - prev));
      stoppedWorkByTechDay.set(key, prev + cappedWork);
    }
  }

  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    if (targetUserId && s.technicianId !== targetUserId) continue;

    const u = userMap.get(s.technicianId);
    const assignedHours = (u?.assignedWorkHoursPerDay && u.assignedWorkHoursPerDay > 0)
      ? u.assignedWorkHoursPerDay
      : (s.assignedWorkHours || 8);
    const targetSeconds = Math.round(assignedHours * 3600);
    const maxDailyWorkSeconds = targetSeconds + MAX_OVERTIME_SECONDS_PER_DAY;

    // Check active sessions that exceeded 6 hours of overtime
    if (s.status === 'working' || s.status === 'on_break') {
      const priorStoppedWork = stoppedWorkByTechDay.get(`${s.technicianId}::${s.date}`) || 0;
      const { rawWorkSeconds, closedBreakSeconds, totalBreakSeconds } = computeRawSessionWorkAndClosedBreaks(s, nowMs);
      const totalDayWorkSeconds = priorStoppedWork + rawWorkSeconds;

      if (totalDayWorkSeconds > maxDailyWorkSeconds) {
        const allowedWorkForSession = Math.max(0, maxDailyWorkSeconds - priorStoppedWork);
        const startMs = new Date(s.startTime).getTime();
        const cappedStopMs = !isNaN(startMs)
          ? Math.min(nowMs, startMs + (allowedWorkForSession + closedBreakSeconds) * 1000)
          : nowMs;
        const cappedStopIso = new Date(cappedStopMs).toISOString();

        // Close any open break cleanly
        const closedBreaks = (s.breaks || []).map((br) => {
          if (!br.endTime) {
            const bStart = new Date(br.startTime).getTime();
            const endMs = Math.max(!isNaN(bStart) ? bStart : cappedStopMs, cappedStopMs);
            const dur = !isNaN(bStart) ? Math.max(0, Math.floor((endMs - bStart) / 1000)) : 0;
            return {
              ...br,
              endTime: new Date(endMs).toISOString(),
              durationSeconds: dur,
            };
          }
          return br;
        });

        const remainingTarget = Math.max(0, targetSeconds - priorStoppedWork);
        const cappedOvertime = Math.min(
          MAX_OVERTIME_SECONDS_PER_DAY,
          Math.max(0, allowedWorkForSession - remainingTarget)
        );

        const updated: TechnicianAttendanceSession = {
          ...s,
          status: 'stopped',
          stopTime: cappedStopIso,
          breaks: closedBreaks,
          assignedWorkHours: assignedHours,
          totalWorkSeconds: allowedWorkForSession,
          totalBreakSeconds,
          overtimeSeconds: cappedOvertime,
          overtimeCapExceeded: true,
          autoStoppedAt: nowIso,
          regularizationRequired: true,
          regularizationStatus: 'pending',
          notes: s.notes
            ? `${s.notes} | Auto-stopped: 6h overtime cap exceeded (regularization required)`
            : 'Auto-stopped: 6h overtime cap exceeded — timer was left running (regularization required)',
          updatedAt: nowIso,
        };

        sessions[i] = updated;
        autoStoppedSessions.push(updated);
        changed = true;
        stoppedWorkByTechDay.set(`${s.technicianId}::${s.date}`, priorStoppedWork + allowedWorkForSession);
      }
    } else if (
      s.status === 'stopped' &&
      !s.regularizationStatus &&
      s.overtimeSeconds > MAX_OVERTIME_SECONDS_PER_DAY
    ) {
      // Legacy stopped session that previously exceeded 6h OT: cap it and require regularization
      const cappedWork = Math.min(s.totalWorkSeconds, maxDailyWorkSeconds);
      const startMs = new Date(s.startTime).getTime();
      const cappedStopIso = !isNaN(startMs)
        ? new Date(startMs + (cappedWork + (s.totalBreakSeconds || 0)) * 1000).toISOString()
        : (s.stopTime || nowIso);

      const updated: TechnicianAttendanceSession = {
        ...s,
        stopTime: cappedStopIso,
        assignedWorkHours: assignedHours,
        totalWorkSeconds: cappedWork,
        overtimeSeconds: MAX_OVERTIME_SECONDS_PER_DAY,
        overtimeCapExceeded: true,
        autoStoppedAt: s.autoStoppedAt || nowIso,
        regularizationRequired: true,
        regularizationStatus: 'pending',
        updatedAt: nowIso,
      };
      sessions[i] = updated;
      autoStoppedSessions.push(updated);
      changed = true;
    }
  }

  if (changed) {
    db.set('attendanceSessions', sessions);
    const auditLogs = db.get('auditLogs') || [];
    for (const st of autoStoppedSessions) {
      auditLogs.unshift({
        id: `aud-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: nowIso,
        actorId: st.technicianId,
        actorName: st.technicianName,
        actorRole: 'technician',
        action: 'attendance.overtime_cap_auto_stopped',
        entityType: 'auth',
        entityId: st.id,
        details: `Shift timer for ${st.technicianName} (${st.date}) exceeded the ${MAX_OVERTIME_HOURS_PER_DAY}h daily overtime limit and was auto-stopped. Attendance regularization required on next login.`,
      });
    }
    db.set('auditLogs', auditLogs);
  }

  return autoStoppedSessions;
}

export function getPendingRegularizationsForUser(userId: string): TechnicianAttendanceSession[] {
  const sessions = db.get('attendanceSessions') || [];
  return sessions
    .filter(
      (s) =>
        s.technicianId === userId &&
        (s.regularizationRequired === true || s.regularizationStatus === 'pending')
    )
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
}

export function submitAttendanceRegularization(
  user: User,
  params: {
    sessionId: string;
    actualStopTime: string;
    reason: string;
  },
  now: Date = new Date()
): TechnicianAttendanceSession {
  const reason = (params.reason || '').trim();
  if (reason.length < 5) {
    throw new Error('Please provide a clear regularization reason (at least 5 characters).');
  }

  const sessions = db.get('attendanceSessions') || [];
  const idx = sessions.findIndex((s) => s.id === params.sessionId);
  if (idx === -1) {
    throw new Error('Attendance session not found.');
  }

  const session = { ...sessions[idx] };
  if (session.technicianId !== user.id && user.role !== 'superadmin' && user.role !== 'admin') {
    throw new Error('Permission denied: You can only regularize your own attendance sessions.');
  }

  const startMs = new Date(session.startTime).getTime();
  const stopMs = new Date(params.actualStopTime).getTime();
  if (isNaN(startMs) || isNaN(stopMs)) {
    throw new Error('Please provide a valid actual shift end date and time.');
  }
  if (stopMs <= startMs) {
    throw new Error('Actual clock-out time must be after the shift start time.');
  }
  if (stopMs > now.getTime() + 60_000) {
    throw new Error('Actual clock-out time cannot be in the future.');
  }

  const assignedHours = (user.assignedWorkHoursPerDay && user.assignedWorkHoursPerDay > 0)
    ? user.assignedWorkHoursPerDay
    : (session.assignedWorkHours || 8);
  const targetSeconds = Math.round(assignedHours * 3600);
  const maxDailyWorkSeconds = targetSeconds + MAX_OVERTIME_SECONDS_PER_DAY;

  // Compute closed breaks occurring before stopMs
  let totalBreakSeconds = 0;
  const adjustedBreaks: BreakInterval[] = [];
  for (const br of session.breaks || []) {
    const bStart = new Date(br.startTime).getTime();
    if (isNaN(bStart) || bStart >= stopMs) {
      continue;
    }
    const rawEnd = br.endTime ? new Date(br.endTime).getTime() : stopMs;
    const clampedEnd = Math.min(isNaN(rawEnd) ? stopMs : rawEnd, stopMs);
    const dur = Math.max(0, Math.floor((clampedEnd - bStart) / 1000));
    totalBreakSeconds += dur;
    adjustedBreaks.push({
      ...br,
      endTime: new Date(clampedEnd).toISOString(),
      durationSeconds: dur,
    });
  }

  const grossSeconds = Math.max(0, Math.floor((stopMs - startMs) / 1000));
  const netWorkSeconds = Math.max(0, grossSeconds - totalBreakSeconds);

  // Check other stopped sessions on the same day to ensure total daily OT still never exceeds 6 hours
  const otherDayWork = sessions
    .filter((s) => s.id !== session.id && s.technicianId === session.technicianId && s.date === session.date)
    .reduce((acc, s) => acc + (s.totalWorkSeconds || 0), 0);

  if (otherDayWork + netWorkSeconds > maxDailyWorkSeconds) {
    throw new Error(
      `Regularized shift duration cannot exceed the ${MAX_OVERTIME_HOURS_PER_DAY}-hour daily overtime limit (max ${assignedHours + MAX_OVERTIME_HOURS_PER_DAY}h total work per day). Please enter your actual clock-out time.`
    );
  }

  const remainingTarget = Math.max(0, targetSeconds - otherDayWork);
  const overtimeSeconds = Math.min(
    MAX_OVERTIME_SECONDS_PER_DAY,
    Math.max(0, netWorkSeconds - remainingTarget)
  );
  const nowIso = now.toISOString();
  const actualStopIso = new Date(stopMs).toISOString();

  session.status = 'stopped';
  session.stopTime = actualStopIso;
  session.breaks = adjustedBreaks;
  session.assignedWorkHours = assignedHours;
  session.totalWorkSeconds = netWorkSeconds;
  session.totalBreakSeconds = totalBreakSeconds;
  session.overtimeSeconds = overtimeSeconds;
  session.regularizationRequired = false;
  session.regularizationStatus = 'submitted';
  session.regularizationReason = reason;
  session.regularizedStopTime = actualStopIso;
  session.regularizedAt = nowIso;
  session.notes = `Regularized (${new Date(actualStopIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}): ${reason}`;
  session.updatedAt = nowIso;

  sessions[idx] = session;
  db.set('attendanceSessions', sessions);
  return session;
}

export function reviewAttendanceRegularization(
  admin: User,
  sessionId: string,
  params: { decision: 'approved' | 'rejected'; reviewNote?: string },
  now: Date = new Date()
): TechnicianAttendanceSession {
  const sessions = db.get('attendanceSessions') || [];
  const idx = sessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) {
    throw new Error('Attendance session not found.');
  }

  const nowIso = now.toISOString();
  const session = { ...sessions[idx] };
  session.regularizationReviewedBy = admin.name;
  session.regularizationReviewedAt = nowIso;
  session.regularizationReviewNote = params.reviewNote?.trim() || undefined;

  if (params.decision === 'approved') {
    session.regularizationStatus = 'approved';
    session.regularizationRequired = false;
  } else {
    session.regularizationStatus = 'pending';
    session.regularizationRequired = true;
  }
  session.updatedAt = nowIso;

  sessions[idx] = session;
  db.set('attendanceSessions', sessions);
  return session;
}

export function startShiftTimer(
  user: User,
  notes?: string,
  now: Date = new Date()
): TechnicianAttendanceSession {
  // Always detect and auto-stop any forgotten active session (> 6h OT) before starting a new shift
  enforceOvertimeCapAndDetectRegularization(now.getTime(), user.id);

  const pendingRegs = getPendingRegularizationsForUser(user.id);
  if (pendingRegs.length > 0) {
    throw new Error(
      `Attendance regularization required for ${pendingRegs[0].date}: Your previous shift exceeded the ${MAX_OVERTIME_HOURS_PER_DAY}-hour overtime cap because the timer was not stopped. Please submit your actual clock-out time and reason first.`
    );
  }

  const sessions = db.get('attendanceSessions') || [];
  const existingActive = sessions.find(
    (s) => s.technicianId === user.id && (s.status === 'working' || s.status === 'on_break')
  );
  if (existingActive) {
    return existingActive;
  }

  const assignedHours = user.assignedWorkHoursPerDay && user.assignedWorkHoursPerDay > 0
    ? user.assignedWorkHoursPerDay
    : 8;

  const newSession: TechnicianAttendanceSession = {
    id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    technicianId: user.id,
    technicianName: user.name,
    technicianEmail: user.email,
    employeeCode: user.employeeCode,
    date: getLocalDateKey(now),
    status: 'working',
    startTime: now.toISOString(),
    breaks: [],
    totalWorkSeconds: 0,
    totalBreakSeconds: 0,
    assignedWorkHours: assignedHours,
    overtimeSeconds: 0,
    notes: notes?.trim() || undefined,
    updatedAt: now.toISOString(),
  };

  db.set('attendanceSessions', [newSession, ...sessions]);
  return newSession;
}

export function startBreakTimer(
  user: User,
  reason?: string,
  now: Date = new Date()
): TechnicianAttendanceSession {
  const sessions = db.get('attendanceSessions') || [];
  const idx = sessions.findIndex(
    (s) => s.technicianId === user.id && (s.status === 'working' || s.status === 'on_break')
  );

  if (idx === -1) {
    throw new Error('No active shift timer found. Please start your work timer first.');
  }

  const session = { ...sessions[idx] };
  if (session.status === 'on_break') {
    return session;
  }

  const newBreak: BreakInterval = {
    id: `brk-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
    startTime: now.toISOString(),
    durationSeconds: 0,
    reason: reason?.trim() || 'Scheduled Break',
  };

  session.breaks = [...(session.breaks || []), newBreak];
  session.status = 'on_break';
  const durations = computeSessionDurations(session, now.getTime(), user.assignedWorkHoursPerDay || session.assignedWorkHours);
  session.totalWorkSeconds = durations.totalWorkSeconds;
  session.totalBreakSeconds = durations.totalBreakSeconds;
  session.overtimeSeconds = durations.overtimeSeconds;
  session.updatedAt = now.toISOString();

  sessions[idx] = session;
  db.set('attendanceSessions', sessions);
  return session;
}

export function stopBreakTimer(
  user: User,
  now: Date = new Date()
): TechnicianAttendanceSession {
  const sessions = db.get('attendanceSessions') || [];
  const idx = sessions.findIndex(
    (s) => s.technicianId === user.id && s.status === 'on_break'
  );

  if (idx === -1) {
    throw new Error('No active break timer is currently running.');
  }

  const session = { ...sessions[idx] };
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  session.breaks = (session.breaks || []).map((br) => {
    if (!br.endTime) {
      const bStart = new Date(br.startTime).getTime();
      const dur = !isNaN(bStart) ? Math.max(0, Math.floor((nowMs - bStart) / 1000)) : 0;
      return {
        ...br,
        endTime: nowIso,
        durationSeconds: dur,
      };
    }
    return br;
  });

  session.status = 'working';
  const durations = computeSessionDurations(session, nowMs, user.assignedWorkHoursPerDay || session.assignedWorkHours);
  session.totalWorkSeconds = durations.totalWorkSeconds;
  session.totalBreakSeconds = durations.totalBreakSeconds;
  session.overtimeSeconds = durations.overtimeSeconds;
  session.updatedAt = nowIso;

  sessions[idx] = session;
  db.set('attendanceSessions', sessions);
  return session;
}

export function stopShiftTimer(
  user: User,
  notes?: string,
  now: Date = new Date()
): TechnicianAttendanceSession {
  const autoStopped = enforceOvertimeCapAndDetectRegularization(now.getTime(), user.id);
  const sessions = db.get('attendanceSessions') || [];
  const idx = sessions.findIndex(
    (s) => s.technicianId === user.id && (s.status === 'working' || s.status === 'on_break')
  );

  if (idx === -1) {
    if (autoStopped.length > 0) {
      return autoStopped[0];
    }
    throw new Error('No active shift timer is currently running.');
  }

  const session = { ...sessions[idx] };
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  // Auto-close any open break interval
  session.breaks = (session.breaks || []).map((br) => {
    if (!br.endTime) {
      const bStart = new Date(br.startTime).getTime();
      const dur = !isNaN(bStart) ? Math.max(0, Math.floor((nowMs - bStart) / 1000)) : 0;
      return {
        ...br,
        endTime: nowIso,
        durationSeconds: dur,
      };
    }
    return br;
  });

  session.status = 'stopped';
  session.stopTime = nowIso;
  if (notes?.trim()) {
    session.notes = notes.trim();
  }

  const assignedHours = user.assignedWorkHoursPerDay && user.assignedWorkHoursPerDay > 0
    ? user.assignedWorkHoursPerDay
    : (session.assignedWorkHours || 8);
  session.assignedWorkHours = assignedHours;

  const durations = computeSessionDurations(session, nowMs, assignedHours);
  session.totalWorkSeconds = durations.totalWorkSeconds;
  session.totalBreakSeconds = durations.totalBreakSeconds;
  session.overtimeSeconds = durations.overtimeSeconds;
  session.updatedAt = nowIso;

  sessions[idx] = session;
  db.set('attendanceSessions', sessions);
  return session;
}

export function getMyAttendanceStatus(user: User, dateKey: string = getLocalDateKey()) {
  const nowMs = Date.now();
  // Automatically cap and auto-stop any active shift exceeding 6h OT
  enforceOvertimeCapAndDetectRegularization(nowMs, user.id);

  const sessions = db.get('attendanceSessions') || [];
  const assignedWorkHoursPerDay = user.assignedWorkHoursPerDay && user.assignedWorkHoursPerDay > 0
    ? user.assignedWorkHoursPerDay
    : 8;

  // Include active session even if started before midnight, plus all sessions on dateKey
  const activeSessionRaw = sessions.find(
    (s) => s.technicianId === user.id && (s.status === 'working' || s.status === 'on_break')
  ) || null;

  const todaySessionsRaw = sessions.filter(
    (s) => s.technicianId === user.id && s.date === dateKey
  );

  const enrich = (s: TechnicianAttendanceSession): TechnicianAttendanceSession => {
    const d = computeSessionDurations(s, nowMs, assignedWorkHoursPerDay);
    return {
      ...s,
      assignedWorkHours: assignedWorkHoursPerDay,
      totalWorkSeconds: d.totalWorkSeconds,
      totalBreakSeconds: d.totalBreakSeconds,
      overtimeSeconds: d.overtimeSeconds,
    };
  };

  const activeSession = activeSessionRaw ? enrich(activeSessionRaw) : null;
  const todaySessions = todaySessionsRaw.map(enrich);

  // Sum daily work & break across today's sessions (or active session if cross-midnight)
  const mergedMap = new Map<string, TechnicianAttendanceSession>();
  for (const s of todaySessions) mergedMap.set(s.id, s);
  if (activeSession) mergedMap.set(activeSession.id, activeSession);
  const relevantSessions = Array.from(mergedMap.values());

  const totalWorkSecondsToday = relevantSessions.reduce((acc, s) => acc + s.totalWorkSeconds, 0);
  const totalBreakSecondsToday = relevantSessions.reduce((acc, s) => acc + s.totalBreakSeconds, 0);
  const targetSeconds = Math.round(assignedWorkHoursPerDay * 3600);
  const overtimeSecondsToday = Math.min(
    MAX_OVERTIME_SECONDS_PER_DAY,
    Math.max(0, totalWorkSecondsToday - targetSeconds)
  );

  const currentStatus: 'working' | 'on_break' | 'stopped' | 'not_started' = activeSession
    ? activeSession.status
    : todaySessions.length > 0
      ? 'stopped'
      : 'not_started';

  const pendingRegularizations = getPendingRegularizationsForUser(user.id);
  const needsRegularization = isUserAttendanceEligible(user) && pendingRegularizations.length > 0;

  return {
    technicianId: user.id,
    technicianName: user.name,
    role: user.role,
    date: dateKey,
    currentStatus,
    activeSession,
    todaySessions,
    assignedWorkHoursPerDay,
    assignedShiftLabel: user.assignedShiftLabel,
    maxOvertimeHoursPerDay: MAX_OVERTIME_HOURS_PER_DAY,
    totalWorkSecondsToday,
    totalBreakSecondsToday,
    overtimeSecondsToday,
    isOvertime: overtimeSecondsToday > 0,
    attendanceEnabled: isUserAttendanceEligible(user),
    pendingRegularizations,
    needsRegularization,
    needsFirstLoginStart:
      isUserAttendanceEligible(user) &&
      !needsRegularization &&
      todaySessions.length === 0 &&
      !activeSession,
  };
}

export function getTechnicianAttendanceOverview(params?: {
  period?: 'daily' | 'monthly';
  date?: string;
  month?: string;
  technicianId?: string;
  technicianIds?: string[];
}): {
  period: 'daily' | 'monthly';
  dateKey: string;
  monthKey: string;
  generatedAt: string;
  totals: {
    totalTechnicians: number;
    workingNow: number;
    onBreakNow: number;
    stoppedToday: number;
    notStarted: number;
    totalWorkSeconds: number;
    totalBreakSeconds: number;
    totalOvertimeSeconds: number;
    techniciansWithOvertime: number;
    totalTasks: number;
    tasksCompleted: number;
    assignedTasksTotal: number;
    assignedTasksCompleted: number;
    assignedTasksPending: number;
    assignedTasksCancelled: number;
  };
  technicians: TechnicianAttendanceOverviewItem[];
} {
  const period = params?.period === 'monthly' ? 'monthly' : 'daily';
  const now = new Date();
  const dateKey = params?.date || getLocalDateKey(now);
  const monthKey = params?.month || dateKey.slice(0, 7) || getLocalMonthKey(now);
  const nowMs = now.getTime();

  // Enforce 6h OT cap across all active sessions before compiling overview
  enforceOvertimeCapAndDetectRegularization(nowMs, params?.technicianId);

  const users = db.get('users') || [];
  const allSessions = db.get('attendanceSessions') || [];
  const tickets = db.get('tickets') || [];
  const tasks = db.get('tasks') || [];
  const technicianTasks = db.get('technicianTasks') || [];

  // Target all Staff & Technicians by default plus any Superadmin-enrolled users (never Requesters)
  const techUserIdsWithLogs = new Set(allSessions.map((s) => s.technicianId));
  let targetTechnicians = users.filter(
    (u) =>
      u.role !== 'requester' &&
      (isUserAttendanceEligible(u) || (techUserIdsWithLogs.has(u.id) && u.attendanceEnabled !== false))
  );
  if (params?.technicianId) {
    targetTechnicians = targetTechnicians.filter((u) => u.id === params.technicianId);
  } else if (Array.isArray(params?.technicianIds) && params.technicianIds.length > 0) {
    const allowedSet = new Set(params.technicianIds);
    targetTechnicians = targetTechnicians.filter((u) => allowedSet.has(u.id));
  }

  const items: TechnicianAttendanceOverviewItem[] = targetTechnicians.map((tech) => {
    const assignedWorkHoursPerDay = tech.assignedWorkHoursPerDay && tech.assignedWorkHoursPerDay > 0
      ? tech.assignedWorkHoursPerDay
      : 8;
    const dailyTargetSeconds = Math.round(assignedWorkHoursPerDay * 3600);

    const userSessions = allSessions.filter((s) => s.technicianId === tech.id);

    const periodSessionsRaw = userSessions.filter((s) => {
      if (period === 'daily') {
        return s.date === dateKey || (dateKey === getLocalDateKey(now) && (s.status === 'working' || s.status === 'on_break'));
      }
      return s.date.startsWith(monthKey);
    });

    const periodSessions = periodSessionsRaw.map((s) => {
      const d = computeSessionDurations(s, nowMs, assignedWorkHoursPerDay);
      return {
        ...s,
        assignedWorkHours: assignedWorkHoursPerDay,
        totalWorkSeconds: d.totalWorkSeconds,
        totalBreakSeconds: d.totalBreakSeconds,
        overtimeSeconds: d.overtimeSeconds,
      };
    });

    // Live active session (any day)
    const activeSessionRaw = userSessions.find((s) => s.status === 'working' || s.status === 'on_break') || null;
    const activeSession = activeSessionRaw
      ? (() => {
          const d = computeSessionDurations(activeSessionRaw, nowMs, assignedWorkHoursPerDay);
          return {
            ...activeSessionRaw,
            assignedWorkHours: assignedWorkHoursPerDay,
            totalWorkSeconds: d.totalWorkSeconds,
            totalBreakSeconds: d.totalBreakSeconds,
            overtimeSeconds: d.overtimeSeconds,
          };
        })()
      : null;

    // Group sessions per day so overtime & daily breakdown tables are accurate per working day
    const sessionsByDay = new Map<string, TechnicianAttendanceSession[]>();
    for (const s of periodSessions) {
      const list = sessionsByDay.get(s.date) || [];
      list.push(s);
      sessionsByDay.set(s.date, list);
    }

    const dailyBreakdown: DailyAttendanceBreakdownRow[] = Array.from(sessionsByDay.entries())
      .map(([dayDate, daySessions]) => {
        const sortedDayAsc = [...daySessions].sort(
          (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
        );
        const dayWork = daySessions.reduce((acc, s) => acc + s.totalWorkSeconds, 0);
        const dayBreak = daySessions.reduce((acc, s) => acc + s.totalBreakSeconds, 0);
        const dayOt = Math.min(MAX_OVERTIME_SECONDS_PER_DAY, Math.max(0, dayWork - dailyTargetSeconds));
        const dayFirstIn = sortedDayAsc[0]?.startTime;
        const activeOnDay = daySessions.find((s) => s.status === 'working' || s.status === 'on_break');
        const dayLastOut = activeOnDay ? undefined : sortedDayAsc[sortedDayAsc.length - 1]?.stopTime;
        const dayStatus: 'working' | 'on_break' | 'stopped' = activeOnDay
          ? (activeOnDay.status === 'on_break' ? 'on_break' : 'working')
          : 'stopped';
        const dayNotes = daySessions
          .map((s) => s.notes)
          .filter((n): n is string => Boolean(n && n.trim()))
          .join(' | ');
        const regSession = daySessions.find((s) => s.overtimeCapExceeded || s.regularizationStatus);

        return {
          date: dayDate,
          sessionsCount: daySessions.length,
          firstClockIn: dayFirstIn,
          lastClockOut: dayLastOut,
          totalWorkSeconds: dayWork,
          totalBreakSeconds: dayBreak,
          targetSeconds: dailyTargetSeconds,
          overtimeSeconds: dayOt,
          isOvertime: dayOt > 0,
          status: dayStatus,
          ...(dayNotes ? { notes: dayNotes } : {}),
          ...(regSession?.overtimeCapExceeded ? { overtimeCapExceeded: true } : {}),
          ...(regSession?.regularizationStatus ? { regularizationStatus: regSession.regularizationStatus } : {}),
          ...(regSession?.regularizationReason ? { regularizationReason: regSession.regularizationReason } : {}),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const daysWorked = sessionsByDay.size;
    let totalWorkSeconds = 0;
    let totalBreakSeconds = 0;
    let overtimeSeconds = 0;

    for (const row of dailyBreakdown) {
      totalWorkSeconds += row.totalWorkSeconds;
      totalBreakSeconds += row.totalBreakSeconds;
      overtimeSeconds += row.overtimeSeconds;
    }

    const expectedTargetSeconds = period === 'daily'
      ? dailyTargetSeconds
      : dailyTargetSeconds * Math.max(1, daysWorked);

    const sortedAsc = [...periodSessions].sort(
      (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
    );
    const firstClockIn = sortedAsc[0]?.startTime;
    const latestSession = sortedAsc[sortedAsc.length - 1];
    const lastClockOut = activeSession
      ? undefined
      : latestSession?.stopTime;

    const currentStatus: 'working' | 'on_break' | 'stopped' | 'not_started' = activeSession
      ? activeSession.status
      : periodSessions.length > 0
        ? 'stopped'
        : 'not_started';

    // Task & Ticket status aggregation for this technician
    const techTickets = tickets.filter((t) => t.assignedTechnicianId === tech.id);
    const techTicketIds = new Set(techTickets.map((t) => t.id));
    const techTasks = tasks.filter(
      (tk) => techTicketIds.has(tk.ticketId) || tk.assignedTo === tech.id || tk.assignedTo === tech.name
    );
    const tasksCompleted = techTasks.filter((tk) => tk.completed).length;

    // Superadmin-assigned operational tasks for this technician
    const techAssignedTasks = technicianTasks
      .filter((t) => t.technicianId === tech.id)
      .sort((a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime());
    const assignedTasksCompleted = techAssignedTasks.filter((t) => t.status === 'completed').length;
    const assignedTasksPending = techAssignedTasks.filter((t) => t.status === 'pending').length;
    const assignedTasksCancelled = techAssignedTasks.filter((t) => t.status === 'cancelled').length;

    const openStatuses = new Set([
      'new',
      'open',
      'pending_requester',
      'pending_third_party',
      'waiting_approval',
      'on_hold',
    ]);
    const resolvedStatuses = new Set(['resolved', 'closed']);

    const openTickets = techTickets.filter((t) => openStatuses.has(t.status)).length;
    const inProgressTickets = techTickets.filter((t) => t.status === 'in_progress').length;
    const resolvedTickets = techTickets.filter((t) => resolvedStatuses.has(t.status)).length;
    const overdueTickets = techTickets.filter(
      (t) =>
        !resolvedStatuses.has(t.status) &&
        t.status !== 'cancelled' &&
        (t.slaStatus === 'breached' || (t.slaResolutionDeadline && new Date(t.slaResolutionDeadline).getTime() < nowMs))
    ).length;

    const recentTickets = [...techTickets]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5)
      .map((t) => {
        const tTasks = tasks.filter((tk) => tk.ticketId === t.id);
        return {
          id: t.id,
          subject: t.subject,
          status: t.status,
          priority: t.priority,
          tasksCompleted: tTasks.filter((tk) => tk.completed).length,
          tasksTotal: tTasks.length,
        };
      });

    const pendingRegularizations = userSessions
      .filter((s) => s.regularizationRequired === true || s.regularizationStatus === 'pending')
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    const regularizationHistory = userSessions
      .filter((s) => Boolean(s.overtimeCapExceeded || s.regularizationStatus))
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
      .slice(0, 10);

    return {
      technicianId: tech.id,
      technicianName: tech.name,
      technicianEmail: tech.email,
      employeeCode: tech.employeeCode,
      role: tech.role,
      title: tech.title,
      attendanceEnabled: isUserAttendanceEligible(tech),
      assignedWorkHoursPerDay,
      assignedShiftLabel: tech.assignedShiftLabel,
      currentStatus,
      activeSession,
      sessions: periodSessions,
      dailyBreakdown,
      pendingRegularizations,
      regularizationHistory,
      daysWorked,
      firstClockIn,
      lastClockOut,
      totalWorkSeconds,
      totalBreakSeconds,
      expectedTargetSeconds,
      overtimeSeconds,
      isOvertime: overtimeSeconds > 0,
      taskStatus: {
        assignedTickets: techTickets.length,
        openTickets,
        inProgressTickets,
        resolvedTickets,
        overdueTickets,
        tasksTotal: techTasks.length,
        tasksCompleted,
        tasksPending: techTasks.length - tasksCompleted,
        assignedTasksTotal: techAssignedTasks.length,
        assignedTasksCompleted,
        assignedTasksPending,
        assignedTasksCancelled,
        assignedTasksList: techAssignedTasks,
        recentTickets,
      },
    };
  });

  const totals = {
    totalTechnicians: items.length,
    workingNow: items.filter((i) => i.currentStatus === 'working').length,
    onBreakNow: items.filter((i) => i.currentStatus === 'on_break').length,
    stoppedToday: items.filter((i) => i.currentStatus === 'stopped').length,
    notStarted: items.filter((i) => i.currentStatus === 'not_started').length,
    totalWorkSeconds: items.reduce((acc, i) => acc + i.totalWorkSeconds, 0),
    totalBreakSeconds: items.reduce((acc, i) => acc + i.totalBreakSeconds, 0),
    totalOvertimeSeconds: items.reduce((acc, i) => acc + i.overtimeSeconds, 0),
    techniciansWithOvertime: items.filter((i) => i.overtimeSeconds > 0).length,
    totalTasks: items.reduce((acc, i) => acc + i.taskStatus.tasksTotal, 0),
    tasksCompleted: items.reduce((acc, i) => acc + i.taskStatus.tasksCompleted, 0),
    assignedTasksTotal: items.reduce((acc, i) => acc + i.taskStatus.assignedTasksTotal, 0),
    assignedTasksCompleted: items.reduce((acc, i) => acc + i.taskStatus.assignedTasksCompleted, 0),
    assignedTasksPending: items.reduce((acc, i) => acc + i.taskStatus.assignedTasksPending, 0),
    assignedTasksCancelled: items.reduce((acc, i) => acc + i.taskStatus.assignedTasksCancelled, 0),
  };

  return {
    period,
    dateKey,
    monthKey,
    generatedAt: now.toISOString(),
    totals,
    technicians: items,
  };
}
