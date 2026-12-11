export type UserRole = 'superadmin' | 'admin' | 'manager' | 'technician' | 'requester' | 'auditor' | 'inventory_manager';

export interface AdminPrivileges {
  canManageTickets: boolean;
  canDeleteTickets: boolean;
  canManageAssets: boolean;
  canManageKnowledgeBase: boolean;
  canManageApprovals: boolean;
  canManageSeating?: boolean;
  // Left pane navigation view permissions for selected staff
  canViewDashboard?: boolean;
  canViewTickets?: boolean;
  canViewAssets?: boolean;
  canViewApprovals?: boolean;
  canViewReports?: boolean;
  canViewSeating?: boolean;
  allowedViews?: string[]; // ['dashboard', 'tickets', 'assets', 'approvals', 'reports', 'seating-plans']
}

export interface TicketSubmissionFormConfig {
  formTitle?: string;
  formSubtitle?: string;
  showLocationDesk?: boolean;
  requireLocationDesk?: boolean;
  locationDeskLabel?: string;
  locationDeskPlaceholder?: string;
  defaultPriority?: 'low' | 'normal' | 'high' | 'critical';
  showForwardToManager?: boolean;
  showAttachments?: boolean;
}

export type AnnouncementSeverity = 'info' | 'warning' | 'urgent' | 'maintenance';

export interface PortalAnnouncement {
  id: string;
  title: string;
  message: string;
  severity: AnnouncementSeverity;
  isActive: boolean;
  createdById: string;
  createdByName: string;
  createdByRole: UserRole;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}

export interface SystemSettings {
  requireOtpForTicketSubmission: boolean;
  enableTicketRating: boolean;
  enableCategoryAutoAssign: boolean;
  preSharedKey?: string;
  defaultCurrency?: '₹' | '$' | '€' | '£' | string;
  categoryAutoAssignRules?: Record<string, { technicianId?: string; technicianName?: string; teamId?: string }>;
  allowRequesterAssetSelfService?: boolean; // Requesters can view and add/remove assigned assets from portal
  requesterAssetOptions?: string[]; // Customizable dropdown options for requesters: CPU, Keyboard, Mouse, Display, Laptop, Headphone, Webcam
  ticketCategories?: string[]; // Customizable ticket categories (Hardware & Workstations, Software & Cloud Apps, etc.)
  ticketSubmissionFormConfig?: TicketSubmissionFormConfig; // Customizable End-User Submit Support Ticket form settings
  enableInboundTicketGeneration?: boolean; // Superadmin toggle to enable/disable ticket creation via email
  enableOutboundReplyNotification?: boolean; // Superadmin toggle for outbound reply emails
  publicPortalUrl?: string; // Explicit public domain URL (e.g. https://helpdesk.company.com) used in interactive approval emails and portal links
  detectedPublicUrl?: string; // Auto-detected public domain from live HTTPS traffic (fallback when publicPortalUrl is unset)
}

export interface User {
  id: string;
  name: string;
  email: string;
  username?: string; // e.g. "admin"
  employeeCode?: string; // e.g. "CBPL2045"
  password?: string;
  mustChangePassword?: boolean; // Force password change on first-time login
  role: UserRole;
  title?: string;
  avatar?: string;
  organizationId: string;
  departmentId?: string;
  team?: string;
  groupId?: string;
  groupName?: string;
  managerId?: string;
  locationId?: string;
  assignedDeskNo?: string; // Synced from Seating & Floor Plans (desk, meeting cabin, server room, or reception)
  phone?: string;
  status: 'active' | 'suspended' | 'invited';
  privileges?: AdminPrivileges;
  assignedWorkHoursPerDay?: number; // Custom daily work hours assigned by Super Admin (default 8)
  assignedShiftLabel?: string; // Optional shift schedule note (e.g. "09:00 AM - 06:00 PM")
  attendanceEnabled?: boolean; // Whether user participates in Tech Attendance & Overtime tracking
  lastLoginAt?: string; // Most recent authenticated login timestamp
  lastSeenAt?: string; // Most recent heartbeat / API activity timestamp
  lastLogoutAt?: string; // Most recent explicit logout timestamp
  createdAt: string;
}

