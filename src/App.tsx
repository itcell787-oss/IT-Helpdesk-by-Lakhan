import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ShieldCheck, ShieldAlert, RotateCw, X, Ticket as TicketIcon, Bell, RefreshCw, LayoutGrid } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { TicketListView } from './components/TicketListView';
import { TicketDetailView } from './components/TicketDetailView';
import { PortalView } from './components/PortalView';
import { AssetListView } from './components/AssetListView';
import { SeatingPlanView } from './components/SeatingPlanView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { ServiceCatalogView } from './components/ServiceCatalogView';
import { ApprovalsView } from './components/ApprovalsView';
import { ReportsView } from './components/ReportsView';
import { EmailChannelsView } from './components/EmailChannelsView';
import { SettingsView } from './components/SettingsView';
import { SuperadminView } from './components/SuperadminView';
import { SuperadminLiveUsersPanel } from './components/SuperadminLiveUsersPanel';
import { NewTicketModal } from './components/NewTicketModal';
import { CommandPalette } from './components/CommandPalette';
import { AuthLoginModal } from './components/AuthLoginModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import {
  useTechnicianAttendance,
  TechnicianFirstLoginTimerModal,
  TechnicianRegularizationModal,
} from './components/TechnicianShiftTimer';
import { api, clearStoredSession, SESSION_REVOKED_EVENT } from './services/api';
import {
  Ticket,
  TicketComment,
  TaskItem,
  WorkLog,
  AuditLog,
  User,
  Organization,
  Asset,
  KnowledgeArticle,
  ServiceCatalogItem,
  ApprovalRequest,
  CustomFieldDefinition,
  SlaPolicy,
  AutomationRule,
  EmailChannel,
  MailboxConnectionConfig,
  DefaultEmailGatewayConfig,
  PortalAnnouncement,
  AnnouncementSeverity,
} from './types';

const fallbackGateway: DefaultEmailGatewayConfig = {
  incomingProtocol: 'imap',
  incomingHost: '',
  incomingPort: 993,
  incomingSecurity: 'ssl',
  incomingUsername: '',
  outgoingProtocol: 'smtp',
  outgoingHost: '',
  outgoingPort: 587,
  outgoingSecurity: 'starttls',
  outgoingUsername: '',
  fromName: 'IT Helpdesk Support',
  fromEmail: '',
  replyToEmail: '',
  subjectPrefix: '[ITL-{{ticketId}}]',
  status: 'disconnected',
  lastPollStatus: 'Not configured',
};

