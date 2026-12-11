import React, { useState, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  TrendingUp,
  Activity,
  Mail,
  Zap,
  Star,
  Plus,
  Printer,
  Calendar,
  Users,
  CheckSquare,
  FileSpreadsheet,
  Check,
  ChevronRight,
  Filter,
  Server,
  Send,
  Inbox,
  RefreshCw,
  Settings as SettingsIcon,
  CheckCircle,
  Megaphone,
  Ticket as TicketIcon,
  ShieldAlert,
  LayoutGrid,
  Eye,
} from 'lucide-react';
import { Ticket, AuditLog, User, Asset, ApprovalRequest, Organization, DefaultEmailGatewayConfig, PortalAnnouncement, AnnouncementSeverity } from '../types';
import { api } from '../services/api';
import { TechnicianShiftCard, LiveAttendanceState } from './TechnicianShiftTimer';
import { AnnouncementsManager } from './AnnouncementsManager';
import {
  getBrandTitle,
  getSafeBrandLogoUrl,
  getBrandFileSlug,
  loadLogoForPdf,
  drawPdfBrandHeader,
  drawPdfBrandFooter,
} from '../utils/printBranding';

interface DashboardViewProps {
  metrics: {
    totalTickets: number;
    openTickets: number;
    resolvedTickets: number;
    criticalTickets: number;
    overdueTickets: number;
    slaCompliancePercent: number;
    avgResolutionHours: number;
    avgFirstResponseMinutes: number;
    csatScore: string;
    byPriority: Record<string, number>;
    byStatus: Record<string, number>;
    byCategory: Record<string, number>;
  };
  tickets: Ticket[];
  assets?: Asset[];
  approvals?: ApprovalRequest[];
  organization?: Organization | null;
  auditLogs: AuditLog[];
  users?: User[];
  currentUser?: User | null;
  technicianAttendance?: LiveAttendanceState | null;
  defaultGatewayConfig?: DefaultEmailGatewayConfig | null;
  announcements?: PortalAnnouncement[];
  onCreateAnnouncement?: (payload: {
    title: string;
    message: string;
    severity: AnnouncementSeverity;
    isActive: boolean;
    expiresAt?: string;
  }) => Promise<any>;
  onUpdateAnnouncement?: (
    id: string,
    payload: {
      title?: string;
      message?: string;
      severity?: AnnouncementSeverity;
      isActive?: boolean;
      expiresAt?: string;
    }
  ) => Promise<any>;
  onDeleteAnnouncement?: (id: string) => Promise<any>;
  onSelectTicket: (ticketId: string) => void;
  onNavigate: (view: string) => void;
  onOpenNewTicket: () => void;
  onOpenEmailSimulator: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  metrics: initialMetrics,
  tickets,
  assets = [],
  approvals = [],
  organization,
  auditLogs,
  users = [],
  currentUser,
  technicianAttendance,
  defaultGatewayConfig,
  announcements = [],
  onCreateAnnouncement,
  onUpdateAnnouncement,
  onDeleteAnnouncement,
  onSelectTicket,
  onNavigate,
  onOpenNewTicket,
  onOpenEmailSimulator,
}) => {
  const brandTitle = getBrandTitle(organization);
  const brandLogoUrl = getSafeBrandLogoUrl(organization);
  const [showAnnouncementsModal, setShowAnnouncementsModal] = useState(false);
  const canManageAnnouncements = Boolean(
    currentUser && ['technician', 'admin', 'superadmin'].includes(currentUser.role)
  );
  const isAdminOrSuperadmin = Boolean(
    currentUser && ['superadmin', 'admin'].includes(currentUser.role)
  );
  const canViewReports = Boolean(
    currentUser &&
      (currentUser.role === 'superadmin' ||
        currentUser.privileges?.canViewReports === true ||
        (Array.isArray(currentUser.privileges?.allowedViews) &&
          currentUser.privileges.allowedViews.includes('reports')) ||
        (currentUser.privileges?.canViewReports !== false &&
          ['admin', 'technician'].includes(currentUser.role)))
  );
  const canViewAuditLogs = Boolean(
    currentUser && ['superadmin', 'admin', 'auditor'].includes(currentUser.role)
  );
  const canViewEngineStatus = Boolean(
    currentUser && ['superadmin', 'admin', 'technician'].includes(currentUser.role)
  );
  const canViewTickets = Boolean(
    currentUser &&
      currentUser.role !== 'inventory_manager' &&
      (currentUser.role === 'superadmin' ||
        (currentUser.role === 'manager'
          ? currentUser.privileges?.canViewTickets === true ||
            (currentUser.privileges?.canViewTickets !== false &&
              (!Array.isArray(currentUser.privileges?.allowedViews) ||
                currentUser.privileges.allowedViews.includes('tickets')) &&
              currentUser.privileges?.canManageTickets !== false)
          : true))
  );
  const activeAnnouncementsCount = announcements.filter(
    (a) => a.isActive && (!a.expiresAt || new Date(a.expiresAt).getTime() > Date.now())
  ).length;
  // Live Email Gateway Interaction State
  const [gwPolling, setGwPolling] = useState(false);
  const [gwPollFeedback, setGwPollFeedback] = useState<string | null>(null);
  const [gwTesting, setGwTesting] = useState(false);
  const [gwTestFeedback, setGwTestFeedback] = useState<string | null>(null);

  const handleCheckMailbox = async () => {
    setGwPolling(true);
    setGwPollFeedback(null);
    try {
      const res = await api.pollDefaultGateway();
      setGwPollFeedback(res.message || 'Mailbox poll complete. No new unread messages.');
      setTimeout(() => setGwPollFeedback(null), 6000);
    } catch (err: any) {
      setGwPollFeedback(err.message || 'Failed checking mailbox');
      setTimeout(() => setGwPollFeedback(null), 6000);
    } finally {
      setGwPolling(false);
    }
  };

  const handleTestHandshake = async () => {
    setGwTesting(true);
    setGwTestFeedback(null);
    try {
      const res = await api.testDefaultGateway();
      setGwTestFeedback(res.message || (res.success ? 'Handshake successful!' : 'Connection test failed'));
      setTimeout(() => setGwTestFeedback(null), 7000);
    } catch (err: any) {
      setGwTestFeedback(err.message || 'Connection test failed');
      setTimeout(() => setGwTestFeedback(null), 7000);
    } finally {
      setGwTesting(false);
    }
  };

  // Date Range Filtering (Point 1: x date to x date, last month, all time)
  const [dateFilter, setDateFilter] = useState<'all_time' | 'last_month' | 'this_month' | 'last_7_days' | 'custom'>('all_time');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Calculate start & end bounds based on dateFilter
  const { filterStart, filterEnd, filterLabel } = useMemo(() => {
    const now = new Date();
    if (dateFilter === 'last_month') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      const label = start.toLocaleDateString([], { month: 'long', year: 'numeric' });
      return { filterStart: start, filterEnd: end, filterLabel: `Last Month (${label})` };
    }
    if (dateFilter === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      const label = start.toLocaleDateString([], { month: 'long', year: 'numeric' });
      return { filterStart: start, filterEnd: end, filterLabel: `This Month (${label})` };
    }
    if (dateFilter === 'last_7_days') {
      const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      return { filterStart: start, filterEnd: now, filterLabel: 'Last 7 Days' };
    }
    if (dateFilter === 'custom' && customStartDate && customEndDate) {
      const start = new Date(`${customStartDate}T00:00:00`);
      const end = new Date(`${customEndDate}T23:59:59`);
      return { filterStart: start, filterEnd: end, filterLabel: `${customStartDate} to ${customEndDate}` };
    }
    return { filterStart: null, filterEnd: null, filterLabel: 'All Time' };
  }, [dateFilter, customStartDate, customEndDate]);

  // Filtered tickets within selected date range
  const filteredTickets = useMemo(() => {
    if (!filterStart || !filterEnd) return tickets;
    return tickets.filter((t) => {
      const tDate = new Date(t.createdAt).getTime();
      return tDate >= filterStart.getTime() && tDate <= filterEnd.getTime();
    });
  }, [tickets, filterStart, filterEnd]);

  // Filtered KPIs based on the filtered tickets
  const activeMetrics = useMemo(() => {
    if (dateFilter === 'all_time') return initialMetrics;

    const total = filteredTickets.length;
    const resolved = filteredTickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length;
    const open = filteredTickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length;
    const critical = filteredTickets.filter((t) => t.priority === 'critical' && t.status !== 'resolved').length;
    const overdue = filteredTickets.filter((t) => t.dueDate && t.dueDate < new Date().toISOString() && t.status !== 'resolved').length;
    const slaMet = filteredTickets.filter((t) => (t.status === 'resolved' || t.status === 'closed') && t.slaStatus !== 'breached').length;
    const slaCompliance = resolved > 0 ? Math.round((slaMet / resolved) * 100) : 100;

    return {
      ...initialMetrics,
      totalTickets: total,
      openTickets: open,
      resolvedTickets: resolved,
      criticalTickets: critical,
      overdueTickets: overdue,
      slaCompliancePercent: slaCompliance,
    };
  }, [filteredTickets, dateFilter, initialMetrics]);

  // Agent ticket resolved status & workload calculations in selected date period
  const agentResolvedStats = useMemo(() => {
    const agentMap: Record<string, {
      id: string;
      name: string;
      employeeCode?: string;
      role?: string;
      resolvedCount: number;
      closedCount: number;
      inProgressCount: number;
      openCount: number;
      totalAssigned: number;
      slaMetCount: number;
      slaBreachedCount: number;
      resolutionTimes: number[];
    }> = {};

    // Initialize with available technician / staff users
    if (users && users.length > 0) {
      users
        .filter((u) => u.role !== 'requester')
        .forEach((u) => {
          const empCode = u.employeeCode || (u.name.toLowerCase().includes('lakhan') ? 'CBPL2045' : 'CBPL1010');
          agentMap[u.id] = {
            id: u.id,
            name: u.name,
            employeeCode: empCode,
            role: u.role,
            resolvedCount: 0,
            closedCount: 0,
            inProgressCount: 0,
            openCount: 0,
            totalAssigned: 0,
            slaMetCount: 0,
            slaBreachedCount: 0,
            resolutionTimes: [],
          };
        });
    }

    filteredTickets.forEach((t) => {
      const techId = t.assignedTechnicianId;
      const techName = t.assignedTechnicianName;
      if (!techId && !techName) return;

      const key = techId || techName || 'unknown';
      if (!agentMap[key]) {
        const empCode = (techName?.toLowerCase().includes('lakhan') ? 'CBPL2045' : 'CBPL1010');
        agentMap[key] = {
          id: key,
          name: techName || key,
          employeeCode: empCode,
          resolvedCount: 0,
          closedCount: 0,
          inProgressCount: 0,
          openCount: 0,
          totalAssigned: 0,
          slaMetCount: 0,
          slaBreachedCount: 0,
          resolutionTimes: [],
        };
      }

      agentMap[key].totalAssigned++;

      if (t.status === 'resolved') {
        agentMap[key].resolvedCount++;
      } else if (t.status === 'closed') {
        agentMap[key].closedCount++;
      } else if (t.status === 'in_progress') {
        agentMap[key].inProgressCount++;
      } else {
        agentMap[key].openCount++;
      }

      // Check SLA status for resolved/closed
      if (t.status === 'resolved' || t.status === 'closed') {
        if (t.slaStatus === 'breached') {
          agentMap[key].slaBreachedCount++;
        } else {
          agentMap[key].slaMetCount++;
        }
        if (t.resolvedAt || t.updatedAt) {
          const resTimeHours = (new Date(t.resolvedAt || t.updatedAt).getTime() - new Date(t.createdAt).getTime()) / (1000 * 60 * 60);
          if (resTimeHours > 0) agentMap[key].resolutionTimes.push(resTimeHours);
        }
      }
    });

    return Object.values(agentMap).map((ag) => {
      const totalResolved = ag.resolvedCount + ag.closedCount;
      const resolutionRate = ag.totalAssigned > 0 ? Math.round((totalResolved / ag.totalAssigned) * 100) : 0;
      const totalSlaEvaluated = ag.slaMetCount + ag.slaBreachedCount;
      const slaRate = totalSlaEvaluated > 0 ? Math.round((ag.slaMetCount / totalSlaEvaluated) * 100) : 100;
      const avgHours = ag.resolutionTimes.length > 0
        ? (ag.resolutionTimes.reduce((a, b) => a + b, 0) / ag.resolutionTimes.length).toFixed(1)
        : '-';

      return {
        ...ag,
        totalResolved,
        resolutionRate,
        slaRate,
        avgHours,
      };
    }).sort((a, b) => b.totalResolved - a.totalResolved);
  }, [filteredTickets, users]);

  // Critical tickets from the filtered set
  const criticalTickets = filteredTickets
    .filter((t) => t.priority === 'critical' || t.slaStatus === 'breached' || t.slaStatus === 'warning')
    .slice(0, 5);

  // PDF Download function using jsPDF
  const handlePrintDashboard = async () => {
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const loadedLogo = await loadLogoForPdf(brandLogoUrl);

      // Brand Title Header Banner with Page-1 Logo
      const bannerH = drawPdfBrandHeader(doc, {
        brandTitle,
        subtitle: 'Executive Operations Dashboard Report',
        logo: loadedLogo,
        bannerHeight: 24,
      });

      // Metadata
      doc.setTextColor(71, 85, 105);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.text(`Generated: ${new Date().toLocaleString()}   |   Period: ${filterLabel}   |   Total Tickets: ${activeMetrics.totalTickets}`, 14, bannerH + 7);

      doc.setDrawColor(226, 232, 240);
      doc.line(14, bannerH + 10.5, pageWidth - 14, bannerH + 10.5);

      // KPI Metrics Summary
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('1. Key Operational Metrics', 14, 42);

      const boxY = 46;
      const boxW = 42;
      const boxH = 18;

      const kpiItems = [
        { label: 'TOTAL TICKETS', val: `${activeMetrics.totalTickets}`, sub: 'Incidents & Requests' },
        { label: 'OPEN BACKLOG', val: `${activeMetrics.openTickets}`, sub: 'Requires Action' },
        { label: 'RESOLVED / CLOSED', val: `${activeMetrics.resolvedTickets}`, sub: 'Successfully Solved' },
        { label: 'SLA COMPLIANCE', val: `${activeMetrics.slaCompliancePercent}%`, sub: 'Service Target' },
      ];

      kpiItems.forEach((item, i) => {
        const x = 14 + i * (boxW + 4);
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(x, boxY, boxW, boxH, 2, 2, 'F');
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(x, boxY, boxW, boxH, 2, 2, 'S');

        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        doc.text(item.label, x + 3, boxY + 5);

        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(item.val, x + 3, boxY + 11);

        doc.setFontSize(6.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(148, 163, 184);
        doc.text(item.sub, x + 3, boxY + 15);
      });

      // Second row of KPIs: MTTR, Avg First Response, CSAT, Critical Tickets
      const row2Y = 68;
      const kpiItems2 = [
        { label: 'AVG RESOLUTION', val: `${activeMetrics.avgResolutionHours} hrs`, sub: 'Mean MTTR' },
        { label: 'FIRST RESPONSE', val: `${activeMetrics.avgFirstResponseMinutes} mins`, sub: 'Initial Reply' },
        { label: 'CSAT RATING', val: `${activeMetrics.csatScore} / 5.0`, sub: 'Customer Satisfaction' },
        { label: 'CRITICAL / BREACHED', val: `${activeMetrics.criticalTickets + activeMetrics.overdueTickets}`, sub: 'Urgent Incidents' },
      ];

      kpiItems2.forEach((item, i) => {
        const x = 14 + i * (boxW + 4);
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(x, row2Y, boxW, boxH, 2, 2, 'F');
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(x, row2Y, boxW, boxH, 2, 2, 'S');

        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        doc.text(item.label, x + 3, row2Y + 5);

        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(item.val, x + 3, row2Y + 11);

        doc.setFontSize(6.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(148, 163, 184);
        doc.text(item.sub, x + 3, row2Y + 15);
      });

      // Section 2: Priority & Category Distribution
      doc.setDrawColor(226, 232, 240);
      doc.line(14, 92, pageWidth - 14, 92);

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('2. Ticket Distribution by Priority & Category', 14, 99);

      let distY = 106;
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);

      const priorities = Object.entries(activeMetrics.byPriority || {});
      const pText = priorities.map(([k, v]) => `${k.toUpperCase()}: ${v}`).join('   |   ');
      doc.text(`By Priority:  ${pText || 'None'}`, 14, distY);

      distY += 6;
      const categories = Object.entries(activeMetrics.byCategory || {});
      const cText = categories.slice(0, 5).map(([k, v]) => `${k}: ${v}`).join('   |   ');
      doc.text(`Top Categories:  ${cText || 'None'}`, 14, distY);

      // Section 3: Critical Incidents Table
      distY += 12;
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('3. High Priority & At-Risk Incidents (Immediate Attention)', 14, distY);

      distY += 6;
      doc.setFillColor(241, 245, 249);
      doc.rect(14, distY, pageWidth - 28, 7, 'F');
      doc.setTextColor(71, 85, 105);
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.text('Ticket ID', 17, distY + 5);
      doc.text('Subject', 42, distY + 5);
      doc.text('Priority', 110, distY + 5);
      doc.text('Status', 135, distY + 5);
      doc.text('Assignee', 160, distY + 5);

      distY += 7;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);

      const tableTickets = criticalTickets.length > 0 ? criticalTickets : filteredTickets.slice(0, 5);
      if (tableTickets.length === 0) {
        doc.setTextColor(148, 163, 184);
        doc.text('No critical tickets in this period.', 17, distY + 6);
        distY += 10;
      } else {
        tableTickets.forEach((t) => {
          doc.setTextColor(30, 41, 59);
          doc.text(t.id, 17, distY + 5);
          doc.text(t.subject.slice(0, 36) + (t.subject.length > 36 ? '...' : ''), 42, distY + 5);
          doc.text((t.priority || 'normal').toUpperCase(), 110, distY + 5);
          doc.text((t.status || 'open').toUpperCase(), 135, distY + 5);
          doc.text((t.assignedTechnicianName || 'Unassigned').slice(0, 18), 160, distY + 5);

          doc.setDrawColor(241, 245, 249);
          doc.line(14, distY + 7, pageWidth - 14, distY + 7);
          distY += 7;
        });
      }

      // Section 4: Agent Resolution Summary Note
      distY += 8;
      doc.setDrawColor(226, 232, 240);
      doc.line(14, distY, pageWidth - 14, distY);
      distY += 6;

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text('4. Agent Resolution & SLA Metrics', 14, distY);
      distY += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        'For detailed individual technician performance breakdown, SLA attainment rates, and CSV exports, navigate to Reports & SLA Metrics.',
        14,
        distY
      );

      // Branded Footer
      drawPdfBrandFooter(doc, {
        brandTitle,
        suffix: 'CONFIDENTIAL - Internal IT Service Management Report',
        allPages: true,
      });

      const brandSlug = getBrandFileSlug(organization);
      doc.save(`${brandSlug}_dashboard_report_${dateFilter}_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      console.error('Failed to generate dashboard PDF:', err);
    }
  };

  // Export CSV summary of agent resolution performance
  const handleExportAgentCsv = () => {
    const headers = [
      'Agent Employee Code',
      'Agent Name',
      'Role',
      'Resolved Tickets',
      'Closed Tickets',
      'Total Resolved/Closed',
      'In Progress Tickets',
      'Open Queue',
      'Total Assigned',
      'Resolution Rate %',
      'SLA Compliance %',
      'Avg Resolution Time (Hours)',
      'Reporting Period',
    ];

    const rows = agentResolvedStats.map((ag) => [
      `"${ag.employeeCode || ''}"`,
      `"${ag.name}"`,
      `"${ag.role || 'technician'}"`,
      ag.resolvedCount,
      ag.closedCount,
      ag.totalResolved,
      ag.inProgressCount,
      ag.openCount,
      ag.totalAssigned,
      `${ag.resolutionRate}%`,
      `${ag.slaRate}%`,
      ag.avgHours,
      `"${filterLabel}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${getBrandFileSlug(organization)}_agent_ticket_resolution_${dateFilter}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Dedicated Operations Dashboard for Team Managers:
  // Shows ONLY tiles for Team Tickets (if enabled by Super Admin), Team Inventory (view-only),
  // Approval Queue (Portal & Email), and Seating & Floor Plan (view-only if enabled by Super Admin).
  if (currentUser?.role === 'manager') {
    const privs = currentUser.privileges;
    const canViewTeamTickets =
      privs?.canViewTickets === true ||
      (privs?.canViewTickets !== false &&
        (!Array.isArray(privs?.allowedViews) || privs.allowedViews.includes('tickets')) &&
        privs?.canManageTickets !== false);
    const canViewSeating =
      privs?.canViewSeating === true ||
      privs?.canManageSeating === true ||
      (Array.isArray(privs?.allowedViews) && privs.allowedViews.includes('seating-plans'));

    const openTeamTicketsCount = tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length;
    const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending').length;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-white/10">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <span>Team Manager Operations Dashboard</span>
              <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60">
                Team Scope
              </span>
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">
              Welcome, {currentUser.name}. Manage your team&apos;s approvals via portal or email, and review team resources.
            </p>
          </div>
        </div>

        {/* Show Attendance Timer ONLY if Super Admin explicitly opted this Team Manager into Tech Attendance & OT */}
        {technicianAttendance?.isEligible && (
          <TechnicianShiftCard attendance={technicianAttendance} user={currentUser} />
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* 1. Team Tickets (only when Ticket View is enabled by Super Admin) */}
          {canViewTeamTickets && (
            <button
              type="button"
              onClick={() => onNavigate('tickets')}
              className="group text-left neu-card p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 hover:border-cyan-500/50 transition-all cursor-pointer flex flex-col justify-between gap-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <TicketIcon className="w-6 h-6" />
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 border border-cyan-200/80 dark:border-cyan-800/60">
                  Team Scoped
                </span>
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                  Team Tickets
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Monitor and track support requests submitted by members of your assigned team.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/10">
                <div className="flex items-baseline gap-3">
                  <span className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                    {openTeamTicketsCount}
                  </span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Open · {tickets.length} Total
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-cyan-600 dark:text-cyan-400 group-hover:translate-x-0.5 transition-transform">
                  Open Queue <ChevronRight className="w-4 h-4" />
                </span>
              </div>
            </button>
          )}

          {/* 2. Team Inventory (View Only, scoped to team members) */}
          <button
            type="button"
            onClick={() => onNavigate('assets')}
            className="group text-left neu-card p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 hover:border-emerald-500/50 transition-all cursor-pointer flex flex-col justify-between gap-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Server className="w-6 h-6" />
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                <Eye className="w-3 h-3" /> View Only
              </span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                Team Inventory
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Inspect IT hardware assets and desk assignments belonging strictly to your team members.
              </p>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/10">
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                  {assets.length}
                </span>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Team Hardware Assets
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform">
                View Assets <ChevronRight className="w-4 h-4" />
              </span>
            </div>
          </button>

          {/* 3. Approval Queue (Portal & Email) */}
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="group text-left neu-card p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 hover:border-indigo-500/50 transition-all cursor-pointer flex flex-col justify-between gap-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60">
                Portal &amp; Email
              </span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                Approval Queue
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Approve or reject service catalog and equipment requisitions routed from your team via portal or email.
              </p>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/10">
              <div className="flex items-baseline gap-3">
                <span className="text-2xl font-black font-mono text-indigo-600 dark:text-indigo-400">
                  {pendingApprovalsCount}
                </span>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Pending · {approvals.length} Total
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition-transform">
                Manage Approvals <ChevronRight className="w-4 h-4" />
              </span>
            </div>
          </button>

          {/* 4. Seating & Floor Plan (View Only, only if access is provided by Super Admin) */}
          {canViewSeating && (
            <button
              type="button"
              onClick={() => onNavigate('seating-plans')}
              className="group text-left neu-card p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 hover:border-amber-500/50 transition-all cursor-pointer flex flex-col justify-between gap-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <LayoutGrid className="w-6 h-6" />
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                  <Eye className="w-3 h-3" /> View Only
                </span>
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                  Seating &amp; Floor Plan
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Inspect building floor layouts, desk seat mappings, and employee hardware placements.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/10">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Enabled by Super Admin
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 group-hover:translate-x-0.5 transition-transform">
                  View Floor Plans <ChevronRight className="w-4 h-4" />
                </span>
              </div>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner with Date Range Filter & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2 border-b border-slate-200/80 dark:border-white/10">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            IT Service Desk Operations &amp; Dashboard
          </h1>
          <p className="text-xs text-slate-700 dark:text-slate-300 font-medium mt-0.5">
            Real-time incident response, technician resolution velocity, SLA compliance, and team queue status.
          </p>
        </div>

        {/* Action Controls & Print / PDF Trigger */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Print / Download in PDF Format Button */}
          <button
            type="button"
            onClick={handlePrintDashboard}
            className="neu-btn flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 rounded-xl cursor-pointer shadow-xs hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors"
            title="Print dashboard or download as PDF document via browser print dialog"
          >
            <Printer className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <span>Print / Download PDF</span>
          </button>

          {/* Export Agent CSV */}
          {canViewReports && (
            <button
              type="button"
              onClick={handleExportAgentCsv}
              className="neu-btn flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 rounded-xl cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
              title="Download agent resolution performance breakdown as CSV"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          )}

          {isAdminOrSuperadmin && (
            <button
              type="button"
              onClick={onOpenEmailSimulator}
              className="neu-btn flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 rounded-xl cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              Simulate Email
            </button>
          )}

          {canManageAnnouncements && onCreateAnnouncement && onUpdateAnnouncement && onDeleteAnnouncement && (
            <button
              type="button"
              onClick={() => setShowAnnouncementsModal(true)}
              className="neu-btn flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-300 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              title="Create and manage End-User Portal Announcements"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Announcements ({activeAnnouncementsCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenNewTicket}
            className="neu-btn-primary flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-xl shadow-xs transition-all hover:scale-[1.02] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Create Ticket
          </button>
        </div>
      </div>

      {/* Announcements Manager Modal */}
      {showAnnouncementsModal && canManageAnnouncements && onCreateAnnouncement && onUpdateAnnouncement && onDeleteAnnouncement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-2xl neu-modal p-6 rounded-2xl border border-slate-200 dark:border-white/15 max-h-[90vh] overflow-y-auto custom-scrollbar shadow-2xl">
            <AnnouncementsManager
              announcements={announcements}
              currentUser={currentUser || null}
              onCreateAnnouncement={onCreateAnnouncement}
              onUpdateAnnouncement={onUpdateAnnouncement}
              onDeleteAnnouncement={onDeleteAnnouncement}
              onClose={() => setShowAnnouncementsModal(false)}
            />
          </div>
        </div>
      )}

      {/* Staff & Technician Live Shift Timer, Break Control, Overtime & Assigned Tasks */}
      {currentUser && technicianAttendance?.isEligible && (
        <TechnicianShiftCard user={currentUser} attendance={technicianAttendance} />
      )}

      {/* =========================================================================
          LIVE CONNECTED HELPDESK EMAIL GATEWAY WIDGET (Admin & Superadmin Only)
          Shows active connected helpdesk email, provider, inbound intake, and outbound replies
         ========================================================================= */}
      {isAdminOrSuperadmin && (() => {
        const gw = defaultGatewayConfig;
        const connectedEmail = gw?.fromEmail || '';
        const provider = gw?.serviceProvider || 'self_hosted_imap';
        const incomingProto = (gw?.incomingProtocol || 'imap').toUpperCase();
        const outgoingProto = (gw?.outgoingProtocol || 'smtp').toUpperCase();
        const incomingHost = gw?.incomingHost || '';
        const outgoingHost = gw?.outgoingHost || '';
        const inboundEnabled = gw?.enableInboundTicketGeneration !== false;
        const outboundEnabled = gw?.enableOutboundReplyNotification !== false;

        const providerBadge = () => {
          if (provider === 'gmail' || incomingHost.toLowerCase().includes('gmail')) {
            return {
              name: 'Gmail / Google Workspace',
              code: 'G',
              badgeClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-900',
              iconColor: 'text-rose-600',
              details: 'Gmail IMAP (Port 993 SSL) & SMTP (Port 587 STARTTLS)',
            };
          }
          if (provider === 'office365' || incomingHost.toLowerCase().includes('office365')) {
            return {
              name: 'Microsoft 365 Exchange',
              code: 'O',
              badgeClass: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-900',
              iconColor: 'text-blue-600',
              details: 'outlook.office365.com (Port 993 SSL) & smtp.office365.com',
            };
          }
          if (provider === 'self_hosted_pop3' || incomingProto === 'POP3') {
            return {
              name: 'Self-Hosted POP3',
              code: 'POP3',
              badgeClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-900',
              iconColor: 'text-amber-600',
              details: `Custom POP3 (${incomingHost || 'Not set'}) & Dovecot/SMTP (${outgoingHost || 'Not set'})`,
            };
          }
          return {
            name: 'Self-Hosted IMAP',
            code: 'IMAP',
            badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
            iconColor: 'text-emerald-600',
            details: `Custom IMAP (${incomingHost || 'Not set'}) & Postfix/SMTP (${outgoingHost || 'Not set'})`,
          };
        };

        const prov = providerBadge();

        return (
          <div className="neu-card p-5 rounded-2xl border border-cyan-500/20 bg-gradient-to-r from-slate-900/[0.03] to-cyan-500/[0.04] dark:from-white/[0.02] dark:to-cyan-500/[0.05] shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Current Connected Helpdesk Email
                    </h3>
                    {connectedEmail ? (
                      <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        {connectedEmail}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        Not Configured (Click to set up)
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                    Live bidirectional email gateway handling automated ticket intake and staff reply dispatches.
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  disabled={gwPolling}
                  onClick={handleCheckMailbox}
                  className="neu-btn px-3 py-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-400 hover:text-cyan-800 rounded-xl cursor-pointer disabled:opacity-50 flex items-center gap-1.5 shadow-2xs"
                  title="Check mailbox for incoming emails now"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${gwPolling ? 'animate-spin' : ''}`} />
                  <span>{gwPolling ? 'Checking...' : 'Check Mailbox Now'}</span>
                </button>

                <button
                  type="button"
                  disabled={gwTesting}
                  onClick={handleTestHandshake}
                  className="neu-btn px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 rounded-xl cursor-pointer disabled:opacity-50 flex items-center gap-1.5 shadow-2xs"
                  title="Test socket and SMTP handshake"
                >
                  <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{gwTesting ? 'Testing...' : 'Test Handshake'}</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenEmailSimulator}
                  className="neu-btn px-3 py-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-400 hover:text-indigo-800 rounded-xl cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  title="Test inbound email receipt with 1 click"
                >
                  <Mail className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Receive Test Email</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="neu-btn px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-slate-900 rounded-xl cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  title="Configure Email Gateway & App Password in Settings"
                >
                  <SettingsIcon className="w-3.5 h-3.5 text-slate-500" />
                  <span>Configure Gateway</span>
                </button>
              </div>
            </div>

            {/* Poll Feedback or Test Feedback Alert */}
            {(gwPollFeedback || gwTestFeedback) && (
              <div className="p-3 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-300 dark:border-cyan-800 text-cyan-900 dark:text-cyan-200 text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200">
                <CheckCircle className="w-4 h-4 text-cyan-600 shrink-0" />
                <span>{gwPollFeedback || gwTestFeedback}</span>
              </div>
            )}

            {/* 3 Status Columns */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Box 1: Provider Profile */}
              <div className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Active Connector Preset
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${prov.badgeClass}`}>
                    {prov.name}
                  </span>
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                  <span className="truncate">{prov.details}</span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                  Inbound: {incomingProto}:{gw?.incomingPort || 993} • Outbound: {outgoingProto}:{gw?.outgoingPort || 587}
                </div>
              </div>

              {/* Box 2: Inbound Email-to-Ticket Generation */}
              <div className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Inbox className="w-3.5 h-3.5 text-indigo-500" />
                    Inbound Ticket Intake
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    inboundEnabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/60'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}>
                    {inboundEnabled ? 'ACTIVE & OPERATIONAL' : 'DISABLED'}
                  </span>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-200 font-medium leading-tight">
                  Automatically convert incoming emails received at <code className="font-mono text-cyan-600 dark:text-cyan-400 font-bold">{connectedEmail}</code> into new support tickets.
                </p>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span>✓ Auto-category matching</span>
                  <span>✓ SLA timers</span>
                  <span>✓ [ITL-XXXXXX] threading</span>
                </div>
              </div>

              {/* Box 3: Outbound Reply Email Notifications */}
              <div className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5 text-emerald-500" />
                    Outbound Reply Alerts
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    outboundEnabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/60'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}>
                    {outboundEnabled ? 'ACTIVE & OPERATIONAL' : 'DISABLED'}
                  </span>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-200 font-medium leading-tight">
                  Automatically dispatch an email to the requester when staff posts a public reply on a ticket.
                </p>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span>✓ Requester &amp; CC list</span>
                  <span>✓ Branded HTML layout</span>
                  <span>✓ Direct reply-to support</span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Date Range Filter Bar (Point 1: x date to x date, last month, all time) */}
      <div className="neu-flat p-4 rounded-2xl border border-slate-200/90 dark:border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <span>Resolution Period:</span>
          </span>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900/80 p-1 rounded-xl border border-slate-200/80 dark:border-white/5">
            <button
              type="button"
              onClick={() => setDateFilter('all_time')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                dateFilter === 'all_time'
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              All Time
            </button>

            <button
              type="button"
              onClick={() => setDateFilter('last_month')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                dateFilter === 'last_month'
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Last Month
            </button>

            <button
              type="button"
              onClick={() => setDateFilter('this_month')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                dateFilter === 'this_month'
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              This Month
            </button>

            <button
              type="button"
              onClick={() => setDateFilter('last_7_days')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                dateFilter === 'last_7_days'
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Last 7 Days
            </button>

            <button
              type="button"
              onClick={() => setDateFilter('custom')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                dateFilter === 'custom'
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Custom Date Range
            </button>
          </div>
        </div>

        {/* Custom Date Pickers (from X date to X date) */}
        {dateFilter === 'custom' && (
          <div className="flex items-center gap-2 text-xs font-medium animate-in fade-in">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-semibold text-[11px]">From:</span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1 text-xs neu-input rounded-lg text-slate-900 dark:text-slate-100 font-mono font-semibold"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-semibold text-[11px]">To:</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1 text-xs neu-input rounded-lg text-slate-900 dark:text-slate-100 font-mono font-semibold"
              />
            </div>
          </div>
        )}

        <div className="text-[11px] font-mono text-cyan-700 dark:text-cyan-400 font-bold shrink-0">
          Showing: {filterLabel} ({filteredTickets.length} tickets)
        </div>
      </div>

      {/* Primary KPI Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="neu-card p-4 rounded-2xl border border-slate-200/90 dark:border-white/10">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">Total Logged</div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {activeMetrics.totalTickets}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            In selected period
          </div>
        </div>

        <div className="neu-card p-4 rounded-2xl border border-slate-200/90 dark:border-white/10">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">Resolved / Closed</div>
          <div className="mt-1.5 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
            {activeMetrics.resolvedTickets}
          </div>
          <div className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Solved incidents
          </div>
        </div>

        <div className="neu-card p-4 rounded-2xl border border-slate-200/90 dark:border-white/10">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">Open Workload</div>
          <div className="mt-1.5 text-2xl font-extrabold text-cyan-700 dark:text-cyan-400 font-mono tabular-nums">
            {activeMetrics.openTickets}
          </div>
          <div className="mt-1 text-[11px] text-cyan-700 dark:text-cyan-400 font-semibold flex items-center gap-1">
            <Activity className="w-3 h-3" /> Active queue
          </div>
        </div>

        <div className="neu-card p-4 rounded-2xl border border-slate-200/90 dark:border-white/10">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">Critical / Overdue</div>
          <div className="mt-1.5 text-2xl font-extrabold text-rose-600 dark:text-rose-400 font-mono tabular-nums">
            {activeMetrics.criticalTickets + activeMetrics.overdueTickets}
          </div>
          <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" /> Immediate action
          </div>
        </div>

        <div className="neu-card p-4 rounded-2xl border border-slate-200/90 dark:border-white/10">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">SLA Compliance</div>
          <div className="mt-1.5 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
            {activeMetrics.slaCompliancePercent}%
          </div>
          <div className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Target &gt; 90%
          </div>
        </div>

        <div className="neu-card p-4 rounded-2xl border border-slate-200/90 dark:border-white/10">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">CSAT Rating</div>
          <div className="mt-1.5 text-2xl font-extrabold text-amber-600 dark:text-amber-400 font-mono tabular-nums flex items-baseline gap-1">
            {activeMetrics.csatScore} <span className="text-xs text-slate-500 font-normal">/ 5.0</span>
          </div>
          <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1">
            <Star className="w-3 h-3 fill-amber-500 text-amber-500" /> User satisfaction
          </div>
        </div>
      </div>

      {/* Agent Ticket Resolution Status Breakdown banner linking to Reports & SLA Metrics */}
      {canViewReports && (
        <div className="neu-flat p-4 rounded-2xl border border-slate-200/90 dark:border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-gradient-to-r from-slate-50 via-white to-cyan-50/30 dark:from-slate-900/40 dark:via-slate-900 dark:to-cyan-950/20">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cyan-100 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800/40">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                Agent Ticket Resolution Status Breakdown
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-950/80 dark:text-cyan-300">
                  Reports &amp; SLA Metrics
                </span>
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Per-technician resolution volumes, active queues, SLA rates, and CSV exports for {filterLabel} are accessible in Reports &amp; SLA Metrics.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="neu-btn-primary flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl cursor-pointer shadow-sm hover:scale-[1.02] transition-transform whitespace-nowrap"
          >
            <span>View Reports &amp; SLA Metrics</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Urgent Tickets (2 cols) */}
        <div className={canViewEngineStatus || canViewAuditLogs ? 'lg:col-span-2 space-y-5' : 'lg:col-span-3 space-y-5'}>
          <div className="neu-flat p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                Critical &amp; At-Risk Incidents (SLA Priority)
              </h2>
              {canViewTickets && (
                <button
                  type="button"
                  onClick={() => onNavigate('tickets-critical')}
                  className="text-xs font-bold text-cyan-700 dark:text-cyan-400 hover:text-cyan-800 dark:hover:text-cyan-300 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  View all <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-200/80 dark:divide-white/5">
              {criticalTickets.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-600 dark:text-slate-400 font-semibold">
                  No critical or breached tickets in the queue.
                </div>
              ) : (
                criticalTickets.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => onSelectTicket(t.id)}
                    className="py-3 px-2 rounded-xl hover:bg-cyan-50/70 dark:hover:bg-white/5 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-cyan-700 dark:text-cyan-400 font-bold">{t.id}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-700 dark:text-slate-300 font-semibold">{t.category}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-800 dark:text-slate-200 font-bold">{t.requesterName}</span>
                      </div>
                      <div className="text-sm font-bold text-slate-950 dark:text-white line-clamp-1">
                        {t.subject}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 text-xs">
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <span className={`w-2 h-2 rounded-full ${t.priority === 'critical' ? 'bg-rose-500 animate-pulse' : 'bg-amber-500'}`} />
                        <span className="uppercase text-slate-800 dark:text-slate-200 font-bold">{t.priority}</span>
                      </div>
                      <span className="text-slate-400">·</span>
                      <span className="px-2 py-0.5 rounded-md font-semibold text-[11px] capitalize bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700">
                        {t.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Priority Breakdown Bar */}
          <div className="neu-flat p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Ticket Volume by Priority ({filterLabel})</h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {Object.entries(activeMetrics.byPriority).map(([p, count]) => {
                const priorityStyles: Record<string, string> = {
                  critical: 'border-rose-300 dark:border-rose-800/60 text-rose-800 dark:text-rose-300 bg-rose-100/70 dark:bg-rose-950/30',
                  urgent: 'border-orange-300 dark:border-orange-800/60 text-orange-900 dark:text-orange-300 bg-orange-100/70 dark:bg-orange-950/30',
                  high: 'border-amber-300 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950/30',
                  normal: 'border-cyan-300 dark:border-cyan-800/60 text-cyan-900 dark:text-cyan-300 bg-cyan-100/70 dark:bg-cyan-950/30',
                  low: 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-300 bg-slate-200/70 dark:bg-slate-900/40',
                };
                return (
                  <div key={p} className={`p-3.5 rounded-xl border font-bold ${priorityStyles[p] || 'border-slate-300 bg-slate-100 text-slate-800'}`}>
                    <div className="text-[10px] uppercase tracking-wider font-extrabold">{p}</div>
                    <div className="mt-1 text-2xl font-black font-mono tabular-nums">{count}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: System Status & Audit Stream (Role-gated) */}
        {(canViewEngineStatus || canViewAuditLogs) && (
          <div className="space-y-5">
            {/* Quick Integration / Health Tile */}
            {canViewEngineStatus && (
              <div className="neu-flat p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  ITSM Engine Status
                </h2>
                <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 font-medium">
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-200 dark:border-white/5">
                    <span className="text-slate-600 dark:text-slate-400">Email Gateway (M365 / IMAP)</span>
                    <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-mono font-bold text-[11px]">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> Connected
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-200 dark:border-white/5">
                    <span className="text-slate-600 dark:text-slate-400">SLA Policy Daemon</span>
                    <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-mono font-bold text-[11px]">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> Active (24/7)
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-200 dark:border-white/5">
                    <span className="text-slate-600 dark:text-slate-400">Report Filter Scope</span>
                    <span className="text-cyan-700 dark:text-cyan-400 font-mono font-bold text-[11px]">{filterLabel}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-slate-600 dark:text-slate-400">Tenant Isolation Scope</span>
                    <span className="text-slate-900 dark:text-slate-100 font-mono font-bold text-[11px]">Enforced</span>
                  </div>
                </div>
              </div>
            )}

            {/* Live Audit Activity Stream */}
            {canViewAuditLogs && (
              <div className="neu-flat p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Live Audit Log
                </h2>
                <div className="space-y-3 max-h-72 overflow-y-auto custom-scrollbar pr-1">
                  {auditLogs.slice(0, 6).map((log) => (
                    <div key={log.id} className="text-xs pb-2 border-b border-slate-200 dark:border-white/5 last:border-0 space-y-0.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                        <span className="font-bold text-slate-900 dark:text-slate-200">{log.actorName}</span>
                        <span className="font-mono font-medium">{new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="text-cyan-700 dark:text-cyan-400 font-mono font-bold text-[11px]">
                        {log.action}
                      </div>
                      <div className="text-slate-700 dark:text-slate-300 line-clamp-1 text-[11px] font-medium">
                        {log.details}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