export interface LiveUserPresence {
  userId: string;
  name: string;
  email: string;
  employeeCode?: string;
  role: UserRole;
  title?: string;
  avatar?: string;
  organizationId: string;
  organizationName?: string;
  department?: string;
  team?: string;
  assignedDeskNo?: string;
  accountStatus: 'active' | 'suspended' | 'invited';
  isOnline: boolean;
  activeSessionCount: number;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  offlineSince: string | null;
  offlineDurationMs: number | null;
  sessionStartedAt: string | null;
  ipAddress: string | null;
  deviceLabel: string | null;
}

export interface LiveUsersMonitorResponse {
  serverTime: string;
  onlineThresholdSeconds: number;
  summary: {
    totalUsers: number;
    onlineCount: number;
    offlineCount: number;
    neverLoggedInCount: number;
    activeSessionsCount: number;
  };
  users: LiveUserPresence[];
}

export const UNSPECIFIED_ORG_ID = 'org-unspecified';
export const UNSPECIFIED_ORG_NAME = 'Unspecified';

export interface Organization {
  id: string;
  name: string;
  domain: string;
  slug: string;
  plan: 'starter' | 'professional' | 'enterprise';
  status: 'active' | 'suspended';
  branding: {
    logoUrl?: string;
    productName: string;
    supportEmail: string;
    primaryColor: string;
    secondaryColor: string;
    portalTitle: string;
    portalWelcome: string;
    footerText: string;
    logoTemplate?: 'round' | 'square' | 'rectangle';
    logoWidth?: number;
    logoHeight?: number;
    subtitle?: string;
  };
  systemSettings?: SystemSettings;
  preSharedKey?: string;
  storageUsedMb: number;
  storageUsedKb?: number;
  storageUsedBytes?: number;
  storageQuotaMb?: number;
  notes?: string;
  ticketCount: number;
  createdAt: string;
}

export interface Department {
  id: string;
  name: string;
  organizationId: string;
  managerId?: string;
}

export interface Location {
  id: string;
  name: string;
  organizationId: string;
  address?: string;
}

export interface Team {
  id: string;
  name: string;
  organizationId: string;
  leaderId?: string;
  managerId?: string;
  managerName?: string;
  managerEmail?: string;
  members: string[]; // user IDs (assigned requesters)
  color?: string;
}

export type TicketStatus =
  | 'new'
  | 'open'
  | 'in_progress'
  | 'pending_requester'
  | 'pending_third_party'
  | 'waiting_approval'
  | 'on_hold'
  | 'resolved'
  | 'closed'
  | 'cancelled';

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent' | 'critical';

export type TicketType = 'incident' | 'service_request' | 'problem' | 'change';

export type SlaStatus = 'within_target' | 'warning' | 'breached' | 'paused';

export interface Ticket {
  id: string; // e.g. "ITL-000101"
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  type: TicketType;
  category: string;
  subcategory?: string;
  impact: 'low' | 'medium' | 'high' | 'critical';
  urgency: 'low' | 'medium' | 'high' | 'critical';
  channel: 'portal' | 'email' | 'agent' | 'service_catalog' | 'api';
  hasRequesterReply?: boolean;
  lastReplyBy?: 'requester' | 'technician' | 'system';
  lastReplyAt?: string;
  emailMessageId?: string;
  emailThreadMessageIds?: string[];
  
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requesterEmployeeCode?: string;
  requesterPhone?: string;
  locationDesk?: string; // Location / Assigned desk no (e.g. Desk #14-B)
  
  organizationId: string;
  organizationName?: string;
  departmentId?: string;
  locationId?: string;
  
  assignedTeamId?: string;
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  
  followers: string[];
  ccRecipients: string[];
  managerEmail?: string;
  forwardedToManager?: boolean;
  
  createdAt: string;
  updatedAt: string;
  firstResponseAt?: string;
  dueDate?: string;
  resolvedAt?: string;
  resolvedById?: string;
  resolvedByName?: string;
  resolvedByRole?: UserRole;
  closedAt?: string;
  closedById?: string;
  closedByName?: string;
  closedByRole?: UserRole;
  