export default function App() {
  // Theme state
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('it_helpdesk_theme') !== 'light';
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('it_helpdesk_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('it_helpdesk_theme', 'light');
    }
  }, [isDark]);

  const toggleTheme = () => setIsDark((prev) => !prev);

  // Application Data States
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [availableUsers, setAvailableUsers] = useState<User[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [knowledgeArticles, setKnowledgeArticles] = useState<KnowledgeArticle[]>([]);
  const [serviceCatalog, setServiceCatalog] = useState<ServiceCatalogItem[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [slaPolicies, setSlaPolicies] = useState<SlaPolicy[]>([]);
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>([]);
  const [emailChannels, setEmailChannels] = useState<EmailChannel[]>([]);
  const [adminMailboxes, setAdminMailboxes] = useState<MailboxConnectionConfig[]>([]);
  const [defaultGateway, setDefaultGateway] = useState<DefaultEmailGatewayConfig | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [metrics, setMetrics] = useState<any>(null);
  const [superadminStats, setSuperadminStats] = useState<any>(null);
  const [systemSettings, setSystemSettings] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<PortalAnnouncement[]>([]);
  const defaultCurrency = systemSettings?.defaultCurrency || organization?.systemSettings?.defaultCurrency || '₹';

  // Active View Navigation - Persisted in sessionStorage and localStorage so browser refresh never kicks staff to portal
  const [activeView, setActiveViewState] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('active_view') || localStorage.getItem('it_helpdesk_active_view');
      if (saved) return saved;
    } catch {}
    return 'portal';
  });
  const setActiveView = (view: string) => {
    setActiveViewState(view);
    try {
      sessionStorage.setItem('active_view', view);
      localStorage.setItem('it_helpdesk_active_view', view);
    } catch {}
  };

  const [portalInitialTab, setPortalInitialTabState] = useState<'home' | 'submit' | 'my-tickets' | 'kb' | 'register' | 'my-assets' | 'catalog-status'>(() => {
    try {
      const saved = sessionStorage.getItem('portal_initial_tab');
      if (saved) return saved as any;
    } catch {}
    return 'home';
  });
  const setPortalInitialTab = (tab: any) => {
    setPortalInitialTabState(tab);
    try {
      sessionStorage.setItem('portal_initial_tab', tab);
    } catch {}
  };

  const [selectedTicketId, setSelectedTicketIdState] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('selected_ticket_id') || null;
    } catch {}
    return null;
  });
  const setSelectedTicketId = (id: string | null) => {
    setSelectedTicketIdState(id);
    try {
      if (id) {
        sessionStorage.setItem('selected_ticket_id', id);
      } else {
        sessionStorage.removeItem('selected_ticket_id');
      }
    } catch {}
  };
  const [initialAuthLoaded, setInitialAuthLoaded] = useState<boolean>(false);
  const [ticketDetailData, setTicketDetailData] = useState<{
    ticket: Ticket;
    comments: TicketComment[];
    tasks: TaskItem[];
    workLogs: WorkLog[];
    auditLogs: AuditLog[];
  } | null>(null);

  // UI state & Separate Login Modal state
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isTicketWorkspaceMaximized, setIsTicketWorkspaceMaximized] = useState(false);
  const [isNewTicketOpen, setIsNewTicketOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [loginModalPortalType, setLoginModalPortalType] = useState<'user' | 'admin'>('user');
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isMandatoryPasswordResetOpen, setIsMandatoryPasswordResetOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Auto-exit maximize mode if user navigates outside ticket views, and allow Esc to restore
  useEffect(() => {
    const ticketViews = ['tickets', 'tickets-my', 'tickets-unassigned', 'tickets-critical', 'ticket-detail'];
    if (!ticketViews.includes(activeView) && isTicketWorkspaceMaximized) {
      setIsTicketWorkspaceMaximized(false);
    }
  }, [activeView, isTicketWorkspaceMaximized]);

  useEffect(() => {
    if (!isTicketWorkspaceMaximized) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isNewTicketOpen && !isCommandPaletteOpen && !isLoginModalOpen) {
        setIsTicketWorkspaceMaximized(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isTicketWorkspaceMaximized, isNewTicketOpen, isCommandPaletteOpen, isLoginModalOpen]);

  // Real-time Ticket Generation Notification State
  const [showNewTicketNotification, setShowNewTicketNotification] = useState<boolean>(false);
  const [newTicketNotificationCount, setNewTicketNotificationCount] = useState<number>(0);
  const [pendingFreshTickets, setPendingFreshTickets] = useState<Ticket[] | null>(null);
  const [isRefreshingTickets, setIsRefreshingTickets] = useState(false);
  const knownTicketIdsRef = useRef<Set<string>>(new Set());

  const [firstLoginTimerDismissed, setFirstLoginTimerDismissed] = useState(false);
  const [liveOnlineUsersCount, setLiveOnlineUsersCount] = useState<number>(0);
  const forcedLogoutGuardRef = useRef<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  }, []);

  const handleForcedSessionEnd = useCallback(
    (reason?: string) => {
      if (forcedLogoutGuardRef.current) return;
      forcedLogoutGuardRef.current = true;
      clearStoredSession();
      try {
        sessionStorage.removeItem('settings_active_tab');
      } catch {}
      setCurrentUser(null);
      setIsNewTicketOpen(false);
      setSelectedTicketId(null);
      setFirstLoginTimerDismissed(false);
      setLiveOnlineUsersCount(0);
      setActiveView('portal');
      setPortalInitialTab('home');
      setIsLoginModalOpen(true);
      showToast(reason || 'Your session was ended by an administrator. Please sign in again.');
      setTimeout(() => {
        forcedLogoutGuardRef.current = false;
      }, 1500);
    },
    [showToast]
  );

  // Immediately sign out this tab whenever the server revokes/terminates the session (no manual refresh required)
  useEffect(() => {
    const onSessionRevoked = (evt: Event) => {
      const detail = (evt as CustomEvent<{ message?: string }>).detail;
      handleForcedSessionEnd(detail?.message);
    };
    window.addEventListener(SESSION_REVOKED_EVENT, onSessionRevoked);
    return () => {
      window.removeEventListener(SESSION_REVOKED_EVENT, onSessionRevoked);
    };
  }, [handleForcedSessionEnd]);

  // Keep authenticated session presence live via fast heartbeat (detects admin force-logout within seconds)
  useEffect(() => {
    if (!currentUser) {
      setLiveOnlineUsersCount(0);
      return;
    }
    let cancelled = false;
    let lastLiveCountFetchMs = 0;

    const ping = () => {
      api
        .sendHeartbeat()
        .then((res) => {
          if (cancelled) return;
          if (res && (res.revoked || res.active === false)) {
            handleForcedSessionEnd();
          }
        })
        .catch(() => {});

      const nowMs = Date.now();
      if (currentUser.role === 'superadmin' && nowMs - lastLiveCountFetchMs >= 20_000) {
        lastLiveCountFetchMs = nowMs;
        api
          .getSuperadminLiveUsers()
          .then((res) => {
            if (!cancelled) setLiveOnlineUsersCount(res?.summary?.onlineCount || 0);
          })
          .catch(() => {});
      }
    };

    ping();
    const interval = setInterval(ping, 4_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') ping();
    };
    const onFocus = () => ping();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [currentUser, handleForcedSessionEnd]);

  const technicianAttendance = useTechnicianAttendance(currentUser, showToast);

  const handleRefreshTickets = async () => {
    setIsRefreshingTickets(true);
    try {
      const fresh = pendingFreshTickets || await api.getTickets();
      if (Array.isArray(fresh)) {
        setTickets(fresh);
        knownTicketIdsRef.current = new Set(fresh.map((t) => t.id));
      }
      setShowNewTicketNotification(false);
      setNewTicketNotificationCount(0);
      setPendingFreshTickets(null);
      showToast('✓ Tickets updated with latest requests');
    } catch (err: any) {
      console.error('Failed refreshing tickets:', err);
    } finally {
      setIsRefreshingTickets(false);
    }
  };

  // Initial load & silent background synchronization
  const loadData = useCallback(async (isInitial = false) => {
    try {
      if (isInitial) {
        setLoading(true);
      }
      const session = await api.getSession();
      setCurrentUser(session.user);
      setOrganization(session.organization);
      setAvailableUsers(session.availableUsers);
      setInitialAuthLoaded(true);

      if (isInitial && session.user) {
        let savedView: string | null = null;
        try {
          savedView = sessionStorage.getItem('active_view') || localStorage.getItem('it_helpdesk_active_view');
        } catch {}

        if (session.user.role === 'requester') {
          setActiveViewState('portal');
        } else if (savedView && savedView !== 'portal') {
          setActiveViewState(savedView);
        } else if (session.user.role === 'inventory_manager') {
          setActiveViewState('assets');
        } else {
          setActiveViewState('dashboard');
        }
      }

      if (session.user?.mustChangePassword) {
        setIsMandatoryPasswordResetOpen(true);
      }

      const role = session.user?.role;
      const isAdminRole = role === 'superadmin' || role === 'admin';
      const isSuperadminRole = role === 'superadmin';
      const canFetchAutomationRules = Boolean(
        role && ['superadmin', 'admin', 'technician', 'auditor'].includes(role)
      );
      const canFetchReports = Boolean(
        session.user &&
          (role === 'superadmin' ||
            session.user.privileges?.canViewReports === true ||
            (Array.isArray(session.user.privileges?.allowedViews) &&
              session.user.privileges.allowedViews.includes('reports')) ||
            (session.user.privileges?.canViewReports !== false &&
              (role === 'admin' || role === 'technician')))
      );
      const canFetchAuditLogs = Boolean(
        role && ['superadmin', 'admin', 'auditor'].includes(role)
      );

      const [
        ticketsData,
        assetsData,
        kbData,
        catalogData,
        approvalsData,
        fieldsData,
        slaData,
        rulesData,
        channelsData,
        metricsData,
        auditData,
        orgsData,
        saStatsData,
        adminMailboxesData,
        defaultGatewayData,
        settingsData,
        announcementsData,
      ] = await Promise.all([
        api.getTickets().catch(() => []),
        api.getAssets().catch(() => []),
        api.getKnowledgeArticles().catch(() => []),
        api.getServiceCatalog().catch(() => []),
        api.getApprovals().catch(() => []),
        api.getCustomFields().catch(() => []),
        api.getSlaPolicies().catch(() => []),
        canFetchAutomationRules ? api.getAutomationRules().catch(() => []) : Promise.resolve([]),
        isAdminRole ? api.getEmailChannels().catch(() => []) : Promise.resolve([]),
        canFetchReports ? api.getReportsMetrics().catch(() => null) : Promise.resolve(null),
        canFetchAuditLogs ? api.getAuditLogs().catch(() => []) : Promise.resolve([]),
        api.getOrganizations().catch(() => []),
        isSuperadminRole ? api.getSuperadminStats().catch(() => null) : Promise.resolve(null),
        isAdminRole ? api.getAdminMailboxes().catch(() => []) : Promise.resolve([]),
        isAdminRole ? api.getDefaultGatewayConfig().catch(() => null) : Promise.resolve(null),
        api.getSystemSettings().catch(() => null),
        api.getAnnouncements().catch(() => []),
      ]);

      setTickets(ticketsData);
      if (Array.isArray(ticketsData)) {
        if (knownTicketIdsRef.current.size === 0) {
          knownTicketIdsRef.current = new Set(ticketsData.map((t) => t.id));
        } else {
          ticketsData.forEach((t) => knownTicketIdsRef.current.add(t.id));
        }
      }
      setAssets(assetsData);
      setKnowledgeArticles(kbData);
      setServiceCatalog(catalogData);
      setApprovals(approvalsData);
      setCustomFields(fieldsData);
      setSlaPolicies(slaData);
      setAutomationRules(rulesData);
      setEmailChannels(channelsData);
      setMetrics(metricsData);
      setAuditLogs(auditData);
      setOrganizations(orgsData);
      setSuperadminStats(saStatsData);
      setAdminMailboxes(adminMailboxesData || []);
      setAnnouncements(Array.isArray(announcementsData) ? announcementsData : []);
      setDefaultGateway(defaultGatewayData || null);
      if (settingsData) {
        setSystemSettings(settingsData);
      }
    } catch (err) {
      console.error('Error loading data:', err);
    } finally {
      if (isInitial) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  // Periodic Poller to detect incoming tickets AND live status/approval updates (e.g. Manager Approve/Reject from email)
  useEffect(() => {
    const poller = setInterval(async () => {
      try {
        if (!currentUser || currentUser?.role === 'inventory_manager') return;
        const [freshTickets, freshApprovals] = await Promise.all([
          api.getTickets(),
          api.getApprovals().catch(() => null),
        ]);

        if (Array.isArray(freshTickets)) {
          const isRequester = currentUser.role === 'requester';
          if (knownTicketIdsRef.current.size === 0) {
            knownTicketIdsRef.current = new Set(freshTickets.map((t) => t.id));
            setTickets(freshTickets);
          } else {
            // Strictly count newly created tickets that were NOT in knownTicketIds (for staff notification badge)
            const newlyGenerated = freshTickets.filter((t) => !knownTicketIdsRef.current.has(t.id));
            if (newlyGenerated.length > 0 && !isRequester) {
              setNewTicketNotificationCount(newlyGenerated.length);
              setShowNewTicketNotification(true);
              setPendingFreshTickets(freshTickets);
            } else {
              if (newTicketNotificationCount === 0) {
                setShowNewTicketNotification(false);
              }
              // Live-sync status/updatedAt changes (e.g. email manager approval -> OPEN or rejection -> CLOSED)
              setTickets((prev) => {
                const prevMap = new Map(prev.map((t) => [t.id, t]));
                const hasChanges =
                  prev.length !== freshTickets.length ||
                  freshTickets.some((ft) => {
                    const existing = prevMap.get(ft.id);
                    return (
                      !existing ||
                      existing.status !== ft.status ||
                      existing.updatedAt !== ft.updatedAt ||
                      existing.assignedTechnicianId !== ft.assignedTechnicianId
                    );
                  });
                if (hasChanges) {
                  if (isRequester) {
                    knownTicketIdsRef.current = new Set(freshTickets.map((t) => t.id));
                  }
                  return freshTickets;
                }
                return prev;
              });
            }
          }
        }

        if (Array.isArray(freshApprovals)) {
          setApprovals((prev) => {
            const prevMap = new Map(prev.map((a) => [a.id, a]));
            const hasApprovalChanges =
              prev.length !== freshApprovals.length ||
              freshApprovals.some((fa) => {
                const existing = prevMap.get(fa.id);
                return (
                  !existing ||
                  existing.status !== fa.status ||
                  existing.decidedAt !== fa.decidedAt ||
                  existing.decidedVia !== fa.decidedVia
                );
              });
            return hasApprovalChanges ? freshApprovals : prev;
          });
        }
      } catch {
        // Silent poll
      }
    }, 4000);

    return () => clearInterval(poller);
  }, [currentUser, newTicketNotificationCount]);

  // Load ticket details when selected
  useEffect(() => {
    if (selectedTicketId) {
      api.getTicket(selectedTicketId).then((data) => {
        setTicketDetailData(data);
      }).catch((err) => {
        console.error('Failed loading ticket detail:', err);
      });
    } else {
      setTicketDetailData(null);
    }
  }, [selectedTicketId]);

  // Live polling for active ticket detail so inbound email replies and updates appear immediately
  useEffect(() => {
    if (!selectedTicketId || activeView !== 'ticket-detail') return;
    const liveTimer = setInterval(async () => {
      try {
        const fresh = await api.getTicket(selectedTicketId);
        if (fresh && fresh.ticket) {
          setTicketDetailData((prev) => {
            if (!prev) return fresh;
            if (
              prev.comments.length !== fresh.comments.length ||
              prev.ticket.status !== fresh.ticket.status ||
              prev.ticket.updatedAt !== fresh.ticket.updatedAt ||
              prev.tasks.length !== fresh.tasks.length ||
              prev.workLogs.length !== fresh.workLogs.length
            ) {
              return fresh;
            }
            return prev;
          });
        }
      } catch {
        // Silent poll
      }
    }, 4000);

    return () => clearInterval(liveTimer);
  }, [selectedTicketId, activeView]);

  const handleRefreshCurrentTicket = async () => {
    if (!selectedTicketId) return;
    try {
      const fresh = await api.getTicket(selectedTicketId);
      if (fresh) setTicketDetailData(fresh);
    } catch (err) {
      console.error('Failed manual ticket refresh:', err);
    }
  };

  // Handlers
  const handleSwitchUser = async (userId: string) => {
    try {
      const res = await api.switchUser(userId);
      setFirstLoginTimerDismissed(false);
      setCurrentUser(res.user);
      setOrganization(res.organization);
      showToast(`Impersonating ${res.user.name} (${res.user.role.toUpperCase()})`);
      if (res.user.role === 'requester') {
        setActiveView('portal');
        setPortalInitialTab('home');
      }
      loadData();
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleLogout = async () => {
    try {
      sessionStorage.removeItem('settings_active_tab');
    } catch {}
    try {
      await api.logout();
      setFirstLoginTimerDismissed(false);
      setCurrentUser(null);
      setActiveView('portal');
      setPortalInitialTab('home');
      showToast('Signed out. You are now browsing as Guest.');
      loadData();
    } catch (err: any) {
      console.error('Logout error:', err);
      setFirstLoginTimerDismissed(false);
      setCurrentUser(null);
      setActiveView('portal');
      setPortalInitialTab('home');
    }
  };

  const [settingsInitialTab, setSettingsInitialTab] = useState<string>('profile');

  // Role Guard: End-users, Inventory Manager, Manager, and Reports/Gateway permissions
  useEffect(() => {
    // CRITICAL: Do NOT execute role redirection before auth has finished loading
    if (!initialAuthLoaded || loading) return;

    if (!currentUser || currentUser.role === 'requester') {
      const isRequesterProfileSettings = Boolean(
        currentUser &&
          currentUser.role === 'requester' &&
          activeView === 'settings' &&
          settingsInitialTab === 'profile'
      );
      if (isRequesterProfileSettings) return;

      if (activeView === 'dashboard') {
        setActiveView('portal');
        setPortalInitialTab('home');
      } else if (['tickets', 'tickets-my', 'tickets-unassigned', 'tickets-critical'].includes(activeView)) {
        setActiveView('portal');
        setPortalInitialTab('my-tickets');
      } else if (activeView === 'assets') {
        setActiveView('portal');
        setPortalInitialTab('my-assets');
      } else if (['settings', 'superadmin', 'superadmin-attendance', 'superadmin-live-users', 'approvals', 'reports', 'email-channels', 'seating-plans', 'settings-profile', 'settings-mailbox'].includes(activeView)) {
        setActiveView('portal');
        setPortalInitialTab('home');
      }
      return;
    }

    // Superadmin-only views: strictly block non-superadmin staff (admin, technician, manager, auditor, inventory_manager)
    if (
      ['superadmin', 'superadmin-attendance', 'superadmin-live-users'].includes(activeView) &&
      currentUser.role !== 'superadmin'
    ) {
      setActiveView(currentUser.role === 'inventory_manager' ? 'assets' : 'dashboard');
      return;
    }

    const hasSeatingAccess =
      currentUser.role === 'superadmin' ||
      currentUser.privileges?.canManageSeating === true ||
      currentUser.privileges?.canViewSeating === true ||
      (Array.isArray(currentUser.privileges?.allowedViews) &&
        currentUser.privileges.allowedViews.includes('seating-plans')) ||
      (currentUser.role === 'admin' &&
        currentUser.privileges?.canManageSeating !== false &&
        currentUser.privileges?.canViewSeating !== false);

    // Inventory manager cannot view or manage tickets; seating plans permitted only if explicitly granted
    if (currentUser.role === 'inventory_manager') {
      if (
        ['dashboard', 'tickets', 'tickets-my', 'tickets-unassigned', 'tickets-critical', 'ticket-detail', 'approvals', 'reports', 'email-channels', 'superadmin', 'superadmin-attendance', 'superadmin-live-users'].includes(activeView) ||
        (activeView === 'seating-plans' && !hasSeatingAccess)
      ) {
        setActiveView('assets');
      }
      return;
    }

    // Manager cannot access reports, email gateway, or superadmin; tickets & seating plans permitted only if enabled by Super Admin
    if (currentUser.role === 'manager') {
      const privs = currentUser.privileges;
      const hasManagerTicketAccess =
        privs?.canViewTickets === true ||
        (privs?.canViewTickets !== false &&
          (!Array.isArray(privs?.allowedViews) || privs.allowedViews.includes('tickets')) &&
          privs?.canManageTickets !== false);

      if (
        ['reports', 'email-channels', 'superadmin', 'superadmin-attendance', 'superadmin-live-users'].includes(activeView) ||
        (activeView === 'seating-plans' && !hasSeatingAccess) ||
        (['tickets', 'tickets-my', 'tickets-unassigned', 'tickets-critical', 'ticket-detail'].includes(activeView) && !hasManagerTicketAccess)
      ) {
        setActiveView('dashboard');
      }
      return;
    }

    // Reports & SLA metrics: only visible to superadmin, admin, technician (or explicitly granted view)
    if (activeView === 'reports') {
      const hasReports =
        currentUser.role === 'superadmin' ||
        currentUser.privileges?.canViewReports === true ||
        (Array.isArray(currentUser.privileges?.allowedViews) && currentUser.privileges.allowedViews.includes('reports')) ||
        (currentUser.privileges?.canViewReports !== false && (currentUser.role === 'admin' || currentUser.role === 'technician'));
      if (!hasReports) {
        setActiveView('dashboard');
      }
      return;
    }

    // Email Gateways & Mailbox Connector: only visible to superadmin and admin
    if (activeView === 'email-channels') {
      if (currentUser.role !== 'superadmin' && currentUser.role !== 'admin') {
        setActiveView('dashboard');
      }
      return;
    }

    // Seating & Floor Plans: visible to superadmin, admin, or staff granted Seating & Floor Plans privilege
    if (activeView === 'seating-plans') {
      if (!hasSeatingAccess) {
        setActiveView('dashboard');
      }
      return;
    }
  }, [currentUser, activeView, settingsInitialTab, initialAuthLoaded, loading]);

  const [previousTicketView, setPreviousTicketView] = useState<string>('tickets');
  const [ticketListPage, setTicketListPage] = useState<number>(() => {
    try {
      const saved = sessionStorage.getItem('ticket_list_page');
      return saved ? parseInt(saved, 10) || 1 : 1;
    } catch {
      return 1;
    }
  });
  const [ticketListPageSize, setTicketListPageSize] = useState<number>(() => {
    try {
      const saved = sessionStorage.getItem('ticket_list_page_size');
      return saved ? parseInt(saved, 10) || 25 : 25;
    } catch {
      return 25;
    }
  });
  const [ticketListIsCustomMode, setTicketListIsCustomMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('ticket_list_custom_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [ticketListCustomInput, setTicketListCustomInput] = useState<string>(() => {
    try {
      return sessionStorage.getItem('ticket_list_custom_input') || '25';
    } catch {
      return '25';
    }
  });

  const handleSelectTicket = (id: string) => {
    setPreviousTicketView(activeView);
    setSelectedTicketId(id);
    setActiveView('ticket-detail');
  };

  const handleCreateTicket = async (ticketData: any) => {
    try {
      const created = await api.createTicket(ticketData);
      setTickets((prev) => [created, ...prev]);
      knownTicketIdsRef.current.add(created.id);
      showToast(`Ticket [${created.id}] successfully created!`);
      loadData();
      return created;
    } catch (err: any) {
      showToast(err.message || 'Error creating ticket');
      throw err;
    }
  };

  const handleDeleteTicket = async (ticketId: string) => {
    try {
      await api.deleteTicket(ticketId);
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
      knownTicketIdsRef.current.delete(ticketId);
      if (selectedTicketId === ticketId) {
        setSelectedTicketId(null);
        setActiveView('tickets');
      }
      showToast(`Ticket [${ticketId}] deleted permanently.`);
      loadData();
    } catch (err: any) {
      alert(err.message || 'Failed deleting ticket');
    }
  };

  const handleUpdateTicket = async (id: string, updates: Partial<Ticket>) => {
    try {
      const payload = currentUser?.id ? ({ ...updates, _actorUserId: currentUser.id } as any) : updates;
      const updated = await api.updateTicket(id, payload);
      setTickets((prev) => prev.map((t) => (t.id === id ? updated : t)));
      if (ticketDetailData && ticketDetailData.ticket.id === id) {
        try {
          const freshDetail = await api.getTicket(id);
          setTicketDetailData(freshDetail);
        } catch {
          setTicketDetailData({ ...ticketDetailData, ticket: updated });
        }
      }
      showToast(`Ticket [${id}] updated!`);
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed updating ticket');
    }
  };

  const handleAddComment = async (ticketId: string, content: string, isInternal: boolean, attachments: any[] = []) => {
    try {
      const comment = await api.addComment(ticketId, content, isInternal, attachments);
      if (ticketDetailData && ticketDetailData.ticket.id === ticketId) {
        setTicketDetailData({
          ...ticketDetailData,
          comments: [...ticketDetailData.comments, comment],
        });
      }
      showToast(isInternal ? 'Confidential internal note saved' : 'Public reply sent to requester');
      loadData();
    } catch (err: any) {
      alert(err.message || 'Failed sending comment');
    }
  };

  const handleAddTask = async (ticketId: string, title: string) => {
    try {
      const task = await api.addTask(ticketId, title);
      if (ticketDetailData && ticketDetailData.ticket.id === ticketId) {
        setTicketDetailData({
          ...ticketDetailData,
          tasks: [...ticketDetailData.tasks, task],
        });
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleToggleTask = async (ticketId: string, taskId: string, completed: boolean) => {
    try {
      const updated = await api.toggleTask(ticketId, taskId, completed);
      if (ticketDetailData && ticketDetailData.ticket.id === ticketId) {
        setTicketDetailData({
          ...ticketDetailData,
          tasks: ticketDetailData.tasks.map((t) => (t.id === taskId ? updated : t)),
        });
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleAddWorkLog = async (ticketId: string, minutes: number, notes: string, billable: boolean) => {
    try {
      const log = await api.addWorkLog(ticketId, minutes, notes, billable);
      if (ticketDetailData && ticketDetailData.ticket.id === ticketId) {
        setTicketDetailData({
          ...ticketDetailData,
          workLogs: [...ticketDetailData.workLogs, log],
          ticket: {
            ...ticketDetailData.ticket,
            actualMinutesSpent: ticketDetailData.ticket.actualMinutesSpent + minutes,
          },
        });
      }
      showToast(`Logged ${minutes} minutes of work`);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleBulkUpdate = async (ticketIds: string[], action: string, value: string) => {
    try {
      await api.bulkUpdateTickets(ticketIds, action, value);
      showToast(`Bulk updated ${ticketIds.length} tickets`);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleCreateAsset = async (assetData: Partial<Asset>) => {
    try {
      const created = await api.createAsset(assetData);
      setAssets((prev) => [created, ...prev]);
      showToast(`Asset [${created.id}] registered in CMDB!`);
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed creating asset');
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    try {
      await api.deleteAsset(assetId);
      setAssets((prev) => prev.filter((a) => a.id !== assetId));
      showToast(`Asset [${assetId}] removed from CMDB.`);
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed deleting asset');
    }
  };

  const handleUpdateAsset = async (assetId: string, data: Partial<Asset>) => {
    try {
      const updated = await api.updateAsset(assetId, data);
      setAssets((prev) => prev.map((a) => (a.id === assetId ? updated : a)));
      showToast(`Asset [${assetId}] updated.`);
      loadData();
      return updated;
    } catch (err: any) {
      showToast(err.message || 'Failed updating asset');
    }
  };

  const handleBulkDeleteAssets = async (assetIds: string[]) => {
    try {
      const res = await api.bulkDeleteAssets(assetIds);
      setAssets((prev) => prev.filter((a) => !assetIds.includes(a.id)));
      showToast(`Permanently deleted ${res.deletedCount} assets.`);
      loadData();
    } catch (err: any) {
      alert(err.message || 'Failed bulk deleting assets');
    }
  };

  const handleBulkCreateAssets = async (newAssets: Partial<Asset>[]) => {
    try {
      const res = await api.bulkCreateAssets(newAssets);
      setAssets((prev) => [...res.createdAssets, ...prev]);
      showToast(`Bulk registered ${res.createdCount} assets!`);
      loadData();
    } catch (err: any) {
      alert(err.message || 'Failed bulk creating assets');
    }
  };

  const handleCreateOrganization = async (data: Partial<Organization>) => {
    try {
      const created = await api.createOrganization(data);
      setOrganizations((prev) => [...prev, created]);
      showToast(`Organization "${created.name}" created!`);
      loadData();
      return created;
    } catch (err: any) {
      showToast(`Error: ${err.message || 'Failed creating organization'}`);
      throw err;
    }
  };

  const handleUpdateOrganization = async (id: string, data: Partial<Organization>) => {
    try {
      const updated = await api.updateOrganization(id, data);
      setOrganizations((prev) => prev.map((o) => (o.id === id ? { ...o, ...updated } : o)));
      if (organization && organization.id === id) {
        setOrganization((prev) => (prev ? { ...prev, ...updated } : prev));
      }
      showToast(
        data.status
          ? `Organization "${updated.name}" ${data.status === 'active' ? 'activated' : 'deactivated'}!`
          : data.storageQuotaMb !== undefined
          ? `Storage quota updated for "${updated.name}"!`
          : `Organization "${updated.name}" updated!`
      );
      loadData();
      return updated;
    } catch (err: any) {
      showToast(`Error: ${err.message || 'Failed updating organization'}`);
      throw err;
    }
  };

  const handleDeleteOrganization = async (id: string) => {
    try {
      await api.deleteOrganization(id);
      setOrganizations((prev) => prev.filter((o) => o.id !== id));
      showToast('Organization deleted permanently.');
      loadData();
    } catch (err: any) {
      showToast(`Error: ${err.message || 'Failed deleting organization'}`);
      throw err;
    }
  };

  const handleCreateUser = async (data: Partial<User>) => {
    try {
      const created = await api.createUser(data);
      setAvailableUsers((prev) => [...prev, created]);
      showToast(`User ${created.name} registered successfully!`);
      loadData();
      return created;
    } catch (err: any) {
      alert(err.message || 'Failed registering user');
    }
  };

  const handleUpdateSystemSettings = async (updatedSettings: any) => {
    setSystemSettings((prev: any) => ({ ...(prev || {}), ...updatedSettings }));
    if (updatedSettings.defaultCurrency) {
      setAssets((prev) => prev.map((a) => ({ ...a, costCurrency: updatedSettings.defaultCurrency })));
    }
    if (organization) {
      setOrganization((prev: any) => ({
        ...prev,
        systemSettings: { ...(prev?.systemSettings || {}), ...updatedSettings },
      }));
    }
    setOrganizations((prev) =>
      prev.map((o) => ({
        ...o,
        systemSettings: { ...(o.systemSettings || {}), ...updatedSettings },
      }))
    );
    try {
      await api.updateSystemSettings(updatedSettings);
    } catch (err: any) {
      console.error('Failed syncing system settings to backend:', err);
    }
  };

  const handleCreateAgent = async (data: Partial<User>) => {
    return handleCreateUser(data);
  };

  const handleUpdateUser = async (id: string, data: Partial<User>) => {
    try {
      const updated = await api.updateUser(id, data);
      setAvailableUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
      if (currentUser && currentUser.id === id) {
        setCurrentUser(updated);
      }
      showToast(`User ${updated.name} updated.`);
      loadData();
      return updated;
    } catch (err: any) {
      showToast(`Error: ${err.message || 'Failed updating user'}`);
      throw err;
    }
  };

  const handleDeleteUser = async (id: string) => {
    const target = availableUsers.find((u) => u.id === id);
    if (target?.role === 'superadmin') {
      alert('Super Admin accounts are permanently protected system identities and cannot be deleted by anyone.');
      return;
    }
    try {
      await api.deleteUser(id);
      setAvailableUsers((prev) => prev.filter((u) => u.id !== id));
      showToast('User deleted from directory.');
      loadData();
    } catch (err: any) {
      alert(err.message || 'Failed deleting user');
    }
  };

  const handleUserRegistered = (newUser: User) => {
    setAvailableUsers((prev) => [...prev, newUser]);
    setCurrentUser(newUser);
    try {
      localStorage.setItem('it_helpdesk_user_id', newUser.id);
    } catch {}
    showToast(`Welcome ${newUser.name}! Account registered.`);
    loadData();
  };

  const handleCreateArticle = async (articleData: Partial<KnowledgeArticle>) => {
    try {
      const created = await api.createKnowledgeArticle(articleData);
      setKnowledgeArticles((prev) => [created, ...prev]);
      showToast(`Knowledge article published!`);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleCreateAnnouncement = async (payload: {
    title: string;
    message: string;
    severity?: AnnouncementSeverity;
    isActive?: boolean;
    expiresAt?: string;
  }) => {
    const created = await api.createAnnouncement(payload);
    setAnnouncements((prev) => [created, ...prev]);
    showToast('Portal announcement published!');
    loadData();
    return created;
  };

  const handleUpdateAnnouncement = async (
    id: string,
    payload: {
      title?: string;
      message?: string;
      severity?: AnnouncementSeverity;
      isActive?: boolean;
      expiresAt?: string;
    }
  ) => {
    const updated = await api.updateAnnouncement(id, payload);
    setAnnouncements((prev) => prev.map((a) => (a.id === id ? updated : a)));
    showToast('Announcement updated!');
    loadData();
    return updated;
  };

  const handleDeleteAnnouncement = async (id: string) => {
    await api.deleteAnnouncement(id);
    setAnnouncements((prev) => prev.filter((a) => a.id !== id));
    showToast('Announcement deleted.');
    loadData();
  };

  const handleUpdateArticle = async (id: string, articleData: Partial<KnowledgeArticle>) => {
    try {
      const updated = await api.updateKnowledgeArticle(id, articleData);
      setKnowledgeArticles((prev) => prev.map((a) => (a.id === id ? updated : a)));
      showToast(`Knowledge article updated!`);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteArticle = async (id: string) => {
    try {
      await api.deleteKnowledgeArticle(id);
      setKnowledgeArticles((prev) => prev.filter((a) => a.id !== id));
      showToast('Knowledge article deleted.');
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleVoteArticle = async (id: string, helpful: boolean) => {
    try {
      const updated = await api.voteArticle(id, helpful);
      setKnowledgeArticles((prev) => prev.map((a) => (a.id === id ? updated : a)));
      showToast(helpful ? 'Thank you for your feedback!' : 'Feedback noted for review.');
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleCreateCatalogItem = async (data: Partial<ServiceCatalogItem>) => {
    try {
      const created = await api.createCatalogItem(data);
      setServiceCatalog((prev) => [...prev, created]);
      showToast(`Service Catalog item "${created.title}" created!`);
      loadData();
      return created;
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleUpdateCatalogItem = async (id: string, data: Partial<ServiceCatalogItem>) => {
    try {
      const updated = await api.updateCatalogItem(id, data);
      setServiceCatalog((prev) => prev.map((c) => (c.id === id ? updated : c)));
      showToast(`Service Catalog item "${updated.title}" updated!`);
      loadData();
      return updated;
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteCatalogItem = async (id: string) => {
    try {
      await api.deleteCatalogItem(id);
      setServiceCatalog((prev) => prev.filter((c) => c.id !== id));
      showToast('Catalog item removed.');
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleRequestCatalog = async (catalogItemId: string, formData: Record<string, any>): Promise<boolean> => {
    if (!currentUser) {
      showToast('Please sign in to submit a Service Catalog request.');
      setIsLoginModalOpen(true);
      return false;
    }
    try {
      const res = await api.requestCatalogItem(catalogItemId, formData, {
        requesterId: currentUser.id,
        requesterName: currentUser.name,
        requesterEmail: currentUser.email,
        requesterEmployeeCode: currentUser.employeeCode,
      });
      setTickets((prev) => [res.ticket, ...prev]);
      if (res.approval) {
        setApprovals((prev) => [res.approval!, ...prev]);
      }
      if (res.approvalEmailDispatched && res.managerEmail) {
        showToast(
          `Service request [${res.ticket.id}] lodged — interactive approval email sent to Manager ${res.managerName || ''} (${res.managerEmail})!`
        );
      } else {
        showToast(`Service request lodged [${res.ticket.id}]!`);
      }
      if (currentUser.role === 'requester') {
        setActiveView('portal');
        setPortalInitialTab('catalog-status');
      }
      loadData();
      return true;
    } catch (err: any) {
      showToast(err.message || 'Failed to submit service catalog request.');
      return false;
    }
  };

  const handleUpdateSlaPolicy = async (id: string, updates: Partial<SlaPolicy>) => {
    try {
      const updated = await api.updateSlaPolicy(id, updates);
      setSlaPolicies((prev) => prev.map((p) => (p.id === id ? updated : p)));
      showToast(`✓ SLA Policy "${updated.name}" updated successfully!`);
      loadData();
      return updated;
    } catch (err: any) {
      alert(err.message || 'Failed updating SLA policy');
      throw err;
    }
  };

  const handleDecideApproval = async (id: string, status: 'approved' | 'rejected', notes?: string) => {
    try {
      const updated = await api.decideApproval(id, status, notes);
      setApprovals((prev) => prev.map((a) => (a.id === id ? updated : a)));
      showToast(`Request ${status.toUpperCase()} successfully.`);
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to record approval decision.');
    }
  };

  const handleDeleteApproval = async (id: string) => {
    try {
      await api.deleteApproval(id);
      setApprovals((prev) => prev.filter((a) => a.id !== id));
      showToast('Approval request deleted from queue.');
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete approval request.');
    }
  };

  const handleBulkApprovalAction = async (
    ids: string[],
    action: 'approve' | 'reject' | 'delete',
    notes?: string
  ) => {
    try {
      const result = await api.bulkApprovalAction(ids, action, notes);
      if (action === 'delete') {
        const deletedSet = new Set(result.processedIds);
        setApprovals((prev) => prev.filter((a) => !deletedSet.has(a.id)));
        showToast(`Deleted ${result.processedCount} approval request${result.processedCount === 1 ? '' : 's'}.`);
      } else {
        const updatedMap = new Map(result.updatedApprovals.map((a) => [a.id, a]));
        setApprovals((prev) => prev.map((a) => updatedMap.get(a.id) || a));
        const verb = action === 'approve' ? 'Approved' : 'Rejected';
        const skippedNote = result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : '';
        showToast(`${verb} ${result.processedCount} request${result.processedCount === 1 ? '' : 's'}${skippedNote}.`);
      }
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to complete bulk approval action.');
    }
  };

  const handleCreateCustomField = async (data: Partial<CustomFieldDefinition>) => {
    try {
      const created = await api.createCustomField(data);
      setCustomFields((prev) => [...prev, created]);
      showToast(`Custom field "${created.label}" added to schema.`);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleUpdateCustomField = async (id: string, data: Partial<CustomFieldDefinition>) => {
    try {
      const updated = await api.updateCustomField(id, data);
      setCustomFields((prev) => prev.map((f) => (f.id === id ? updated : f)));
      showToast(`Custom field "${updated.label}" updated.`);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteCustomField = async (id: string) => {
    try {
      await api.deleteCustomField(id);
      setCustomFields((prev) => prev.filter((f) => f.id !== id));
      showToast('Custom field removed from schema.');
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleReorderCustomFields = async (orderedIds: string[]) => {
    try {
      await api.reorderCustomFields(orderedIds);
      const reordered = [...customFields].sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id));
      setCustomFields(reordered);
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleSaveUserMailbox = async (userId: string, data: Partial<MailboxConnectionConfig>) => {
    const saved = await api.saveUserMailbox(userId, data);
    setAdminMailboxes((prev) => {
      const idx = prev.findIndex((m) => m.userId === userId);
      if (idx !== -1) {
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      }
      return [...prev, saved];
    });
    showToast(`Mailbox connection saved for ${saved.userEmail}`);
    return saved;
  };

  const handleTestUserMailbox = async (data: any) => {
    return api.testMailboxConnection(data);
  };

  const handleSaveDefaultGateway = async (data: Partial<DefaultEmailGatewayConfig>) => {
    const saved = await api.saveDefaultGatewayConfig(data);
    setDefaultGateway(saved);
    if (saved && saved.fromEmail) {
      setOrganization((prev) =>
        prev
          ? {
              ...prev,
              branding: {
                ...prev.branding,
                supportEmail: saved.fromEmail,
              },
            }
          : prev
      );
      setOrganizations((prev) =>
        prev.map((o) =>
          o.id === organization?.id
            ? { ...o, branding: { ...o.branding, supportEmail: saved.fromEmail } }
            : o
        )
      );
    }
    showToast(`Helpdesk active support email updated: ${saved.fromEmail}`);
    return saved;
  };

  const handleTestDefaultGateway = async (email?: string) => {
    return api.testDefaultGateway(email);
  };

  const handleToggleRule = async (id: string) => {
    try {
      const updated = await api.toggleAutomationRule(id);
      setAutomationRules((prev) => prev.map((r) => (r.id === id ? updated : r)));
      showToast(`Rule "${updated.name}" is now ${updated.enabled ? 'ACTIVE' : 'DISABLED'}`);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleCreateAutomationRule = async (ruleData: Partial<AutomationRule>) => {
    try {
      const created = await api.createAutomationRule(ruleData);
      setAutomationRules((prev) => [...prev, created]);
      showToast(`Automation rule "${created.name}" created successfully!`);
    } catch (err: any) {
      alert(err.message || 'Failed to create automation rule');
    }
  };

  const handleUpdateAutomationRule = async (id: string, updates: Partial<AutomationRule>) => {
    try {
      const updated = await api.updateAutomationRule(id, updates);
      setAutomationRules((prev) => prev.map((r) => (r.id === id ? updated : r)));
      showToast(`Automation rule "${updated.name}" updated successfully!`);
    } catch (err: any) {
      alert(err.message || 'Failed to update automation rule');
    }
  };

  const handleDeleteAutomationRule = async (id: string) => {
    try {
      await api.deleteAutomationRule(id);
      setAutomationRules((prev) => prev.filter((r) => r.id !== id));
      showToast('Automation rule deleted successfully.');
    } catch (err: any) {
      alert(err.message || 'Failed to delete automation rule');
    }
  };

  const handleSimulateInboundEmail = async (from: string, subject: string, body: string, cc?: string, managerEmail?: string) => {
    const res = await api.simulateInboundEmail(from, subject, body, cc, managerEmail);
    showToast(
      res.mode === 'threaded'
        ? `Inbound email threaded to [${res.ticket.id}]`
        : `New ticket created from email [${res.ticket.id}]`
    );
    loadData();
    return res;
  };

  const handleSubmitSurvey = async (ticketId: string, rating: number, comment?: string) => {
    try {
      await api.submitSurvey(ticketId, rating, comment);
      showToast('Thank you! Your satisfaction feedback has been recorded.');
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  if (loading || !organization) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 border border-cyan-500/40 animate-pulse flex items-center justify-center">
          <div className="w-6 h-6 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        </div>
        <div className="text-sm font-semibold text-slate-300">
          Loading IT Helpdesk by Lakhan...
        </div>
      </div>
    );
  }

  // Calculate ticket counts for sidebar badges
  const totalOpenTickets = tickets.filter(
    (t) => t.status !== 'resolved' && t.status !== 'closed' && t.status !== 'cancelled'
  ).length;

  const ticketCounts = {
    all: tickets.length,
    open: totalOpenTickets,
    unassigned: tickets.filter((t) => !t.assignedTechnicianId && t.status !== 'resolved' && t.status !== 'closed').length,
    critical: tickets.filter((t) => t.priority === 'critical' && t.status !== 'resolved').length,
    overdue: tickets.filter((t) => t.dueDate && t.dueDate < new Date().toISOString() && t.status !== 'resolved').length,
    pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
  };

  const isStaffLoggedIn = currentUser && currentUser.role !== 'requester';
  const isTicketViewActive = ['tickets', 'tickets-my', 'tickets-unassigned', 'tickets-critical', 'ticket-detail'].includes(activeView);
  const workspaceMaximized = Boolean(isTicketWorkspaceMaximized && isTicketViewActive && isStaffLoggedIn);

  return (
    <div className={`h-screen max-h-screen overflow-hidden ${isDark ? 'dark bg-[#0b1120] text-slate-100' : 'bg-[#f1f5f9] text-slate-900'} flex flex-col font-sans transition-colors`}>
      {/* Toast Notification Banner */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 glass-modal px-4 py-2.5 rounded-xl border border-cyan-500/50 shadow-2xl flex items-center gap-2 text-xs font-medium text-cyan-200 animate-in fade-in slide-in-from-bottom-2">
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Navbar (Hidden while Ticket Management Workspace is maximized inside browser) */}
      {!workspaceMaximized && (
      <Navbar
        currentUser={currentUser}
        organization={organization}
        availableUsers={availableUsers}
        onSwitchUser={handleSwitchUser}
        activeView={activeView}
        portalTab={portalInitialTab}
        onNavigate={(view) => {
          if (view === 'portal-my-tickets') {
            setPortalInitialTab('my-tickets');
            setActiveView('portal');
            setSelectedTicketId(null);
          } else if (view === 'portal-my-assets') {
            setPortalInitialTab('my-assets');
            setActiveView('portal');
            setSelectedTicketId(null);
          } else if (view === 'portal' || view === 'portal-home') {
            setPortalInitialTab('home');
            setActiveView('portal');
            setSelectedTicketId(null);
          } else if (view === 'settings-profile') {
            if (!currentUser) {
              setPortalInitialTab('home');
              setActiveView('portal');
              return;
            }
            setSettingsInitialTab('profile');
            setActiveView('settings');
            setSelectedTicketId(null);
          } else if (view === 'settings-mailbox') {
            if (currentUser?.role !== 'superadmin' && currentUser?.role !== 'admin') {
              return;
            }
            setSettingsInitialTab('admin-mailboxes');
            setActiveView('settings');
            setSelectedTicketId(null);
          } else if (view === 'settings-users') {
            if (currentUser?.role !== 'superadmin' && currentUser?.role !== 'admin') {
              return;
            }
            setSettingsInitialTab('users');
            setActiveView('settings');
            setSelectedTicketId(null);
          } else {
            // Guard for requesters: prevent access to staff Console, Tickets, Assets & Inventory
            if (currentUser?.role === 'requester') {
              if (['tickets', 'tickets-my', 'tickets-unassigned', 'tickets-critical'].includes(view)) {
                setPortalInitialTab('my-tickets');
                setActiveView('portal');
                setSelectedTicketId(null);
                return;
              }
              if (view === 'assets') {
                setPortalInitialTab('my-assets');
                setActiveView('portal');
                setSelectedTicketId(null);
                return;
              }
              if (['dashboard', 'settings', 'superadmin', 'superadmin-attendance', 'superadmin-live-users', 'approvals', 'reports', 'email-channels', 'seating-plans'].includes(view)) {
                setPortalInitialTab('home');
                setActiveView('portal');
                setSelectedTicketId(null);
                return;
              }
            }
            // Guard for team managers: prevent access to reports, email gateway, superadmin, and disabled ticket views
            if (currentUser?.role === 'manager') {
              if (['reports', 'email-channels', 'superadmin', 'superadmin-attendance', 'superadmin-live-users'].includes(view)) {
                setActiveView('dashboard');
                setSelectedTicketId(null);
                return;
              }
            }
            setSelectedTicketId(null);
            setActiveView(view);
          }
        }}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onOpenNewTicket={() => setIsNewTicketOpen(true)}
        onOpenLogin={(type) => {
          setLoginModalPortalType(type || 'user');
          setIsLoginModalOpen(true);
        }}
        onLogout={handleLogout}
        defaultGatewayConfig={defaultGateway}
        technicianAttendance={technicianAttendance}
      />
      )}

      {/* Main Layout Area - Static Left Sidebar & Scrollable Main Canvas */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        {/* Sidebar Navigation (Only visible for authenticated IT staff outside portal & when not maximized) */}
        {activeView !== 'portal' && isStaffLoggedIn && !workspaceMaximized && (
          <Sidebar
            activeView={activeView}
            onNavigate={(view) => {
              if (view === 'settings-profile') {
                setSettingsInitialTab('profile');
                setActiveView('settings');
                setSelectedTicketId(null);
              } else {
                setSelectedTicketId(null);
                setActiveView(view);
              }
            }}
            userRole={currentUser.role}
            userPrivileges={currentUser.privileges}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
            ticketCounts={ticketCounts}
            liveOnlineCount={currentUser.role === 'superadmin' ? liveOnlineUsersCount : undefined}
          />
        )}

        {/* Viewport Content Canvas */}
        <main className={`flex-1 overflow-y-auto h-full min-h-0 custom-scrollbar ${workspaceMaximized ? 'p-3 sm:p-4' : 'p-4 sm:p-6 lg:p-8'}`}>
          <div className={workspaceMaximized ? 'w-full max-w-none' : 'max-w-7xl mx-auto'}>
            {/* If unauthenticated guest accesses an administrative view, show Admin Login Required guard */}
            {!currentUser && activeView !== 'portal' && activeView !== 'kb' && activeView !== 'catalog' && (
              <div className="max-w-md mx-auto my-12 p-8 neu-flat rounded-2xl border border-slate-300 dark:border-white/10 text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-violet-100 dark:bg-violet-950/60 border border-violet-300 dark:border-violet-700/50 flex items-center justify-center mx-auto text-violet-600 dark:text-violet-400">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Admin Authentication Required</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    This administrative view is reserved for authorized IT Administrators, Managers, and Technicians.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    onClick={() => setActiveView('portal')}
                    className="neu-btn px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    Back to Portal
                  </button>
                  <button
                    onClick={() => {
                      setLoginModalPortalType('admin');
                      setIsLoginModalOpen(true);
                    }}
                    className="neu-btn-primary px-4 py-2 text-xs font-bold rounded-xl cursor-pointer"
                  >
                    Sign In as Admin
                  </button>
                </div>
              </div>
            )}

            {currentUser && activeView === 'dashboard' && (metrics || currentUser.role === 'manager') && (
              <DashboardView
                metrics={
                  metrics || {
                    totalTickets: tickets.length,
                    openTickets: tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length,
                    resolvedTickets: tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length,
                    criticalTickets: tickets.filter((t) => t.priority === 'critical' && t.status !== 'resolved' && t.status !== 'closed').length,
                    overdueTickets: 0,
                    slaCompliancePercent: 100,
                    avgResolutionHours: 0,
                    avgFirstResponseMinutes: 0,
                    csatScore: '0.0',
                    byPriority: {},
                    byStatus: {},
                    byCategory: {},
                  }
                }
                tickets={tickets}
                assets={assets}
                approvals={approvals}
                organization={organization}
                users={availableUsers}
                currentUser={currentUser}
                technicianAttendance={technicianAttendance}
                auditLogs={auditLogs}
                defaultGatewayConfig={defaultGateway}
                announcements={announcements}
                onCreateAnnouncement={handleCreateAnnouncement}
                onUpdateAnnouncement={handleUpdateAnnouncement}
                onDeleteAnnouncement={handleDeleteAnnouncement}
                onSelectTicket={handleSelectTicket}
                onNavigate={(v) => {
                  setSelectedTicketId(null);
                  setActiveView(v);
                }}
                onOpenNewTicket={() => setIsNewTicketOpen(true)}
                onOpenEmailSimulator={() => setActiveView('email-channels')}
              />
            )}

            {currentUser &&
              currentUser.role !== 'requester' &&
              currentUser.role !== 'inventory_manager' &&
              (currentUser.role !== 'manager' ||
                currentUser.privileges?.canViewTickets === true ||
                (currentUser.privileges?.canViewTickets !== false &&
                  (!Array.isArray(currentUser.privileges?.allowedViews) ||
                    currentUser.privileges.allowedViews.includes('tickets')) &&
                  currentUser.privileges?.canManageTickets !== false)) &&
              activeView === 'tickets' && (
              <TicketListView
                tickets={tickets}
                users={availableUsers}
                organization={organization}
                organizations={organizations}
                customFields={customFields}
                assets={assets}
                isMaximized={workspaceMaximized}
                onToggleMaximize={isStaffLoggedIn ? () => setIsTicketWorkspaceMaximized((v) => !v) : undefined}
                onSelectTicket={handleSelectTicket}
                onOpenNewTicket={() => setIsNewTicketOpen(true)}
                onBulkUpdate={handleBulkUpdate}
                onDeleteTicket={handleDeleteTicket}
                currentUserRole={currentUser.role}
                initialQueue="all"
                currentPage={ticketListPage}
                onPageChange={(p) => {
                  setTicketListPage(p);
                  try { sessionStorage.setItem('ticket_list_page', String(p)); } catch {}
                }}
                pageSize={ticketListPageSize}
                onPageSizeChange={(s) => {
                  setTicketListPageSize(s);
                  try { sessionStorage.setItem('ticket_list_page_size', String(s)); } catch {}
                }}
                isCustomMode={ticketListIsCustomMode}
                onCustomModeChange={(m) => {
                  setTicketListIsCustomMode(m);
                  try { sessionStorage.setItem('ticket_list_custom_mode', String(m)); } catch {}
                }}
                customPageInput={ticketListCustomInput}
                onCustomPageInputChange={(val) => {
                  setTicketListCustomInput(val);
                  try { sessionStorage.setItem('ticket_list_custom_input', val); } catch {}
                }}
                onRefreshTickets={handleRefreshTickets}
              />
            )}

            {currentUser &&
              currentUser.role !== 'requester' &&
              currentUser.role !== 'inventory_manager' &&
              (currentUser.role !== 'manager' ||
                currentUser.privileges?.canViewTickets === true ||
                (currentUser.privileges?.canViewTickets !== false &&
                  (!Array.isArray(currentUser.privileges?.allowedViews) ||
                    currentUser.privileges.allowedViews.includes('tickets')) &&
                  currentUser.privileges?.canManageTickets !== false)) &&
              activeView === 'tickets-my' && (
              <TicketListView
                tickets={tickets}
                users={availableUsers}
                organization={organization}
                organizations={organizations}
                customFields={customFields}
                assets={assets}
                isMaximized={workspaceMaximized}
                onToggleMaximize={isStaffLoggedIn ? () => setIsTicketWorkspaceMaximized((v) => !v) : undefined}
                onSelectTicket={handleSelectTicket}
                onOpenNewTicket={() => setIsNewTicketOpen(true)}
                onBulkUpdate={handleBulkUpdate}
                onDeleteTicket={handleDeleteTicket}
                currentUserRole={currentUser.role}
                initialQueue="open"
                currentPage={ticketListPage}
                onPageChange={(p) => {
                  setTicketListPage(p);
                  try { sessionStorage.setItem('ticket_list_page', String(p)); } catch {}
                }}
                pageSize={ticketListPageSize}
                onPageSizeChange={(s) => {
                  setTicketListPageSize(s);
                  try { sessionStorage.setItem('ticket_list_page_size', String(s)); } catch {}
                }}
                isCustomMode={ticketListIsCustomMode}
                onCustomModeChange={(m) => {
                  setTicketListIsCustomMode(m);
                  try { sessionStorage.setItem('ticket_list_custom_mode', String(m)); } catch {}
                }}
                customPageInput={ticketListCustomInput}
                onCustomPageInputChange={(val) => {
                  setTicketListCustomInput(val);
                  try { sessionStorage.setItem('ticket_list_custom_input', val); } catch {}
                }}
                onRefreshTickets={handleRefreshTickets}
              />
            )}

            {currentUser &&
              currentUser.role !== 'requester' &&
              currentUser.role !== 'inventory_manager' &&
              (currentUser.role !== 'manager' ||
                currentUser.privileges?.canViewTickets === true ||
                (currentUser.privileges?.canViewTickets !== false &&
                  (!Array.isArray(currentUser.privileges?.allowedViews) ||
                    currentUser.privileges.allowedViews.includes('tickets')) &&
                  currentUser.privileges?.canManageTickets !== false)) &&
              activeView === 'tickets-unassigned' && (
              <TicketListView
                tickets={tickets}
                users={availableUsers}
                organization={organization}
                organizations={organizations}
                customFields={customFields}
                assets={assets}
                isMaximized={workspaceMaximized}
                onToggleMaximize={isStaffLoggedIn ? () => setIsTicketWorkspaceMaximized((v) => !v) : undefined}
                onSelectTicket={handleSelectTicket}
                onOpenNewTicket={() => setIsNewTicketOpen(true)}
                onBulkUpdate={handleBulkUpdate}
                onDeleteTicket={handleDeleteTicket}
                currentUserRole={currentUser.role}
                initialQueue="unassigned"
                currentPage={ticketListPage}
                onPageChange={(p) => {
                  setTicketListPage(p);
                  try { sessionStorage.setItem('ticket_list_page', String(p)); } catch {}
                }}
                pageSize={ticketListPageSize}
                onPageSizeChange={(s) => {
                  setTicketListPageSize(s);
                  try { sessionStorage.setItem('ticket_list_page_size', String(s)); } catch {}
                }}
                isCustomMode={ticketListIsCustomMode}
                onCustomModeChange={(m) => {
                  setTicketListIsCustomMode(m);
                  try { sessionStorage.setItem('ticket_list_custom_mode', String(m)); } catch {}
                }}
                customPageInput={ticketListCustomInput}
                onCustomPageInputChange={(val) => {
                  setTicketListCustomInput(val);
                  try { sessionStorage.setItem('ticket_list_custom_input', val); } catch {}
                }}
                onRefreshTickets={handleRefreshTickets}
              />
            )}

            {currentUser &&
              currentUser.role !== 'requester' &&
              currentUser.role !== 'inventory_manager' &&
              (currentUser.role !== 'manager' ||
                currentUser.privileges?.canViewTickets === true ||
                (currentUser.privileges?.canViewTickets !== false &&
                  (!Array.isArray(currentUser.privileges?.allowedViews) ||
                    currentUser.privileges.allowedViews.includes('tickets')) &&
                  currentUser.privileges?.canManageTickets !== false)) &&
              activeView === 'tickets-critical' && (
              <TicketListView
                tickets={tickets}
                users={availableUsers}
                organization={organization}
                organizations={organizations}
                customFields={customFields}
                assets={assets}
                isMaximized={workspaceMaximized}
                onToggleMaximize={isStaffLoggedIn ? () => setIsTicketWorkspaceMaximized((v) => !v) : undefined}
                onSelectTicket={handleSelectTicket}
                onOpenNewTicket={() => setIsNewTicketOpen(true)}
                onBulkUpdate={handleBulkUpdate}
                onDeleteTicket={handleDeleteTicket}
                currentUserRole={currentUser.role}
                initialQueue="critical"
                currentPage={ticketListPage}
                onPageChange={(p) => {
                  setTicketListPage(p);
                  try { sessionStorage.setItem('ticket_list_page', String(p)); } catch {}
                }}
                pageSize={ticketListPageSize}
                onPageSizeChange={(s) => {
                  setTicketListPageSize(s);
                  try { sessionStorage.setItem('ticket_list_page_size', String(s)); } catch {}
                }}
                isCustomMode={ticketListIsCustomMode}
                onCustomModeChange={(m) => {
                  setTicketListIsCustomMode(m);
                  try { sessionStorage.setItem('ticket_list_custom_mode', String(m)); } catch {}
                }}
                customPageInput={ticketListCustomInput}
                onCustomPageInputChange={(val) => {
                  setTicketListCustomInput(val);
                  try { sessionStorage.setItem('ticket_list_custom_input', val); } catch {}
                }}
                onRefreshTickets={handleRefreshTickets}
              />
            )}

            {activeView === 'ticket-detail' && ticketDetailData && (
              <TicketDetailView
                ticket={ticketDetailData.ticket}
                comments={ticketDetailData.comments}
                tasks={ticketDetailData.tasks}
                workLogs={ticketDetailData.workLogs}
                auditLogs={ticketDetailData.auditLogs}
                users={availableUsers}
                customFields={customFields}
                assets={assets}
                serviceCatalog={serviceCatalog}
                systemSettings={systemSettings || organization?.systemSettings}
                currentUser={currentUser}
                organization={organization}
                organizations={organizations}
                isMaximized={workspaceMaximized}
                onToggleMaximize={isStaffLoggedIn ? () => setIsTicketWorkspaceMaximized((v) => !v) : undefined}
                onBack={() => {
                  setSelectedTicketId(null);
                  setActiveView(previousTicketView && previousTicketView !== 'ticket-detail' ? previousTicketView : (currentUser?.role === 'requester' ? 'portal' : 'tickets'));
                }}
                onUpdateTicket={handleUpdateTicket}
                onDeleteTicket={handleDeleteTicket}
                onAddComment={handleAddComment}
                onAddTask={handleAddTask}
                onToggleTask={handleToggleTask}
                onAddWorkLog={handleAddWorkLog}
                onRefreshTicket={handleRefreshCurrentTicket}
              />
            )}

            {activeView === 'portal' && (
              <PortalView
                currentUser={currentUser}
                tickets={tickets}
                knowledgeArticles={knowledgeArticles}
                serviceCatalog={serviceCatalog}
                approvals={approvals}
                customFields={customFields}
                announcements={announcements}
                organization={organization}
                organizations={organizations}
                availableUsers={availableUsers}
                systemSettings={systemSettings || organization?.systemSettings}
                assets={assets}
                initialTab={portalInitialTab}
                allowRequesterAssetSelfService={systemSettings?.allowRequesterAssetSelfService ?? organization?.systemSettings?.allowRequesterAssetSelfService ?? true}
                onCreateAnnouncement={handleCreateAnnouncement}
                onUpdateAnnouncement={handleUpdateAnnouncement}
                onDeleteAnnouncement={handleDeleteAnnouncement}
                onCreateAsset={handleCreateAsset}
                onUpdateAsset={handleUpdateAsset}
                onDeleteAsset={handleDeleteAsset}
                onOpenNewTicket={() => setIsNewTicketOpen(true)}
                onSelectTicket={handleSelectTicket}
                onNavigateToCatalog={() => setActiveView('catalog')}
                onNavigateToKb={() => setActiveView('kb')}
                onSubmitSurvey={handleSubmitSurvey}
                onSubmitTicket={handleCreateTicket}
                onUserRegistered={handleUserRegistered}
                onOpenLogin={(type) => {
                  setLoginModalPortalType(type || 'user');
                  setIsLoginModalOpen(true);
                }}
              />
            )}

            {currentUser && currentUser.role !== 'requester' && activeView === 'assets' && (
              <AssetListView
                assets={assets}
                users={availableUsers}
                organization={organization}
                currentUser={currentUser}
                technicianAttendance={technicianAttendance}
                onCreateAsset={handleCreateAsset}
                onUpdateAsset={handleUpdateAsset}
                onDeleteAsset={handleDeleteAsset}
                onBulkDeleteAssets={handleBulkDeleteAssets}
                onBulkCreateAssets={handleBulkCreateAssets}
                currentUserRole={currentUser.role}
                defaultCurrency={defaultCurrency}
                allowRequesterAssetSelfService={systemSettings?.allowRequesterAssetSelfService ?? organization?.systemSettings?.allowRequesterAssetSelfService ?? true}
                onToggleRequesterAssetSelfService={
                  currentUser.role === 'superadmin' || currentUser.role === 'admin'
                    ? async () => {
                        const currentVal = systemSettings?.allowRequesterAssetSelfService ?? organization?.systemSettings?.allowRequesterAssetSelfService ?? true;
                        const nextVal = !currentVal;
                        try {
                          await api.updateSystemSettings({ allowRequesterAssetSelfService: nextVal });
                          setSystemSettings((prev: any) => ({ ...(prev || {}), allowRequesterAssetSelfService: nextVal }));
                          if (organization) {
                            setOrganization((prev: any) => ({
                              ...prev,
                              systemSettings: { ...(prev?.systemSettings || {}), allowRequesterAssetSelfService: nextVal },
                            }));
                          }
                          showToast(`Requester Asset Self-Service is now ${nextVal ? 'ENABLED' : 'DISABLED'}`);
                        } catch (err: any) {
                          showToast(err.message || 'Failed to update asset self-service toggle');
                        }
                      }
                    : undefined
                }
              />
            )}

            {currentUser &&
              (currentUser.role === 'superadmin' ||
                currentUser.privileges?.canManageSeating === true ||
                currentUser.privileges?.canViewSeating === true ||
                (Array.isArray(currentUser.privileges?.allowedViews) &&
                  currentUser.privileges.allowedViews.includes('seating-plans')) ||
                (currentUser.role === 'admin' &&
                  currentUser.privileges?.canManageSeating !== false &&
                  currentUser.privileges?.canViewSeating !== false)) &&
              activeView === 'seating-plans' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0">
                      <LayoutGrid className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                    </div>
                    <div>
                      <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                        Seating &amp; Floor Plans
                      </h1>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Design multi-building floor schematics, map employee desks, and inspect assigned IT hardware inventory.
                      </p>
                    </div>
                  </div>
                </div>
                <SeatingPlanView
                  organization={organization}
                  organizations={organizations}
                  users={availableUsers}
                  assets={assets}
                  currentUser={currentUser}
                  currentUserRole={currentUser.role}
                  onUpdateAsset={handleUpdateAsset}
                  onRefreshAssets={async () => {
                    const [latestAssets, latestTickets] = await Promise.all([
                      api.getAssets(),
                      api.getTickets().catch(() => null),
                    ]);
                    setAssets(latestAssets);
                    if (latestTickets) setTickets(latestTickets);
                  }}
                  onRefreshUsers={async () => {
                    const latestUsers = await api.getUsers();
                    setAvailableUsers(latestUsers);
                    if (currentUser) {
                      const updatedSelf = latestUsers.find((u) => u.id === currentUser.id);
                      if (updatedSelf) {
                        setCurrentUser((prev) =>
                          prev ? { ...prev, assignedDeskNo: updatedSelf.assignedDeskNo } : prev
                        );
                      }
                    }
                  }}
                />
              </div>
            )}

            {activeView === 'kb' && (
              <KnowledgeBaseView
                articles={knowledgeArticles}
                currentUser={currentUser}
                onCreateArticle={handleCreateArticle}
                onUpdateArticle={handleUpdateArticle}
                onDeleteArticle={handleDeleteArticle}
                onVoteArticle={handleVoteArticle}
              />
            )}

            {activeView === 'catalog' && (
              <ServiceCatalogView
                catalogItems={serviceCatalog}
                currentUser={currentUser}
                onRequestItem={handleRequestCatalog}
                onCreateCatalogItem={handleCreateCatalogItem}
                onUpdateCatalogItem={handleUpdateCatalogItem}
                onDeleteCatalogItem={handleDeleteCatalogItem}
              />
            )}

            {currentUser &&
              currentUser.role !== 'requester' &&
              currentUser.role !== 'inventory_manager' &&
              activeView === 'approvals' && (
              <ApprovalsView
                approvals={approvals}
                currentUser={currentUser}
                onDecideApproval={handleDecideApproval}
                onDeleteApproval={handleDeleteApproval}
                onBulkApprovalAction={handleBulkApprovalAction}
                onSelectTicket={handleSelectTicket}
              />
            )}

            {currentUser &&
              (currentUser.role === 'superadmin' ||
                currentUser.privileges?.canViewReports === true ||
                (Array.isArray(currentUser.privileges?.allowedViews) &&
                  currentUser.privileges.allowedViews.includes('reports')) ||
                (currentUser.privileges?.canViewReports !== false &&
                  ['admin', 'technician'].includes(currentUser.role))) &&
              activeView === 'reports' &&
              metrics && (
              <ReportsView metrics={metrics} tickets={tickets} users={availableUsers} organization={organization} />
            )}

            {currentUser &&
              (currentUser.role === 'superadmin' || currentUser.role === 'admin') &&
              activeView === 'email-channels' && (
              <EmailChannelsView
                channels={emailChannels}
                adminMailboxes={adminMailboxes}
                defaultGateway={defaultGateway || fallbackGateway}
                availableUsers={availableUsers}
                currentUser={currentUser}
                onSimulateInbound={handleSimulateInboundEmail}
                onNavigateToSettings={() => setActiveView('settings')}
                onTestDefaultGateway={handleTestDefaultGateway}
                onTestUserMailbox={handleTestUserMailbox}
              />
            )}

            {currentUser && activeView === 'settings' && (
              <SettingsView
                organization={organization}
                organizations={organizations}
                currentUser={currentUser}
                availableUsers={availableUsers}
                customFields={customFields}
                slaPolicies={slaPolicies}
                automationRules={automationRules}
                adminMailboxes={adminMailboxes}
                defaultGateway={defaultGateway || fallbackGateway}
                assets={assets}
                defaultCurrency={defaultCurrency}
                onCreateAsset={handleCreateAsset}
                onUpdateAsset={handleUpdateAsset}
                onDeleteAsset={handleDeleteAsset}
                onBulkDeleteAssets={handleBulkDeleteAssets}
                onBulkCreateAssets={handleBulkCreateAssets}
                onUpdateOrganization={(id, payload) => {
                  handleUpdateOrganization(id, payload).catch(() => {});
                }}
                onCreateCustomField={handleCreateCustomField}
                onUpdateCustomField={handleUpdateCustomField}
                onDeleteCustomField={handleDeleteCustomField}
                onReorderCustomFields={handleReorderCustomFields}
                onToggleRule={handleToggleRule}
                onCreateAutomationRule={handleCreateAutomationRule}
                onUpdateAutomationRule={handleUpdateAutomationRule}
                onDeleteAutomationRule={handleDeleteAutomationRule}
                onSaveUserMailbox={handleSaveUserMailbox}
                onTestUserMailbox={handleTestUserMailbox}
                onSaveDefaultGateway={handleSaveDefaultGateway}
                onTestDefaultGateway={handleTestDefaultGateway}
                onUpdateUser={handleUpdateUser}
                onCreateUser={handleCreateUser}
                onDeleteUser={handleDeleteUser}
                onUpdateSlaPolicy={handleUpdateSlaPolicy}
                systemSettings={systemSettings}
                onUpdateSystemSettings={handleUpdateSystemSettings}
                announcements={announcements}
                onCreateAnnouncement={handleCreateAnnouncement}
                onUpdateAnnouncement={handleUpdateAnnouncement}
                onDeleteAnnouncement={handleDeleteAnnouncement}
                initialTab={settingsInitialTab}
              />
            )}

            {currentUser && (activeView === 'superadmin' || activeView === 'superadmin-attendance' || activeView === 'superadmin-live-users') && currentUser.role !== 'superadmin' && (
              <div className="max-w-md mx-auto my-12 p-8 neu-flat rounded-2xl border border-rose-300 dark:border-rose-900/60 text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700/50 flex items-center justify-center mx-auto text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Super Admin Access Required</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    The Super Admin Console, Live Users Monitor, and Technician Attendance &amp; Overtime controls are strictly reserved for the Super Administrator. Technicians, managers, and standard administrators do not have access.
                  </p>
                </div>
                <button
                  onClick={() => setActiveView('tickets')}
                  className="neu-btn-primary px-4 py-2 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Return to Tickets
                </button>
              </div>
            )}

            {currentUser && activeView === 'superadmin-live-users' && currentUser.role === 'superadmin' && (
              <SuperadminLiveUsersPanel
                currentUserId={currentUser.id}
                onOnlineCountChange={setLiveOnlineUsersCount}
              />
            )}

            {currentUser && (activeView === 'superadmin' || activeView === 'superadmin-attendance') && currentUser.role === 'superadmin' && superadminStats && (
              <SuperadminView
                organizations={organizations}
                auditLogs={auditLogs}
                users={availableUsers}
                catalogItems={serviceCatalog}
                customFields={customFields}
                announcements={announcements}
                stats={superadminStats}
                systemSettings={systemSettings || organization?.systemSettings}
                defaultGateway={defaultGateway || fallbackGateway}
                onSaveDefaultGateway={handleSaveDefaultGateway}
                onTestDefaultGateway={handleTestDefaultGateway}
                onUpdateSystemSettings={handleUpdateSystemSettings}
                onCreateOrganization={handleCreateOrganization}
                onUpdateOrganization={handleUpdateOrganization}
                onDeleteOrganization={handleDeleteOrganization}
                onCreateAgent={handleCreateAgent}
                onUpdateUser={handleUpdateUser}
                onDeleteUser={handleDeleteUser}
                onCreateCatalogItem={handleCreateCatalogItem}
                onUpdateCatalogItem={handleUpdateCatalogItem}
                onDeleteCatalogItem={handleDeleteCatalogItem}
                onCreateCustomField={handleCreateCustomField}
                onUpdateCustomField={handleUpdateCustomField}
                onDeleteCustomField={handleDeleteCustomField}
                onReorderCustomFields={handleReorderCustomFields}
                onCreateAnnouncement={handleCreateAnnouncement}
                onUpdateAnnouncement={handleUpdateAnnouncement}
                onDeleteAnnouncement={handleDeleteAnnouncement}
                onRefreshUsers={() => loadData()}
                initialTab={activeView === 'superadmin-attendance' ? 'attendance' : 'policies'}
                onTabChange={(tab) => {
                  setActiveView(tab === 'attendance' ? 'superadmin-attendance' : 'superadmin');
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* New Ticket Modal */}
      <NewTicketModal
        isOpen={isNewTicketOpen}
        onClose={() => setIsNewTicketOpen(false)}
        onSubmit={handleCreateTicket}
        customFields={customFields}
        knowledgeArticles={knowledgeArticles}
        users={availableUsers}
        assets={assets}
        currentUser={currentUser}
        requireOtp={Boolean(systemSettings?.requireOtpForTicketSubmission ?? organization?.systemSettings?.requireOtpForTicketSubmission)}
        ticketCategories={systemSettings?.ticketCategories || organization?.systemSettings?.ticketCategories}
        systemSettings={systemSettings || organization?.systemSettings}
      />

      {/* Separate User Portal & Admin Login Modal */}
      <AuthLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        initialPortalType={loginModalPortalType}
        onLoginSuccess={(user) => {
          setFirstLoginTimerDismissed(false);
          setCurrentUser(user);
          setIsLoginModalOpen(false);
          if (user.mustChangePassword) {
            setIsMandatoryPasswordResetOpen(true);
            showToast(`Welcome ${user.name}! Please set a new password for Super Admin.`);
          } else {
            showToast(`Welcome back, ${user.name}!`);
            if (user.role === 'requester') {
              setActiveView('portal');
            } else {
              setActiveView('dashboard');
            }
          }
          loadData();
        }}
        onSwitchToRegister={() => {
          setIsLoginModalOpen(false);
          setActiveView('portal');
        }}
        onContinueAsGuest={() => {
          setIsLoginModalOpen(false);
          setActiveView('portal');
        }}
      />

      {/* Mandatory First-Time Super Admin Password Setup */}
      {currentUser && (
        <ChangePasswordModal
          isOpen={isMandatoryPasswordResetOpen || Boolean(currentUser?.mustChangePassword)}
          onClose={() => {
            if (!currentUser?.mustChangePassword) {
              setIsMandatoryPasswordResetOpen(false);
            }
          }}
          currentUser={currentUser}
          isMandatoryFirstTime={Boolean(currentUser?.mustChangePassword)}
          onSuccess={(newPassword) => {
            setIsMandatoryPasswordResetOpen(false);
            setCurrentUser((prev) => (prev ? { ...prev, password: newPassword, mustChangePassword: false } : null));
            showToast('New Super Admin password established successfully! Welcome to the Management Console.');
            setActiveView('dashboard');
            loadData();
          }}
        />
      )}

      {/* Mandatory Next-Login Shift Regularization Modal when >6h Overtime Cap is Exceeded */}
      {currentUser && technicianAttendance.isEligible && (
        <TechnicianRegularizationModal
          isOpen={Boolean(
            !currentUser.mustChangePassword &&
            technicianAttendance.regularizationModalOpen
          )}
          user={currentUser}
          attendance={technicianAttendance}
        />
      )}

      {/* First-Login Shift Timer Prompt for Enrolled Staff & Technicians */}
      {currentUser && technicianAttendance.isEligible && (
        <TechnicianFirstLoginTimerModal
          isOpen={Boolean(
            !currentUser.mustChangePassword &&
            !technicianAttendance.needsRegularization &&
            technicianAttendance.needsFirstLoginStart &&
            !firstLoginTimerDismissed
          )}
          user={currentUser}
          attendance={technicianAttendance}
          onDismiss={() => setFirstLoginTimerDismissed(true)}
        />
      )}

      {/* Command Palette Modal (⌘K) */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        tickets={tickets}
        assets={assets}
        articles={knowledgeArticles}
        currentUser={currentUser}
        onSelectTicket={handleSelectTicket}
        onNavigate={(v) => {
          if (v === 'portal-my-tickets') {
            setPortalInitialTab('my-tickets');
            setActiveView('portal');
            setSelectedTicketId(null);
          } else if (v === 'portal-my-assets') {
            setPortalInitialTab('my-assets');
            setActiveView('portal');
            setSelectedTicketId(null);
          } else if (v === 'portal') {
            setPortalInitialTab('home');
            setActiveView('portal');
            setSelectedTicketId(null);
          } else {
            if (currentUser?.role === 'requester') {
              if (v === 'tickets') {
                setPortalInitialTab('my-tickets');
                setActiveView('portal');
                setSelectedTicketId(null);
                return;
              }
              if (v === 'assets') {
                setPortalInitialTab('my-assets');
                setActiveView('portal');
                setSelectedTicketId(null);
                return;
              }
            }
            setSelectedTicketId(null);
            setActiveView(v);
          }
        }}
        onOpenNewTicket={() => setIsNewTicketOpen(true)}
        onOpenEmailSimulator={() => setActiveView('email-channels')}
      />

      {/* Real-time Ticket Generation Notification Popup - Strictly Admins, Technicians & Staff Portal Only */}
      {isStaffLoggedIn && activeView !== 'portal' && showNewTicketNotification && newTicketNotificationCount > 0 && (
        <div
          role="alert"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 flex items-center justify-between gap-4 p-4 rounded-2xl bg-slate-900/95 dark:bg-slate-900/95 text-white shadow-2xl border border-cyan-500/40 backdrop-blur-md animate-in slide-in-from-bottom-5 duration-300 max-w-md ring-1 ring-cyan-500/20"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/50 flex items-center justify-center text-cyan-400 shrink-0">
              <TicketIcon className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="text-xs font-black tracking-wide flex items-center gap-1.5 text-cyan-300">
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping inline-block" />
                <span>
                  {newTicketNotificationCount === 1 ? '1 ticket received' : `${newTicketNotificationCount} tickets received`}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-1">
                A new support ticket has been generated in the system.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRefreshTickets}
              disabled={isRefreshingTickets}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-slate-950 font-black text-xs transition-colors cursor-pointer shadow-md disabled:opacity-50"
              title="Refresh tickets"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isRefreshingTickets ? 'animate-spin' : ''}`} />
              <span>{isRefreshingTickets ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewTicketNotification(false);
                setNewTicketNotificationCount(0);
              }}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/50 cursor-pointer"
              title="Dismiss popup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