  resolutionCode?: 'solved' | 'workaround' | 'hardware_replaced' | 'vendor_fixed' | 'not_reproducible' | 'cancelled';
  resolutionSummary?: string;
  
  relatedAssetIds: string[];
  tags: string[];
  
  estimatedMinutes: number;
  actualMinutesSpent: number;
  
  customFields: Record<string, any>;
  catalogItemId?: string;
  assignedDeviceModel?: string; // Assigned exclusively by IT Technicians / Admins
  preferredDeviceModels?: string[]; // Curated models from Service Catalog offering for technician selection
  
  slaStatus: SlaStatus;
  slaFirstResponseDeadline: string;
  slaResolutionDeadline: string;
  slaBreachReason?: string;
  slaStatusOverride?: SlaStatus;
  slaBreachOverridden?: boolean;
  slaOverrideReason?: string;
  slaOverriddenBy?: string;
  slaOverriddenAt?: string;
  
  linkedTicketIds?: string[];
  satisfactionRating?: {
    rating: number;
    comment?: string;
    submittedAt: string;
  };
  attachments?: Array<{
    id: string;
    name: string;
    size: number;
    type: string;
    url: string;
  }>;
}

export interface TicketComment {
  id: string;
  ticketId: string;
  authorId: string;
  authorName: string;
  authorEmail: string;
  authorRole: UserRole;
  authorAvatar?: string;
  isInternal: boolean; // CRITICAL: true = confidential agent note, false = public reply to requester
  content: string;
  createdAt: string;
  attachments?: Array<{
    id: string;
    name: string;
    size: number;
    type: string;
    url: string;
  }>;
  emailMessageId?: string;
  emailDispatched?: boolean;
  emailRecipient?: string;
  emailDeliveryStatus?: 'sent' | 'simulated_success' | 'failed';
  emailDeliveryError?: string;
}

export interface MailboxConnectionConfig {
  userId: string;
  userEmail: string;
  incomingProtocol: 'imap' | 'pop3';
  incomingHost: string;
  incomingPort: number;
  incomingSecurity: 'ssl' | 'starttls' | 'none';
  incomingUsername: string;
  incomingPassword?: string;
  outgoingProtocol: 'smtp';
  outgoingHost: string;
  outgoingPort: number;
  outgoingSecurity: 'ssl' | 'starttls' | 'none';
  outgoingUsername: string;
  outgoingPassword?: string;
  fromName: string;
  fromEmail: string;
  status: 'connected' | 'error' | 'disconnected';
  lastTestedAt?: string;
  errorMessage?: string;
}

export interface DefaultEmailGatewayConfig {
  serviceProvider?: 'gmail' | 'office365' | 'self_hosted_imap' | 'self_hosted_pop3' | 'custom';
  incomingProtocol: 'imap' | 'pop3';
  incomingHost: string;
  incomingPort: number;
  incomingSecurity: 'ssl' | 'starttls' | 'none';
  incomingUsername: string;
  incomingPassword?: string;
  outgoingProtocol: 'smtp';
  outgoingHost: string;
  outgoingPort: number;
  outgoingSecurity: 'ssl' | 'starttls' | 'none';
  outgoingUsername: string;
  outgoingPassword?: string;
  fromName: string;
  fromEmail: string;
  replyToEmail: string;
  aliasAddresses?: string;
  subjectPrefix: string;
  status: 'connected' | 'error' | 'configured' | 'disconnected' | 'not_configured';
  lastTestedAt?: string;
  lastPolledAt?: string;
  lastPollStatus?: string;
  lastPollError?: string;
  enableInboundTicketGeneration?: boolean;
  enableOutboundReplyNotification?: boolean;
  pollingIntervalMinutes?: number;
  diagnosticLogs?: string[];
  processedMessageIds?: string[];
  processedUids?: string[];
  processedFingerprints?: Array<{ hash: string; timestamp: number; ticketId: string }>;
}

export interface OtpVerificationRecord {
  email: string;
  otp: string;
  expiresAt: number;
  verified: boolean;
}

export interface CustomFieldDefinition {
  id: string;
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'multiselect' | 'checkbox' | 'user' | 'asset';
  options?: string[];
  required: boolean;
  requiredOnClose: boolean;
  visibleOnPortal: boolean;
  description?: string;
  placeholder?: string;
  defaultValue?: any;
  order?: number;
  enabled?: boolean;
  showInTicketTable?: boolean;
  section?: 'general' | 'technical' | 'environment' | 'closure';
  conditionalRule?: {
    dependsOnField: string;
    operator: 'equals' | 'not_equals';
    value: any;
  };
}

export interface SlaPolicy {
  id: string;
  name: string;
  description: string;
  organizationId: string;
  priority: TicketPriority;
  firstResponseMinutes: number;
  resolutionMinutes: number;
  businessHoursOnly: boolean;
  isDefault: boolean;
}

export interface AutomationRule {
  id: string;
  name: string;
  description: string;
  organizationId: string;
  enabled: boolean;
  order: number;
  trigger: 'ticket_created' | 'ticket_updated' | 'status_changed' | 'priority_changed';
  conditions: Array<{
    field: string;
    operator: 'equals' | 'contains' | 'is_empty' | 'not_equals';
    value: string;
  }>;
  actions: Array<{
    type: 'assign_technician' | 'assign_team' | 'set_priority' | 'set_status' | 'add_internal_note' | 'add_tag';
    value: string;
  }>;
  executionCount: number;
  lastExecutedAt?: string;
}

export interface Asset {
  id: string; // e.g. "AST-1042"
  name: string;
  type: 'laptop' | 'desktop' | 'server' | 'monitor' | 'switch' | 'license' | 'mobile' | 'peripheral';
  locationDesk?: string; // e.g. "Desk #14-B", "Cabin 04", "Rack A-02"
  manufacturer: string;
  model: string;
  serialNumber: string;
  hostname?: string;
  ipAddress?: string;
  macAddress?: string;
  os?: string;
  lifecycleStatus: 'in_service' | 'in_stock' | 'in_repair' | 'retired';
  status?: string;
  assignedUserId?: string;
  assignedUserName?: string;
  assignedToUserId?: string;
  assignedToUserName?: string;
  assignedToUserEmail?: string;
  assignedDate?: string;
  organizationId: string;
  departmentId?: string;
  locationId?: string;
  purchaseDate: string;
  warrantyExpiry: string;
  warrantyPeriod?: '6Months' | '1 year' | '2 year' | '3 year' | string;
  purchaseCost?: number;
  costStatus?: 'Verified' | 'Pending' | 'Pending (Admin Verification)' | string;
  costCurrency?: '$' | '₹' | '€' | '£' | string;
  customFields?: Record<string, string>;
}

export interface KnowledgeArticle {
  id: string;
  title: string;
  slug: string;
  content: string;
  category: string;
  tags: string[];
  isPublic: boolean; // true = visible to portal requesters, false = internal only
  status: 'published' | 'draft' | 'review';
  views: number;
  helpfulCount: number;
  notHelpfulCount: number;
  authorId: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCatalogItem {
  id: string;
  title: string;
  description: string;
  category: string;
  icon: string;
  estimatedHours: number;
  requiresApproval: boolean;
  approverRole?: 'manager' | 'it_lead' | 'finance';
  defaultTeamId?: string;
  defaultPriority: TicketPriority;
  preferredDeviceModels?: string[]; // Technician-only device models edited in Service Catalog offering
  fields?: Array<{
    id: string;
    label: string;
    type: 'text' | 'select' | 'textarea' | 'checkbox';
    required: boolean;
    options?: string[];
    technicianOnly?: boolean;
  }>;
}

export interface ApprovalRequest {
  id: string;
  ticketId: string;
  catalogItemId: string;
  catalogItemTitle: string;
  requesterId: string;
  requesterName: string;
  approverId?: string;
  approverName?: string;
  approverEmail?: string;
  approverRole: string;
  approvalToken?: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedVia?: 'portal' | 'email';
  emailDeliveryStatus?: 'sent' | 'simulated_success' | 'failed';
  emailMessageId?: string;
  notes?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface WorkLog {
  id: string;
  ticketId: string;
  technicianId: string;
  technicianName: string;
  minutes: number;
  date: string;
  billable: boolean;
  notes: string;
}

export interface TaskItem {
  id: string;
  ticketId: string;
  title: string;
  completed: boolean;
  completedAt?: string;
  assignedTo?: string;
}

export interface EmailChannel {
  id: string;
  name: string;
  emailAddress: string;
  organizationId: string;
  provider: 'm365' | 'imap_smtp' | 'gmail' | 'generic';
  incomingHost: string;
  outgoingHost: string;
  status: 'connected' | 'error' | 'syncing';
  lastPolledAt?: string;
  queueDepth: number;
  totalProcessed: number;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: 'ticket' | 'user' | 'asset' | 'setting' | 'automation' | 'auth';
  entityId: string;
  details: string;
}

export interface SatisfactionSurvey {
  id: string;
  ticketId: string;
  requesterId: string;
  requesterName: string;
  rating: number; // 1-5 stars
  comment?: string;
  submittedAt: string;
}

export function formatUserBadge(
  user?: { name?: string; employeeCode?: string; role?: string; email?: string } | string | null,
  fallbackEmpCode?: string
): string {
  if (!user) return '';
  if (typeof user === 'string') {
    const raw = user.trim();
    const match = raw.match(/^\[([^\]]+)\](.*)$/);
    if (match) {
      const code = fallbackEmpCode || match[1];
      const name = match[2].trim();
      return `[${code}]${name}`;
    }
    const code = fallbackEmpCode || (raw.toLowerCase().includes('lakhan') ? 'CBPL2045' : 'CBPL1010');
    return `[${code}]${raw}`;
  }
  let rawName = (user.name || user.email || '').trim();
  let existingCode = user.employeeCode;
  const match = rawName.match(/^\[([^\]]+)\](.*)$/);
  if (match) {
    if (!existingCode) existingCode = match[1];
    rawName = match[2].trim();
  }
  const empCode = existingCode || fallbackEmpCode || (rawName.toLowerCase().includes('lakhan') ? 'CBPL2045' : 'CBPL1010');
  return `[${empCode}]${rawName}`.trim();
}

export interface BreakInterval {
  id: string;
  startTime: string; // ISO string
  endTime?: string; // ISO string (undefined if currently on break)
  durationSeconds: number;
  reason?: string;
}

export interface TechnicianAttendanceSession {
  id: string;
  technicianId: string;
  technicianName: string;
  technicianEmail: string;
  employeeCode?: string;
  date: string; // YYYY-MM-DD
  status: 'working' | 'on_break' | 'stopped';
  startTime: string; // ISO string
  stopTime?: string; // ISO string
  breaks: BreakInterval[];
  totalWorkSeconds: number; // Net working seconds excluding breaks
  totalBreakSeconds: number; // Total break seconds
  assignedWorkHours: number; // Custom daily work hours assigned by Super Admin
  overtimeSeconds: number; // Net work seconds above assignedWorkHours * 3600 (capped at 6h/day)
  notes?: string;
  overtimeCapExceeded?: boolean;
  autoStoppedAt?: string;
  regularizationRequired?: boolean;
  regularizationStatus?: 'pending' | 'submitted' | 'approved' | 'rejected';
  regularizationReason?: string;
  regularizedStopTime?: string;
  regularizedAt?: string;
  regularizationReviewedBy?: string;
  regularizationReviewedAt?: string;
  regularizationReviewNote?: string;
  updatedAt: string;
}

export interface AttendanceReportSchedule {
  enabled: boolean;
  frequency: 'daily' | 'monthly' | 'both';
  recipientEmail: string;
  ccEmails?: string[]; // Additional CC recipients
  selectedTechnicianIds?: string[]; // Specific staff IDs ticked for report emails (empty/undefined = all enrolled staff)
  dailySendTime: string; // HH:mm 24h
  monthlyDayOfMonth: number; // 1 - 28
  monthlySendTime: string; // HH:mm 24h
  includeTaskStatus: boolean;
  includeOvertimeDetails: boolean;
  lastDailySentDate?: string; // YYYY-MM-DD
  lastMonthlySentMonth?: string; // YYYY-MM
  lastSentAt?: string;
  lastSendStatus?: string;
}

export type TechnicianTaskStatus = 'pending' | 'completed' | 'cancelled';

export interface TechnicianAssignedTask {
  id: string;
  technicianId: string;
  technicianName: string;
  technicianEmail?: string;
  subject: string;
  description: string;
  status: TechnicianTaskStatus;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  dueDate?: string; // YYYY-MM-DD
  assignedById: string;
  assignedByName: string;
  assignedAt: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  updatedAt: string;
}

export interface DailyAttendanceBreakdownRow {
  date: string; // YYYY-MM-DD
  sessionsCount: number;
  firstClockIn: string;
  lastClockOut?: string;
  totalWorkSeconds: number;
  totalBreakSeconds: number;
  targetSeconds: number;
  overtimeSeconds: number;
  isOvertime: boolean;
  status: 'working' | 'on_break' | 'stopped';
  notes?: string;
  overtimeCapExceeded?: boolean;
  regularizationStatus?: 'pending' | 'submitted' | 'approved' | 'rejected';
  regularizationReason?: string;
}

export interface TechnicianAttendanceOverviewItem {
  technicianId: string;
  technicianName: string;
  technicianEmail: string;
  employeeCode?: string;
  role: UserRole;
  title?: string;
  attendanceEnabled?: boolean;
  assignedWorkHoursPerDay: number;
  assignedShiftLabel?: string;
  currentStatus: 'working' | 'on_break' | 'stopped' | 'not_started';
  activeSession: TechnicianAttendanceSession | null;
  sessions: TechnicianAttendanceSession[];
  dailyBreakdown?: DailyAttendanceBreakdownRow[];
  pendingRegularizations?: TechnicianAttendanceSession[];
  regularizationHistory?: TechnicianAttendanceSession[];
  daysWorked: number;
  firstClockIn?: string;
  lastClockOut?: string;
  totalWorkSeconds: number;
  totalBreakSeconds: number;
  expectedTargetSeconds: number;
  overtimeSeconds: number;
  isOvertime: boolean;
  taskStatus: {
    assignedTickets: number;
    openTickets: number;
    inProgressTickets: number;
    resolvedTickets: number;
    overdueTickets: number;
    tasksTotal: number;
    tasksCompleted: number;
    tasksPending: number;
    assignedTasksTotal: number;
    assignedTasksCompleted: number;
    assignedTasksPending: number;
    assignedTasksCancelled: number;
    assignedTasksList: TechnicianAssignedTask[];
    recentTickets: Array<{
      id: string;
      subject: string;
      status: TicketStatus;
      priority: TicketPriority;
      tasksCompleted: number;
      tasksTotal: number;
    }>;
  };
}

export type SeatingCellKind =
  | 'seat'
  | 'meeting_cabin'
  | 'conference_room'
  | 'reception'
  | 'entry'
  | 'lift'
  | 'server_room'
  | 'pantry'
  | 'washroom_m'
  | 'washroom_f'
  | 'wall'
  | 'custom_zone';

export interface SeatingCell {
  id: string;
  row: number;
  col: number;
  rowSpan?: number;
  colSpan?: number;
  kind: SeatingCellKind;
  seatCode?: string;
  label?: string;
  assignedUserId?: string;
  assignedUserName?: string;
  customColor?: string;
  notes?: string;
}

export interface SeatingFloor {
  id: string;
  name: string;
  levelNumber: number;
  seatingCapacity: number;
  rows: number;
  cols: number;
  cells: SeatingCell[];
  updatedAt?: string;
}

export interface SeatingBuilding {
  id: string;
  organizationId: string;
  name: string;
  address?: string;
  totalCapacity: number;
  floors: SeatingFloor[];
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SeatingFloorTemplate {
  id: string;
  organizationId?: string;
  name: string;
  description?: string;
  rows: number;
  cols: number;
  cells: SeatingCell[];
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}
